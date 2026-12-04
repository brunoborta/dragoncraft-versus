import { createStrategy } from '@dcv/ai'
import type { Difficulty, Strategy } from '@dcv/ai'
import { seedFrom } from '@dcv/engine'
import type { RngState } from '@dcv/engine'
import { RemoteTable, TURN_MS, retryDelay } from '@dcv/protocol'
import type { ClientMessage, Intent, Sent } from '@dcv/protocol'
import type { Dice } from './dice.js'
import type { Match } from './match.js'
import type { Wire } from './wire.js'

/** Where around the end of the turn's clock things are made to arrive: the server looks at it every 500 ms. */
const AROUND_THE_END = [-501, -499, -2, -1, 0, 1, 2, 250, 498, 499, 500, 501]

export const PICKS: ReadonlySet<string> = new Set(['crystalPick', 'taylorPick', 'preciousPick'])
export const CHAIN: ReadonlySet<string> = new Set(['mayFireUp', 'meat', 'iron', 'potion', 'plant', 'moveFountain', 'fountainKeep'])

/** Who knows that a connection is gone, at first. */
export type Cut = 'both' | 'player' | 'server'

/**
 * One of the two at the table: the client the browser uses (`RemoteTable`),
 * with one of the machine's levels where the person would be and a road to the
 * server that things happen on.
 */
export class Player {
  table: RemoteTable
  wire: Wire | null = null
  /** Nothing more will be done at this seat. */
  finished = false
  /** They asked to leave: being told they have is no surprise. */
  leaving = false
  readonly level: Difficulty
  /** The latest revision this page has shown. */
  shown = 0
  private readonly strategy: Strategy
  private rng: RngState
  /** Tries at connecting since the last that worked. */
  private attempt = 0
  /** Which page this is: what an earlier one had begun is no business of a later one. */
  private page = 0
  private deciding = false
  /** How they mean to play the turn they are on, and which that is. */
  private turn = { key: '', plan: 'play' as 'play' | 'last moment' | 'asleep' }
  /** The last game they did what they do after the end of one. */
  private saidAfter = -1

  constructor(
    private readonly match: Match,
    readonly seat: 0 | 1,
    private readonly dice: Dice,
    level: Difficulty,
  ) {
    this.level = level
    this.strategy = createStrategy(level)
    this.rng = seedFrom(`${dice.below(1_000_000_000)}`)
    this.table = this.open(null, null)
  }

  private open(room: string | null, token: string | null): RemoteTable {
    const session = `s${this.match.index}-${this.seat}-${this.page}-${this.dice.below(1_000_000_000)}`
    return new RemoteTable({ room, token, session, mode: this.match.batch.mode, now: () => this.match.batch.now })
  }

  /** Sits down: opens a room, or goes to the one whose PIN they were told. */
  begin(room: string | null): void {
    if (room !== null) this.table = this.open(room, null)
    this.connect()
  }

  /** `arriving`: when their first message is to get there, to the millisecond. */
  private connect(arriving?: number): void {
    const { batch, weather } = this.match
    const { page, dice } = this
    const trip = arriving === undefined ? this.match.trip() : 1
    batch.at(arriving === undefined ? batch.now + trip : arriving - 1, async () => {
      if (this.finished || page !== this.page) return
      const wire = await this.match.connected(this.table.address('/'), this)
      batch.at(batch.now + trip, () => {
        if (page !== this.page || this.finished) {
          if (wire) this.match.cut(wire, this, 'both')
          return
        }
        // no server, or it went as they came
        if (!wire?.playerEnd) return this.again()
        this.wire = wire
        this.attempt = 0
        const greeting = this.table.opened()
        if (arriving !== undefined || !dice.chance(weather.cutOnGreeting)) return this.send(greeting, arriving)
        // it is held up, they give up on it and come back another way, and then it gets there
        batch.fault('old connection heard after the new one')
        this.send(greeting, batch.now + dice.between(500, 6000))
        this.cut('player')
      })
    })
  }

  /** Back so that they are heard `offset` from when the turn's clock runs out, whenever that comes to be. */
  private backAsItRunsOut(offset: number): void {
    const { batch } = this.match
    const { page } = this
    const wait = () => {
      if (this.finished || page !== this.page) return
      const clock = this.match.look?.clock
      // it has run out already, and the turn is the other's
      if (clock?.seat !== this.seat) return this.connect()
      const arriving = clock.deadline + offset
      // a server that was down meanwhile has given the time back
      if (arriving > batch.now + 2 || !batch.serverUp) batch.at(Math.max(arriving - 2, batch.now + 50), wait)
      else this.connect(Math.max(arriving, batch.now + 1))
    }
    wait()
  }

