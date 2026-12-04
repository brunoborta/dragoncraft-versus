import type { GameState, PlayerState, Seat } from './types.js'

export function replacePlayer(
  players: readonly [PlayerState, PlayerState],
  seat: Seat,
  next: PlayerState,
): [PlayerState, PlayerState] {
  return seat === 0 ? [next, players[1]] : [players[0], next]
}

/** A card completed from the hand, by the current player. What it is worth is counted where it lands. */
export function bankCard(state: GameState, cardId: string): GameState {
  const player = state.players[state.current]
  const card = player.hand.find((c) => c.id === cardId)
  if (!card) throw new Error(`card ${cardId} is not in hand`)
  const next: GameState = {
    ...state,
    players: replacePlayer(state.players, state.current, {
      ...player,
      hand: player.hand.filter((c) => c.id !== cardId),
      scored: [...player.scored, card],
    }),
    log: [...state.log, { seat: state.current, action: { type: 'scoreCard', cardId } }],
  }
  return next.solo ? { ...next, solo: { earned: true } } : next
}
