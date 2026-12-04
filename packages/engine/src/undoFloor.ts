import type { LogEntry, Seat } from './types.js'

/** All undo needs of a state: whose turn it is, and what has happened. */
export type UndoableState = { current: Seat; log: readonly LogEntry[] }

/**
 * The oldest state undo may return to.
 *
 * Five things stop it. The start of your turn, because what the other side
 * did is history. A draw from the bag, because stepping back across one would
 * hand you information you had not paid for: the generator is deterministic,
 * so the same token comes back, and undoing the fire-up that drew it would
 * leave you knowing what comes next without having spent the ability to learn
 * it. A spent coin, for the same reason with cards instead of tokens: the
 * two cards it drew from the deck are seen, and undoing the spend would hand
 * the coin back with the knowledge kept. And a scored card, which is final:
 * scoring is what a turn does last, on its way to ending, so a card once
 * scored stays scored. Everything since is yours to take back — which is why meat, iron and potion, none of which reveal anything,
 * can be undone in full, and why the pick after a crystal or the discard
 * after a coin can be re-chosen: that information is already paid for.
 *
 * The modes add to the same four: what a blind draw, a flipped coin, a
 * Starburst or a fountain card turned up shows is seen, and a fountain card
 * claimed is a card scored. Fifth, a turn ended is history even when the next
 * one is the same player's, as it is solo.
 */
const REVEALS: ReadonlySet<string> = new Set(['draw', 'spendCoin', 'coinFlip', 'revealFountain', 'endTurn'])
const FINAL: ReadonlySet<string> = new Set(['scoreCard', 'claimFountain'])

function reveals({ action }: LogEntry): boolean {
  if (action.type === 'useFancy') return action.fancy === 'starburst'
  if (action.type === 'drawCard') return action.from === 'deck'
  return REVEALS.has(action.type)
}

export function undoFloor(history: readonly UndoableState[]): number {
  let floor = 0

  for (let index = 1; index < history.length; index += 1) {
    const previous = history[index - 1]
    const current = history[index]

    const added = current.log.slice(previous.log.length)
    const revealed = added.some(reveals)
    const scored = added.some((entry) => FINAL.has(entry.action.type))
    const changedHands = current.current !== previous.current

    if (revealed || scored || changedHands) floor = index
  }

  return floor
}

/**
 * Answers that change nothing on the board by themselves: "fire up this
 * token?", "done moving", which neighbour a plant borrows from. Taken back on
 * their own they would leave the board as it was, and the player tapping
 * Undo again; so each one goes back together with the play it answered.
 */
const ANSWERS: ReadonlySet<string> = new Set(['fireUp', 'skipFireUp', 'ironDone', 'plantTarget'])

/**
 * Where one Undo lands: one play back, never below `undoFloor`. A play is
 * what the player did to the table — a placement, a token moved, a pick —
 * with the answers that followed it. `null` when there is
 * nothing to take back.
 */
export function undoTarget(history: readonly UndoableState[]): number | null {
  const floor = undoFloor(history)
  let at = history.length - 1

  while (at > floor) {
    const added = history[at].log.slice(history[at - 1].log.length)
    const played = added.find((entry) => entry.action.type !== 'draw' && entry.action.type !== 'gameOver')
    at -= 1
    if (!played || !ANSWERS.has(played.action.type)) break
  }

  return at < history.length - 1 ? at : null
}
