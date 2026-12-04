import { describe, expect, it } from 'vitest'
import { topOf } from './board.js'
import { DECK } from './cards.js'
import { IllegalActionError, applyAction, createGame, legalActions, timeOut } from './engine.js'
import { key } from './hex.js'
import { canScore } from './matcher.js'
import { coinPoints, finalScore, winner } from './scoring.js'
import { BUDDY, abilitiesOf, single, tokenId } from './tokens.js'
import { FANCIES } from './types.js'
import type { Action, Board, DragonType, Fancy, GameState, PlayerState, ShopCard } from './types.js'
import { undoTarget } from './undoFloor.js'
import { determinize, toPlayerView } from './view.js'

/** A game with these two fancies, seat 0 to play. The second is one that does nothing unless a test asks for another. */
function game(first: Fancy, second: Fancy = first === 'buddy' ? 'flair' : 'buddy', seed = 4): GameState {
  const state = createGame(seed, { mode: 'fancy', fancies: [first, second] })
  return { ...state, current: 0 }
}

const card = (id: string): ShopCard => DECK.find((c) => c.id === id)!
const you = (state: GameState): PlayerState => state.players[0]
const kinds = (state: GameState) => state.pending.map((pending) => pending.kind)
const offered = (state: GameState, type: Action['type']) => legalActions(state).filter((action) => action.type === type)
const uses = (state: GameState, fancy: Fancy) => legalActions(state).some((a) => a.type === 'useFancy' && a.fancy === fancy)

function board(tokens: Record<string, DragonType | 'buddy'>): Board {
  return Object.fromEntries(Object.entries(tokens).map(([space, type]) => [space, [type === 'buddy' ? BUDDY : single(type)]]))
}

/** Seat 0 in SCORE, with this board and this hand. */
function scoring(state: GameState, change: { board?: Board; hand?: ShopCard[]; deck?: ShopCard[] } = {}): GameState {
  const hand = change.hand ?? you(state).hand
  return {
    ...state,
    phase: 'score',
    pending: [],
    board: change.board ?? state.board,
    deck: change.deck ?? state.deck,
    players: [{ ...you(state), hand }, state.players[1]],
  }
}

describe('the draft', () => {
  it('asks the first player for a fancy, then the other, and deals only then', () => {
    let state = createGame(9, { mode: 'fancy' })
    const first = state.current
    expect(kinds(state)).toEqual(['pickFancy'])
    expect(offered(state, 'pickFancy')).toHaveLength(FANCIES.length)
    expect(state.players.map((player) => player.hand.length)).toEqual([0, 0])
    // nothing else may be done before the game has begun: the coin waits
    expect(legalActions(state).every((action) => action.type === 'pickFancy')).toBe(true)

    state = applyAction(state, { type: 'pickFancy', fancy: 'flair' })
    expect(state.current).toBe(1 - first)
    expect(offered(state, 'pickFancy')).toHaveLength(FANCIES.length - 1)
    expect(() => applyAction(state, { type: 'pickFancy', fancy: 'flair' })).toThrow(IllegalActionError)

    state = applyAction(state, { type: 'pickFancy', fancy: 'oracle' })
    expect(state.current).toBe(first)
    expect(kinds(state)).toEqual(['place'])
    expect(state.players.map((player) => player.hand.length)).toEqual([2, 2])
    expect(state.fancy?.picks).toEqual([
      { seat: first, fancy: 'flair' },
      { seat: 1 - first, fancy: 'oracle' },
    ])
  })

  it('drafted or given, the same two fancies make the same game', () => {
    let drafted = createGame(9, { mode: 'fancy' })
    drafted = applyAction(drafted, { type: 'pickFancy', fancy: 'trinity' })
    drafted = applyAction(drafted, { type: 'pickFancy', fancy: 'buddy' })
    const given = createGame(9, { mode: 'fancy', fancies: ['trinity', 'buddy'] })
    expect({ ...drafted, log: [] }).toEqual({ ...given, log: [] })
  })

  it('gives both players both fancies, and one player the same twice never', () => {
    const state = game('flair', 'taylor')
    for (const current of [0, 1] as const) {
      expect(uses({ ...state, current }, 'flair')).toBe(true)
      expect(uses({ ...state, current }, 'taylor')).toBe(true)
    }
    expect(() => createGame(1, { mode: 'fancy', fancies: ['flair', 'flair'] })).toThrow()
  })
})

