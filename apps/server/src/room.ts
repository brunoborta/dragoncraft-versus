import { actionKey, legalActions, undoTarget } from '@dcv/engine'
import { toPlayerView } from '@dcv/engine'
import type { Action, GameConfig, GameState, Seat } from '@dcv/engine'
import { AWAY_TURNS, DEFAULT_TABLE_OPTIONS, FUSE_MS, TURN_MS, turnMs } from '@dcv/protocol'
import type { ErrorCode, Numbered, Placed, ServerMessage, TableOptions, TurnClock } from '@dcv/protocol'
import { LOG_VERSION, isPlay, openMatch, play } from './matchLog.js'
import type { LogRecord, MatchRecord, Play } from './matchLog.js'
import type { Journal } from './store.js'

export type ClientId = string

/** A message and who it is for. The room never touches a socket. */
export type Outbound = { to: ClientId; message: ServerMessage }

/**
 * `session`: the name the client gave when it took the seat. Asking again
 * under that name finds the seat again, until it is `known` to have its token:
 * from then on whoever asks is a connection it has given up on.
 */
type SeatRecord = { token: string; session: string | null; known: boolean; client: ClientId | null }

/**
 * The turn being played, against the clock. `touched`: whether its player
 * has touched the screen or moved since it began. A turn run out without
 * either is a turn they were away from the table.
 */
type Clock = { seat: Seat; startedAt: number; deadline: number; touched: boolean }

/** What running out the clock came to, for the transport's log. */
export type TimeOut = { room: string; seat: Seat; away: boolean; forfeited: boolean }

const MESSAGES: Record<ErrorCode, string> = {
  'bad-message': 'That is not a message this server understands',
  'room-not-found': 'No game is open with this PIN',
  'room-full': 'This game already has two players',
  'bad-token': 'This token does not belong to a seat in this room',
  'not-seated': 'Take a seat before playing',
  'not-started': 'The game has not started yet',
  'not-your-turn': 'It is not your turn',
  'illegal-action': 'That move is not legal right now',
  'cannot-undo': 'There is nothing to take back right now',
  'not-ended': 'The game is not over yet',
  'already-ended': 'The game is already over',
  left: 'You left this game',
  replaced: 'You reconnected from somewhere else',
  busy: 'The server has no room for another game right now',
  stale: 'The table had moved on before that arrived',
  'not-saved': 'The server could not save that, so it did not happen. Try again',
}

export function errorMessage(code: ErrorCode, id?: number): ServerMessage {
  return { type: 'error', code, message: MESSAGES[code], ...(id === undefined ? {} : { id }) }
}

/** The log could not be written, so what was to be in it did not happen. */
export class NotSaved extends Error {
  constructor(cause: unknown) {
    super(`the log could not be written: ${cause instanceof Error ? cause.message : String(cause)}`)
    this.name = 'NotSaved'
  }
}

/** Where a numbered message stands: the one expected, one already had, or one that overtook another. */
export type Turnstile = 'next' | 'had' | 'early'

/**
 * One game and the two people playing it. The room holds the real
 * `GameState`; everything that leaves goes through `toPlayerView`, so no
 * client ever sees the seed, the deck or the other hand.
 *
 * The state exists from the start, but no view goes out until both seats
 * are taken — the first player waits, and sees nothing they could plan on.
 *
 * Whatever happens here is a line in the room's log before it happens:
 * `commit` writes it down, and only then does it `take` effect, and only after
 * that is anyone told. So the log is never behind what a player has seen, and
 * a room rebuilt from it (`Room.rebuild`) takes the same lines the same way.
 * Who is connected is not in it. After a restart nobody is.
 */
export class Room {
  private readonly seats: [SeatRecord | null, SeatRecord | null] = [null, null]
  /** Every state the game has been in; the last is current. Undo pops one play. */
  private history: GameState[]
  /** Who is asking to play again; both at once starts the next game. */
  private wantsRematch: [boolean, boolean] = [false, false]
  /** Seats that left the table for good; one gone means no rematch here. */
  private left: [boolean, boolean] = [false, false]
  /** How many games this table has seen before the current one. */
  private gameNumber = 0
  /** When the room last had nobody connected; sweeping reads it. */
  idleSince: number
  /** The turn's clock, once the game is on and until it ends. */
  private clock: Clock | null = null
  /** Turns in a row each seat let run out while away from the table. */
  private away: [number, number] = [0, 0]
  /** How many times the table has moved, in all its games. Only ever grows. */
  private rev = 0
  /** The last numbered message taken from each seat, done or refused. */
  private acked: [number, number] = [0, 0]
  /** The play being committed, worked out. */
  private foreseen: { record: Play; history: GameState[] } | null = null
  private config: GameConfig
  private readonly journal: Journal

