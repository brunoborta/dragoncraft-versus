import { applyAction, createGame, forfeit, timeOut, undoTarget } from '@dcv/engine'
import type { Action, GameConfig, GameState, Seat } from '@dcv/engine'
import type { TableOptions } from '@dcv/protocol'

/**
 * The log has the moves and not the positions they led to, so it is only as
 * good as the rules it is played again by. A change to the engine after which
 * the same seed and moves come to something else needs another number here: the
 * rooms open at that deploy are put aside, and not gone on with by other rules.
 */
export const LOG_VERSION = 1

/**
 * One line of a room's log. The log is the room: everything it needs to be
 * itself again is here, in the order it happened, and nothing is ever changed
 * or taken out. A takeback is a line too.
 *
 * `at` is when, on the server's clock. `id` is the number the player's message
 * came with: kept with what it did, so that a server started again still knows
 * which messages it has had.
 */
export type LogRecord =
  | { t: 'room'; v: number; room: string; createdAt: number; options: TableOptions }
  /** A game begins: the room's first, or a rematch. With the plays after it, this is the whole of it. */
  | { t: 'match'; game: number; seed: number; config: GameConfig; at: number }
  /** Someone took a seat. `session`: the name their client gave, by which to find them if they never hear of it. */
  | { t: 'seat'; seat: Seat; token: string; session?: string; at: number }
  | Play
  | { t: 'rematch'; seat: Seat; id?: number; at: number }
  | { t: 'leave'; seat: Seat; id?: number; at: number }
  /** A player away from the table touched it, on their own turn: the clock gives them the whole of it. */
  | { t: 'awake'; seat: Seat; at: number }
  /** The server is back, `at`, from being down `since`: nobody's clock ran meanwhile. Only said of a game that is on. */
  | { t: 'restart'; since: number; at: number }

/** What moves the game itself. */
export type Play =
  | { t: 'action'; seat: Seat; action: Action; id?: number; at: number }
  | { t: 'undo'; seat: Seat; id?: number; at: number }
  | { t: 'forfeit'; seat: Seat; id?: number; at: number }
  /** The turn's clock ran out. `forfeited`: once too often, and the game with it. */
  | { t: 'timeout'; seat: Seat; away: boolean; forfeited: boolean; at: number }

export type MatchRecord = Extract<LogRecord, { t: 'match' }>

const PLAYS: ReadonlySet<string> = new Set<Play['t']>(['action', 'undo', 'forfeit', 'timeout'])

export function isPlay(record: LogRecord): record is Play {
  return PLAYS.has(record.t)
}

/** A game before its first play, as every state it has been in: undo goes back through them. */
export function openMatch(match: MatchRecord): GameState[] {
  return [createGame(match.seed, match.config)]
}

/**
 * The game after one more play. The one place where a play becomes a state:
 * a move just made and a line read back from disk go through it alike, so a
 * room rebuilt is the room there was.
 */
export function play(history: readonly GameState[], record: Play): GameState[] {
  const state = history[history.length - 1]
  switch (record.t) {
    case 'action':
      return [...history, applyAction(state, record.action)]
    case 'undo': {
      const target = undoTarget(history)
      if (target === null) throw new Error('an undo in the log with nothing to take back')
      return history.slice(0, target + 1)
    }
    case 'forfeit':
      return [...history, forfeit(state, record.seat)]
    case 'timeout':
      return [...history, record.forfeited ? forfeit(state, record.seat) : timeOut(state)]
  }
}

/** Every game in a room's log, played again from its seed: the state each of them stands in. */
export function replay(records: readonly LogRecord[]): { match: MatchRecord; state: GameState }[] {
  const games: { match: MatchRecord; history: GameState[] }[] = []
  for (const record of records) {
    if (record.t === 'match') games.push({ match: record, history: openMatch(record) })
    else if (isPlay(record)) {
      const game = games[games.length - 1]
      if (!game) throw new Error('a play in the log before any game')
      game.history = play(game.history, record)
    }
  }
  return games.map(({ match, history }) => ({ match, state: history[history.length - 1] }))
}
