import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { winner } from '@dcv/engine'
import type { GameState } from '@dcv/engine'
import type { Difficulty } from '@dcv/ai'
import type { ClientMessage, OnlineMode, ServerMessage } from '@dcv/protocol'
import { isPlay, replay } from '../matchLog.js'
import type { LogRecord } from '../matchLog.js'
import { IDLE_MS } from '../rooms.js'
import { readLines } from '../store.js'
import { Dice } from './dice.js'
import { add } from './faults.js'
import type { Count, Fault, Moment } from './faults.js'
import type { DeathAt, Order } from './host.js'
import type { Look } from './look.js'
import { Match } from './match.js'
import { DEAD, ServerProcess } from './process.js'
import { Wire } from './wire.js'

/** The clock the server starts at: any time would do, and it is always this one. */
const EPOCH = Date.UTC(2026, 0, 1)
/** As often as the server looks at its clocks and its rooms by itself. */
const TICK_MS = 500
const SWEEP_MS = 60_000
/** As often as it is let look with no clock due: enough for it to say it is alive. */
export const LOOK_MS = 2000
/** A match still going after this long on its own clock is one that will never end. */
const ENDLESS_MS = 6 * 60 * 60 * 1000

export type BatchSpec = {
  mode: OnlineMode
  seed: number
  /** How many are played at once, on one server. */
  matches: number
  /** The share of players who are Hard, and take a thousand times as long as the rest. */
  hard: number
  /** The bundled `host.ts`. */
  host: string
  /** A folder for the server to keep its rooms in; emptied first. */
  dir: string
}

export type FailureKind = 'desync' | 'crash' | 'no result' | 'replay' | 'wrong answer'

export type Failure = { kind: FailureKind; match: number | null; at: number; what: string }

export type BatchResult = {
  spec: BatchSpec
  failures: Failure[]
  /** Matches that ended with a result, and games, rematches counted, whose log replays to the same bytes. */
  finished: number
  games: number
  replayed: number
  results: Count<string>
  levels: Count<Difficulty>
  faults: Count<Fault>
  /** What each match was in the middle of when a player of it came back, and whenever the server was killed. */
  cameBack: Count<Moment>
  killedIn: Count<Moment>
  /** Messages carried either way, revisions the tables went through, and hours on the harness's clock. */
  messages: number
  /** Views held against the server's for their revision, and times a player with nothing on its way to them was held against all it had. */
  held: number
  agreed: number
  moves: number
  hours: number
  /** A digest of everything that happened, in order: the same seed gives the same one. */
  digest: string
  trace: string[]
  serverLog: string[]
}

/**
 * The log against what the server answered: whatever it said it had done is
 * in there, and nothing it said no to is. What a player was told is the one
 * thing that could not be put right afterwards.
 */
function belies(match: Match, records: readonly LogRecord[]): string | null {
  const same = (record: LogRecord | undefined, seat: 0 | 1, message: ClientMessage) =>
    record !== undefined &&
    record.t === message.type &&
    'seat' in record &&
    record.seat === seat &&
    (message.type !== 'action' || record.t !== 'action' || JSON.stringify(record.action) === JSON.stringify(message.action))

  const made = new Map<number, LogRecord>()
  let rev = 0
  for (const record of records) {
    if (!isPlay(record) && !(record.t === 'match' && record.game > 0)) continue
    made.set(rev, record)
    rev += 1
  }
  for (const { seat, message } of match.refused) {
    if ('on' in message && same(made.get(message.on!), seat, message)) return `message ${message.id} of seat ${seat} was refused as stale, and it is in the log`
  }
  const numbered = new Map<string, LogRecord[]>()
  for (const record of records) if ('id' in record) numbered.set(`${record.seat} ${record.id}`, [...(numbered.get(`${record.seat} ${record.id}`) ?? []), record])
  for (const { seat, message } of match.accepted) {
    if (message.type === 'awake' || !('id' in message)) continue
    // asked of someone who had left: the answer is that they have, and there is nothing to write down
    if (message.type === 'rematch' && records.some((record) => record.t === 'leave' && record.seat !== seat)) continue
    const times = (numbered.get(`${seat} ${message.id}`) ?? []).filter((record) => same(record, seat, message)).length
    if (times !== 1) return `message ${message.id} of seat ${seat} was taken, and the log has it ${times} times`
  }
  return null
}

