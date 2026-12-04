import { DECK, FOUNTAIN_CARDS } from './cards.js'
import { CENTER, INNER_RING, key } from './hex.js'
import { pick, shuffle } from './rng.js'
import { HAND_SIZE, MODE_PARTS, handSize, hasFancy } from './rules.js'
import { ALL_TOKENS, BUDDY, fireUpRank, single, tokenId } from './tokens.js'
import {
  DRAGON_TYPES,
  type Board,
  type FancyPick,
  type GameConfig,
  type GameState,
  type PlayerState,
  type RngState,
  type Seat,
  type Token,
} from './types.js'

export { HAND_SIZE } from './rules.js'

export const STARTING_COINS = 3

/** One artisan of each type. Used twice: starting board and extra tokens. */
export function oneOfEach(): Token[] {
  return DRAGON_TYPES.map(single)
}

function emptyPlayer(): PlayerState {
  return { hand: [], scored: [], coins: STARTING_COINS, coinSpentThisTurn: false }
}

/** Removes one instance of each given token, compared by type identity. */
function removeTokens(pool: readonly Token[], remove: readonly Token[]): Token[] {
  const out = [...pool]
  for (const token of remove) {
    const index = out.findIndex((t) => tokenId(t) === tokenId(token))
    if (index === -1) throw new Error(`token ${tokenId(token)} is not in the pool`)
    out.splice(index, 1)
  }
  return out
}

/**
 * Each player draws a token; the higher one on the Fire Up Chart goes first.
 * A dual counts as the higher of its 2 types and beats a single on a tie.
 * A genuine tie: both return their tokens and draw again.
 */
function determineFirstPlayer(bag: readonly Token[], seed: RngState): { seat: Seat; rng: RngState } {
  let rng = seed
  for (let attempt = 0; attempt < 50; attempt++) {
    const a = pick(bag, rng)
    rng = a.rng
    const b = pick(bag.filter((_, i) => i !== a.index), rng)
    rng = b.rng

    const rankA = fireUpRank(a.item)
    const rankB = fireUpRank(b.item)
    if (rankA !== rankB) return { seat: rankA < rankB ? 0 : 1, rng }

    const dualA = a.item.kind === 'dual'
    const dualB = b.item.kind === 'dual'
    if (dualA !== dualB) return { seat: dualA ? 0 : 1, rng }
  }
  return { seat: 0, rng }
}

/** The standard game's setup, which every mode starts from. */
function standardState(seed: RngState): GameState {
  let rng = seed

  const placed = shuffle(oneOfEach(), rng)
  rng = placed.rng
  const board: Board = {}
  INNER_RING.forEach((hex, i) => {
    board[key(hex)] = [placed.items[i]]
  })

  const extras = oneOfEach()
  const bag = removeTokens(ALL_TOKENS, [...placed.items, ...extras])

  const shuffled = shuffle(DECK, rng)
  rng = shuffled.rng

  const players: [PlayerState, PlayerState] = [
    { ...emptyPlayer(), hand: shuffled.items.slice(0, HAND_SIZE) },
    { ...emptyPlayer(), hand: shuffled.items.slice(HAND_SIZE, HAND_SIZE * 2) },
  ]
  const deck = shuffled.items.slice(HAND_SIZE * 2)

  const first = determineFirstPlayer(bag, rng)
  rng = first.rng

  return {
    rng,
    board,
    bag,
    extras,
    extrasAdded: false,
    deck,
    players,
    current: first.seat,
    phase: 'play',
    pending: [],
    endTriggered: false,
    log: [],
  }
}

/**
 * Fancies chosen, the cards are dealt: three each with Trinity, and Oracle
 * turns up the head of the deck. Buddy goes into the bag only now, after the
 * first player was drawn for: it is on no chart that could rank it.
 */
export function openFancies(state: GameState, picks: FancyPick[]): GameState {
  if (!state.fancy) throw new Error('this game has no fancies')
  const variant = { fancy: { picks } }
  const size = handSize(variant)
  const deck = state.deck.slice(size * 2)
  return {
    ...state,
    bag: hasFancy(variant, 'buddy') ? [...state.bag, BUDDY] : state.bag,
    deck,
    players: [
      { ...state.players[0], hand: state.deck.slice(0, size) },
      { ...state.players[1], hand: state.deck.slice(size, size * 2) },
    ],
    fancy: { picks, faceUp: hasFancy(variant, 'oracle') ? Math.min(2, deck.length) : 0 },
  }
}

/**
 * State right after setup, before the first token is drawn.
 * `createGame` (Task 8) is what opens the turn.
 *
 * A standard game is exactly `standardState`. The modes change it after the
 * fact, part by part, so nothing they add can reach it. The same seed puts the
 * same six tokens on the same spaces, and the same player first, in every mode
 * with two of them.
 */
export function createInitialState(seed: RngState, config: GameConfig = { mode: 'standard' }): GameState {
  let state = standardState(seed)
  if (config.mode === 'standard') return state
  const parts = MODE_PARTS[config.mode]
  state = { ...state, mode: config.mode }

  if (parts.fountain) {
    const order = shuffle(FOUNTAIN_CARDS, state.rng)
    state = {
      ...state,
      // six more artisans, one of each, out of the game
      bag: removeTokens(state.bag, oneOfEach()),
      // solo shuffles the cards and turns up one; with two players all six lie open
      rng: parts.solo ? order.rng : state.rng,
      fountain: {
        // on the board from the start only when there is nobody to race to it
        at: parts.solo ? CENTER : null,
        cards: parts.solo ? order.items.slice(0, 1) : [...FOUNTAIN_CARDS],
        pile: parts.solo ? order.items.slice(1) : [],
        kept: [null, null],
        claimed: false,
      },
    }
  }

  if (parts.solo) {
    const [you, nobody] = state.players
    state = {
      ...state,
      current: 0,
      // the other seat's cards were never dealt, and it has no coins
      deck: [...nobody.hand, ...state.deck],
      players: [you, { ...nobody, hand: [], coins: 0 }],
      solo: { earned: false },
    }
  }

  if (parts.fancy) {
    // nothing is dealt before the fancies are chosen
    const deck = [...state.players[0].hand, ...state.players[1].hand, ...state.deck]
    const [a, b] = state.players
    state = { ...state, deck, players: [{ ...a, hand: [] }, { ...b, hand: [] }], fancy: { picks: [], faceUp: 0 } }
    if (config.fancies) {
      const [first, second] = config.fancies
      if (first === second) throw new Error('the two fancies must be different')
      state = openFancies(state, [
        { seat: state.current, fancy: first },
        { seat: (1 - state.current) as Seat, fancy: second },
      ])
    }
  }

  return state
}
