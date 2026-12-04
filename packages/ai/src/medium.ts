import { applyAction, blockedHex, determinize, legalActions, pick, shuffle } from '@dcv/engine'
import type { Action, GameState, Seat } from '@dcv/engine'
import { evaluateWith } from './evaluate.js'
import { shortlist } from './modes.js'
import { scanBoard, type BoardScan } from './patterns.js'
import type { Strategy } from './types.js'

/**
 * Cap on how many candidate actions get simulated. Potion alone can offer
 * over 170 swaps, and evaluating every one buys very little on a phone.
 */
const MAX_CANDIDATES = 40

const OPPONENT_WEIGHT = 0.5

/** The position as Medium sees it: its own side, less a share of the other's, on one reading of the board. */
function rate(scan: BoardScan, state: GameState, seat: Seat): number {
  const opponent = (1 - seat) as Seat
  return evaluateWith(scan, state, seat) - evaluateWith(scan, state, opponent) * OPPONENT_WEIGHT
}

/**
 * What a move leads to. A fancy bought is worth what it is then used for, and
 * one ply would only see the coin leave: so there, and only there, Medium
 * looks at what comes next until the token it bought is down.
 */
function worth(state: GameState, seat: Seat): number {
  const top = state.pending[state.pending.length - 1]
  const choosing = top?.kind === 'flair' || top?.kind === 'taylorPick' || top?.kind === 'preciousPick'
  if (!choosing) return rate(scanBoard(state.board, blockedHex(state)), state, seat)
  let best = -Infinity
  for (const action of shortlist(state, legalActions(state), (scan, next) => rate(scan, next, seat))) {
    if (action.type === 'flairMove') {
      // the list is in order: the first is the best
      return worth(applyAction(state, action), seat)
    }
    if (action.type !== 'taylorPick' && action.type !== 'preciousPick') continue
    const held = applyAction(state, action)
    for (const place of legalActions(held)) {
      if (place.type === 'place') best = Math.max(best, worth(applyAction(held, place), seat))
    }
  }
  return best
}

/**
 * One ply of greed over a single determinization: guess a plausible hidden
 * state, try each candidate action, keep the one whose resulting position
 * scores best for us and worst for them.
 *
 * Known limitation, accepted: a turn is a sequence of decisions, so choosing
 * where to place without knowing what the fire-up will do is myopic. That is
 * part of what makes this the medium opponent.
 */
export const medium: Strategy = {
  level: 'medium',
  chooseAction(view, actions, rng) {
    if (actions.length === 0) throw new Error('chooseAction called with no legal actions')

    // nothing is dealt yet to judge a fancy by
    if (actions[0].type === 'pickFancy') {
      const choice = pick(actions, rng)
      return { action: choice.item, rng: choice.rng }
    }

    const order = shuffle(actions, rng)
    const guess = determinize(view, order.rng)
    const candidates = shortlist(guess.state, order.items, (scan, next) => rate(scan, next, view.seat)).slice(0, MAX_CANDIDATES)

    let best: Action = candidates[0]
    let bestScore = -Infinity

    for (const action of candidates) {
      const score = worth(applyAction(guess.state, action), view.seat)
      if (score > bestScore) {
        bestScore = score
        best = action
      }
    }

    return { action: best, rng: guess.rng }
  },
}
