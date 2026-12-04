import { FANCIES, shuffle } from '@dcv/engine'
import type { Action, Fancy, RngState } from '@dcv/engine'

/**
 * The fancies in the order the machine would like them, from the game's seed:
 * the same seed, the same tastes. It takes its first choice, and its second
 * when the player got there before it.
 */
export function fancyTastes(seed: RngState): Fancy[] {
  return shuffle(FANCIES, seed ^ 0x2f6e2b1).items
}

export function draftPick(actions: readonly Action[], seed: RngState): Action {
  for (const fancy of fancyTastes(seed)) {
    const pick = actions.find((action) => action.type === 'pickFancy' && action.fancy === fancy)
    if (pick) return pick
  }
  throw new Error('no fancy left to pick')
}
