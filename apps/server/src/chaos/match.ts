import { winnerOfView } from '@dcv/engine'
import type { Difficulty } from '@dcv/ai'
import type { ClientMessage, ErrorCode, Sent, ServerMessage } from '@dcv/protocol'
import { FUSE_MS } from '@dcv/protocol'
import { LOOK_MS } from './batch.js'
import type { Batch, FailureKind } from './batch.js'
import type { Dice } from './dice.js'
import { weather } from './faults.js'
import type { Moment, Weather } from './faults.js'
import type { DeathAt } from './host.js'
import { digest } from './look.js'
import type { Look, Position } from './look.js'
import { CHAIN, PICKS, Player } from './player.js'
import type { Cut } from './player.js'
import { Wire } from './wire.js'

const seats = [0, 1] as const

/**
 * The refusals a player who does nothing wrong may still get: the table moved
 * on before their move reached it, or ended before they gave up.
 */
const FAIR: ReadonlySet<ErrorCode> = new Set(['stale', 'already-ended'])

/**
 * A room, its two players and the roads between, and what the harness knows to
 * be true of it: every position the server has had it in, against which
 * everything a player is shown is held.
 */
export class Match {
  readonly players: [Player, Player]
  readonly weather: Weather
  /** How many games it means to play: one, and now and then a rematch. */
  readonly games: number
  /** A player who asks for a rematch nobody will agree to. */
  readonly asksInVain: number | null
  /** Something a player does, or two do, once the table has moved so far. */
  readonly fate: { what: 'gone' | 'gives up'; seats: readonly number[]; rev: number; done: Set<number> }
  room: string | null = null
  look: Look | null = null
  /** Both players are done, or it failed. */
  over = false
  failed = false
  /** The state each of its games ended in, as the server had it. */
  readonly finals = new Map<number, string>()
  /** The server died dealing with this match: it may have moved on from where we last saw it, or not. */
  atRisk = false
  readonly wires: Wire[] = []
  /** Messages sent, either way; views held against the position they claim to be; and times a player with nothing on its way to them was found to know all there is. */
  carried = 0
  held = 0
  agreed = 0
  private readonly positions = new Map<number, Position>()
  /** What a player was shown before the server could be asked if it was so. */
  private claims: { rev: number; seat: 0 | 1; view: string }[] = []
  private told = false
  /**
   * What each seat asked for, by number, and how the server answered: what it
   * has once said yes to it does not say no to when it comes again. Of one it
   * did nothing about it may forget the number when it restarts, and the number
   * goes to the next.
   */
  private readonly asked = new Map<string, { message: ClientMessage; game: number }>()
  private readonly answers = new Map<string, 'ack' | 'error'>()
  /** What the server said it had done, and the moves it refused as made on another position than the table's. */
  readonly accepted: { seat: 0 | 1; message: ClientMessage }[] = []
  readonly refused: { seat: 0 | 1; message: ClientMessage }[] = []

  constructor(
    readonly batch: Batch,
    readonly index: number,
    readonly dice: Dice,
    levels: readonly [Difficulty, Difficulty],
  ) {
    this.weather = weather(dice.of('weather'))
    const plan = dice.of('plan')
    const first = plan.below(2)
    this.games = plan.chance(0.1) ? 2 : 1
    this.asksInVain = this.games === 1 && plan.chance(0.04) ? first : null
    const what = plan.below(1000)
    this.fate = {
      what: what < 25 ? 'gone' : 'gives up',
      seats: what < 5 ? [0, 1] : what < 45 ? [first] : [],
      rev: plan.between(1, 90),
      done: new Set(),
    }
    this.players = [new Player(this, 0, dice.of('player 0'), levels[0]), new Player(this, 1, dice.of('player 1'), levels[1])]
  }

  /** The first sits down, and once they have a PIN they tell the other. */
  begin(): void {
    this.players[0].begin(null)
  }

  note(what: string): void {
    this.batch.note(`match ${this.index}: ${what}`)
  }

  fail(kind: FailureKind, what: string): void {
    if (this.failed) return
    this.note(`FAILED, ${kind}: ${what}`)
    this.failed = true
    this.batch.failed(kind, this, what)
    for (const player of this.players) if (!player.finished) player.finish('both')
  }

  playerFinished(): void {
    if (this.over) return
    const [one, other] = this.players
    if (one.finished && other.finished) {
      // with nobody there the clock has still to finish the game
      if (this.failed || !this.look?.started || this.ended) this.over = true
    } else (one.finished ? other : one).otherFinished()
  }

