import type { Action, PlayerView, Seat } from '@dcv/engine'
import { DEFAULT_TABLE_OPTIONS, SESSION_PARAM } from './messages.js'
import type { ClientMessage, ErrorCode, OnlineMode, Sent, TableOptions, TurnClock } from './messages.js'

/** These mean the seat is not ours to come back to. Everything else is a hiccup. */
export const FATAL: ReadonlySet<ErrorCode> = new Set(['room-not-found', 'room-full', 'bad-token', 'replaced', 'busy', 'left'])

const FIRST_RETRY_MS = 1000
const MAX_RETRY_MS = 30_000

/** How long to wait before the `attempt`th try (from 0) at a connection that dropped. */
export function retryDelay(attempt: number): number {
  return Math.min(FIRST_RETRY_MS * 2 ** attempt, MAX_RETRY_MS)
}

/** The server's address with this table's name in it: see `SESSION_PARAM`. */
export function sessionUrl(url: string, session: string): string {
  return `${url}${url.includes('?') ? '&' : '?'}${SESSION_PARAM}=${encodeURIComponent(session)}`
}

/** Everything a player's end of a table knows. Replaced, never changed: whoever draws it can compare. */
export type RemoteState = {
  status: 'connecting' | 'waiting' | 'playing' | 'closed'
  /** Why it is closed, in the server's words. */
  reason: string | null
  room: string | null
  seat: Seat | null
  token: string | null
  options: TableOptions
  view: PlayerView | null
  rev: number
  /** The moves on offer, now: none while one of ours is on its way, or the connection is down. */
  actions: Action[]
  canUndo: boolean
  /** How many takebacks this table has shown, whoever made them. */
  undos: number
  game: number
  opponentConnected: boolean
  /** The turn's clock, and when it was heard, on the clock this was given. */
  clock: { clock: TurnClock; heardAt: number } | null
  youWant: boolean
  opponentWants: boolean
  opponentLeft: boolean
}

/** What the player can ask for. How it is numbered and sent is this file's business. */
export type Intent =
  | { type: 'action'; action: Action }
  | { type: 'undo' }
  | { type: 'rematch' }
  | { type: 'forfeit' }
  | { type: 'leave' }
  | { type: 'awake' }

/** The parts of the state messages set, each kept by the latest message to have set it. */
type Field = 'table' | 'presence' | 'clock' | 'wants' | 'seat'

/** The number of a message asked for before the server has said where the numbers begin: it gets one when it goes. */
const UNKNOWN = Infinity

type Unanswered = { message: Extract<ClientMessage, { id?: number }>; id: number }

/**
 * A player's end of a table on the server: what it has been told, and what it
 * has asked for and not heard about. It knows nothing of sockets or screens.
 * It is handed messages and hands back the ones to send, which is what lets
 * the browser and the chaos harness's bots be the same client.
 *
 * Three things can happen to a message on the way, and each has an answer:
 *
 * - It arrives twice, or after one sent later. Every message says where it
 *   comes in what this connection was sent (`seq`), and each part of the state
 *   is kept by the latest to have set it. One overtaken has nothing to add.
 * - It never arrives, the connection having gone. On the next one the server
 *   says which of ours it has (`acked`); the rest are sent again, in order.
 * - It arrives at a table that has moved on. A move says what it was made on
 *   (`on`), and is refused anywhere else.
 *
 * Against a server from before all this (no `acked`) messages go unnumbered
 * and are sent once, as they were.
 */
export class RemoteTable {
  private current: RemoteState
  private readonly session: string
  private readonly create: { options?: TableOptions; mode?: OnlineMode }
  private readonly now: () => number

  /** On this connection: whether it is open, and whether the server has said who we are. */
  private connected = false
  private greeted = false
  private seqs: Partial<Record<Field, number>> = {}
  /** The last number used; null towards a server that does not number. */
  private lastId: number | null = null
  private unanswered: Unanswered[] = []

  /** What the last view offered, and what has to have been heard before it is offered on. */
  private offer: Pick<RemoteState, 'actions' | 'canUndo'> = { actions: [], canUndo: false }
  private moving: number | 'unnumbered' | null = null
  private neededRev = 0
  private neededSeq = 0

