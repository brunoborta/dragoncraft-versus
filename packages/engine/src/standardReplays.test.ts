import { describe, expect, it } from 'vitest'
import { applyAction, createGame, timeOut } from './engine.js'
import { seedFrom } from './rng.js'
import { STANDARD_REPLAYS, STANDARD_TIMEOUTS } from './standardReplays.fixture.js'
import type { Action, GameState } from './types.js'
import { toPlayerView } from './view.js'

/** The length and two hashes of a value as written out: key order and all, byte for byte. */
function digest(value: unknown): string {
  const text = JSON.stringify(value)
  return `${text.length}:${seedFrom(text)}:${seedFrom(`x${text}`)}`
}

describe('the standard game, against games recorded before there were modes', () => {
  it.each(STANDARD_REPLAYS)('$name ends in the same bytes', ({ seed, moves, final, views }) => {
    let state: GameState = createGame(seed)
    for (const move of JSON.parse(moves) as Action[]) state = applyAction(state, move)
    expect(state.phase).toBe('ended')
    expect(digest(state)).toBe(final)
    expect([digest(toPlayerView(state, 0)), digest(toPlayerView(state, 1))]).toEqual(views)
  })

  it('asking for it by name is the same game', () => {
    expect(JSON.stringify(createGame(7, { mode: 'standard' }))).toBe(JSON.stringify(createGame(7)))
  })

  it.each(STANDARD_TIMEOUTS)('seed $seed, with every turn timed out, ends in the same bytes', ({ seed, final }) => {
    let state: GameState = createGame(seed)
    while (state.phase !== 'ended') state = timeOut(state)
    expect(digest(state)).toBe(final)
  })

  it('carries nothing of the modes, not even empty', () => {
    expect(Object.keys(createGame(3))).toEqual([
      'rng', 'board', 'bag', 'extras', 'extrasAdded', 'deck', 'players', 'current', 'phase', 'pending', 'endTriggered', 'log',
    ])
  })
})