  private again(offset?: number): void {
    if (offset !== undefined) return this.backAsItRunsOut(offset)
    const page = this.page
    const { batch } = this.match
    batch.at(batch.now + retryDelay(this.attempt), () => {
      if (!this.finished && page === this.page) this.connect()
    })
    this.attempt += 1
  }

  private send(message: ClientMessage, arriving?: number): void {
    if (this.wire) this.match.carryUp(this, this.wire, message, arriving)
  }

  /** Their end of the line has closed, as a browser says it. */
  hungUp(wire: Wire, offset?: number): void {
    if (!wire.playerEnd) return
    wire.playerEnd = false
    if (this.wire !== wire) return
    this.wire = null
    this.table.closed()
    if (!this.finished && this.table.state.status !== 'closed') this.again(offset)
  }

  /** The page is loaded again: all that is left of the last one is what it had stored. */
  reload(): void {
    const { room, token } = this.table.state
    // with nothing stored there would be no way back, and no fault to find in that
    if (room === null || token === null) return
    const { wire, match } = this
    this.page += 1
    this.wire = null
    this.deciding = false
    this.attempt = 0
    this.shown = 0
    this.saidAfter = -1
    this.table = this.open(room, token)
    match.batch.fault('page reloaded, nothing kept but PIN and token')
    if (wire) match.cut(wire, this, this.dice.chance(0.5) ? 'both' : 'player')
    const page = this.page
    match.batch.at(match.batch.now + this.dice.between(50, 2500), () => {
      if (!this.finished && page === this.page) this.connect()
    })
  }

  private ask(intent: Intent, arriving?: number): void {
    const message = this.table.ask(intent)
    this.match.note(`${this.seat} asks ${JSON.stringify(intent)}${message ? '' : ' (kept)'}`)
    if (message) this.send(message, arriving)
  }

  /** A message has got all the way here. */
  receive(wire: Wire, text: string): void {
    if (this.wire !== wire || this.finished) return
    const message = JSON.parse(text) as Sent
    const before = this.table.state.view
    for (const again of this.table.receive(message)) this.send(again)
    this.match.heard(this, message)
    if (this.match.over || this.finished) return
    if (this.table.state.status === 'closed') return this.finish('both')
    const { view } = this.table.state
    if (view && view !== before) this.misfortune()
    if (this.wire) this.think()
  }

  /** What may happen to them on being shown something new. */
  private misfortune(): void {
    const { match, dice } = this
    const { weather } = match
    const view = this.table.state.view!
    const mine = view.current === this.seat && view.phase !== 'ended'
    const open = mine ? (view.pending[view.pending.length - 1]?.kind ?? '') : ''
    if (dice.chance(weather.stranger)) match.strangerComes()
    const share = weather.cut + (view.phase === 'ended' ? weather.cutAfter : 0) + (PICKS.has(open) ? weather.cutOnPick : CHAIN.has(open) ? weather.cutInChain : 0)
    if (!dice.chance(share) || !this.wire) return
    if (dice.chance(0.25)) this.reload()
    else this.cut()
  }

  private cut(who: Cut = this.dice.pick(['both', 'server', 'player'] as const), offset?: number): void {
    if (this.wire) this.match.cut(this.wire, this, who, offset)
  }

  /** Gone, or done: nobody is here any more. */
  finish(who: Cut): void {
    this.finished = true
    if (this.wire) this.match.cut(this.wire, this, who)
    this.wire = null
    this.match.playerFinished()
  }