  constructor(
    readonly id: string,
    seed: number,
    private readonly newToken: () => string,
    readonly createdAt: number,
    /** How the table is shown, as the creator chose; relayed to every seat as it sits. */
    readonly options: TableOptions = DEFAULT_TABLE_OPTIONS,
    /** Where a rematch's seed comes from; the first game got its own in `seed`. */
    private readonly newSeed: () => number = () => Math.floor(Math.random() * 0x7fffffff),
    /** The time, for the turn's clock. */
    private readonly now: () => number = Date.now,
    /**
     * `config`: the game this table plays. `journal`: where its log is kept.
     * `records`: the log, when it already has one, and `lastUp`: when the server
     * that wrote it was last known to be up.
     */
    kept: { config?: GameConfig; journal?: Journal; records?: readonly LogRecord[]; lastUp?: number } = {},
  ) {
    this.config = kept.config ?? { mode: 'standard' }
    this.journal = kept.journal ?? (() => {})
    this.idleSince = createdAt
    this.history = []
    if (kept.records) {
      this.takeAll(kept.records, kept.lastUp ?? 0)
      return
    }
    const opening: MatchRecord = { t: 'match', game: 0, seed, config: this.config, at: createdAt }
    this.commit({ t: 'room', v: LOG_VERSION, room: id, createdAt, options }, opening)
  }

  /** The room a log is of, as it was at the end of it. Throws when the log makes no sense. */
  static rebuild(
    records: readonly LogRecord[],
    given: { newToken: () => string; newSeed: () => number; now: () => number; journal: Journal; lastUp?: number },
  ): Room {
    const [room] = records
    const match = records.find((record): record is MatchRecord => record.t === 'match')
    if (room?.t !== 'room' || !match) throw new Error('there is no game in it')
    return new Room(room.room, match.seed, given.newToken, room.createdAt, room.options, given.newSeed, given.now, {
      journal: given.journal,
      records,
      lastUp: given.lastUp,
    })
  }

  /**
   * Writes lines down, and then lets them happen. Throws `NotSaved` when they
   * could not be written, and then nothing has. A play is worked out before it
   * is written: a line that could not be played again must not be in the log.
   */
  private commit(...records: LogRecord[]): void {
    for (const record of records) if (isPlay(record)) this.foreseen = { record, history: play(this.history, record) }
    try {
      this.journal(records)
    } catch (error) {
      throw new NotSaved(error)
    }
    for (const record of records) this.take(record)
  }

  /** The same, for what a player asked for: false when it could not be written. */
  private committed(...records: LogRecord[]): boolean {
    try {
      this.commit(...records)
      return true
    } catch (error) {
      if (error instanceof NotSaved) return false
      throw error
    }
  }

  /** One line of the log, happening: now, or again. */
  private take(record: LogRecord): void {
    if ('id' in record && record.id !== undefined) this.heard(record.seat, record.id)
    switch (record.t) {
      case 'room':
        return
      case 'match':
        if (record.game > 0) this.rev += 1
        this.config = record.config
        this.gameNumber = record.game
        this.history = openMatch(record)
        this.wantsRematch = [false, false]
        this.away = [0, 0]
        this.clock = null
        break
      case 'seat':
        this.seats[record.seat] = { token: record.token, session: record.session ?? null, known: false, client: null }
        break
      case 'rematch':
        this.wantsRematch[record.seat] = true
        return
      case 'leave':
        this.left[record.seat] = true
        this.wantsRematch = [false, false]
        return
      case 'awake':
        this.touch(record.seat)
        return
      case 'restart':
        // at least a fuse: the player has a connection to get back first
        if (!this.clock) return
        this.clock.startedAt += record.at - record.since
        this.clock.deadline = Math.max(this.clock.deadline + record.at - record.since, record.at + FUSE_MS)
        return
      default:
        this.history = this.foreseen?.record === record ? this.foreseen.history : play(this.history, record)
        this.foreseen = null
        this.rev += 1
        // a move is the surest sign someone is there
        if (record.t === 'action') this.touch(record.seat)
        if (record.t === 'timeout') {
          this.away[record.seat] = record.away ? this.away[record.seat] + 1 : 0
          this.clock = null
        }
    }
    this.keepTime(record.at)
  }