describe('the coin, with active fancies', () => {
  it('buys the two cards or a fancy, and only one of them a turn', () => {
    const state = game('flair', 'taylor')
    expect(offered(state, 'spendCoin')).toHaveLength(1)
    const after = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    expect(you(after).coins).toBe(2)
    expect(offered(after, 'useFancy')).toEqual([])
    expect(offered(after, 'spendCoin')).toEqual([])
  })

  it('offers none without a coin, and none that is not in play', () => {
    const state = game('flair')
    const broke: GameState = { ...state, players: [{ ...you(state), coins: 0 }, state.players[1]] }
    expect(offered(broke, 'useFancy')).toEqual([])
    expect(offered(state, 'useFancy')).toEqual([{ type: 'useFancy', fancy: 'flair' }])
  })

  it('is still there in the last chance to score', () => {
    const state: GameState = { ...scoring(game('flair', 'taylor')), phase: 'final-score', endTriggered: true }
    expect(offered(state, 'useFancy')).toHaveLength(2)
    const precious: GameState = { ...scoring(game('precious', 'starburst')), phase: 'final-score', endTriggered: true }
    expect(offered(precious, 'useFancy')).toEqual([{ type: 'useFancy', fancy: 'starburst' }])
  })
})

describe('Precious', () => {
  it('gives the token in hand back to the bag and takes any other out of it', () => {
    const state: GameState = { ...game('precious'), pending: [{ kind: 'place', token: single('plant'), fireUpAllowed: true }] }
    const open = applyAction(state, { type: 'useFancy', fancy: 'precious' })
    expect(kinds(open)).toEqual(['preciousPick'])
    expect(open.bag).toHaveLength(state.bag.length + 1)

    const after = applyAction(open, { type: 'preciousPick', token: 'bread+crystal' })
    expect(after.pending).toEqual([{ kind: 'place', token: { kind: 'dual', types: ['bread', 'crystal'] }, fireUpAllowed: true }])
    expect(after.bag).toHaveLength(state.bag.length)
    expect(after.bag.map(tokenId)).not.toContain('bread+crystal')
    expect(after.endTriggered).toBe(false)
  })

  it('offers each kind of token once, the one given back among them', () => {
    const state: GameState = { ...game('precious'), bag: [single('meat'), single('meat'), BUDDY], pending: [{ kind: 'place', token: single('plant'), fireUpAllowed: true }] }
    const picks = offered(applyAction(state, { type: 'useFancy', fancy: 'precious' }), 'preciousPick')
    expect(picks.map((action) => (action as { token: string }).token)).toEqual(['buddy', 'meat', 'plant'])
  })

  it('needs one token in hand, ready to place: not a choice of three, not a token already down', () => {
    const state = game('precious')
    expect(uses({ ...state, pending: [{ kind: 'crystalPick', tokens: [single('meat'), single('iron')] }] }, 'precious')).toBe(false)
    expect(uses(scoring(state), 'precious')).toBe(false)
    expect(uses({ ...state, bag: [] }, 'precious')).toBe(false)
  })

  it('keeps to the rule of the token it replaces: a crystal’s is not fired up', () => {
    const state: GameState = { ...game('precious'), pending: [{ kind: 'place', token: single('plant'), fireUpAllowed: false }] }
    let after = applyAction(state, { type: 'useFancy', fancy: 'precious' })
    after = applyAction(after, { type: 'preciousPick', token: 'meat' })
    after = applyAction(after, offered(after, 'place')[0])
    expect(after.phase).toBe('score')
  })
})

