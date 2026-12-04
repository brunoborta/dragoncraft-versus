import { describe, expect, it } from 'vitest'
import { topOf } from './board.js'
import { DECK, FOUNTAIN_CARDS } from './cards.js'
import { applyAction, createGame, legalActions, timeOut } from './engine.js'
import { CENTER, hexEq, key } from './hex.js'
import { canScore, wouldComplete } from './matcher.js'
import { bankedReputation, finalScore, winner, winnerOfView } from './scoring.js'
import { createInitialState } from './setup.js'
import { single } from './tokens.js'
import { DRAGON_TYPES } from './types.js'
import type { Action, Board, GameState, Hex, ShopCard, Token } from './types.js'
import { undoTarget } from './undoFloor.js'
import { determinize, toPlayerView } from './view.js'

const offered = (state: GameState, type: Action['type']) => legalActions(state).filter((action) => action.type === type)
const kinds = (state: GameState) => state.pending.map((pending) => pending.kind)
const shop = (id: string): ShopCard => DECK.find((c) => c.id === id)!
const meat = single('meat')

const iron = single('iron')

/** Four meats in a line, and three irons in another. */
const LINES: Board = { '-1,-1': [meat], '0,-1': [meat], '1,-1': [meat], '2,-1': [meat], '-2,2': [iron], '-1,2': [iron], '0,2': [iron] }

function scoring(mode: 'fountain' | 'solo', change: Partial<GameState> = {}, seed = 3): GameState {
  const state = createGame(seed, { mode })
  return { ...state, current: 0, phase: 'score', pending: [], board: LINES, ...change }
}

const claim = (type: string): Action => ({ type: 'claimFountain', cardId: `fountain-${type}` })

describe('fountain cards', () => {
  it('are six: four of each type in a straight line, 3 each', () => {
    expect(FOUNTAIN_CARDS).toHaveLength(6)
    FOUNTAIN_CARDS.forEach((card, i) => {
      expect(card.reputation).toBe(3)
      expect(card.pattern.map((cell) => cell.type)).toEqual(Array(4).fill(DRAGON_TYPES[i]))
    })
    const square: Board = { '0,0': [meat], '1,0': [meat], '0,1': [meat], '1,1': [meat] }
    expect(canScore(square, FOUNTAIN_CARDS[2])).toBe(false)
    expect(canScore(LINES, FOUNTAIN_CARDS[2])).toBe(true)
  })
})