type Due = { at: number; n: number; run: () => void | Promise<void> }

/** What is to happen, soonest first, and in the order it was asked for when it is at once. */
class Agenda {
  private readonly heap: Due[] = []

  private before(a: number, b: number): boolean {
    const [x, y] = [this.heap[a], this.heap[b]]
    return x.at < y.at || (x.at === y.at && x.n < y.n)
  }

  private swap(a: number, b: number): void {
    ;[this.heap[a], this.heap[b]] = [this.heap[b], this.heap[a]]
  }

  push(due: Due): void {
    this.heap.push(due)
    for (let i = this.heap.length - 1; i > 0; ) {
      const parent = (i - 1) >> 1
      if (!this.before(i, parent)) return
      this.swap(i, parent)
      i = parent
    }
  }

  pop(): Due | undefined {
    const [first] = this.heap
    const last = this.heap.pop()
    if (!first || !last || first === last) return first
    this.heap[0] = last
    for (let i = 0; ; ) {
      const [left, right] = [2 * i + 1, 2 * i + 2]
      let least = i
      if (left < this.heap.length && this.before(left, least)) least = left
      if (right < this.heap.length && this.before(right, least)) least = right
      if (least === i) return first
      this.swap(i, least)
      i = least
    }
  }
}

/**
 * Many matches at once on one real server, over real sockets, on a clock of
 * its own.
 *
 * Time here is a number that jumps to whatever happens next, and one thing
 * happens at a time: a message is handed to the server, everything it says
 * back is read, and only then is the next thing looked at. So a three-minute
 * turn takes as long as it takes to say, a message can be made to arrive on
 * the very millisecond a clock runs out, and the same seed is the same
 * evening, to the byte (`digest`).
 *
 * What is not simulated is what is being tested. The server is a process, its
 * sockets are sockets and its disk is the disk, and when it is killed it is
 * killed.
 */
export class Batch {
  now = EPOCH
  /** When the server last went down. */
  downSince = EPOCH
  readonly mode: OnlineMode
  private readonly server: ServerProcess
  private readonly agenda = new Agenda()
  private readonly dice: Dice
  private readonly matches: Match[]
  private n = 0
  /** Connections this server has taken since it started: how it names them. */
  private taken = 0
  private startedAt = EPOCH
  private readonly ticks = new Set<number>()
  private readonly deaths: Record<DeathAt, Fault> = {
    before: 'server killed before a write',
    torn: 'server killed half way through a write',
    after: 'server killed after a write, before the answer',
  }
  private armedFor: DeathAt | null = null
  private down = true
  private readonly trace: string[] = []
  private readonly hash = createHash('md5')
  private readonly failures: Failure[] = []
  private readonly faults: Count<Fault> = {}
  private readonly moments: Count<Moment> = {}
  private readonly killedIn: Count<Moment> = {}

  constructor(private readonly spec: BatchSpec) {
    this.mode = spec.mode
    this.dice = new Dice(`${spec.mode}/${spec.seed}`)
    this.server = new ServerProcess(spec.host, spec.dir, `${spec.mode}/${spec.seed}`)
    const levels = this.dice.of('levels')
    const level = (): Difficulty => (levels.chance(spec.hard) ? 'hard' : levels.pick(['easy', 'medium'] as const))
    this.matches = Array.from({ length: spec.matches }, (_, i) => new Match(this, i, this.dice.of(`match ${i}`), [level(), level()]))
  }

  // ——— what the matches are given

  get serverUp(): boolean {
    return !this.down
  }

  at(at: number, run: () => void | Promise<void>): void {
    this.agenda.push({ at: Math.max(at, this.now), n: this.n++, run })
  }

  note(what: string): void {
    const line = `${((this.now - EPOCH) / 1000).toFixed(3)} ${what}`
    this.trace.push(line)
    this.hash.update(line)
  }