describe('Starburst', () => {
  const line = board({ '0,0': 'meat', '1,0': 'meat', '2,0': 'meat' })

  it('draws a card, scores it if the board serves it, and draws one more', () => {
    const state = scoring(game('starburst'), { board: line, deck: [card('line-meat'), card('tri-iron'), card('tri-plant')] })
    const after = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    expect(you(after).scored.map((c) => c.id)).toEqual(['line-meat'])
    expect(you(after).hand.map((c) => c.id)).toEqual([...you(state).hand.map((c) => c.id), 'tri-iron'])
    expect(after.deck).toHaveLength(1)
    expect(you(after).coins).toBe(2)
  })

  it('does it once: a second card the board serves is only a card', () => {
    const meats = board({ '0,0': 'meat', '1,0': 'meat', '2,0': 'meat', '0,1': 'meat' })
    const state = scoring(game('starburst'), { board: meats, deck: [card('line-meat'), card('tri-meat'), card('tri-plant')] })
    const after = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    expect(you(after).scored).toHaveLength(1)
    expect(you(after).hand.at(-1)?.id).toBe('tri-meat')
    expect(after.deck).toHaveLength(1)
  })

  it('draws the one card when it cannot be scored, and a hand above full draws none at the end of the turn', () => {
    const state = scoring(game('starburst'), { board: line, deck: [card('tri-iron'), card('tri-plant'), card('tri-bread')] })
    const after = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    expect(you(after).scored).toEqual([])
    expect(you(after).hand).toHaveLength(3)
    expect(you(applyAction(after, { type: 'endTurn' })).hand).toHaveLength(3)
  })

  it('scores during PLAY too, with the token still in hand', () => {
    const state: GameState = { ...game('starburst'), board: line, deck: [card('line-meat'), card('tri-iron'), card('tri-plant')] }
    const after = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    expect(after.phase).toBe('play')
    expect(kinds(after)).toEqual(['place'])
    expect(you(after).scored).toHaveLength(1)
  })

  it('ends the game when it draws the last card, and is not offered with an empty deck', () => {
    const state = scoring(game('starburst'), { board: line, deck: [card('tri-iron')] })
    expect(applyAction(state, { type: 'useFancy', fancy: 'starburst' }).endTriggered).toBe(true)
    expect(uses(scoring(state, { deck: [] }), 'starburst')).toBe(false)
  })
})