  get ended(): boolean {
    const { look } = this
    return look !== null && this.positions.get(look.rev)!.ended
  }

  /** How long one message takes, with nothing wrong. */
  trip(): number {
    const { latency } = this.weather
    return 1 + this.dice.between(0, latency) + this.dice.wait(latency / 2)
  }

  // ——— the road

  /** A connection the server has taken, or null: there was no server to take it. */
  async connected(path: string, player: Player): Promise<Wire | null> {
    const wire = await this.batch.connect(path)
    if (wire) {
      wire.player = player
      this.wires.push(wire)
    }
    return wire
  }

  /** The server's process has gone, and every line with it. Some players find out later than others. */
  serverGone(): void {
    const { batch, dice } = this
    for (const wire of this.wires) {
      if (wire.cutAt !== null) continue
      wire.cutAt = batch.now
      const late = dice.chance(0.2) ? dice.between(500, 8000) : dice.wait(this.weather.latency)
      batch.at(batch.now + late, () => wire.player!.hungUp(wire))
    }
  }

  /**
   * A message sets out. It may take long, arrive twice, or fall behind those
   * sent after it; and if its connection goes before it gets there, so does it.
   */
  private carry(wire: Wire, way: 'up' | 'down', exactly: number | undefined, arrive: () => void | Promise<void>): void {
    const { batch, dice, weather } = this
    if (wire.cutAt !== null) return batch.fault('frame lost with its connection')
    let arrival = exactly ?? batch.now + this.trip()
    if (dice.chance(weather.spike)) {
      batch.fault('latency spike, 0.5 to 8 s')
      arrival += dice.between(500, 8000)
    }
    if (exactly === undefined) {
      // one that falls behind holds nobody up
      if (dice.chance(weather.overtaken)) arrival += dice.between(1, 200 + 4 * weather.latency)
      else {
        arrival = Math.max(arrival, wire.lastArrival[way])
        wire.lastArrival[way] = arrival
      }
    }
    const order = ++wire.sent[way]
    this.carried += 1
    const set = (at: number, again: boolean) => {
      wire.flying[way] += 1
      batch.at(at, async () => {
        wire.flying[way] -= 1
        if (!(way === 'up' ? wire.serverEnd : wire.playerEnd)) return batch.fault('frame lost with its connection')
        if (again) batch.fault(way === 'up' ? 'duplicated on the way to the server' : 'duplicated on the way to a player')
        else if (order < wire.arrived[way]) batch.fault(way === 'up' ? 'reordered on the way to the server' : 'reordered on the way to a player')
        wire.arrived[way] = Math.max(wire.arrived[way], order)
        await arrive()
        if (way === 'down') this.compare()
      })
    }
    set(arrival, false)
    if (dice.chance(weather.duplicate)) set(arrival + dice.wait(500), true)
  }

  carryUp(player: Player, wire: Wire, message: ClientMessage, exactly?: number): void {
    const text = JSON.stringify(message)
    const { game } = player.table.state
    this.carry(wire, 'up', exactly, async () => {
      this.note(`${player.seat} on ${wire.client} -> ${text}`)
      if (message.type === 'join' && message.token !== undefined) wire.comingBack = true
      if (message.type !== 'create' && message.type !== 'join') {
        if (message.id === undefined) return this.fail('wrong answer', `seat ${player.seat} sent "${message.type}" with no number, and would have it done as often as it arrives`)
        this.asked.set(`${player.seat} ${message.id}`, { message, game })
      }
      await this.armed(this.dice, PICKS.has(this.deciding) || CHAIN.has(this.deciding) ? this.weather.killOnPick : this.weather.kill)
      await this.batch.tell(this, wire, () => wire.send(text))
    })
  }

  /** Now and then, the server is to die at the next line it writes. */
  async armed(dice: Dice, share: number): Promise<void> {
    if (dice.chance(share)) await this.batch.arm(dice.pick<DeathAt>(['before', 'torn', 'after']))
  }