  fault(fault: Fault): void {
    add(this.faults, fault)
  }

  cameBack(moment: Moment): void {
    add(this.moments, moment)
  }

  failed(kind: FailureKind, match: Match | null, what: string): void {
    this.failures.push({ kind, match: match?.index ?? null, at: this.now - EPOCH, what })
  }

  /** A clock that runs out at `deadline` is seen to by the server's next look at them. */
  clockDue(deadline: number): void {
    const at = this.startedAt + Math.ceil((deadline - this.startedAt) / TICK_MS) * TICK_MS
    if (this.ticks.has(at)) return
    this.ticks.add(at)
    this.at(at, () => this.tick(at))
  }

  async connect(path: string): Promise<Wire | null> {
    if (this.down) {
      this.fault('connection refused, server down')
      return null
    }
    const wire = await Wire.open(this.server, path, `c${++this.taken}`)
    this.note(`${wire.client} connects`)
    return wire
  }

  /** From the next line it writes on, the server is dead. */
  async arm(at: DeathAt): Promise<void> {
    if (this.down || this.armedFor) return
    this.armedFor = at
    this.note(`the server will die, ${at} its next write`)
    await this.server.ask({ do: 'die', at })
  }

  /** A message gets to the server, and everything that comes of it is read. */
  async tell(match: Match, wire: Wire, send: () => void): Promise<void> {
    if (this.down) return
    await this.set(match)
    send()
    await this.settle([match], wire)
  }

  async drop(match: Match, wire: Wire): Promise<void> {
    if (this.down) return
    await this.set(match)
    await wire.drop(this.server)
    await this.settle([match])
  }

  async stateOf(room: string): Promise<string | null> {
    return (await this.server.ask({ do: 'state', room })) as string | null
  }

  /** Someone passing by: what they are answered. */
  async stranger(match: Match, path: string, text: string): Promise<ServerMessage[]> {
    const wire = (await this.connect(path))!
    await this.set(match)
    wire.send(text)
    await wire.settled()
    const answers = wire.fromServer.map((each) => JSON.parse(String(each)) as ServerMessage)
    await wire.drop(this.server)
    await this.settle([match])
    return answers
  }

  // ——— the server

  private async set(match: Match | null): Promise<void> {
    await this.server.ask({ do: 'set', now: this.now, seed: (match?.dice ?? this.dice).below(0x7fffffff) })
  }

  /** Everything the server has to say to these matches is read, and so is how they really stand. */
  private async settle(matches: readonly Match[], first?: Wire): Promise<void> {
    // whatever it says to the others it says while dealing with this one
    if (first) await first.settled()
    for (const match of matches) {
      await Promise.all(match.wires.filter((wire) => wire.serverEnd && wire !== first).map((wire) => wire.settled()))
    }
    for (const match of matches) {
      match.sendDown()
      const look = await this.server.ask(this.look(match))
      if (look === DEAD) return this.died(matches)
      if (match.room !== null) await match.learn(look as Look | null)
      match.compare()
      this.listen(match)
    }
  }

  /** It says so when something goes wrong that it can go on from. */
  private listen(match: Match | null): void {
    if (this.server.alarm) this.failed('crash', match, `the server logged: ${this.server.alarm}`)
    this.server.alarm = null
  }

  private look(match: Match): Order {
    return match.room === null ? { do: 'rooms' } : { do: 'look', room: match.room, since: match.since }
  }

  private async tick(at: number): Promise<void> {
    this.ticks.delete(at)
    if (this.down) return
    const due = this.matches.filter((match) => !match.failed && match.look?.clock && match.look.clock.deadline <= this.now)
    if (due.length > 0) {
      this.note(`the clock of ${due.length} match(es) is up`)
      await due[0].armed(this.dice, due[0].weather.killOnClock)
    }
    await this.set(null)
    await this.server.ask({ do: 'tick' })
    await this.settle(due)
  }