describe('Flair', () => {
  it('moves the top of any stack to any other space with room', () => {
    const state = scoring(game('flair'), { board: { ...board({ '2,0': 'meat' }), '0,0': [single('iron'), single('plant')] } })
    const open = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    const after = applyAction(open, { type: 'flairMove', from: { q: 0, r: 0 }, to: { q: -2, r: 0 } })
    expect(topOf(after.board, { q: -2, r: 0 })).toEqual(single('plant'))
    expect(topOf(after.board, { q: 0, r: 0 })).toEqual(single('iron'))
    expect(after.phase).toBe('score')
  })

  it('never onto a full stack, and never back where it was', () => {
    const full = [single('iron'), single('plant'), single('meat')]
    const state = scoring(game('flair'), { board: { '0,0': full, '1,0': [single('bread')] } })
    const moves = offered(applyAction(state, { type: 'useFancy', fancy: 'flair' }), 'flairMove') as Extract<Action, { type: 'flairMove' }>[]
    expect(moves.some((move) => key(move.to) === '0,0')).toBe(false)
    expect(moves.some((move) => key(move.to) === key(move.from))).toBe(false)
    expect(moves).toHaveLength(18 - 1 + 18)
  })

  it('between two cards: the same token scores both', () => {
    const state = scoring(game('flair'), {
      board: board({ '0,0': 'meat', '1,0': 'meat', '2,0': 'meat', '0,-2': 'iron', '1,-2': 'iron' }),
      hand: [card('line-meat'), card('line-iron-iron-meat')],
    })
    expect(offered(state, 'scoreCard')).toEqual([{ type: 'scoreCard', cardId: 'line-meat' }])
    let after = applyAction(state, { type: 'scoreCard', cardId: 'line-meat' })
    after = applyAction(after, { type: 'useFancy', fancy: 'flair' })
    after = applyAction(after, { type: 'flairMove', from: { q: 2, r: 0 }, to: { q: 2, r: -2 } })
    expect(offered(after, 'scoreCard')).toEqual([{ type: 'scoreCard', cardId: 'line-iron-iron-meat' }])
  })

  it('carries a token off before it is fired up, and the question goes with it', () => {
    const state: GameState = { ...game('flair'), board: board({ '0,0': 'meat' }), pending: [{ kind: 'mayFireUp', at: { q: 0, r: 0 } }] }
    let after = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    after = applyAction(after, { type: 'flairMove', from: { q: 0, r: 0 }, to: { q: 2, r: 0 } })
    expect(after.pending).toMatchObject([{ kind: 'mayFireUp', at: { q: 2, r: 0 } }])
    expect(offered(after, 'fireUp')).toEqual([{ type: 'fireUp', ability: 'meat' }])
  })

  it('buries a token before it is fired up, and it is not asked any more', () => {
    const state: GameState = {
      ...game('flair'),
      board: board({ '0,0': 'meat', '1,0': 'potion' }),
      pending: [{ kind: 'mayFireUp', at: { q: 0, r: 0 } }],
    }
    let after = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    after = applyAction(after, { type: 'flairMove', from: { q: 1, r: 0 }, to: { q: 0, r: 0 } })
    expect(after.pending).toEqual([])
    expect(after.phase).toBe('score')
  })

  it('moves the iron in the middle of its own moves, and it goes on from where it is', () => {
    const state: GameState = {
      ...game('flair'),
      board: board({ '0,0': 'iron', '2,0': 'bread', '-1,0': 'plant' }),
      pending: [{ kind: 'iron', at: { q: 0, r: 0 }, movesLeft: 1, movedTo: [] }],
    }
    let after = applyAction(state, { type: 'useFancy', fancy: 'flair' })
    after = applyAction(after, { type: 'flairMove', from: { q: 0, r: 0 }, to: { q: 1, r: 0 } })
    const from = new Set(offered(after, 'ironMove').map((a) => key((a as Extract<Action, { type: 'ironMove' }>).from)))
    expect([...from]).toEqual(['2,0'])
  })

  it('can be taken back, and so can the coin: nothing was seen', () => {
    const start = game('flair')
    const open = applyAction(start, { type: 'useFancy', fancy: 'flair' })
    const moved = applyAction(open, offered(open, 'flairMove')[0])
    expect(undoTarget([start, open, moved])).toBe(1)
    expect(undoTarget([start, open])).toBe(0)
  })
})

