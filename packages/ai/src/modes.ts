import { BOARD, applyAction, blockedHex, canReceive, fountainsDone, hasFancy, key, moveTop, stackAt, tokenId } from '@dcv/engine'
import type { Action, GameState, Hex, PlayerState, Seat, Token } from '@dcv/engine'
import { missingScan, scanBoard, type BoardScan } from './patterns.js'

/**
 * What the modes add to the machine's judgement, in reputation — the unit the
 * rules pay in. `evaluate.ts` (Medium) and `score.ts` (Hard) each scale it to
 * their own weights. In a standard game none of this is asked.
 */

/** What a player holding this many coins will have for them, as far as anyone can tell now. */
export function coinWorth(state: GameState, player: PlayerState): number {
  // solo, a coin is another turn
  if (state.solo) return player.coins * 4
  if (!hasFancy(state, 'sterling')) return player.coins
  // worth nothing kept, and 3 once they are all gone: each one spent is part of the way
  if (player.coins === 0) return 3
  return state.phase === 'final-score' ? 0 : Math.max(0, 3 - player.coins) * 0.8
}

/** Credit for a fountain card `missing` placements away. Four in a line takes longer to build than three. */
function promise(missing: number): number {
  if (missing === 1) return 0.3
  return missing === 2 ? 0.1 : 0
}

/**
 * The fountain cards on the table, for the seat that may claim one this turn —
 * and for the other, when it is not: what is left standing there is theirs next.
 */
export function fountainWorth(scan: BoardScan, state: GameState, seat: Seat): number {
  if (!state.fountain) return 0
  const mine = state.current === seat && !state.fountain.claimed
  let ready = 0
  let close = 0
  for (const card of state.fountain.cards) {
    const missing = missingScan(scan, card)
    // one a turn, so two of them ready are worth little more than one
    if (missing === 0) ready = Math.max(ready, card.reputation)
    else close += card.reputation * promise(missing)
  }
  // claimed already this turn, a second one standing is the other player's: solo, it is next turn's
  return (mine ? ready * 0.8 : state.solo ? ready * 0.4 : 0) + close
}

/** What the seat to play next would claim off this board, for certain: the cards are open to both. */
export function fountainThreat(scan: BoardScan, state: GameState): number {
  if (!state.fountain || state.solo) return 0
  return state.fountain.cards.some((card) => missingScan(scan, card) === 0) ? 3 : 0
}

/**
 * Solo, surviving comes before scoring: a turn that has not paid for the next
 * costs a coin, or the game. And each fountain card is a sixth of winning.
 */
export function soloStanding(state: GameState): number {
  if (!state.solo) return 0
  if (state.phase === 'ended') return fountainsDone(state) ? 100 : -100
  const claimed = state.players[0].scored.filter((card) => card.id.startsWith('fountain-')).length
  const owed = state.solo.earned ? 0 : state.players[0].coins > 0 ? 4 : 40
  return claimed * 4 - owed
}

/** The coin is spent but what it bought is still being chosen: until then it is not a loss. */
export function openPurchase(state: GameState): number {
  const top = state.pending[state.pending.length - 1]
  return top && (top.kind === 'flair' || top.kind === 'preciousPick' || top.kind === 'taylorPick') ? 1.2 : 0
}

/** Ending a turn, however it is paid for: the last thing a search looks at, since what follows rests on guesses. */
export function endsTurn(action: Action): boolean {
  return action.type === 'endTurn' || action.type === 'buyTurn'
}

/** How many of a Flair's moves are worth a real look. */
const FLAIR_KEPT = 24

/**
 * A Flair may offer over three hundred moves, far more than any level looks
 * at. Most change nothing that matters, and telling which do takes only the
 * board they leave: the best of them, by `rate`, are the ones looked at.
 */
export function shortlist(
  state: GameState,
  actions: readonly Action[],
  rate: (scan: BoardScan, state: GameState) => number,
): readonly Action[] {
  if (state.pending[state.pending.length - 1]?.kind !== 'flair') return actions
  const rated = actions.flatMap((action) => {
    if (action.type !== 'flairMove') return []
    const board = moveTop(state.board, action.from, action.to)
    return [{ action, score: rate(scanBoard(board, blockedHex(state)), { ...state, board }) }]
  })
  rated.sort((a, b) => b.score - a.score)
  return rated.slice(0, FLAIR_KEPT).map((entry) => entry.action)
}

/** How many of a Precious's placements are worth a real look. */
const PRECIOUS_KEPT = 8

/**
 * What a move leads to, for a search that prunes as it goes: one position, the
 * move made. A Precious is three moves before it shows for anything — the coin
 * paid, a token taken, that token placed — and a search that weighs each of
 * them against placements already made drops it every time. So it is followed
 * to its placements at once, and stands as the best of them.
 */
export function outcomes(
  state: GameState,
  action: Action,
  rate: (scan: BoardScan, state: GameState) => number,
): GameState[] {
  const next = applyAction(state, action)
  if (action.type !== 'useFancy' || action.fancy !== 'precious') return [next]
  const blocked = blockedHex(next)
  const tokens = new Map<string, Token>(next.bag.map((token) => [tokenId(token), token]))
  const lines: { token: string; at: Hex; score: number }[] = []
  for (const [id, token] of tokens) {
    for (const at of BOARD) {
      if (!canReceive(next.board, at, blocked)) continue
      const board = { ...next.board, [key(at)]: [...stackAt(next.board, at), token] }
      lines.push({ token: id, at, score: rate(scanBoard(board, blocked), { ...next, board }) })
    }
  }
  lines.sort((a, b) => b.score - a.score)
  return lines
    .slice(0, PRECIOUS_KEPT)
    .map(({ token, at }) => applyAction(applyAction(next, { type: 'preciousPick', token }), { type: 'place', at }))
}
