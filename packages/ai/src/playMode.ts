import { actionKey, applyAction, createGame, finalScore, fountainsDone, legalActions, toPlayerView, winner } from '@dcv/engine'
import type { Action, GameMode, GameState, Seat } from '@dcv/engine'
import { createStrategy } from './index.js'
import type { Difficulty } from './types.js'

export type PlayedGame = {
  seed: number
  steps: number
  /** Final scores, the first player's first; solo, one. */
  scores: number[]
  result: Seat | 'draw'
  /** Fountain cards claimed, by everyone playing. */
  fountains: number
  turns: number
  /** Solo, what ended it: all six cards, no card and no coins left to pay with, or the bag or the deck run out. */
  end: 'won' | 'coins' | 'bag' | 'deck' | null
  /** What coins were spent on: `cards`, a fancy, or a `turn` (solo). */
  coins: Record<string, number>
  state: GameState
}

/**
 * One whole game of a mode, a level on each seat, checked as it goes: every
 * move chosen has to be one that was offered, and the game has to end. Then
 * the same moves are played again from the seed, and have to end in the same
 * bytes. Throws, naming the seed, at the first thing wrong.
 */
export function playMode(mode: GameMode, levels: readonly [Difficulty, Difficulty], seed: number): PlayedGame {
  const strategies = levels.map(createStrategy)
  const moves: Action[] = []
  const coins: Record<string, number> = {}
  let state = createGame(seed, { mode })
  const first = state.current
  let rng = seed ^ 0x51ed270b
  const fail = (what: string): never => {
    throw new Error(`${mode}, ${levels.join(' against ')}, seed ${seed}, move ${moves.length}: ${what}`)
  }

  while (state.phase !== 'ended') {
    const actions = legalActions(state)
    if (actions.length === 0) fail('nothing legal to do')
    const chosen = strategies[state.current].chooseAction(toPlayerView(state, state.current), actions, rng)
    rng = chosen.rng
    const { action } = chosen
    if (!actions.some((candidate) => actionKey(candidate) === actionKey(action))) fail(`illegal ${actionKey(action)}`)
    const bought = action.type === 'useFancy' ? action.fancy : action.type === 'spendCoin' ? 'cards' : action.type === 'buyTurn' ? 'turn' : null
    if (bought) coins[bought] = (coins[bought] ?? 0) + 1
    moves.push(action)
    state = applyAction(state, action)
    if (moves.length > 3000) fail('it never ends')
  }

  let again = createGame(seed, { mode })
  for (const move of moves) again = applyAction(again, move)
  if (JSON.stringify(again) !== JSON.stringify(state)) fail('the replay ended somewhere else')

  const seats: Seat[] = state.solo ? [0] : [first, (1 - first) as Seat]
  return {
    seed,
    steps: moves.length,
    scores: seats.map((seat) => finalScore(state.players[seat], state)),
    result: winner(state),
    fountains: state.players.flatMap((p) => p.scored).filter((c) => c.pattern.length === 4).length,
    turns: state.log.filter((entry) => entry.action.type === 'endTurn').length,
    end: !state.solo ? null : fountainsDone(state) ? 'won' : !state.endTriggered ? 'coins' : state.deck.length === 0 ? 'deck' : 'bag',
    coins,
    state,
  }
}