  /** What to do about what is on the screen, if anything. */
  private think(): void {
    const { match, dice } = this
    const { batch, weather, fate } = match
    const { view, actions, clock, rev, game } = this.table.state
    if (!view) return
    if (view.phase === 'ended') return this.afterTheEnd(game)

    if (game === 0 && rev >= fate.rev && !fate.done.has(this.seat) && fate.seats.includes(this.seat)) {
      fate.done.add(this.seat)
      if (fate.what === 'gone') {
        batch.fault('player gone for good')
        return this.finish(dice.pick(['both', 'player'] as const))
      }
      batch.fault('player gave up')
      return this.ask({ type: 'forfeit' })
    }

    const now = match.look?.clock
    if (view.current !== this.seat || !now || now.seat !== this.seat) return
    const key = `${game} ${now.startedAt}`
    if (this.turn.key !== key) {
      const slept = this.turn.plan === 'asleep'
      this.turn = { key, plan: 'play' }
      if (dice.chance(slept ? 0.5 : weather.asleep)) {
        batch.fault('turn left to run out')
        this.turn.plan = 'asleep'
      } else if (dice.chance(weather.lastMoment)) this.turn.plan = 'last moment'
      else if (dice.chance(weather.backAtLastMoment)) {
        return this.cut('both', dice.pick(AROUND_THE_END))
      }
    }
    if (this.turn.plan === 'asleep') return
    // a turn that began as a fuse: a touch of the screen is what a person does first
    const fuse = clock !== null && clock.clock.seat === this.seat && clock.clock.totalMs < TURN_MS
    if (dice.chance(fuse ? 0.5 : 0.02)) this.ask({ type: 'awake' })

    if (actions.length === 0 || this.deciding) return
    this.deciding = true
    const page = this.page
    if (this.turn.plan === 'last moment') this.decideAsItRunsOut(page, dice.pick(AROUND_THE_END))
    else {
      batch.at(batch.now + 100 + dice.wait(900), () => {
        if (page !== this.page || this.finished) return
        this.deciding = false
        this.move()
      })
    }
  }

  /** Sits on it, and plays so that the move is there `offset` from when the clock runs out. */
  private decideAsItRunsOut(page: number, offset: number): void {
    const { batch, look } = this.match
    const clock = look?.clock
    const arriving = clock?.seat === this.seat ? clock.deadline + offset : 0
    // the time a restart gives back is waited for too
    if (arriving > batch.now + 50) return batch.at(arriving - this.dice.between(1, 50), () => this.waited(page, offset))
    this.deciding = false
    this.turn.plan = 'play'
    if (arriving > 0 && this.table.state.actions.length > 0) batch.fault('move sent to arrive as the clock runs out')
    this.move(Math.max(arriving, batch.now))
  }

  private waited(page: number, offset: number): void {
    if (page === this.page && !this.finished) this.decideAsItRunsOut(page, offset)
  }

  private move(arriving?: number): void {
    const { dice, match } = this
    const { view, actions, canUndo } = this.table.state
    // the board moved on meanwhile, or the line went: what comes next starts it again
    if (!view || actions.length === 0 || !this.wire || match.over) return
    // the touch that makes the move is told on its own, a moment before it
    if (dice.chance(0.25)) this.ask({ type: 'awake' })
    if (canUndo && dice.chance(0.06)) this.ask({ type: 'undo' }, arriving)
    else {
      const chosen = this.strategy.chooseAction(view, actions, this.rng)
      this.rng = chosen.rng
      this.ask({ type: 'action', action: chosen.action }, arriving)
    }
    if (dice.chance(match.weather.cutOnMove)) {
      // anywhere from before it gets there to after the answer is back
      const page = this.page
      match.batch.at(match.batch.now + dice.between(0, 3 * match.weather.latency), () => {
        if (page === this.page && !this.finished) this.cut()
      })
    }
  }

  /** Another game, or home. */
  private afterTheEnd(game: number): void {
    const { dice, match } = this
    if (this.leaving) {
      // its answer is the last thing they are here for
      if (this.table.waiting === 0) this.finish('both')
      return
    }
    const other = match.players[1 - this.seat]
    const waitingForThem = this.saidAfter === game
    const nobodyThere = other.finished || this.table.state.opponentLeft
    if (waitingForThem && !nobodyThere) return
    const first = !waitingForThem
    this.saidAfter = game
    const page = this.page
    match.batch.at(match.batch.now + 200 + dice.wait(1500), () => {
      if (page !== this.page || this.finished || match.over || this.leaving) return
      if (this.table.state.game !== game) return
      const again = game + 1 < match.games || match.asksInVain === this.seat
      if (first && again) {
        if (!this.table.state.youWant) this.ask({ type: 'rematch' })
        return
      }
      if (match.asksInVain === 1 - this.seat || dice.chance(0.6)) {
        this.leaving = true
        this.ask({ type: 'leave' })
      } else this.finish(dice.pick(['both', 'player'] as const))
    })
  }

  /** The other one has gone without a word: after the end, nothing else will tell them. */
  otherFinished(): void {
    if (!this.finished && this.table.state.view?.phase === 'ended' && this.wire) this.think()
  }
}