describe('Taylor', () => {
  it('pulls two, keeps one to place and fire up, and returns the other', () => {
    const state = scoring(game('taylor'))
    const open = applyAction(state, { type: 'useFancy', fancy: 'taylor' })
    const top = open.pending[0]
    if (top.kind !== 'taylorPick') throw new Error('expected the pick')
    expect(top.tokens).toHaveLength(2)
    expect(open.bag).toHaveLength(state.bag.length - 2)

    const after = applyAction(open, { type: 'taylorPick', index: 1 })
    expect(after.pending).toEqual([{ kind: 'place', token: top.tokens[1], fireUpAllowed: true }])
    expect(after.bag).toHaveLength(state.bag.length - 1)
    const placed = applyAction(after, offered(after, 'place')[0])
    expect(kinds(placed)).toEqual(abilitiesOf(top.tokens[1]).length > 0 ? ['mayFireUp'] : [])
  })

  it('comes on top of the token in hand, which is still to be placed after it', () => {
    let state = applyAction(game('taylor'), { type: 'useFancy', fancy: 'taylor' })
    expect(kinds(state)).toEqual(['place', 'taylorPick'])
    state = applyAction(state, { type: 'taylorPick', index: 0 })
    expect(kinds(state)).toEqual(['place', 'place'])
  })

  it('with one token in the bag, it pulls that, then one of the extras, and ends the game', () => {
    const state: GameState = { ...scoring(game('taylor')), bag: [single('meat')] }
    const open = applyAction(state, { type: 'useFancy', fancy: 'taylor' })
    expect(open.pending[0]).toMatchObject({ kind: 'taylorPick', tokens: [single('meat'), {}] })
    expect(open.extrasAdded).toBe(true)
    expect(open.endTriggered).toBe(true)
    const dry: GameState = { ...scoring(game('taylor')), bag: [], extras: [], extrasAdded: true }
    expect(uses(dry, 'taylor')).toBe(false)
  })

  it('its token buries one not yet fired up, which is then not asked about', () => {
    const at = { q: 0, r: 0 }
    let state: GameState = { ...game('taylor'), board: board({ '0,0': 'meat' }), pending: [{ kind: 'mayFireUp', at }] }
    state = applyAction(state, { type: 'useFancy', fancy: 'taylor' })
    state = applyAction(state, { type: 'taylorPick', index: 0 })
    state = applyAction(state, { type: 'place', at })
    if (state.pending.length > 1) state = applyAction(state, { type: 'skipFireUp' })
    expect(state.pending).toEqual([])
  })
})

describe('Buddy', () => {
  it('is in the bag only when it is in play', () => {
    const count = (state: GameState) =>
      [...state.bag, ...state.pending.flatMap((p) => (p.kind === 'place' ? [p.token] : []))].filter((t) => t.kind === 'buddy').length
    expect(count(game('buddy'))).toBe(1)
    expect(count(game('flair', 'taylor'))).toBe(0)
    expect(count(createGame(4))).toBe(0)
  })

  it('is wild for each card on its own: one type for one, another for the next', () => {
    const table = board({ '0,0': 'buddy', '1,0': 'meat', '2,0': 'meat', '-1,0': 'iron', '-2,0': 'iron' })
    expect(canScore(table, card('line-meat'))).toBe(true)
    expect(canScore(table, card('line-iron'))).toBe(true)
    const state = scoring(game('buddy'), { board: table, hand: [card('line-meat'), card('line-iron')] })
    const one = applyAction(state, { type: 'scoreCard', cardId: 'line-meat' })
    expect(you(applyAction(one, { type: 'scoreCard', cardId: 'line-iron' })).scored).toHaveLength(2)
  })

  it('has no ability: placed, nothing is asked, and no plant can borrow from it', () => {
    const state: GameState = { ...game('buddy'), pending: [{ kind: 'place', token: BUDDY, fireUpAllowed: true }] }
    expect(applyAction(state, { type: 'place', at: { q: 2, r: 0 } }).phase).toBe('score')

    const plant: GameState = {
      ...game('buddy'),
      board: board({ '0,0': 'plant', '1,0': 'buddy' }),
      pending: [{ kind: 'mayFireUp', at: { q: 0, r: 0 } }],
    }
    expect(applyAction(plant, { type: 'fireUp', ability: 'plant' }).pending).toEqual([])
  })
})

describe('Trinity', () => {
  it('deals three cards each and refills to three', () => {
    const state = game('trinity')
    expect(state.players.map((player) => player.hand.length)).toEqual([3, 3])
    expect(state.deck).toHaveLength(36)
    const short = scoring(state, { hand: you(state).hand.slice(0, 1) })
    expect(you(applyAction(short, { type: 'endTurn' })).hand).toHaveLength(3)
  })

  it('all three may score in one turn', () => {
    const hand = [card('line-meat'), card('tri-meat'), card('line-meat-meat-iron')]
    let state = scoring(game('trinity'), {
      hand,
      board: board({ '0,0': 'meat', '1,0': 'meat', '2,0': 'meat', '0,1': 'meat', '-1,0': 'iron' }),
    })
    for (const { id } of hand) state = applyAction(state, { type: 'scoreCard', cardId: id })
    expect(you(state).scored).toHaveLength(3)
  })

  it('a coin still draws two and puts two back, which leaves three', () => {
    const open = applyAction(game('trinity'), { type: 'spendCoin' })
    expect(you(open).hand).toHaveLength(5)
    expect(you(applyAction(open, offered(open, 'coinDiscard')[0])).hand).toHaveLength(3)
  })
})

