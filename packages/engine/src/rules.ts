import type { Fancy, GameMode, Hex, FancyPick } from './types.js'

/**
 * Which parts each mode is made of. The engine never asks which mode it is in,
 * only whether a part is there, so a mode that joins two of them, as the
 * fountain with the fancies, is one more line here.
 */
export const MODE_PARTS: Record<GameMode, { fancy: boolean; fountain: boolean; solo: boolean }> = {
  standard: { fancy: false, fountain: false, solo: false },
  fancy: { fancy: true, fountain: false, solo: false },
  fountain: { fancy: false, fountain: true, solo: false },
  'fancy-fountain': { fancy: true, fountain: true, solo: false },
  solo: { fancy: false, fountain: true, solo: true },
}

/** What the rules below read: a state has it, and so does a view. */
export type Variant = { fancy?: { picks: readonly FancyPick[] } }

/** Whether a fancy is in play. Both players use both, whoever picked it. */
export function hasFancy(game: Variant, fancy: Fancy): boolean {
  return game.fancy !== undefined && game.fancy.picks.some((pick) => pick.fancy === fancy)
}

export const HAND_SIZE = 2

/** How many cards a hand refills to: three with Trinity. */
export function handSize(game: Variant): number {
  return hasFancy(game, 'trinity') ? 3 : HAND_SIZE
}

/** The space nothing may be put on: the fountain's. */
export function blockedHex(game: { fountain?: { at: Hex | null } }): Hex | null {
  return game.fountain?.at ?? null
}