  /**
   * A whole log, taken at once. Only the game going on is played again: of the
   * ones before it nothing is left but how far they moved the table and what
   * was heard from whom.
   *
   * The time the server was down is nobody's turn. That it was is a line of
   * the log too, or the next restart would not know to leave it out.
   */
  private takeAll(records: readonly LogRecord[], lastUp: number): void {
    const current = records.reduce((last, record, index) => (record.t === 'match' ? index : last), 0)
    let last = this.createdAt
    records.forEach((record, index) => {
      if (record.t !== 'room') last = record.at
      // the first game is opened even so: a seat is taken at a table with a game on it
      const gone = isPlay(record) || (record.t === 'match' && record.game > 0)
      if (index >= current || !gone) return this.take(record)
      this.rev += 1
      if ('id' in record && record.id !== undefined) this.heard(record.seat, record.id)
    })
    const now = this.now()
    this.idleSince = now
    if (this.clock) {
      // a clock of the machine's set back since would have it up until later than now
      const restart: LogRecord = { t: 'restart', since: Math.min(Math.max(last, lastUp), now), at: now }
      // one that cannot be written down still happened
      if (!this.committed(restart)) this.take(restart)
    }
    // both had asked, and the server went down between that line and the next
    if (this.wantsRematch[0] && this.wantsRematch[1]) this.commit(this.nextMatch())
  }

  private nextMatch(): MatchRecord {
    return { t: 'match', game: this.gameNumber + 1, seed: this.newSeed(), config: this.config, at: this.now() }
  }

  /** A numbered message has been dealt with. Numbering at all, the client has had its token: its name is done. */
  private heard(seat: Seat, id: number | undefined): void {
    if (id === undefined) return
    this.acked[seat] = Math.max(this.acked[seat], id)
    const record = this.seats[seat]
    if (record) record.known = true
  }

  /** Whether a numbered message is for now. */
  turnstile(client: ClientId, id: number): Turnstile {
    const seat = this.seatOf(client)
    if (seat === null || id === this.acked[seat] + 1) return 'next'
    return id <= this.acked[seat] ? 'had' : 'early'
  }

  /** What a numbered message is answered with once it has been dealt with, however long ago that was. */
  ack(client: ClientId, id: number | undefined): Outbound[] {
    return id === undefined ? [] : [{ to: client, message: { type: 'ack', id, rev: this.rev } }]
  }

  /** Not done, and why, with a fresh view: a client that got out of step is back in it. */
  private refuse(client: ClientId, seat: Seat, code: ErrorCode, id: number | undefined, view = true): Outbound[] {
    this.heard(seat, id)
    const out: Outbound[] = [{ to: client, message: errorMessage(code, id) }]
    if (view) out.push({ to: client, message: this.viewFor(seat) })
    return out
  }

  /** Whether a seat here was taken under this name. */
  holds(session: string): boolean {
    return this.seats.some((seat) => seat?.session === session)
  }

  /** Who is connected at the seat that goes with a token, or with a name: whoever comes for it would take it from them. */
  holder(token: string | undefined, session: string | null): ClientId | null {
    const seat = this.seats.find((each) => each && (token === undefined ? session !== null && !each.known && each.session === session : each.token === token))
    return seat?.client ?? null
  }

  private get state(): GameState {
    return this.history[this.history.length - 1]
  }

  get started(): boolean {
    return this.seats[0] !== null && this.seats[1] !== null
  }

  connectedCount(): number {
    return this.clients().length
  }

  /** Everyone connected, for the transport to reach when the room closes. */
  clients(): ClientId[] {
    return this.seats.flatMap((seat) => (seat?.client != null ? [seat.client] : []))
  }

  private seatOf(client: ClientId): Seat | null {
    if (this.seats[0]?.client === client) return 0
    if (this.seats[1]?.client === client) return 1
    return null
  }

  private clientAt(seat: Seat): ClientId | null {
    return this.seats[seat]?.client ?? null
  }

  /** Whether undo has anywhere to go, same rule as against the machine. */
  private get undoable(): boolean {
    return undoTarget(this.history) !== null
  }

