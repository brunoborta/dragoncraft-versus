import { BUDDY, DECK, FOUNTAIN_CARDS, applyAction, canScore, createGame, legalActions, moveTop, nextInt, single, toPlayerView, wouldComplete, BOARD, DRAGON_TYPES } from '@dcv/engine'
import type { Board, GameMode, GameState, Hex } from '@dcv/engine'
import { describe, expect, it } from 'vitest'
import { createStrategy } from './index.js'
import { missingScan, outlookScan, scanBoard, servesScan } from './patterns.js'
import { playMode } from './playMode.js'
import type { Difficulty } from './types.js'

/**
 * A few games of each, enough to notice a level that cannot play a mode. The
 * long runs are `npm run selfplay`: fifty games apiece or as many as asked for.
 */
describe('every level plays every mode', () => {
  const games: [Difficulty, number][] = [
    ['easy', 12],
    ['medium', 12],
    ['hard', 1],
  ]
  const modes: GameMode[] = ['fancy', 'fountain', 'fancy-fountain', 'solo']
  it.each(modes.flatMap((mode) => games.map(([level, count]) => [mode, level, count] as const)))(
    '%s, %s: %i games with no illegal move, none endless, each replaying to the same bytes',
    (mode, level, count) => {
      for (let seed = 900; seed < 900 + count; seed++) expect(playMode(mode, [level, level], seed).state.phase).toBe('ended')
    },
    300_000,
  )
})

describe('the fast matcher, on what the modes add', () => {
  it('agrees with the engine on four in a line, on Buddy and on the fountain’s space', () => {
    let rng = 8
    const random = (n: number) => {
      const drawn = nextInt(rng, n)
      rng = drawn.rng
      return drawn.value
    }
    let served = 0
    for (let round = 0; round < 150; round++) {
      const blocked: Hex = BOARD[random(BOARD.length)]
      const board: Board = {}
      for (const hex of BOARD) {
        if (hex === blocked || random(5) === 0) continue
        // two types only, so that fours in a line do turn up
        board[`${hex.q},${hex.r}`] = Array.from({ length: 1 + random(3) }, () => (random(9) === 0 ? BUDDY : single(DRAGON_TYPES[random(2)])))
      }
      const scan = scanBoard(board, blocked)
      for (const card of [...FOUNTAIN_CARDS, ...DECK]) {
        const now = canScore(board, card)
        const close = !now && BOARD.some((hex) => wouldComplete(board, card, hex, BUDDY, blocked))
        if (now && card.pattern.length === 4) served += 1
        expect(servesScan(scan, card), card.id).toBe(now)
        expect(missingScan(scan, card) === 0, card.id).toBe(now)
        expect(missingScan(scan, card) === 1, card.id).toBe(close)
        if (card.pattern.length === 3) expect(outlookScan(scan, card), card.id).toBe(now ? 'ready' : close ? 'close' : 'far')
      }
    }
    expect(served).toBeGreaterThan(20)
  })
})

describe('judgement', () => {
  const meat = single('meat')
  /** A Flair away from a line of three in hand: the token to move is somewhere on the board. */
  const oneMove = (): GameState => {
    const state = createGame(4, { mode: 'fancy', fancies: ['flair', 'trinity'] })
    const card = DECK.find((c) => c.id === 'line-meat')!
    return {
      ...state,
      current: 0,
      phase: 'score',
      pending: [],
      board: { '-2,0': [meat], '-1,0': [meat], '2,-2': [meat], '2,0': [single('plant')] },
      // every card still somewhere, as a guess at the hidden ones has to find them
      deck: DECK.filter((c) => c !== card && !state.players[1].hand.some((held) => held.id === c.id)),
      players: [{ ...state.players[0], hand: [card] }, state.players[1]],
    }
  }

  it.each(['medium', 'hard'] as const)('%s buys a Flair that finishes a card, and makes the move that does', (level) => {
    const strategy = createStrategy(level)
    let state = oneMove()
    const bought = strategy.chooseAction(toPlayerView(state, 0), legalActions(state), 3)
    expect(bought.action).toEqual({ type: 'useFancy', fancy: 'flair' })
    state = applyAction(state, bought.action)
    const moved = strategy.chooseAction(toPlayerView(state, 0), legalActions(state), bought.rng).action
    if (moved.type !== 'flairMove') throw new Error('expected the move')
    expect(canScore(moveTop(state.board, moved.from, moved.to), state.players[0].hand[0])).toBe(true)
  })

  it.each(['medium', 'hard'] as const)('%s trades a token that does nothing for the one that finishes a card', (level) => {
    const start = createGame(4, { mode: 'fancy', fancies: ['precious', 'trinity'] })
    const card = DECK.find((c) => c.id === 'line-meat')!
    let state: GameState = {
      ...start,
      current: 0,
      pending: [{ kind: 'place', token: single('plant'), fireUpAllowed: true }],
      board: { '-2,0': [meat], '-1,0': [meat], '2,-2': [single('plant')] },
      deck: DECK.filter((c) => c !== card && !start.players[1].hand.some((held) => held.id === c.id)),
      players: [{ ...start.players[0], hand: [card] }, start.players[1]],
    }
    const strategy = createStrategy(level)
    let rng = 3
    for (const expected of [{ type: 'useFancy', fancy: 'precious' }, { type: 'preciousPick' }, { type: 'place' }]) {
      const chosen = strategy.chooseAction(toPlayerView(state, 0), legalActions(state), rng)
      rng = chosen.rng
      expect(chosen.action).toMatchObject(expected)
      state = applyAction(state, chosen.action)
    }
    expect(canScore(state.board, card)).toBe(true)
  })

  it.each(['easy', 'medium', 'hard'] as const)('%s claims a fountain card that is there to claim', (level) => {
    const start = createGame(4, { mode: 'fountain' })
    const state: GameState = {
      ...start,
      current: 0,
      phase: 'score',
      pending: [],
      board: { '-2,1': [meat], '-1,1': [meat], '0,1': [meat], '1,1': [meat], '2,-2': [single('plant')] },
    }
    const { action } = createStrategy(level).chooseAction(toPlayerView(state, 0), legalActions(state), 3)
    expect(action).toEqual({ type: 'claimFountain', cardId: 'fountain-meat' })
  })
})