  /** The server's own look at its clocks, whether there is anything to see or not. */
  private async glance(boot: number): Promise<void> {
    if (this.down || boot !== this.startedAt) return
    await this.tick(this.now)
    this.at(this.now + LOOK_MS, () => this.glance(boot))
  }

  private async sweep(): Promise<void> {
    if (!this.down) {
      await this.set(null)
      await this.server.ask({ do: 'sweep' })
    }
    this.at(this.now + SWEEP_MS, () => this.sweep())
  }

  /** Now and then, at no moment in particular. */
  private async fate(): Promise<void> {
    if (!this.down) {
      this.note('the server is killed')
      await this.server.kill()
      this.armedFor = null
      await this.died([])
    }
    this.at(this.now + 30_000 + this.dice.wait(150_000), () => this.fate())
  }

  /** The server is gone. `touched`: the matches it was dealing with, which may have moved on further than we know. */
  private async died(touched: readonly Match[]): Promise<void> {
    if (this.down) return
    this.down = true
    this.downSince = this.now
    this.fault(this.armedFor ? this.deaths[this.armedFor] : 'server killed between messages')
    this.armedFor = null
    if (this.server.crash) {
      this.failed('crash', touched[0] ?? null, this.server.crash)
      this.note(this.server.crash)
    }
    this.note('the server is down')
    for (const match of touched) match.atRisk = true
    for (const match of this.matches) if (!match.over && match.look?.started) add(this.killedIn, match.moment())
    for (const match of this.matches) {
      for (const wire of match.wires) if (wire.serverEnd) await wire.orphaned()
      match.sendDown()
      match.serverGone()
    }
    // a restart by the host takes a moment; a bad deploy takes longer
    this.at(this.now + (this.dice.chance(0.2) ? this.dice.between(5000, 40_000) : this.dice.between(20, 3000)), () => this.start())
  }

  private async start(): Promise<void> {
    if (this.n > 1 && this.dice.chance(0.1)) {
      this.fault('server killed again while starting')
      await this.server.start(this.now, true)
    }
    await this.server.start(this.now)
    this.down = false
    this.taken = 0
    this.startedAt = this.now
    this.ticks.clear()
    this.note(`the server is up, with ${this.server.restored} room(s)`)
    const boot = this.now
    this.at(boot + LOOK_MS, () => this.glance(boot))
    for (const match of this.matches) {
      if (match.room === null || match.over) continue
      const look = (await this.server.ask(this.look(match))) as Look | null
      await match.learn(look, true)
    }
  }

  // ——— the evening

  async run(): Promise<BatchResult> {
    const { spec } = this
    rmSync(spec.dir, { recursive: true, force: true })
    mkdirSync(spec.dir, { recursive: true })
    try {
      await this.start()
      this.at(this.now + SWEEP_MS, () => this.sweep())
      this.at(this.now + 30_000 + this.dice.wait(150_000), () => this.fate())
      for (const match of this.matches) {
        this.at(this.now + this.dice.wait(20_000), () => match.begin())
        this.at(this.now + ENDLESS_MS, () => {
          if (!match.over) match.fail('no result', 'it was still going after six hours')
        })
      }
      while (this.matches.some((match) => !match.over)) {
        const next = this.agenda.pop()!
        this.now = next.at
        await next.run()
        if (this.server.crash) break
      }
      if (!this.server.crash) await this.close()
    } catch (error) {
      const what = error instanceof Error ? (error.stack ?? error.message) : String(error)
      this.failed('crash', null, this.server.crash ?? what)
      this.note(what)
    }
    await this.server.kill()
    return this.result()
  }

  /** Everybody has gone home. Half an hour later so has every room, and what is on the disk is what is left. */
  private async close(): Promise<void> {
    const hours = this.now
    if (this.down) await this.start()
    for (const match of this.matches) for (const wire of match.wires) if (wire.serverEnd) await wire.drop(this.server)
    this.now += IDLE_MS + SWEEP_MS
    await this.set(null)
    await this.server.ask({ do: 'sweep' })
    const left = (await this.server.ask({ do: 'rooms' })) as number
    this.now = hours
    if (left !== 0) this.failed('wrong answer', null, `${left} room(s) were still open an hour after everyone had gone`)
    this.listen(null)
  }