  /** What the server has said to either of them sets out. */
  sendDown(): void {
    for (const wire of this.wires) {
      const player = wire.player!
      for (const text of wire.fromServer.splice(0)) {
        if (typeof text !== 'string') {
          this.note(`${player.seat} on ${wire.client} <- ping`)
          this.carry(wire, 'down', undefined, () =>
            this.carry(wire, 'up', undefined, () => {
              this.note(`${player.seat} on ${wire.client} -> pong`)
              return this.batch.tell(this, wire, () => wire.answerPing(text.ping))
            }),
          )
          continue
        }
        const message = JSON.parse(text) as Sent
        if (message.type === 'seated') {
          this.room ??= message.room
          if (wire.comingBack) this.batch.cameBack(this.moment(player))
          wire.comingBack = false
        }
        this.note(`${player.seat} on ${wire.client} <- ${brief(message)}`)
        if (message.type === 'ack' || message.type === 'error') this.answered(player.seat, message)
        this.carry(wire, 'down', undefined, () => {
          this.note(`${player.seat} on ${wire.client} hears ${message.type} ${message.seq}`)
          player.receive(wire, text)
        })
      }
      if (wire.serverEnd && wire.hungUp) {
        wire.serverEnd = false
        if (wire.cutAt === null) this.batch.at(Math.max(this.batch.now + this.trip(), wire.lastArrival.down), () => wire.player!.hungUp(wire))
      }
    }
    const dead = (wire: Wire) => !wire.serverEnd && !wire.playerEnd && wire.flying.up === 0 && wire.flying.down === 0
    for (let i = this.wires.length - 1; i >= 0; i--) if (dead(this.wires[i])) this.wires.splice(i, 1)
  }

  private answered(seat: 0 | 1, answer: Extract<ServerMessage, { type: 'ack' | 'error' }>): void {
    const key = `${seat} ${answer.id}`
    if (answer.id === undefined) return
    const before = this.answers.get(key)
    // one that was refused is not done either when it comes again: it has been dealt with, which is all an ack says
    if (before === 'ack' && answer.type === 'error') this.fail('wrong answer', `message ${answer.id} of seat ${seat} was answered with "${before}" and then with "${answer.type}"`)
    this.answers.set(key, answer.type)
    const message = this.asked.get(key)?.message
    if (before || !message) return
    if (answer.type === 'ack') this.accepted.push({ seat, message })
    else if (answer.code === 'stale') this.refused.push({ seat, message })
  }

  /** A connection is cut, and whoever knows, knows; the other finds out in time. */
  cut(wire: Wire, player: Player, who: Cut, offset?: number): void {
    if (wire.cutAt !== null) return
    const { batch, dice } = this
    wire.cutAt = batch.now
    this.note(`${player.seat} on ${wire.client} cut, ${who} knows`)
    batch.fault(
      who === 'both' ? 'connection cut, both ends know' : who === 'player' ? 'connection cut, the server does not know' : 'connection cut, the player does not know',
    )
    const soon = () => batch.now + dice.wait(this.weather.latency)
    batch.at(who === 'player' ? batch.now + dice.between(1000, 60_000) : soon(), async () => {
      if (!wire.serverEnd) return
      this.note(`${wire.client} is dropped by the server`)
      await batch.drop(this, wire)
    })
    batch.at(who === 'server' ? batch.now + dice.between(500, 8000) : offset === undefined ? soon() : batch.now, () => player.hungUp(wire, offset))
  }

  // ——— the truth

  private get deciding(): string {
    return (this.look && this.positions.get(this.look.rev)?.deciding) ?? ''
  }

  /** What is going on at the table: for `player`, or for either of them. */
  moment(player?: Player): Moment {
    const { clock } = this.look ?? {}
    const theirs = clock !== undefined && clock !== null && (!player || clock.seat === player.seat)
    if (theirs && PICKS.has(this.deciding)) return 'between drawing and picking one (Crystal, Taylor, Precious)'
    if (theirs && CHAIN.has(this.deciding)) return 'mid-chain'
    if (clock && Math.abs(clock.deadline - this.batch.now) <= 501) return 'within half a second of the clock running out'
    if ((player ? [player] : this.players).some(({ table }) => table.waiting > 0)) return 'with a move of theirs unanswered'
    return this.ended ? 'after the end' : 'any other time'
  }

  /** What to ask the server about: whatever is new, and where it stands once more, which must not have changed. */
  get since(): number {
    return (this.look?.rev ?? 0) - 1
  }

