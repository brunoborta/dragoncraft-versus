import { abilityActions, fireUpAbility, reduceAbility } from './abilities.js'
import { pick } from './rng.js'
import { drawToken } from './bag.js'
import { canReceive, heightAt, pushToken, topOf } from './board.js'
import { BOARD } from './hex.js'
import { scoreableCards } from './scoring.js'
import { drawSources, openDraws, resolveDraw } from './draws.js'
import { fancyActions, fancyPendingActions, payCoin, reduceFancy } from './fancies.js'
import { claimableFountains, fountainPendingActions, fountainsDone, reduceFountain } from './fountain.js'
import { bankCard, replacePlayer } from './players.js'
import { blockedHex, handSize, hasFancy } from './rules.js'
import { createInitialState, openFancies } from './setup.js'
import { abilitiesOf } from './tokens.js'
import { FANCIES } from './types.js'
import type { Action, FancyPick, GameConfig, GameState, LogEntry, Pending, RngState, Seat } from './types.js'

export { drawToken } from './bag.js'
export { replacePlayer } from './players.js'

/** Stable serialization: compares actions regardless of key order. */
function stable(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stable).join(',')}]`
  const obj = value as Record<string, unknown>
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stable(obj[k])}`)
    .join(',')}}`
}

export function actionKey(action: Action): string {
  return stable(action)
}

export class IllegalActionError extends Error {
  constructor(readonly action: Action) {
    super(`illegal action in this state: ${actionKey(action)}`)
    this.name = 'IllegalActionError'
  }
}

export function topPending(state: GameState): Pending | undefined {
  return state.pending[state.pending.length - 1]
}

/** Opens the current player's turn by drawing the token they will place. */
export function beginTurn(state: GameState): GameState {
  const kept = state.fountain?.kept[state.current]
  if (state.fountain && kept) {
    // the token kept from under the fountain is played instead of a new one: nothing leaves the bag
    const [a, b] = state.fountain.kept
    return {
      ...state,
      phase: 'play',
      pending: [{ kind: 'place', token: kept, fireUpAllowed: true }],
      fountain: { ...state.fountain, kept: state.current === 0 ? [null, b] : [a, null] },
      log: [...state.log, { seat: state.current, action: { type: 'playKept', token: kept } }],
    }
  }
  const drawn = drawToken(state)
  if (!drawn.token) return { ...drawn.state, phase: 'score', pending: [] }
  return {
    ...drawn.state,
    phase: 'play',
    pending: [{ kind: 'place', token: drawn.token, fireUpAllowed: true }],
    log: [...drawn.state.log, { seat: state.current, action: { type: 'draw', token: drawn.token } }],
  }
}

export function createGame(seed: RngState, config?: GameConfig): GameState {
  const state = createInitialState(seed, config)
  // fancies come first, chosen one a player, the first player first: then the cards are dealt
  if (state.fancy && state.fancy.picks.length === 0) return { ...state, pending: [{ kind: 'pickFancy' }] }
  return beginTurn(state)
}

function pendingActions(state: GameState, pending: Pending): Action[] {
  if (pending.kind === 'place') {
    return BOARD.filter((hex) => canReceive(state.board, hex, blockedHex(state))).map((at) => ({ type: 'place', at }))
  }
  if (pending.kind === 'mayFireUp') {
    const token = topOf(state.board, pending.at)
    if (!token) throw new Error('mayFireUp on an empty space')
    const actions: Action[] = [{ type: 'skipFireUp' }]
    for (const ability of abilitiesOf(token)) actions.push({ type: 'fireUp', ability })
    return actions
  }
  if (pending.kind === 'coinDiscard') {
    const hand = state.players[state.current].hand
    const actions: Action[] = []
    for (let i = 0; i < hand.length; i++) {
      for (let j = i + 1; j < hand.length; j++) {
        actions.push({ type: 'coinDiscard', cardIds: [hand[i].id, hand[j].id] })
      }
    }
    return actions
  }
  if (pending.kind === 'pickFancy') {
    const taken = state.fancy?.picks ?? []
    return FANCIES.filter((fancy) => !taken.some((pick) => pick.fancy === fancy)).map((fancy) => ({ type: 'pickFancy', fancy }))
  }
  if (pending.kind === 'drawCard') return drawSources(state).map((from) => ({ type: 'drawCard', from }))
  if (pending.kind === 'finishTurn') return []
  const fromAbility =
    abilityActions(state, pending) ?? fancyPendingActions(state, pending) ?? fountainPendingActions(state, pending)
  if (fromAbility) return fromAbility
  throw new Error(`pending with no actions defined: ${pending.kind}`)
}

const SCORING_PHASES = new Set(['score', 'final-score'])

/** Decisions nothing may be bought in the middle of: the draft, what a coin just paid for, and the turn being handed on. */
const NO_COIN: ReadonlySet<Pending['kind']> = new Set([
  'coinDiscard',
  'pickFancy',
  'drawCard',
  'finishTurn',
  'moveFountain',
  'fountainKeep',
])

/**
 * The coin is orthogonal to the pending stack: legal at any time before
 * REFRESH, once per turn — which includes the middle of the PLAY phase, where
 * buying a fresh hand before committing the token is a real option.
 *
 * Guarded where offering it would spend the same coin twice, as while its own
 * discard is still open.
 */
function hasCoin(state: GameState, pending: Pending | undefined): boolean {
  if (pending && NO_COIN.has(pending.kind)) return false
  const player = state.players[state.current]
  return player.coins > 0 && !player.coinSpentThisTurn
}

/**
 * What the turn's coin can buy: two cards, or an active fancy. With an empty
 * deck the cards are not offered: it draws nothing while REFRESH hands the
 * discarded pair straight back, costing a reputation for no change.
 */
function coinActions(state: GameState, pending: Pending | undefined): Action[] {
  if (!hasCoin(state, pending)) return []
  const actions: Action[] = state.deck.length > 0 ? [{ type: 'spendCoin' }] : []
  return state.fancy ? [...actions, ...fancyActions(state)] : actions
}

/**
 * How the turn may end. Solo, a turn that completed no card has to pay for the
 * next one; with nothing to pay it with, ending it is losing. A game whose
 * last turn this is has no next one to pay for.
 */
function endActions(state: GameState): Action[] {
  const owes = state.solo && !state.solo.earned && !state.endTriggered
  if (owes && state.players[state.current].coins > 0) return [{ type: 'buyTurn' }]
  return [{ type: 'endTurn' }]
}

export function legalActions(state: GameState): Action[] {
  if (state.phase === 'ended') return []

  const pending = topPending(state)
  const coin = coinActions(state, pending)
  if (pending) return [...pendingActions(state, pending), ...coin]
  if (!SCORING_PHASES.has(state.phase)) return []

  const actions: Action[] = scoreableCards(state, state.current).map((card) => ({
    type: 'scoreCard',
    cardId: card.id,
  }))
  for (const card of claimableFountains(state)) actions.push({ type: 'claimFountain', cardId: card.id })
  actions.push(...coin)
  actions.push(...endActions(state))
  return actions
}

/** REFRESH: draws up to a full hand, and then hands the turn on. With Oracle the draws are choices. */
function endTurn(state: GameState): GameState {
  if (state.phase === 'final-score') return gameOver(state)
  const missing = handSize(state) - state.players[state.current].hand.length
  return openDraws({ ...state, pending: [{ kind: 'finishTurn' }] }, missing, 'refresh')
}

function gameOver(state: GameState): GameState {
  return {
    ...state,
    phase: 'ended',
    pending: [],
    log: [...state.log, { seat: state.current, action: { type: 'gameOver' } }],
  }
}

function finishTurn(state: GameState): GameState {
  const log: LogEntry[] = [...state.log, { seat: state.current, action: { type: 'endTurn' } }]
  const next = state.solo ? state.current : ((1 - state.current) as Seat)
  let handed: GameState = {
    ...state,
    current: next,
    players: replacePlayer(state.players, next, {
      ...state.players[next],
      coinSpentThisTurn: false,
    }),
    pending: [],
    log,
  }
  if (handed.fountain) handed = { ...handed, fountain: { ...handed.fountain, claimed: false } }
  // only now, the turn over and the hand full, does Oracle turn up what was taken
  if (handed.fancy && hasFancy(handed, 'oracle')) {
    handed = { ...handed, fancy: { ...handed.fancy, faceUp: Math.min(2, handed.deck.length) } }
  }

  if (state.solo) {
    // nobody to give a last chance to: won, out of cards or tokens, or unable to pay for another turn
    if (fountainsDone(state) || state.endTriggered || !state.solo.earned) return gameOver(handed)
    return beginTurn({ ...handed, phase: 'play', solo: { earned: false } })
  }
  if (state.endTriggered) return { ...handed, phase: 'final-score' }
  return beginTurn({ ...handed, phase: 'play' })
}

function reduce(state: GameState, action: Action): GameState {
  switch (action.type) {
    case 'pickFancy': {
      if (!state.fancy) throw new Error('pickFancy in a game with no fancies')
      const picks: FancyPick[] = [...state.fancy.picks, { seat: state.current, fancy: action.fancy }]
      const picked: GameState = {
        ...state,
        current: (1 - state.current) as Seat,
        pending: [{ kind: 'pickFancy' }],
        fancy: { ...state.fancy, picks },
        log: [...state.log, { seat: state.current, action }],
      }
      if (picks.length < 2) return picked
      // both in: back to the first player, whose turn opens on the cards just dealt
      return beginTurn(openFancies({ ...picked, pending: [] }, picks))
    }
    case 'drawCard':
      return resolveDraw({ ...state, log: [...state.log, { seat: state.current, action }] }, action.from)
    case 'place': {
      const pending = topPending(state)
      if (!pending || pending.kind !== 'place') throw new Error('place without a place pending')
      const rest = state.pending.slice(0, -1)
      // Buddy has nothing to fire up, so nothing is asked
      const asks = pending.fireUpAllowed && abilitiesOf(pending.token).length > 0
      return {
        ...state,
        board: pushToken(state.board, action.at, pending.token),
        pending: asks ? [...rest, { kind: 'mayFireUp', at: action.at }] : rest,
        log: [...state.log, { seat: state.current, action }],
      }
    }
    case 'skipFireUp':
      return {
        ...state,
        pending: state.pending.slice(0, -1),
        log: [...state.log, { seat: state.current, action }],
      }
    case 'fireUp': {
      const pending = topPending(state)
      if (!pending || pending.kind !== 'mayFireUp') throw new Error('fireUp outside a mayFireUp pending')
      const popped: GameState = {
        ...state,
        pending: state.pending.slice(0, -1),
        log: [...state.log, { seat: state.current, action }],
      }
      return fireUpAbility(popped, action.ability, pending.at)
    }
    case 'scoreCard':
      return bankCard(state, action.cardId)
    case 'spendCoin': {
      // the discarded cards stay out of the log: they are private information
      const paid = payCoin(state, action)
      return openDraws({ ...paid, pending: [...paid.pending, { kind: 'coinDiscard' }] }, 2, 'coin')
    }
    case 'coinDiscard': {
      const player = state.players[state.current]
      const returned = action.cardIds
        .map((id) => player.hand.find((c) => c.id === id))
        .filter((card): card is NonNullable<typeof card> => card !== undefined)
      if (returned.length !== 2) throw new Error('coinDiscard needs two cards from hand')
      return {
        ...state,
        deck: [...state.deck, ...returned],
        players: replacePlayer(state.players, state.current, {
          ...player,
          hand: player.hand.filter((c) => !action.cardIds.includes(c.id)),
        }),
        pending: state.pending.slice(0, -1),
      }
    }
    case 'buyTurn': {
      const player = state.players[state.current]
      return endTurn({
        ...state,
        solo: { earned: true },
        players: replacePlayer(state.players, state.current, { ...player, coins: player.coins - 1 }),
        log: [...state.log, { seat: state.current, action }],
      })
    }
    case 'endTurn':
      return endTurn(state)
    default: {
      const handled = reduceAbility(state, action) ?? reduceFancy(state, action) ?? reduceFountain(state, action)
      if (handled) return handled
      throw new Error(`action with no reducer: ${action.type}`)
    }
  }
}

/** PLAY ends by itself once the pending stack empties. */
function settle(state: GameState): GameState {
  let current = state
  // A pending with no possible action of its own resolves itself: this is how a
  // plant with no occupied neighbour disappears instead of deadlocking. It has
  // to read the pending's own actions and not `legalActions`, because the coin
  // is always in that list and would keep a targetless pending alive forever.
  while (current.pending.length > 0) {
    const top = current.pending[current.pending.length - 1]
    if (top.kind === 'finishTurn') return finishTurn(current)
    // a token buried by what a fancy did before it was fired up: only the top of a stack acts
    const buried = top.kind === 'mayFireUp' && top.height !== undefined && heightAt(current.board, top.at) !== top.height
    const options = buried ? [] : pendingActions(current, top)
    if (top.kind === 'drawCard' && options.length === 1) {
      // one place to draw from is no decision
      current = resolveDraw(current, drawSources(current)[0])
      continue
    }
    if (options.length > 0) break
    current = { ...current, pending: current.pending.slice(0, -1) }
  }
  if (current.phase === 'play' && current.pending.length === 0) return { ...current, phase: 'score' }
  return current
}

/**
 * The current player's time is up: the turn is played out for them by the
 * rules a slow player loses to, and handed on. Logged first (`timeOut`), so
 * every view can tell a turn played out from one played.
 *
 * - a token in hand goes on a space drawn at random, and is not fired up;
 * - a crystal's pick is drawn at random, and placed the same way;
 * - a coin's discard keeps a pair drawn at random;
 * - an ability waiting on a target (meat, iron, potion, plant, a Flair) is cancelled;
 * - anything else that must be answered is drawn at random;
 * - nothing is scored.
 *
 * Every random choice comes from the game's own generator, so a replay of the
 * log gives the same game.
 */
export function timeOut(state: GameState): GameState {
  if (state.phase === 'ended') throw new Error('the game is already over')
  const seat = state.current
  let current: GameState = { ...state, log: [...state.log, { seat, action: { type: 'timeOut' } }] }
  const random = (actions: Action[]): Action => {
    const drawn = pick(actions, current.rng)
    current = { ...current, rng: drawn.rng }
    return drawn.item
  }
  // a guard against a rule that never lets go: a turn is a handful of steps
  for (let step = 0; step < 100 && current.phase !== 'ended' && current.current === seat; step++) {
    const pending = topPending(current)
    if (!pending) {
      current = settle(endTurn(current))
      // solo, the next turn is the same seat's
      if (current.solo) break
      continue
    }
    switch (pending.kind) {
      case 'place':
      case 'crystalPick':
      case 'coinDiscard':
      case 'pickFancy':
      case 'drawCard':
      case 'preciousPick':
      case 'taylorPick':
      case 'moveFountain':
      case 'fountainKeep':
        current = applyAction(current, random(pendingActions(current, pending)))
        break
      case 'mayFireUp':
        current = applyAction(current, { type: 'skipFireUp' })
        break
      default:
        // meat, iron, potion, plant: what they would have done is not done
        current = settle({ ...current, pending: current.pending.slice(0, -1) })
    }
  }
  return current
}

export function applyAction(state: GameState, action: Action): GameState {
  const key = actionKey(action)
  if (!legalActions(state).some((candidate) => actionKey(candidate) === key)) {
    throw new IllegalActionError(action)
  }
  return settle(reduce(state, action))
}