describe('the fountain, with two players', () => {
  it('opens beside the board with all six cards up, and six artisans fewer in the bag', () => {
    const state = createInitialState(3, { mode: 'fountain' })
    expect(state.fountain).toEqual({ at: null, cards: FOUNTAIN_CARDS, pile: [], kept: [null, null], claimed: false })
    expect(state.bag).toHaveLength(24)
    for (const type of DRAGON_TYPES) expect(state.bag.filter((t) => t.kind === 'single' && t.type === type)).toHaveLength(3)
    expect(state.extras).toHaveLength(6)
  })

  it('is claimed in SCORE only, by four in a line, and goes to the scored cards', () => {
    const state = scoring('fountain')
    expect(offered(state, 'claimFountain')).toEqual([claim('meat')])
    const playing: GameState = { ...createGame(3, { mode: 'fountain' }), board: LINES }
    expect(offered(playing, 'claimFountain')).toEqual([])

    const after = applyAction(state, claim('meat'))
    expect(after.players[0].scored.map((c) => c.id)).toEqual(['fountain-meat'])
    expect(bankedReputation(after.players[0])).toBe(3)
    expect(after.fountain?.cards).toHaveLength(5)
    expect(kinds(after)).toEqual(['moveFountain'])
  })

  it('one a turn, and the next player may claim again', () => {
    const both: Board = { ...LINES, '-2,1': [iron], '-1,1': [iron], '0,1': [iron], '1,1': [iron] }
    const state = scoring('fountain', { board: both })
    expect(offered(state, 'claimFountain')).toEqual([claim('meat'), claim('iron')])
    let after = applyAction(state, claim('meat'))
    after = applyAction(after, { type: 'moveFountain', to: { q: 0, r: -2 } })
    // the irons still stand in their line, and wait for the next turn
    expect(offered(after, 'claimFountain')).toEqual([])
    const next = applyAction(after, { type: 'endTurn' })
    expect(offered({ ...next, phase: 'score', pending: [] }, 'claimFountain')).toEqual([claim('iron')])
  })

  it('comes onto the board with the first card claimed, on any space of it', () => {
    const claimed = applyAction(scoring('fountain'), claim('meat'))
    expect(claimed.fountain?.at).toBeNull()
    expect(offered(claimed, 'moveFountain')).toHaveLength(19)
    expect(applyAction(claimed, { type: 'moveFountain', to: CENTER }).fountain?.at).toEqual(CENTER)
  })

  it('goes to any space but the one it is on', () => {
    const state = scoring('fountain', { fountain: { ...createGame(3, { mode: 'fountain' }).fountain!, at: CENTER } })
    const moves = offered(applyAction(state, claim('meat')), 'moveFountain') as Extract<Action, { type: 'moveFountain' }>[]
    expect(moves).toHaveLength(18)
    expect(moves.some((move) => hexEq(move.to, CENTER))).toBe(false)
  })

  it('on an empty space returns nothing, and the next turn draws', () => {
    let state = applyAction(scoring('fountain'), claim('meat'))
    const bag = state.bag.length
    state = applyAction(state, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(state.pending).toEqual([])
    expect(state.bag).toHaveLength(bag)
    expect(state.fountain?.kept).toEqual([null, null])
  })

  it('on a stack returns all but the one its owner keeps, and that one opens their next turn instead of a draw', () => {
    const stack: Token[] = [single('bread'), single('plant'), single('crystal')]
    let state = applyAction(scoring('fountain', { board: { ...LINES, '0,-2': stack } }), claim('meat'))
    const bag = state.bag.length
    state = applyAction(state, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(state.pending).toEqual([{ kind: 'fountainKeep', tokens: stack }])
    expect(topOf(state.board, { q: 0, r: -2 })).toBeUndefined()

    state = applyAction(state, { type: 'fountainKeep', index: 1 })
    expect(state.bag).toHaveLength(bag + 2)
    expect(state.fountain?.kept).toEqual([single('plant'), null])

    // the other player's turn draws as ever
    state = applyAction(state, { type: 'endTurn' })
    expect(state.current).toBe(1)
    expect(state.bag).toHaveLength(bag + 1)
    state = timeOut(state)

    const before = state
    expect(before.current).toBe(0)
    expect(before.pending).toEqual([{ kind: 'place', token: single('plant'), fireUpAllowed: true }])
    expect(before.fountain?.kept).toEqual([null, null])
    expect(before.log.at(-1)?.action).toEqual({ type: 'playKept', token: single('plant') })
  })

  it('on a lone token keeps it, with nothing to choose', () => {
    let state = applyAction(scoring('fountain', { board: { ...LINES, '0,-2': [single('bread')] } }), claim('meat'))
    state = applyAction(state, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(state.pending).toEqual([])
    expect(state.fountain?.kept[0]).toEqual(single('bread'))
  })

  it('moved before a card is scored, it can take the card away: the order is the player’s', () => {
    const [you, them] = createGame(3).players
    const state = scoring('fountain', { players: [{ ...you, hand: [shop('line-iron')] }, them] })
    expect(offered(state, 'scoreCard')).toHaveLength(1)
    let after = applyAction(state, claim('meat'))
    after = applyAction(after, { type: 'moveFountain', to: { q: -1, r: 2 } })
    expect(offered(after, 'scoreCard')).toEqual([])
  })
})

describe('the space it stands on', () => {
  const at: Hex = { q: 1, r: 0 }
  const blocked = (pending: GameState['pending'], board: Board): GameState => {
    const state = createGame(3, { mode: 'fountain' })
    return { ...state, board, pending, fountain: { ...state.fountain!, at } }
  }

  it('takes no token: placed, moved, shifted', () => {
    const board: Board = { '0,0': [single('iron')], '0,1': [meat] }
    const to = (state: GameState) =>
      legalActions(state).flatMap((a) => ('to' in a ? [key(a.to as Hex)] : a.type === 'place' ? [key(a.at)] : []))
    for (const pending of [
      { kind: 'place', token: meat, fireUpAllowed: true },
      { kind: 'meat', at: { q: 0, r: 0 } },
      { kind: 'iron', at: { q: 0, r: 0 }, movesLeft: 2, movedTo: [] },
    ] as GameState['pending']) {
      const targets = to(blocked([pending], board))
      expect(targets.length).toBeGreaterThan(0)
      expect(targets).not.toContain(key(at))
    }
  })

  it('is neighbour to no ability and part of no line', () => {
    const state = blocked([{ kind: 'potion' }], { '0,0': [meat], '2,0': [meat], '-1,0': [meat] })
    expect(JSON.stringify(legalActions(state).filter((a) => a.type === 'potionSwap'))).not.toContain('"q":1,"r":0')
    expect(canScore(state.board, shop('line-meat'))).toBe(false)
    expect(wouldComplete(state.board, shop('line-meat'), at, meat)).toBe(true)
    expect(wouldComplete(state.board, shop('line-meat'), at, meat, at)).toBe(false)
  })
})

describe('solo', () => {
  it('has one player, one fountain card up and five down, and the fountain in the middle', () => {
    const state = createInitialState(3, { mode: 'solo' })
    expect(state.current).toBe(0)
    expect(state.players[1]).toEqual({ hand: [], scored: [], coins: 0, coinSpentThisTurn: false })
    expect(state.deck).toHaveLength(40)
    expect(state.bag).toHaveLength(24)
    expect(state.fountain?.cards).toHaveLength(1)
    expect(state.fountain?.pile).toHaveLength(5)
    expect(hexEq(state.fountain!.at!, CENTER)).toBe(true)
    const orders = new Set(Array.from({ length: 20 }, (_, seed) => createInitialState(seed, { mode: 'solo' }).fountain!.cards[0].id))
    expect(orders.size).toBeGreaterThan(3)
  })

  it('hides the pile: a guess at it has the cards left, in any order', () => {
    const state = createGame(3, { mode: 'solo' })
    const view = toPlayerView(state, 0)
    expect(view.fountain).toMatchObject({ pileCount: 5 })
    expect('pile' in view.fountain!).toBe(false)
    const guesses = new Set(Array.from({ length: 10 }, (_, seed) => JSON.stringify(determinize(view, seed).state.fountain!.pile.map((c) => c.id))))
    expect(guesses.size).toBeGreaterThan(1)
    for (const guess of guesses) expect((JSON.parse(guess) as string[]).sort()).toEqual(state.fountain!.pile.map((c) => c.id).sort())
  })

  it('a turn with a card completed gives another for free', () => {
    const state = scoring('solo', { players: [{ hand: [shop('line-meat'), shop('tri-plant')], scored: [], coins: 3, coinSpentThisTurn: true }, createGame(3, { mode: 'solo' }).players[1]] })
    expect(offered(state, 'endTurn')).toEqual([])
    expect(offered(state, 'buyTurn')).toHaveLength(1)
    const scored = applyAction(state, { type: 'scoreCard', cardId: 'line-meat' })
    expect(offered(scored, 'buyTurn')).toEqual([])
    const next = applyAction(scored, { type: 'endTurn' })
    expect(next.current).toBe(0)
    expect(next.phase).toBe('play')
    expect(next.players[0]).toMatchObject({ coins: 3, coinSpentThisTurn: false })
    expect(next.players[0].hand).toHaveLength(2)
    expect(next.solo).toEqual({ earned: false })
  })

  it('a fountain card counts, and the next one is turned up only after the fountain has moved', () => {
    const base = createGame(3, { mode: 'solo' })
    const pile = FOUNTAIN_CARDS.filter((c) => c.id !== 'fountain-meat')
    const state = scoring('solo', { fountain: { ...base.fountain!, at: CENTER, cards: [FOUNTAIN_CARDS[2]], pile } })
    const claimed = applyAction(state, claim('meat'))
    expect(claimed.solo).toEqual({ earned: true })
    expect(claimed.fountain?.cards).toEqual([])
    const moved = applyAction(claimed, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(moved.fountain?.cards).toEqual([pile[0]])
    expect(moved.fountain?.pile).toEqual(pile.slice(1))
    // it was seen: the move cannot be taken back
    expect(undoTarget([state, claimed, moved])).toBeNull()
    expect(offered(moved, 'endTurn')).toHaveLength(1)
  })

  it('without one, a coin buys the next turn, and it can be bought in a turn that spent one on cards', () => {
    let state = scoring('solo')
    state = applyAction(state, { type: 'spendCoin' })
    state = applyAction(state, offered(state, 'coinDiscard')[0])
    expect(state.players[0].coins).toBe(2)
    expect(offered(state, 'spendCoin')).toEqual([])
    const next = applyAction(state, { type: 'buyTurn' })
    expect(next.players[0].coins).toBe(1)
    expect(next.phase).toBe('play')
  })

  it('without one and without coins, ending the turn loses the game', () => {
    const start = scoring('solo')
    const state: GameState = { ...start, players: [{ ...start.players[0], coins: 0 }, start.players[1]] }
    expect(offered(state, 'buyTurn')).toEqual([])
    const ended = applyAction(state, { type: 'endTurn' })
    expect(ended.phase).toBe('ended')
    expect(winner(ended)).toBe(1)
    expect(winnerOfView(toPlayerView(ended, 0))).toBe(1)
  })

  const last = (change: Partial<GameState> = {}) => {
    const base = createGame(3, { mode: 'solo' })
    const claimed = FOUNTAIN_CARDS.filter((c) => c.id !== 'fountain-meat')
    return scoring('solo', {
      fountain: { ...base.fountain!, at: CENTER, cards: [FOUNTAIN_CARDS[2]], pile: [] },
      players: [{ hand: [shop('line-iron'), shop('tri-plant')], scored: claimed, coins: 2, coinSpentThisTurn: false }, base.players[1]],
      ...change,
    })
  }

  it('the sixth fountain card wins, at the end of its turn: what is left to score still scores', () => {
    let state = applyAction(last(), claim('meat'))
    state = applyAction(state, { type: 'moveFountain', to: { q: 0, r: -2 } })
    expect(state.phase).toBe('score')
    state = applyAction(state, { type: 'scoreCard', cardId: 'line-iron' })
    state = applyAction(state, { type: 'endTurn' })
    expect(state.phase).toBe('ended')
    expect(winner(state)).toBe(0)
    expect(finalScore(state.players[0], state)).toBe(6 * 3 + 3 + 2)
  })

  it('out of tokens or cards, the turn is finished and the game is over: won only with all six', () => {
    for (const ranOut of [{ endTriggered: true }, { endTriggered: true, deck: [] }]) {
      const state = last(ranOut)
      // no next turn to pay for
      expect(offered(state, 'buyTurn')).toEqual([])
      const lost = applyAction(state, { type: 'endTurn' })
      expect(lost.phase).toBe('ended')
      expect(lost.players[0].coins).toBe(2)
      expect(winner(lost)).toBe(1)

      let won = applyAction(state, claim('meat'))
      won = applyAction(won, { type: 'moveFountain', to: { q: 0, r: -2 } })
      expect(winner(applyAction(won, { type: 'endTurn' }))).toBe(0)
    }
  })

  it('the last card drawn to refill the hand ends it too', () => {
    const start = scoring('solo')
    const state: GameState = { ...start, deck: [shop('tri-plant')], players: [{ ...start.players[0], hand: [shop('line-meat'), shop('tri-iron')] }, start.players[1]] }
    const ended = applyAction(applyAction(state, { type: 'scoreCard', cardId: 'line-meat' }), { type: 'endTurn' })
    expect(ended.phase).toBe('ended')
    expect(winner(ended)).toBe(1)
  })

  it('undo never goes back into the turn before, though it is the same player’s', () => {
    const state = scoring('solo')
    const next = applyAction(state, { type: 'buyTurn' })
    expect(undoTarget([state, next])).toBeNull()
    // nor when that turn opens with a kept token and draws nothing
    const kept: GameState = { ...state, fountain: { ...state.fountain!, kept: [meat, null] } }
    expect(undoTarget([kept, applyAction(kept, { type: 'buyTurn' })])).toBeNull()
  })

  it('a timed out turn hands on one turn, not every turn to the end', () => {
    let state = createGame(3, { mode: 'solo' })
    state = timeOut(state)
    expect(state.log.filter((entry) => entry.action.type === 'timeOut')).toHaveLength(1)
    expect(state.log.filter((entry) => entry.action.type === 'endTurn')).toHaveLength(1)
  })
})