  /** The server has been asked what is so. `restarted`: by a server that had it from disk. */
  async learn(look: Look | null, restarted = false): Promise<void> {
    const before = this.look
    if (!look) {
      // a seat whose line was never written was never taken
      if (before && !this.over) this.fail('desync', 'the server no longer has the room')
      return
    }
    for (const position of look.positions) {
      const known = this.positions.get(position.rev)
      if (!known) this.positions.set(position.rev, position)
      else if (JSON.stringify(known) !== JSON.stringify(position)) {
        return this.fail('desync', `revision ${position.rev} was one position and is now another${restarted ? ', read back from disk' : ''}`)
      }
    }
    this.look = look
    if (before && look.rev < before.rev) return this.fail('desync', `the table went from revision ${before.rev} back to ${look.rev}${restarted ? ' when the server restarted' : ''}`)
    for (const claim of this.claims.splice(0)) this.hold(claim.rev, claim.seat, claim.view)
    if (restarted) {
      this.answers.clear()
      this.compareRestart(before, look)
    }
    this.atRisk = false
    if (this.failed) return
    if (look.clock) this.batch.clockDue(look.clock.deadline)
    const position = this.positions.get(look.rev)!
    if (!this.finals.has(position.game) && position.ended) {
      this.finals.set(position.game, (await this.batch.stateOf(this.room!)) ?? '')
      this.note(`game ${position.game} ended at revision ${look.rev}`)
      if (this.players.every((player) => player.finished)) this.over = true
    }
  }

  /** A room read back from disk is the room there was, with nobody in it yet. */
  private compareRestart(before: Look | null, look: Look): void {
    if (look.connected[0] || look.connected[1]) return this.fail('desync', 'the server started with somebody already connected')
    if (!before || this.atRisk) return
    if (look.rev !== before.rev) return this.fail('desync', `the server went down at revision ${before.rev} and came back at ${look.rev}`)
    for (const what of ['started', 'wants', 'left'] as const) {
      if (JSON.stringify(look[what]) !== JSON.stringify(before[what])) return this.fail('desync', `the server came back with "${what}" changed`)
    }
    if (before.clock?.seat !== look.clock?.seat) return this.fail('desync', 'the server came back with the clock running for someone else')
    if (!look.clock || !before.clock) return
    const [had, has] = [before.clock.deadline - this.batch.downSince, look.clock.deadline - this.batch.now]
    // what there was when it went, give or take how often it says it is up, and never less than a fuse
    if (has < Math.max(FUSE_MS, had) || has > Math.max(FUSE_MS, had + 2 * LOOK_MS)) {
      return this.fail('desync', `the clock had ${had} ms left when the server went and has ${has} now that it is back`)
    }
  }

  /** What a player is shown as a revision is what their seat sees of that revision, and nothing else. */
  private hold(rev: number, seat: 0 | 1, view: string): void {
    const position = this.positions.get(rev)
    this.held += 1
    if (!position) this.fail('desync', `seat ${seat} was shown revision ${rev}, which the table never was at`)
    else if (position.views[seat] !== view) this.fail('desync', `seat ${seat} is shown something else than revision ${rev} is`)
  }

  /** A player has been handed a message: nothing in it may be news to the server. */
  heard(player: Player, message: Sent): void {
    const { state } = player.table
    const { seat } = player
    if (state.seat !== null && state.seat !== seat) return this.fail('desync', `seat ${seat} was told it is seat ${state.seat}`)
    // asked for twice, before and after a reload, and begun by the first
    const begun = message.type === 'error' && message.code === 'not-ended' && (this.asked.get(`${seat} ${message.id}`)?.game ?? Infinity) < (this.positions.get(this.look?.rev ?? 0)?.game ?? 0)
    if (message.type === 'error' && !FAIR.has(message.code) && !(message.code === 'left' && player.leaving) && !begun) {
      return this.fail('wrong answer', `seat ${seat}, who did nothing wrong, was told "${message.code}"`)
    }
    if (seat === 0 && message.type === 'seated' && !this.told) {
      this.told = true
      this.batch.at(this.batch.now + this.dice.wait(3000), () => this.players[1].begin(state.room))
    }
    if (state.view && message.type === 'view') {
      if (state.rev < player.shown) return this.fail('desync', `seat ${seat} was shown revision ${player.shown} and then ${state.rev}`)
      player.shown = state.rev
      if ((state.view.mode ?? 'standard') !== this.batch.mode) return this.fail('desync', `seat ${seat} is playing ${state.view.mode ?? 'standard'}`)
      const view = digest(state.view)
      // the server may have gone before it could be asked about this one
      if (this.positions.has(state.rev) || this.batch.serverUp) this.hold(state.rev, seat, view)
      else this.claims.push({ rev: state.rev, seat, view })
    }
    const position = this.positions.get(state.rev)
    if (position && state.actions.length > 0 && digest(state.actions) !== position.offers[seat]) {
      this.fail('desync', `seat ${seat} is offered moves that are not those of revision ${state.rev}`)
    }
  }

