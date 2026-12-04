import { describe, expect, it } from 'vitest'
import { MAX_STACK, stackAt } from './board.js'
import { actionKey, applyAction, createGame, legalActions } from './engine.js'
import { CENTER, key } from './hex.js'
import { nextInt, seedFrom } from './rng.js'
import { hasFancy } from './rules.js'
import { winner, winnerOfView } from './scoring.js'
import { createInitialState } from './setup.js'
import { single } from './tokens.js'
import { FANCIES } from './types.js'
import type { Action, Fancy, GameConfig, GameState, Token } from './types.js'
import { determinize, toPlayerView } from './view.js'

/** Every pair of fancies, each one picked first in half of them. */
const PAIRS: [Fancy, Fancy][] = FANCIES.flatMap((a, i) =>
  FANCIES.slice(i + 1).map((b, j): [Fancy, Fancy] => ((i + j) % 2 ? [b, a] : [a, b])),
)

function tokensInPlay(state: GameState): number {
  const onBoard = Object.values(state.board).reduce((sum, stack) => sum + stack.length, 0)
  const open = state.pending.reduce((sum, pending) => {
    if (pending.kind === 'place') return sum + 1
    return 'tokens' in pending ? sum + pending.tokens.length : sum
  }, 0)
  const kept = state.fountain?.kept.filter((token) => token !== null).length ?? 0
  return onBoard + state.bag.length + state.extras.length + open + kept
}

function cardsInPlay(state: GameState): number {
  const held = state.players.reduce((sum, player) => sum + player.hand.length + player.scored.length, 0)
  return state.deck.length + held + (state.fountain ? state.fountain.cards.length + state.fountain.pile.length : 0)
}

function expectSound(state: GameState): void {
  for (const [hex, stack] of Object.entries(state.board)) expect(stack.length, `stack at ${hex}`).toBeLessThanOrEqual(MAX_STACK)
  const drafting = state.fancy !== undefined && state.fancy.picks.length < 2
  expect(tokensInPlay(state)).toBe(42 + (!drafting && hasFancy(state, 'buddy') ? 1 : 0) - (state.fountain ? 6 : 0))
  expect(cardsInPlay(state)).toBe(42 + (state.fountain ? 6 : 0))
  for (const player of state.players) expect(player.coins).toBeGreaterThanOrEqual(0)
  if (state.fountain?.at) expect(stackAt(state.board, state.fountain.at), 'tokens under the fountain').toEqual([])
  if (state.fancy) expect(state.fancy.faceUp).toBeLessThanOrEqual(state.deck.length)

  // what a seat sees is enough to guess a whole game that looks the same to it
  const view = toPlayerView(state, state.current)
  const guess = determinize(view, 5).state
  expect(toPlayerView(guess, state.current)).toEqual(view)
  expect(legalActions(guess).map(actionKey).sort()).toEqual(legalActions({ ...state, bag: view.bag }).map(actionKey).sort())
}

function playOut(start: GameState, seed: number): { state: GameState; moves: Action[] } {
  let state = start
  let rng = seed ^ 0x9e3779b9
  const moves: Action[] = []
  while (state.phase !== 'ended') {
    expectSound(state)
    const actions = legalActions(state)
    expect(actions.length, `no legal action in ${state.phase}`).toBeGreaterThan(0)
    const choice = nextInt(rng, actions.length)
    rng = choice.rng
    const before = JSON.stringify(state)
    const next = applyAction(state, actions[choice.value])
    expect(JSON.stringify(state), 'a move changed the state it was given').toBe(before)
    moves.push(actions[choice.value])
    state = next
    expect(moves.length, 'game did not terminate').toBeLessThan(5000)
  }
  expectSound(state)
  expect(winnerOfView(toPlayerView(state, 0))).toBe(winner(state))
  return { state, moves }
}

/** The same game with only two types of token in it: at random, four in a line then turn up several times a game. */
function withTwoTypes(state: GameState): GameState {
  const recolour = (token: Token): Token =>
    token.kind === 'buddy' ? token : single(token.kind === 'single' && ['bread', 'crystal', 'meat'].includes(token.type) ? 'meat' : 'iron')
  return {
    ...state,
    bag: state.bag.map(recolour),
    extras: state.extras.map(recolour),
    board: Object.fromEntries(Object.entries(state.board).map(([space, stack]) => [space, stack.map(recolour)])),
    pending: state.pending.map((pending) => (pending.kind === 'place' ? { ...pending, token: recolour(pending.token) } : pending)),
  }
}

