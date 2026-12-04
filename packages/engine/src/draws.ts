import { canScore } from './matcher.js'
import { bankCard, replacePlayer } from './players.js'
import type { GameState, Pending } from './types.js'

type Draw = Extract<Pending, { kind: 'drawCard' }>

/**
 * Where a card may be drawn from: each of the ones Oracle shows, and the deck
 * under them. The cards shown are the head of the deck and count as the
 * deck's: turning them up draws nothing, and taking the last of them is
 * drawing the last card. Without Oracle there is one place, and no choice.
 */
export function drawSources(state: GameState): (number | 'deck')[] {
  const faceUp = state.fancy?.faceUp ?? 0
  const sources: (number | 'deck')[] = Array.from({ length: faceUp }, (_, index) => index)
  if (state.deck.length > faceUp) sources.push('deck')
  return sources
}

/** Moves one card from the deck to the current player's hand. Emptying the deck triggers the end of the game. */
function takeCard(state: GameState, from: number | 'deck'): GameState {
  const faceUp = state.fancy?.faceUp ?? 0
  const index = from === 'deck' ? faceUp : from
  const deck = state.deck.filter((_, i) => i !== index)
  const player = state.players[state.current]
  const next: GameState = {
    ...state,
    deck,
    players: replacePlayer(state.players, state.current, { ...player, hand: [...player.hand, state.deck[index]] }),
    endTriggered: state.endTriggered || deck.length === 0,
  }
  return next.fancy && from !== 'deck' ? { ...next, fancy: { ...next.fancy, faceUp: faceUp - 1 } } : next
}

/**
 * Resolves one of the draws open on top of the stack. A Starburst's first card
 * is scored there and then if the board serves it — the one time a card scores
 * outside SCORE — and a second is drawn, which is only a card.
 */
export function resolveDraw(state: GameState, from: number | 'deck'): GameState {
  const top = state.pending[state.pending.length - 1]
  if (!top || top.kind !== 'drawCard') throw new Error('drawCard outside a drawCard pending')
  const rest = state.pending.slice(0, -1)
  const pending: Pending[] = top.left > 1 ? [...rest, { ...top, left: top.left - 1 }] : rest
  const next = takeCard({ ...state, pending }, from)
  if (top.reason !== 'starburst') return next

  const hand = next.players[next.current].hand
  const card = hand[hand.length - 1]
  if (!canScore(next.board, card)) return next
  return openDraws(bankCard(next, card.id), 1, 'starburstAgain')
}

/** Opens `count` draws. They resolve by themselves wherever there is nothing to choose (`settle`). */
export function openDraws(state: GameState, count: number, reason: Draw['reason']): GameState {
  if (count <= 0 || state.deck.length === 0) return state
  return { ...state, pending: [...state.pending, { kind: 'drawCard', left: count, reason }] }
}