  constructor(given: {
    /** Null opens a new one. */
    room: string | null
    session: string
    /** A seat taken before, in another life of this client. */
    token?: string | null
    options?: TableOptions
    mode?: OnlineMode
    now: () => number
  }) {
    this.session = given.session
    this.now = given.now
    this.create = { ...(given.options ? { options: given.options } : {}), ...(given.mode ? { mode: given.mode } : {}) }
    this.current = {
      status: 'connecting',
      reason: null,
      room: given.room,
      seat: null,
      token: given.token ?? null,
      options: given.options ?? DEFAULT_TABLE_OPTIONS,
      view: null,
      rev: 0,
      actions: [],
      canUndo: false,
      undos: 0,
      game: 0,
      opponentConnected: false,
      clock: null,
      youWant: false,
      opponentWants: false,
      opponentLeft: false,
    }
  }

  get state(): RemoteState {
    return this.current
  }

  /** Where to connect, every time. */
  address(url: string): string {
    return sessionUrl(url, this.session)
  }

  /** How many of our messages the server has not answered for. */
  get waiting(): number {
    return this.unanswered.length
  }

  private set(change: Partial<RemoteState>): void {
    this.current = { ...this.current, ...change }
  }

  /** A connection has opened: what to say first on it. */
  opened(): ClientMessage {
    this.connected = true
    this.greeted = false
    this.seqs = {}
    // what was on offer was on another connection's view: this one's is on its way
    this.offer = { actions: [], canUndo: false }
    const { room, token } = this.current
    if (room === null) return { type: 'create', ...this.create }
    return token === null ? { type: 'join', room } : { type: 'join', room, token }
  }

  /** It has closed. Nothing may be asked down a closed line, and the view may be old by the time it is back. */
  closed(): void {
    this.connected = false
    this.greeted = false
    if (this.current.status === 'closed') return
    this.set({ status: 'connecting', actions: [], canUndo: false })
  }

  /**
   * The player asks for something: the message to send now, or null when there
   * is nobody to send it to. Then it is kept, and goes once there is — except
   * that the player is there, which by then is no news.
   */
  ask(intent: Intent): ClientMessage | null {
    if (this.current.status === 'closed') return null
    if (!this.connected && this.lastId === null) return null
    // what was greeted and gave no number is a server from before there were any
    const unnumbered = this.greeted && this.lastId === null

    const moves = intent.type === 'action' || intent.type === 'undo' || intent.type === 'forfeit'
    const message: Unanswered['message'] =
      intent.type === 'action' || intent.type === 'undo' ? { ...intent, ...(unnumbered ? {} : { on: this.current.rev }) } : { ...intent }

    if (intent.type === 'awake' && !this.greeted) return null
    if (intent.type === 'rematch') this.set({ youWant: true })
    // one tap, one move: nothing more is offered until the server answers
    if (moves) this.set({ actions: [], canUndo: false })

    if (unnumbered) {
      if (moves) this.moving = 'unnumbered'
      return message
    }
    // the table may be shown before the greeting that says where the numbers begin
    const id = this.lastId === null ? UNKNOWN : ++this.lastId
    if (intent.type === 'awake') return { ...message, id }
    this.unanswered.push({ message, id })
    if (moves) this.moving = id
    return this.greeted ? { ...message, id } : null
  }

  /** Whether a message that sets `field` is later than any that has; if so it is the latest now. */
  private latest(field: Field, seq: number | undefined): boolean {
    if (seq === undefined) return true
    if (seq <= (this.seqs[field] ?? 0)) return false
    this.seqs[field] = seq
    return true
  }

  /** Puts what the last view offered on offer, unless something of ours is still to be heard about. */
  private settle(): void {
    const heard = this.moving === null && this.current.rev >= this.neededRev && (this.seqs.table ?? Infinity) >= this.neededSeq
    const offer = heard && this.greeted ? this.offer : { actions: [], canUndo: false }
    if (this.current.actions !== offer.actions || this.current.canUndo !== offer.canUndo) this.set(offer)
  }

  private answered(id: number): void {
    this.unanswered = this.unanswered.filter((each) => each.id !== id)
    if (this.moving !== null && this.moving !== 'unnumbered' && id >= this.moving) this.moving = null
  }