  /**
   * Whoever has had everything that was sent to them knows everything there
   * is: not only a true position but the present one, with all that goes with it.
   */
  compare(): void {
    const { look } = this
    if (!look || this.failed || !this.batch.serverUp) return
    for (const seat of seats) {
      const player = this.players[seat]
      const { wire, table } = player
      if (player.finished || !wire || wire.cutAt !== null || !wire.serverEnd || !wire.playerEnd) continue
      if (wire.flying.up > 0 || wire.flying.down > 0 || !look.connected[seat]) continue
      const { state } = table
      const wrong = (what: string, theirs: unknown, real: unknown) =>
        this.fail('desync', `seat ${seat} has had every message and its ${what} is ${JSON.stringify(theirs)}, and the server's ${JSON.stringify(real)}`)
      if (table.waiting > 0) return this.fail('wrong answer', `seat ${seat} sent a message that was never answered`)
      if (!look.started) {
        if (state.status !== 'waiting') return wrong('status', state.status, 'waiting')
        continue
      }
      const position = this.positions.get(look.rev)!
      const other = (1 - seat) as 0 | 1
      const pairs: [string, unknown, unknown][] = [
        ['status', state.status, 'playing'],
        ['revision', state.rev, look.rev],
        ['game', state.game, position.game],
        ['offer', digest(state.actions), position.offers[seat]],
        ['undo', state.canUndo, position.canUndo[seat]],
        // of one who left for good that is all there is to say
        ['opponent connected', state.opponentConnected || look.left[other], look.connected[other] || look.left[other]],
        ['opponent left', state.opponentLeft, look.left[other]],
        ['asking for a rematch', state.youWant, look.wants[seat]],
        ['opponent asking for a rematch', state.opponentWants, look.wants[other]],
        ['clock', state.clock && { seat: state.clock.clock.seat, total: state.clock.clock.totalMs }, look.clock && { seat: look.clock.seat, total: look.clock.deadline - look.clock.startedAt }],
      ]
      for (const [what, theirs, real] of pairs) if (JSON.stringify(theirs) !== JSON.stringify(real)) return wrong(what, theirs, real)
      this.agreed += 1
    }
  }

  // ——— the door

  /** Someone with no seat here tries it. They are told so, and the table never knows. */
  strangerComes(): void {
    const { batch, dice } = this
    batch.at(batch.now + dice.between(1, 2000), async () => {
      if (!this.look?.started || !batch.serverUp || this.over) return
      const room = this.room!
      const [says, told] = dice.pick<readonly [string, ErrorCode]>([
        [JSON.stringify({ type: 'join', room }), 'room-full'],
        [JSON.stringify({ type: 'join', room, token: 'not a token' }), 'bad-token'],
        [JSON.stringify({ type: 'join', room: 'nowhere' }), 'room-not-found'],
        [JSON.stringify({ type: 'action', id: 1, on: this.look.rev, action: { type: 'pass' } }), 'not-seated'],
        [JSON.stringify({ type: 'undo', id: -1 }), 'bad-message'],
        ['{"type":"action",', 'bad-message'],
      ])
      batch.fault('stranger at the door')
      this.note(`a stranger says ${says}`)
      const answers = await batch.stranger(this, `/?session=stranger-${dice.below(1_000_000)}`, says)
      const codes = answers.map((answer) => (answer.type === 'error' ? answer.code : answer.type)).join()
      if (codes !== told) this.fail('wrong answer', `a stranger who said ${says} was told "${codes}" and not "${told}"`)
    })
  }

  /** How the game came out, as the players' own screens have it. */
  seenResult(): string | null {
    for (const { table } of this.players) if (table.state.view?.phase === 'ended') return String(winnerOfView(table.state.view))
    return null
  }
}

/** A message from the server in a line of the trace. */
function brief(message: ServerMessage & { seq?: number }): string {
  if (message.type !== 'view') return JSON.stringify(message)
  const { view, actions, rev, game, seq, opponentConnected, canUndo, clock } = message
  const open = view.pending[view.pending.length - 1]?.kind ?? view.phase
  return `view ${JSON.stringify({ seq, rev, game, turn: view.current, open, actions: actions.length, canUndo, opponentConnected, clock, digest: digest(view) })}`
}
