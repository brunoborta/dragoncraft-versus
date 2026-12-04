import { FANCIES, applyAction, canScore, createGame, legalActions, nextInt, topOf } from '@dcv/engine'
import type { Fancy, GameState } from '@dcv/engine'
import { afterEach, describe, expect, it } from 'vitest'
import { canSetFancies, loadDebugFancies, nextScores, saveDebugFancies, withFancies, withHeld, withNextScorable } from './debug.js'

const game = (first: Fancy, second: Fancy, seed = 4) => createGame(seed, { mode: 'fancy', fancies: [first, second] })
const picks = (state: GameState) => state.fancy?.picks.map((pick) => pick.fancy)
const cards = (state: GameState) => state.deck.length + state.players.reduce((sum, p) => sum + p.hand.length + p.scored.length, 0)
const buddies = (state: GameState) => JSON.stringify([state.bag, state.board, state.pending]).split('"buddy"').length - 1

describe('withFancies', () => {
  it('ends the draft with the two, the same game as if they had been picked', () => {
    const drafting = createGame(4, { mode: 'fancy' })
    const set = withFancies(drafting, ['trinity', 'oracle'])
    expect({ ...set, log: [] }).toEqual({ ...game('trinity', 'oracle'), log: [] })
    // with one picked already, the first player is still first
    const one = applyAction(drafting, { type: 'pickFancy', fancy: 'flair' })
    expect(withFancies(one, ['trinity', 'oracle']).current).toBe(drafting.current)
  })

  it('in a game going on, what a fancy brings to the table comes and goes with it', () => {
    let state = game('flair', 'taylor')
    state = withFancies(state, ['trinity', 'buddy'])
    expect(picks(state)).toEqual(['trinity', 'buddy'])
    expect(state.players.map((player) => player.hand.length)).toEqual([3, 3])
    expect(buddies(state)).toBe(1)
    state = withFancies(state, ['oracle', 'sterling'])
    expect(state.players.map((player) => player.hand.length)).toEqual([2, 2])
    expect(state.fancy?.faceUp).toBe(2)
    expect(state.bag.some((token) => token.kind === 'buddy')).toBe(false)
    expect(cards(state)).toBe(42)
  })

  it('waits while cards are being drawn or a fancy is being used, and is nothing without fancies', () => {
    const state = game('flair', 'oracle')
    for (const action of [{ type: 'spendCoin' }, { type: 'useFancy', fancy: 'flair' }] as const) {
      const open = applyAction(state, action)
      expect(canSetFancies(open)).toBe(false)
      expect(withFancies(open, ['trinity', 'buddy'])).toBe(open)
    }
    const standard = createGame(4)
    expect(withFancies(standard, ['trinity', 'buddy'])).toBe(standard)
  })

  it('changed over and over, a game stays whole and plays to its end', () => {
    for (let seed = 0; seed < 10; seed++) {
      let state = game('flair', 'taylor', seed)
      let rng = seed
      const random = (count: number) => {
        const drawn = nextInt(rng, count)
        rng = drawn.rng
        return drawn.value
      }
      for (let step = 0; state.phase !== 'ended'; step++) {
        expect(step).toBeLessThan(3000)
        if (step % 7 === 0) {
          const first = random(8)
          state = withFancies(state, [FANCIES[first], FANCIES[(first + 1 + random(7)) % 8]])
          expect(cards(state)).toBe(42)
          expect(buddies(state)).toBeLessThanOrEqual(1)
        }
        const actions = legalActions(state)
        state = applyAction(state, actions[random(actions.length)])
      }
    }
  })
})

describe('withNextScorable', () => {
  it('makes the next card one the board completes at any moment of a game, and a Starburst then scores it', () => {
    let fromDeck = 0
    let laid = 0
    for (let seed = 0; seed < 12; seed++) {
      let state = createGame(seed, { mode: 'fancy', fancies: ['starburst', 'taylor'] })
      let rng = seed
      while (state.phase !== 'ended') {
        const made = withNextScorable(state)
        if (state.deck.length > 0) {
          expect(nextScores(made.state)).toBe(true)
          expect(canScore(made.state.board, made.state.deck[0])).toBe(true)
          expect(made.state.deck.map((card) => card.id).sort()).toEqual(state.deck.map((card) => card.id).sort())
          for (const stack of Object.values(made.state.board)) expect(stack.length).toBeLessThanOrEqual(3)
          // the token an open question is about is still the one on top
          const asked = state.pending.at(-1)
          if (asked?.kind === 'mayFireUp') expect(topOf(made.state.board, asked.at)).toEqual(topOf(state.board, asked.at))
          if (made.laid) laid += 1
          else if (made.state !== state) fromDeck += 1
        }
        if (legalActions(made.state).some((action) => action.type === 'useFancy' && action.fancy === 'starburst')) {
          const seat = made.state.current
          const used = applyAction(made.state, { type: 'useFancy', fancy: 'starburst' })
          expect(used.players[seat].scored).toHaveLength(made.state.players[seat].scored.length + 1)
        }
        const actions = legalActions(state)
        const drawn = nextInt(rng, actions.length)
        rng = drawn.rng
        state = applyAction(state, actions[drawn.value])
      }
    }
    // both ways were needed: by moving a card up, and by putting tokens down
    expect(fromDeck).toBeGreaterThan(50)
    expect(laid).toBeGreaterThan(50)
  })
})

it('Buddy can be held, like any token', () => {
  const state = withHeld(game('buddy', 'flair'), 'buddy')
  expect(state.pending.at(-1)).toMatchObject({ kind: 'place', token: { kind: 'buddy' } })
})

describe('the pair kept on the device', () => {
  afterEach(() => localStorage.clear())
  it('comes back, until it is let go; anything else stored there is no pair', () => {
    saveDebugFancies(['flair', 'oracle'])
    expect(loadDebugFancies()).toEqual(['flair', 'oracle'])
    saveDebugFancies(null)
    expect(loadDebugFancies()).toBeNull()
    for (const bad of ['nonsense', '["flair"]', '["flair","flair"]', '["flair","nobody"]']) {
      localStorage.setItem('dcv:debug-fancies', bad)
      expect(loadDebugFancies()).toBeNull()
    }
  })
})