describe('Oracle', () => {
  const ids = (state: GameState) => state.deck.map((c) => c.id)

  it('shows both players the two cards at the head of the deck, which are still the deck’s', () => {
    const state = game('oracle')
    for (const seat of [0, 1] as const) {
      const view = toPlayerView(state, seat)
      expect(view.fancy?.faceUp).toEqual(state.deck.slice(0, 2))
      expect(view.deckCount).toBe(38)
      expect(JSON.stringify(view)).not.toContain(`"${state.deck[2].id}"`)
    }
  })

  it('a card drawn is one of the two, or the one under them, and the two are not refilled until the turn is over', () => {
    const state = game('oracle')
    const [first, second, third, fourth, fifth] = ids(state)
    let after = applyAction(state, { type: 'spendCoin' })
    expect(offered(after, 'drawCard')).toHaveLength(3)
    after = applyAction(after, { type: 'drawCard', from: 1 })
    // one shown, one under it
    expect(offered(after, 'drawCard')).toEqual([
      { type: 'drawCard', from: 0 },
      { type: 'drawCard', from: 'deck' },
    ])
    after = applyAction(after, { type: 'drawCard', from: 'deck' })
    expect(you(after).hand.slice(-2).map((c) => c.id)).toEqual([second, third])
    expect(kinds(after)).toEqual(['place', 'coinDiscard'])
    expect(toPlayerView(after, 0).fancy?.faceUp.map((c) => c.id)).toEqual([first])

    after = applyAction(after, offered(after, 'coinDiscard')[0])
    after = applyAction(scoring(after), { type: 'endTurn' })
    expect(after.current).toBe(1)
    expect(toPlayerView(after, 0).fancy?.faceUp.map((c) => c.id)).toEqual([first, fourth])
    expect(ids(after)[2]).toBe(fifth)
  })

  it('REFRESH is a choice too, made before the turn is handed on, and no coin can be spent in it', () => {
    const state = game('oracle', 'flair')
    const short = scoring(state, { hand: you(state).hand.slice(0, 1) })
    const open = applyAction(short, { type: 'endTurn' })
    expect(open.current).toBe(0)
    expect(legalActions(open).map((action) => action.type)).toEqual(['drawCard', 'drawCard', 'drawCard'])
    const after = applyAction(open, { type: 'drawCard', from: 0 })
    expect(after.current).toBe(1)
    expect(you(after).hand).toHaveLength(2)
    expect(after.log.filter((entry) => entry.action.type === 'endTurn')).toHaveLength(1)
  })

  it('turning up the last cards ends nothing; drawing the last of them does', () => {
    const state = game('oracle')
    const three = scoring(state, { hand: you(state).hand.slice(0, 1), deck: state.deck.slice(0, 3) })
    let after = applyAction(three, { type: 'endTurn' })
    after = applyAction(after, { type: 'drawCard', from: 0 })
    // the two left are both face up, and the game goes on
    expect(after.fancy?.faceUp).toBe(2)
    expect(after.endTriggered).toBe(false)
    expect(after.phase).toBe('play')

    // a coin with only those two left draws them both: now there are none
    after = applyAction(after, { type: 'spendCoin' })
    after = applyAction(after, { type: 'drawCard', from: 0 })
    expect(after.endTriggered).toBe(true)
    expect(kinds(after).at(-1)).toBe('coinDiscard')
  })

  it('gives a Starburst its choice, and scores the card chosen', () => {
    const state = scoring(game('oracle', 'starburst'), {
      board: board({ '0,0': 'meat', '1,0': 'meat', '2,0': 'meat' }),
      deck: [card('tri-iron'), card('line-meat'), card('tri-plant'), card('tri-bread')],
    })
    let after = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    after = applyAction(after, { type: 'drawCard', from: 1 })
    expect(you(after).scored.map((c) => c.id)).toEqual(['line-meat'])
    expect(offered(after, 'drawCard')).toHaveLength(2)
    after = applyAction(after, { type: 'drawCard', from: 0 })
    expect(you(after).hand.at(-1)?.id).toBe('tri-iron')
    expect(after.pending).toEqual([])
  })

  it('a guess at the hidden cards keeps the shown ones where they are', () => {
    const state = game('oracle')
    const guess = determinize(toPlayerView(state, 0), 77).state
    expect(guess.deck.slice(0, 2)).toEqual(state.deck.slice(0, 2))
  })

  it('taking a card that was shown can be taken back; one that was not, cannot', () => {
    const state = game('oracle')
    const open = applyAction(state, { type: 'spendCoin' })
    const shown = applyAction(open, { type: 'drawCard', from: 0 })
    const blind = applyAction(open, { type: 'drawCard', from: 'deck' })
    expect(undoTarget([state, open, shown])).toBe(1)
    expect(undoTarget([state, open, blind])).toBeNull()
    // the turn ended, but its card not yet chosen: that can still be thought better of
    const short = scoring(state, { hand: you(state).hand.slice(0, 1) })
    expect(undoTarget([short, applyAction(short, { type: 'endTurn' })])).toBe(0)
  })
})