  private viewFor(seat: Seat): ServerMessage {
    const mine = this.state.current === seat && this.state.phase !== 'ended'
    const clock = this.clockNow()
    return {
      type: 'view',
      view: toPlayerView(this.state, seat),
      actions: mine ? legalActions(this.state) : [],
      opponentConnected: this.clientAt((1 - seat) as Seat) !== null,
      canUndo: mine && this.undoable,
      game: this.gameNumber,
      rev: this.rev,
      ...(clock ? { clock } : {}),
    }
  }

  /** The clock as it stands now, said the way a client reads it. */
  private clockNow(): TurnClock | null {
    if (!this.clock) return null
    return {
      seat: this.clock.seat,
      remainingMs: Math.max(0, this.clock.deadline - this.now()),
      totalMs: this.clock.deadline - this.clock.startedAt,
    }
  }

  /**
   * After anything that may have moved the game: a new turn gets a fresh
   * clock (the full turn, or only a fuse for a player who was away the last
   * time) and an ended game none. The same turn keeps its clock.
   */
  private keepTime(startedAt: number): void {
    if (!this.started || this.state.phase === 'ended') {
      this.clock = null
      return
    }
    const seat = this.state.current
    if (this.clock?.seat === seat) return
    this.clock = { seat, startedAt, deadline: startedAt + turnMs(this.away[seat]), touched: false }
  }

  /**
   * Someone is at `seat`: if it is their turn, it is not one they are away
   * from, and a fuse they began it with is put out. They get the whole
   * turn, counted from its start. Whether the clock changed.
   */
  private touch(seat: Seat): boolean {
    const clock = this.clock
    if (!clock || clock.seat !== seat) return false
    clock.touched = true
    this.away[seat] = 0
    const whole = clock.startedAt + TURN_MS
    if (clock.deadline >= whole) return false
    clock.deadline = whole
    return true
  }

  /** The clock to everyone connected, when it changed with no move. */
  private broadcastClock(): Outbound[] {
    const clock = this.clockNow()
    if (!clock) return []
    return this.clients().map((to) => ({ to, message: { type: 'clock', clock } }))
  }

  /** A seat touched its screen. Says so to the room only when that put a fuse out. */
  awake(client: ClientId, { id }: Numbered = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return []
    this.heard(seat, id)
    const acked = this.ack(client, id)
    const clock = this.clock
    // only the first touch of a turn is news, to the clock or to the log
    if (!clock || clock.seat !== seat || clock.touched) return acked
    const before = clock.deadline
    // a touch that could not be written down is still a touch
    if (!this.committed({ t: 'awake', seat, at: this.now() })) this.touch(seat)
    return clock.deadline === before ? acked : [...acked, ...this.broadcastClock()]
  }

  /**
   * The clock, checked: a turn past its deadline is played out for its player
   * (`timeOut`) and handed on. Run out while away from the table (not a
   * touch, not a move all turn) it counts towards giving the game up, and
   * the AWAY_TURNS-th in a row does. A slow player, however slow, never does.
   */
  tick(): { out: Outbound[]; timedOut: TimeOut | null } {
    const clock = this.clock
    if (!clock || this.now() < clock.deadline || this.state.phase === 'ended') return { out: [], timedOut: null }
    const seat = clock.seat
    const away = !clock.touched
    const forfeited = away && this.away[seat] + 1 >= AWAY_TURNS
    this.commit({ t: 'timeout', seat, away, forfeited, at: this.now() })
    return { out: this.broadcastViews(), timedOut: { room: this.id, seat, away, forfeited } }
  }

  private rematchFor(seat: Seat): ServerMessage {
    return {
      type: 'rematch',
      youWant: this.wantsRematch[seat],
      opponentWants: this.wantsRematch[(1 - seat) as Seat],
    }
  }

  /** The current view to everyone connected. */
  private broadcastViews(): Outbound[] {
    const out: Outbound[] = []
    for (const seat of [0, 1] as const) {
      const client = this.clientAt(seat)
      if (client) out.push({ to: client, message: this.viewFor(seat) })
    }
    return out
  }

  /** What a seat sees on arrival: the game if it is on, otherwise that it is not. */
  private arrival(client: ClientId, seat: Seat): Outbound[] {
    if (!this.started) return [{ to: client, message: { type: 'waiting' } }]
    const out: Outbound[] = [{ to: client, message: this.viewFor(seat) }]
    // a rematch asked for while this seat was away is still on the table
    if (this.wantsRematch[0] || this.wantsRematch[1]) out.push({ to: client, message: this.rematchFor(seat) })
    if (this.left[(1 - seat) as Seat]) out.push({ to: client, message: { type: 'opponentLeft' } })
    return out
  }