  /** A message from the server: what to send in answer, which is only ever what was never answered. */
  receive(message: Sent): ClientMessage[] {
    if (!this.connected || this.current.status === 'closed') return []
    switch (message.type) {
      case 'seated': {
        if (!this.latest('seat', message.seq)) return []
        this.set({ room: message.room, seat: message.seat, token: message.token, ...(message.options ? { options: message.options } : {}) })
        // said again on the same connection, it is news of nothing
        if (this.greeted) return []
        this.greeted = true
        this.moving = null
        this.neededRev = 0
        this.neededSeq = 0
        const again = this.resend(message.acked)
        // the view that goes with this may have got here first
        this.settle()
        return again
      }
      case 'waiting':
        if (this.latest('table', message.seq)) this.set({ status: 'waiting' })
        return []
      case 'view': {
        // a table is shown to whoever sits at it: from an older server, or in a test, without saying so first
        if (message.seq === undefined) this.greeted = true
        if (!this.latest('table', message.seq)) return []
        const before = this.current.view
        const game = message.game ?? this.current.game
        /*
         * A takeback, whoever made it: the same game, not over, and the log
         * shorter than it was. A rematch also shortens the log, but it moves
         * the game number and starts from a game that had ended.
         */
        const takenBack = before !== null && game === this.current.game && before.phase !== 'ended' && message.view.log.length < before.log.length
        this.set({
          status: 'playing',
          view: message.view,
          rev: message.rev ?? 0,
          undos: this.current.undos + (takenBack ? 1 : 0),
        })
        // a moved game number is a rematch that began: the old asking is spent
        if (game !== this.current.game) {
          this.set({ game })
          if (this.latest('wants', message.seq)) this.set({ youWant: false, opponentWants: false })
        }
        if (this.latest('presence', message.seq)) this.set({ opponentConnected: message.opponentConnected })
        if (this.latest('clock', message.seq)) this.set({ clock: message.clock ? { clock: message.clock, heardAt: this.now() } : null })
        this.offer = { actions: message.actions, canUndo: message.canUndo ?? false }
        if (this.moving === 'unnumbered') this.moving = null
        this.settle()
        return []
      }
      case 'clock':
        if (this.latest('clock', message.seq)) this.set({ clock: { clock: message.clock, heardAt: this.now() } })
        return []
      case 'rematch':
        if (this.latest('wants', message.seq)) this.set({ youWant: message.youWant, opponentWants: message.opponentWants })
        return []
      case 'presence':
        if (this.latest('presence', message.seq)) this.set({ opponentConnected: message.opponentConnected })
        return []
      case 'opponentLeft':
        // for good, so it can be late but not out of date
        this.set({ opponentLeft: true, youWant: false, opponentWants: false })
        this.latest('wants', message.seq)
        return []
      case 'ack':
        this.answered(message.id)
        this.neededRev = Math.max(this.neededRev, message.rev)
        this.settle()
        return []
      case 'error':
        if (FATAL.has(message.code)) {
          this.set({ status: 'closed', reason: message.message, actions: [], canUndo: false })
          return []
        }
        // the rest arrive with a fresh view right behind them, and that is what is offered next
        if (message.id !== undefined) this.answered(message.id)
        this.neededSeq = Math.max(this.neededSeq, message.seq ?? 0)
        this.settle()
        return []
    }
  }

  /** Back at the table, with `acked` what the server has of ours: the rest again, in order, on from there. */
  private resend(acked: number | undefined): ClientMessage[] {
    if (acked === undefined) {
      // what it had, and what it did not, is not known: only what never went can go
      const held = this.unanswered.filter(({ id }) => id === UNKNOWN)
      this.lastId = null
      this.unanswered = []
      return held.map(({ message }) => message)
    }
    const lost = this.unanswered.filter((each) => each.id > acked)
    this.lastId = acked
    this.unanswered = lost.map(({ message }) => ({ message, id: ++this.lastId! }))
    for (const { message, id } of this.unanswered) {
      if (message.type === 'action' || message.type === 'undo' || message.type === 'forfeit') this.moving = id
    }
    return this.unanswered.map(({ message, id }) => ({ ...message, id }))
  }
}
