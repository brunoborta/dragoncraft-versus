import type { Action, GameMode, PlayerView, Seat } from '@dcv/engine'

/**
 * How the table is shown, chosen by whoever opens the room and the same for
 * both players — never the rules. The server checks the shape and passes the
 * record on; what each option does is the client's business.
 */
export type TableOptions = {
  /** Tapping the bag lists what is left in it, by type. */
  bagComposition: boolean
  /** With a token hovering over a space, the card it would complete glows. */
  cardGlow: boolean
  /** Both players' reputation is on screen during the game. */
  showReputation: boolean
}

export const DEFAULT_TABLE_OPTIONS: TableOptions = { bagComposition: false, cardGlow: true, showReputation: true }

/** How long a turn may take, online: past it, the turn is played out for its player (the engine's `timeOut`). */
export const TURN_MS = 3 * 60 * 1000
/** The last stretch of a turn, when its fuse burns on screen; and the whole of the turn of a player away from the table. */
export const FUSE_MS = 30 * 1000
/** The whole of the turn of a player away from the table more than once in a row: hurried on, the opponent has waited enough. */
export const AWAY_AGAIN_MS = 15 * 1000
/** A player away from the table this many turns in a row loses the game. */
export const AWAY_TURNS = 3

/**
 * How long a turn is, for a player away from the table `away` turns in a row
 * before it: the whole TURN_MS when they were not; a fuse alone when they
 * were, FUSE_MS the first time and AWAY_AGAIN_MS after.
 */
export function turnMs(away: number): number {
  return away === 0 ? TURN_MS : away === 1 ? FUSE_MS : AWAY_AGAIN_MS
}

/**
 * The turn's clock, as the server holds it, said from where it stands when
 * the message leaves: how long `seat` has left, out of how long it had. A
 * turn begun by a player who was away from the table is a fuse alone
 * (`total` is FUSE_MS, or AWAY_AGAIN_MS: see `turnMs`) until they touch the
 * screen.
 */
export type TurnClock = { seat: Seat; remainingMs: number; totalMs: number }

/** The modes two people can play. Solo has no second seat, and never goes through a server. */
export type OnlineMode = Exclude<GameMode, 'solo'>
export const ONLINE_MODES: readonly OnlineMode[] = ['standard', 'fancy', 'fountain', 'fancy-fountain']

/**
 * The name a client gives itself when it connects, in the address
 * (`wss://host/?session=...`): one per table it opens, the same on every
 * connection it makes to it. It does two things.
 *
 * It says this client reads `seq` and numbers what it sends. One that gives no
 * name is from before there were numbers, and is spoken to as it always was;
 * a server from before them ignores the name, sends no `acked`, and is not
 * sent numbers. The two are deployed apart, so each has to put up with the other.
 *
 * And it is how a seat is found again when the answer that gave its token was
 * lost: asking again under the same name is answered with the same seat. It
 * stops working as soon as the token is known to have arrived.
 */
export const SESSION_PARAM = 'session'

/**
 * What every message that changes something may carry. `id`: 1, 2, 3… for each
 * seat, on from the `acked` its `seated` came with. The server takes them in
 * that order and each of them once: one it has had is acknowledged and left at
 * that, one that overtook another waits for it.
 */
export type Numbered = { id?: number }

/**
 * `on`: the revision of the table the move was made on (`view.rev`). A move
 * that reaches a table that has moved on is refused, even if it happens to be
 * legal there too: it was meant for another position.
 */
export type Placed = Numbered & { on?: number }

/**
 * What a client may say. `join` without a token asks for the free seat;
 * with a token it is the same person coming back. `create` carries the
 * table's options; left out, the room takes the defaults.
 */
export type ClientMessage =
  /** `mode`: the game the table plays, rematches included; standard when left out. */
  | { type: 'create'; options?: TableOptions; mode?: OnlineMode }
  | { type: 'join'; room: string; token?: string }
  | ({ type: 'action'; action: Action } & Placed)
  /** Take back the last play. The server decides how far that is, and whether the floor allows it. */
  | ({ type: 'undo' } & Placed)
  /** After the end: this seat wants another game at the same table. */
  | ({ type: 'rematch' } & Numbered)
  /** This seat gives up: the game ends and the other seat wins. Either seat, any time the game is on. */
  | ({ type: 'forfeit' } & Numbered)
  /** This seat is done with the table: no rematch, and the other seat is told so. */
  | ({ type: 'leave' } & Numbered)
  /** Someone is at this seat: they touched the screen. Their turn's clock knows they are not away. */
  | ({ type: 'awake' } & Numbered)

export type ErrorCode =
  | 'bad-message'
  | 'room-not-found'
  | 'room-full'
  | 'bad-token'
  | 'not-seated'
  | 'not-started'
  | 'not-your-turn'
  | 'illegal-action'
  /** There is nothing undo may take back right now. */
  | 'cannot-undo'
  /** A rematch was asked for while the game is still on. */
  | 'not-ended'
  /** Giving up a game that is already over. */
  | 'already-ended'
  /** Coming back to a table this seat already left. */
  | 'left'
  /** Someone else reconnected with this seat's token; this connection is done. */
  | 'replaced'
  /** The server will not open another room right now. */
  | 'busy'
  /** The move was made on a position the table has left behind. */
  | 'stale'
  /** The server could not write the move down, and a move it cannot keep it does not make. */
  | 'not-saved'

/** Only players for now; the field is here so spectators can come without a breaking change. */
export type Role = 'player'

/**
 * What the server says. Every `view` carries the legal actions for that
 * seat right now — empty off-turn — because `legalActions` needs the full
 * state and the client never has it.
 */
export type ServerMessage =
  /** `options`: the table's, as the room's creator chose them — the same for both seats. */
  | {
      type: 'seated'
      room: string
      seat: Seat
      token: string
      role: Role
      options: TableOptions
      /** The last numbered message of this seat's the server has taken: whatever came after it never arrived. */
      acked?: number
    }
  | { type: 'waiting' }
  /**
   * `canUndo`: whether this seat may take back an action right now.
   * `game`: how many games this table has seen before this one — it changes
   * when a rematch starts, so the client knows to begin afresh.
   * An older server sends neither.
   */
  | {
      type: 'view'
      view: PlayerView
      actions: Action[]
      opponentConnected: boolean
      canUndo?: boolean
      game?: number
      /** How many times this table has moved: a number that only ever grows, takebacks and rematches included. */
      rev?: number
      /** The turn's clock; none once the game is over, or from an older server. */
      clock?: TurnClock
    }
  /** The turn's clock changed with no move: a player back at the table had their fuse put out. */
  | { type: 'clock'; clock: TurnClock }
  /** Who at the table is asking to play again, said to each seat from where it sits. */
  | { type: 'rematch'; youWant: boolean; opponentWants: boolean }
  | { type: 'presence'; opponentConnected: boolean }
  /** The other seat left the table for good: there will be no rematch here. */
  | { type: 'opponentLeft' }
  /** `id`: the numbered message this refuses. */
  | { type: 'error'; code: ErrorCode; message: string; id?: number }
  /** The numbered message was taken — now, or when it first came — and the table stands at `rev` after it. */
  | { type: 'ack'; id: number; rev: number }

/**
 * A message as it travels to a client that named its session. `seq` counts
 * what this connection has been sent. A message can be overtaken by a later
 * one, and then it has nothing to add to what that one said: see `RemoteTable`.
 */
export type Sent = ServerMessage & { seq?: number }