  private presenceFor(seat: Seat): Outbound[] {
    const other = this.clientAt((1 - seat) as Seat)
    if (!other) return []
    return [{ to: other, message: { type: 'presence', opponentConnected: this.clientAt(seat) !== null } }]
  }

  /**
   * Takes the free seat. The first to sit is seat 0, which is the room's
   * creator; the second completes the table, and both get their first view.
   * Who moves first was decided by the seed when the game was created.
   *
   * `session`: the name the client goes by. One that already took a seat under
   * it, and is asking again, most likely never heard that it had one.
   */
  sit(client: ClientId, session: string | null = null): Outbound[] {
    const already = this.seatOf(client)
    if (already !== null) return this.arrival(client, already)
    const known = session === null ? undefined : this.seats.find((seat) => seat?.session === session)
    // it is at the table already, and this one is a connection it has given up on
    if (known?.known) return [{ to: client, message: errorMessage('replaced') }]
    if (known) return this.comeBack(client, known.token)

    const seat: Seat | null = this.seats[0] === null ? 0 : this.seats[1] === null ? 1 : null
    if (seat === null) return [{ to: client, message: errorMessage('room-full') }]

    const token = this.newToken()
    if (!this.committed({ t: 'seat', seat, token, ...(session === null ? {} : { session }), at: this.now() })) {
      return [{ to: client, message: errorMessage('busy') }]
    }
    this.seats[seat]!.client = client
    const seated = this.seatedAt(client, seat)
    return this.started ? [seated, ...this.broadcastViews()] : [seated, ...this.arrival(client, seat)]
  }

  private seatedAt(client: ClientId, seat: Seat): Outbound {
    const { token } = this.seats[seat]!
    return {
      to: client,
      message: { type: 'seated', room: this.id, seat, token, role: 'player', options: this.options, acked: this.acked[seat] },
    }
  }

  /**
   * The same person coming back. Whoever still holds the seat's connection
   * is told they were replaced; the transport closes them on that message.
   */
  rejoin(client: ClientId, token: string): Outbound[] {
    const record = this.seats.find((each) => each?.token === token)
    // it has the token, so it does not need the name any more
    if (record) record.known = true
    return this.comeBack(client, token)
  }

  private comeBack(client: ClientId, token: string): Outbound[] {
    const seat: Seat | null = this.seats[0]?.token === token ? 0 : this.seats[1]?.token === token ? 1 : null
    if (seat === null) return [{ to: client, message: errorMessage('bad-token') }]
    if (this.left[seat]) return [{ to: client, message: errorMessage('left') }]

    const record = this.seats[seat]!
    const out: Outbound[] = []
    if (record.client !== null && record.client !== client) {
      out.push({ to: record.client, message: errorMessage('replaced') })
    }
    record.client = client

    out.push(this.seatedAt(client, seat))
    out.push(...this.arrival(client, seat))
    out.push(...this.presenceFor(seat))
    return out
  }

  /**
   * The server's whole defence: the action has to be on the list the engine
   * would offer this seat right now. Anything else is refused and the state
   * does not move. The refusal carries a fresh view, so a client that got
   * out of step is back in it.
   */
  act(client: ClientId, action: Action, { id, on }: Placed = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return [{ to: client, message: errorMessage('not-seated', id) }]
    if (!this.started) return this.refuse(client, seat, 'not-started', id, false)
    if (on !== undefined && on !== this.rev) return this.refuse(client, seat, 'stale', id)
    if (this.state.phase === 'ended' || this.state.current !== seat) return this.refuse(client, seat, 'not-your-turn', id)

    let wanted: string
    try {
      wanted = actionKey(action)
    } catch {
      return this.refuse(client, seat, 'illegal-action', id)
    }
    const legal = legalActions(this.state).find((candidate) => actionKey(candidate) === wanted)
    if (!legal) return this.refuse(client, seat, 'illegal-action', id)

    // write down and play the engine's own object, not the client's: same key, no stray fields
    if (!this.committed({ t: 'action', seat, action: legal, ...(id === undefined ? {} : { id }), at: this.now() })) {
      return this.refuse(client, seat, 'not-saved', id)
    }
    return [...this.ack(client, id), ...this.broadcastViews()]
  }