const claims = (state: GameState) => state.log.filter((entry) => entry.action.type === 'claimFountain').length

describe('whole games, played at random', () => {
  it.each(PAIRS)('fancy, with %s and %s', (first, second) => {
    for (let seed = 0; seed < 6; seed++) playOut(createGame(seed, { mode: 'fancy', fancies: [first, second] }), seed)
  }, 60_000)

  it('fancy, draft and all', () => {
    for (let seed = 0; seed < 20; seed++) playOut(createGame(seed, { mode: 'fancy' }), seed)
  }, 60_000)

  it('fountain', () => {
    for (let seed = 0; seed < 40; seed++) playOut(createGame(seed, { mode: 'fountain' }), seed)
  }, 60_000)

  it('solo', () => {
    for (let seed = 0; seed < 100; seed++) playOut(createGame(seed, { mode: 'solo' }), seed)
  }, 60_000)

  it('the fountain and the fancies together, whichever they are', () => {
    PAIRS.forEach((fancies, seed) => playOut(createGame(seed, { mode: 'fancy-fountain', fancies }), seed))
    for (let seed = 0; seed < 10; seed++) playOut(createGame(seed, { mode: 'fancy-fountain' }), seed)
  }, 60_000)

  it('with fountain cards there to claim, in every mode that has them', () => {
    let claimed = 0
    for (let seed = 0; seed < 30; seed++) {
      claimed += claims(playOut(withTwoTypes(createGame(seed, { mode: 'fountain' })), seed).state)
      claimed += claims(playOut(withTwoTypes(createGame(seed, { mode: 'solo' })), seed).state)
      const both = createGame(seed, { mode: 'fancy-fountain', fancies: PAIRS[seed % PAIRS.length] })
      claimed += claims(playOut(withTwoTypes(both), seed).state)
    }
    expect(claimed).toBeGreaterThan(20)
  }, 60_000)
})

describe('replay', () => {
  const configs: GameConfig[] = [
    { mode: 'fancy' },
    { mode: 'fancy', fancies: ['sterling', 'taylor'] },
    { mode: 'fancy', fancies: ['oracle', 'starburst'] },
    { mode: 'fountain' },
    { mode: 'fancy-fountain' },
    { mode: 'solo' },
  ]

  it.each(configs)('the same seed and moves end in the same bytes: $mode $fancies', (config) => {
    for (let seed = 11; seed < 16; seed++) {
      const { state, moves } = playOut(createGame(seed, config), seed)
      let again = createGame(seed, config)
      // as they would come off a wire or out of a file
      for (const move of JSON.parse(JSON.stringify(moves)) as Action[]) again = applyAction(again, move)
      expect(JSON.stringify(again)).toBe(JSON.stringify(state))
      // and a saved state is as good as the one in memory: nothing in it is lost in writing it down
      expect(JSON.parse(JSON.stringify(state))).toEqual(state)
    }
  })

  /** One game a mode, pinned: a rule or a draw that changes what a recorded game ends in says so here. */
  it.each([
    ['fancy', 21, '165 -17593969'],
    ['fountain', 22, '110 7322173'],
    ['solo', 23, '18 -166454052'],
  ] as const)('a %s game from seed %i ends where it always has', (mode, seed, end) => {
    const { state } = playOut(createGame(seed, { mode }), seed)
    expect(`${state.log.length} ${seedFrom(JSON.stringify(state))}`).toBe(end)
  })
})

describe('every mode from the same seed', () => {
  it('opens on the same six tokens and, with two players, the same one first', () => {
    for (let seed = 0; seed < 30; seed++) {
      const standard = createInitialState(seed)
      for (const mode of ['fancy', 'fountain', 'fancy-fountain', 'solo'] as const) {
        const other = createInitialState(seed, { mode })
        expect(other.board).toEqual(standard.board)
        if (mode !== 'solo') expect(other.current).toBe(standard.current)
      }
    }
  })

  it('only solo opens with the fountain on the board, in the middle', () => {
    const fountain = createGame(1, { mode: 'fountain' })
    expect(fountain.fountain?.at).toBeNull()
    expect(legalActions(fountain)).toContainEqual({ type: 'place', at: CENTER })
    const solo = createGame(1, { mode: 'solo' })
    expect(solo.fountain?.at && key(solo.fountain.at)).toBe(key(CENTER))
    expect(legalActions(solo)).not.toContainEqual({ type: 'place', at: CENTER })
  })
})
