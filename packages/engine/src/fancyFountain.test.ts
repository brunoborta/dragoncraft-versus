import { describe, expect, it } from 'vitest'
import { DECK, FOUNTAIN_CARDS } from './cards.js'
import { applyAction, createGame, legalActions, timeOut } from './engine.js'
import { CENTER } from './hex.js'
import { finalScore } from './scoring.js'
import { BUDDY, single } from './tokens.js'
import type { Action, Fancy, GameState, Token } from './types.js'

const meat = single('meat')
const LINE = { '-1,-1': [meat], '0,-1': [meat], '1,-1': [meat], '2,-1': [meat] }
const claim: Action = { type: 'claimFountain', cardId: 'fountain-meat' }

/** Both at once, seat 0 in SCORE. */
function both(first: Fancy, second: Fancy, change: Partial<GameState> = {}): GameState {
  return { ...createGame(4, { mode: 'fancy-fountain', fancies: [first, second] }), current: 0, phase: 'score', pending: [], board: LINE, ...change }
}
const offered = (state: GameState, type: Action['type']) => legalActions(state).filter((action) => action.type === type)

describe('the fancies and the fountain in one game', () => {
  it('is set up with the parts of each: a draft, six cards open, the fountain beside the board', () => {
    const drafting = createGame(4, { mode: 'fancy-fountain' })
    expect(drafting.pending).toEqual([{ kind: 'pickFancy' }])
    let state = applyAction(drafting, { type: 'pickFancy', fancy: 'buddy' })
    state = applyAction(state, { type: 'pickFancy', fancy: 'trinity' })
    expect(state.fountain).toMatchObject({ at: null, cards: FOUNTAIN_CARDS })
    expect(state.players.map((player) => player.hand.length)).toEqual([3, 3])
    // 24 as in any game with the fountain, and Buddy: one of them is in hand
    expect(state.bag).toHaveLength(24)
  })

  it('Buddy is one of the four in a line, as it is one of three', () => {
    const board: Record<string, Token[]> = { ...LINE, '1,-1': [BUDDY] }
    expect(offered(both('buddy', 'flair', { board }), 'claimFountain')).toEqual([claim])
  })

  it('a Flair may finish a line for a fountain card, and never puts a token under the fountain', () => {
    const board = { '-1,-1': [meat], '0,-1': [meat], '1,-1': [meat], '-2,2': [meat] }
    const state = both('flair', 'taylor', { board })
    expect(offered(state, 'claimFountain')).toEqual([])
    let next = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    next = applyAction(next, { type: 'flairMove', from: { q: -2, r: 2 }, to: { q: 2, r: -1 } })
    expect(offered(next, 'claimFountain')).toEqual([claim])
    next = applyAction(next, claim)
    next = applyAction(next, { type: 'moveFountain', to: CENTER })

    const after: GameState = { ...next, players: [{ ...next.players[0], coinSpentThisTurn: false }, next.players[1]] }
    const moves = offered(applyAction(after, { type: 'useFancy', fancy: 'flair' }), 'flairMove')
    expect(moves.length).toBeGreaterThan(0)
    expect(moves).not.toContainEqual(expect.objectContaining({ to: CENTER }))
  })

  it('the token kept from under the fountain is one in hand: a Precious may trade it', () => {
    let state = applyAction(both('precious', 'flair', { board: { ...LINE, '0,2': [single('plant')] } }), claim)
    state = applyAction(state, { type: 'moveFountain', to: { q: 0, r: 2 } })
    state = timeOut(applyAction(state, { type: 'endTurn' }))
    expect(state.pending).toEqual([{ kind: 'place', token: single('plant'), fireUpAllowed: true }])
    const bag = state.bag.length
    state = applyAction(state, { type: 'useFancy', fancy: 'precious' })
    state = applyAction(state, { type: 'preciousPick', token: 'meat+bread' })
    expect(state.pending).toMatchObject([{ kind: 'place', token: { kind: 'dual' } }])
    expect(state.bag).toHaveLength(bag)
  })

  it('a coin waits for the fountain to be put down, and one fountain card a turn is still one', () => {
    const iron = single('iron')
    const board = { ...LINE, '-2,1': [iron], '-1,1': [iron], '0,1': [iron], '1,1': [iron] }
    const state = both('flair', 'starburst', { board })
    expect(offered(state, 'claimFountain')).toHaveLength(2)
    const moving = applyAction(state, claim)
    expect(legalActions(moving).every((action) => action.type === 'moveFountain')).toBe(true)
    const down = applyAction(moving, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(offered(down, 'claimFountain')).toEqual([])
    expect(offered(down, 'useFancy')).toHaveLength(2)
  })

  it('with Sterling, fountain cards count as ever and coins as Sterling says', () => {
    const state = both('sterling', 'flair')
    const scored = [FOUNTAIN_CARDS[0], DECK[0]]
    expect([0, 2].map((coins) => finalScore({ scored, coins }, state))).toEqual([9, 6])
  })
})