  /**
   * One play back, exactly as against the machine (`undoTarget`): only the
   * player whose turn it is, and never across a draw, a spent coin, or into
   * the other player's turn. Both seats get the rewound view, so a takeback happens
   * in the open.
   */
  undo(client: ClientId, { id, on }: Placed = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return [{ to: client, message: errorMessage('not-seated', id) }]
    if (!this.started) return this.refuse(client, seat, 'not-started', id, false)
    if (on !== undefined && on !== this.rev) return this.refuse(client, seat, 'stale', id)
    if (this.state.phase === 'ended' || this.state.current !== seat) return this.refuse(client, seat, 'not-your-turn', id)
    if (!this.undoable) return this.refuse(client, seat, 'cannot-undo', id)

    if (!this.committed({ t: 'undo', seat, ...(id === undefined ? {} : { id }), at: this.now() })) {
      return this.refuse(client, seat, 'not-saved', id)
    }
    return [...this.ack(client, id), ...this.broadcastViews()]
  }

  /**
   * A seat gives up. Unlike everything else it does not wait for a turn:
   * either seat, any time the game is on. Both get the final view, and the
   * log in it says who gave up.
   */
  forfeit(client: ClientId, { id }: Numbered = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return [{ to: client, message: errorMessage('not-seated', id) }]
    if (!this.started) return this.refuse(client, seat, 'not-started', id, false)
    if (this.state.phase === 'ended') return this.refuse(client, seat, 'already-ended', id)
    if (!this.committed({ t: 'forfeit', seat, ...(id === undefined ? {} : { id }), at: this.now() })) {
      return this.refuse(client, seat, 'not-saved', id)
    }
    return [...this.ack(client, id), ...this.broadcastViews()]
  }

  /**
   * A seat asking to play again, once the game is over. The first to ask
   * waits, and both seats hear who is asking; when the second agrees, the
   * table starts over on a fresh seed — same seats, same options, and the
   * game number moves so clients know this is a new game, not a correction.
   */
  rematch(client: ClientId, { id }: Numbered = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return [{ to: client, message: errorMessage('not-seated', id) }]
    if (!this.started) return this.refuse(client, seat, 'not-started', id, false)
    if (this.state.phase !== 'ended') return this.refuse(client, seat, 'not-ended', id, false)
    // the other seat is gone: nobody is left to agree
    if (this.left[(1 - seat) as Seat]) {
      this.heard(seat, id)
      return [...this.ack(client, id), { to: client, message: { type: 'opponentLeft' } }]
    }

    const asked: LogRecord = { t: 'rematch', seat, ...(id === undefined ? {} : { id }), at: this.now() }
    const agreed = this.wantsRematch[(1 - seat) as Seat]
    if (!this.committed(asked, ...(agreed ? [this.nextMatch()] : []))) return this.refuse(client, seat, 'not-saved', id, false)
    if (agreed) return [...this.ack(client, id), ...this.broadcastViews()]

    const out = this.ack(client, id)
    for (const other of [0, 1] as const) {
      const at = this.clientAt(other)
      if (at) out.push({ to: at, message: this.rematchFor(other) })
    }
    return out
  }

  /**
   * A seat done with the table: it asked for a new game elsewhere, or turned
   * a rematch down. Any asking is over, the seat cannot come back, and the
   * other seat hears that it is alone.
   */
  leave(client: ClientId, now: number, { id }: Numbered = {}): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return [{ to: client, message: errorMessage('not-seated', id) }]
    if (!this.committed({ t: 'leave', seat, ...(id === undefined ? {} : { id }), at: this.now() })) {
      return this.refuse(client, seat, 'not-saved', id, false)
    }
    const acked = this.ack(client, id)
    this.seats[seat]!.client = null
    if (this.connectedCount() === 0) this.idleSince = now
    const other = this.clientAt((1 - seat) as Seat)
    return other ? [...acked, { to: other, message: { type: 'opponentLeft' } }] : acked
  }

  disconnect(client: ClientId, now: number): Outbound[] {
    const seat = this.seatOf(client)
    if (seat === null) return []
    this.seats[seat]!.client = null
    if (this.connectedCount() === 0) this.idleSince = now
    return this.presenceFor(seat)
  }
}