describe('Sterling', () => {
  it('flips every coin spent: some are kept, some are not, and the turn’s coin is spent either way', () => {
    const kept = new Set<number>()
    for (let seed = 0; seed < 30; seed++) {
      for (const action of [{ type: 'spendCoin' }, { type: 'useFancy', fancy: 'flair' }] as Action[]) {
        const state = game('sterling', 'flair', seed)
        const after = applyAction(state, action)
        const flip = after.log.map((entry) => entry.action).find((entry) => entry.type === 'coinFlip')
        expect(flip).toEqual({ type: 'coinFlip', heads: you(after).coins === 3 })
        expect(offered(after, 'spendCoin')).toEqual([])
        kept.add(you(after).coins)
      }
    }
    expect([...kept].sort()).toEqual([2, 3])
  })

  it('the flip is the seed’s: the same game flips the same', () => {
    const flip = () => applyAction(game('sterling'), { type: 'spendCoin' })
    expect(flip()).toEqual(flip())
  })

  it('coins are worth nothing at the end, and having none is worth 3', () => {
    const state = game('sterling')
    expect([0, 1, 3].map((coins) => coinPoints({ coins }, state))).toEqual([3, 0, 0])
    expect([0, 1, 3].map((coins) => coinPoints({ coins }, game('flair')))).toEqual([0, 1, 3])
    const scored = [card('line-meat')]
    expect(finalScore({ scored, coins: 0 }, state)).toBe(6)
    const ended: GameState = {
      ...state,
      phase: 'ended',
      players: [
        { ...you(state), scored, coins: 0 },
        { ...state.players[1], scored: [card('tri-iron'), card('line-iron-iron-meat')], coins: 3 },
      ],
    }
    expect(winner(ended)).toBe(0)
  })
})

it('a turn that runs out of time is played out in a fancy game too, draft and all', () => {
  for (let seed = 0; seed < 12; seed++) {
    let state = createGame(seed, { mode: 'fancy' })
    for (let turn = 0; state.phase !== 'ended'; turn++) {
      expect(turn).toBeLessThan(200)
      if (turn % 3 === 0 && uses(state, 'taylor')) state = applyAction(state, { type: 'useFancy', fancy: 'taylor' })
      state = timeOut(state)
    }
  }
})