  private readonly done = { finished: 0, games: 0, replayed: 0, moves: 0, results: {} as Count<string> }

  /** The logs, as the server left them on the disk, against the states it had in memory. */
  private readLogs(): void {
    const { dir } = this.spec
    const names = (folder: string) => (existsSync(join(dir, folder)) ? readdirSync(join(dir, folder)) : [])
    for (const folder of ['rooms', 'broken']) {
      const left = names(folder)
      if (left.length > 0) this.failed('replay', null, `there are logs left in ${folder}/: ${left.join(', ')}`)
    }
    const logs = new Map(names('closed').map((name) => [name.replace(/^.*-|\.jsonl$/g, ''), name]))
    for (const match of this.matches) {
      const name = logs.get(match.room ?? '')
      if (match.failed) {
        logs.delete(match.room ?? '')
        continue
      }
      if (!name) {
        this.failed('replay', match, `there is no log of room ${match.room}`)
        continue
      }
      logs.delete(match.room!)
      const { records, good } = readLines(readFileSync(join(dir, 'closed', name)))
      let games: ReturnType<typeof replay>
      try {
        games = replay(records)
      } catch (error) {
        this.failed('replay', match, `its log cannot be played: ${error instanceof Error ? error.message : String(error)}`)
        continue
      }
      this.done.games += games.length
      if (good === 0 || games.length !== match.finals.size) this.failed('replay', match, `the log has ${games.length} game(s) and ${match.finals.size} were played`)
      const lie = belies(match, records)
      if (lie) this.failed('wrong answer', match, lie)
      let same = games.length > 0
      for (const { match: opening, state } of games) {
        if (JSON.stringify(state) === match.finals.get(opening.game)) this.done.replayed += 1
        else {
          same = false
          this.failed('replay', match, `game ${opening.game} does not replay to the state the server ended it in`)
        }
      }
      if (!same) continue
      const last = JSON.parse(match.finals.get(games.length - 1)!) as GameState
      if (last.phase !== 'ended') {
        this.failed('no result', match, 'its last state is not of a game that has ended')
        continue
      }
      const result = String(winner(last))
      const seen = match.seenResult()
      if (seen !== null && seen !== result) this.failed('desync', match, `the players saw "${seen}" win and it was "${result}"`)
      this.done.finished += 1
      const final = records.filter(isPlay).pop()
      add(this.done.results, final?.t === 'forfeit' ? 'given up' : final?.t === 'timeout' && final.forfeited ? 'lost by being away' : 'played to the end')
    }
    for (const name of logs.values()) {
      // a room whose second line never got written is no one's
      if (readLines(readFileSync(join(dir, 'closed', name))).records.some((record) => record.t === 'seat')) {
        this.failed('wrong answer', null, `${name} is a room someone sat in that belongs to no match`)
      }
    }
  }

  private result(): BatchResult {
    try {
      if (!this.server.crash) this.readLogs()
    } catch (error) {
      this.failed('replay', null, `the logs cannot be read: ${error instanceof Error ? error.message : String(error)}`)
    }
    const levels: Count<Difficulty> = {}
    for (const match of this.matches) for (const player of match.players) add(levels, player.level)
    return {
      spec: this.spec,
      failures: this.failures,
      finished: this.done.finished,
      games: this.done.games,
      replayed: this.done.replayed,
      results: this.done.results,
      levels,
      faults: this.faults,
      cameBack: this.moments,
      killedIn: this.killedIn,
      messages: this.matches.reduce((sum, match) => sum + match.carried, 0),
      held: this.matches.reduce((sum, match) => sum + match.held, 0),
      agreed: this.matches.reduce((sum, match) => sum + match.agreed, 0),
      moves: this.matches.reduce((sum, match) => sum + (match.look?.rev ?? 0), 0),
      hours: (this.now - EPOCH) / 3_600_000,
      digest: this.hash.digest('hex'),
      trace: this.trace,
      serverLog: this.server.log,
    }
  }
}
