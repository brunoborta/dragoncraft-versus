import { returnToBag } from './bag.js'
import { stackAt } from './board.js'
import { BOARD, hexEq, key } from './hex.js'
import { canScore } from './matcher.js'
import { replacePlayer } from './players.js'
import { tokenId } from './tokens.js'
import type { Action, FountainState, GameState, Pending, ShopCard, Token } from './types.js'

/** The fountain cards on the table the board serves, unless one was claimed this turn already. */
export function claimableFountains(game: Pick<GameState, 'board'> & { fountain?: Pick<FountainState, 'cards' | 'claimed'> }): ShopCard[] {
  if (!game.fountain || game.fountain.claimed) return []
  return game.fountain.cards.filter((card) => canScore(game.board, card))
}

/** Every fountain card has been claimed: what wins a solo game. */
export function fountainsDone(game: { fountain?: { cards: readonly ShopCard[]; pile?: readonly ShopCard[]; pileCount?: number } }): boolean {
  if (!game.fountain) return false
  const { cards, pile, pileCount } = game.fountain
  return cards.length === 0 && (pile ? pile.length : (pileCount ?? 0)) === 0
}

function withFountain(state: GameState, change: Partial<FountainState>): GameState {
  if (!state.fountain) throw new Error('this game has no fountain')
  return { ...state, fountain: { ...state.fountain, ...change } }
}

export function fountainPendingActions(state: GameState, pending: Pending): Action[] | null {
  switch (pending.kind) {
    case 'moveFountain': {
      const at = state.fountain?.at
      return BOARD.filter((hex) => !at || !hexEq(hex, at)).map((to) => ({ type: 'moveFountain', to }))
    }
    case 'fountainKeep': {
      // two tokens alike are the same choice
      const ids = pending.tokens.map(tokenId)
      return ids.flatMap((id, index) => (ids.indexOf(id) === index ? [{ type: 'fountainKeep', index } as const] : []))
    }
    default:
      return null
  }
}

/**
 * The fountain is in its new place and its stack, if any, is dealt with: one
 * token kept for this player's next turn. Solo then turns up the next card —
 * after the move, so that the move is made without knowing it.
 */
function landed(state: GameState, tokens: readonly Token[], index: number): GameState {
  const { fountain } = state
  if (!fountain) throw new Error('this game has no fountain')
  let next = state
  if (tokens.length > 0) {
    const kept: FountainState['kept'] = state.current === 0 ? [tokens[index], fountain.kept[1]] : [fountain.kept[0], tokens[index]]
    next = returnToBag(withFountain(next, { kept }), tokens.filter((_, i) => i !== index))
  }
  if (next.solo && fountain.cards.length === 0 && fountain.pile.length > 0) {
    const [card, ...pile] = fountain.pile
    next = withFountain(next, { cards: [card], pile })
    next = { ...next, log: [...next.log, { seat: state.current, action: { type: 'revealFountain', cardId: card.id } }] }
  }
  return next
}

export function reduceFountain(state: GameState, action: Action): GameState | null {
  const rest = state.pending.slice(0, -1)
  const logged: GameState = { ...state, log: [...state.log, { seat: state.current, action }] }
  switch (action.type) {
    case 'claimFountain': {
      const card = state.fountain?.cards.find((c) => c.id === action.cardId)
      if (!card || !state.fountain) throw new Error(`fountain card ${action.cardId} is not on the table`)
      const player = state.players[state.current]
      const claimed: GameState = {
        ...withFountain(logged, { cards: state.fountain.cards.filter((c) => c.id !== card.id), claimed: true }),
        players: replacePlayer(state.players, state.current, { ...player, scored: [...player.scored, card] }),
        pending: [...state.pending, { kind: 'moveFountain' }],
      }
      return claimed.solo ? { ...claimed, solo: { earned: true } } : claimed
    }
    case 'moveFountain': {
      const tokens = stackAt(state.board, action.to)
      const board = { ...state.board }
      delete board[key(action.to)]
      const moved: GameState = { ...withFountain(logged, { at: action.to }), board, pending: rest }
      if (tokens.length > 1) return { ...moved, pending: [...rest, { kind: 'fountainKeep', tokens }] }
      return landed(moved, tokens, 0)
    }
    case 'fountainKeep': {
      const top = state.pending[state.pending.length - 1]
      if (!top || top.kind !== 'fountainKeep') throw new Error('fountainKeep outside a fountainKeep pending')
      return landed({ ...logged, pending: rest }, top.tokens, action.index)
    }
    default:
      return null
  }
}
