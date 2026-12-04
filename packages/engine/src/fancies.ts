import { drawMany, returnToBag } from './bag.js'
import { canReceive, heightAt, moveTop, occupiedHexes } from './board.js'
import { openDraws } from './draws.js'
import { BOARD, hexEq } from './hex.js'
import { replacePlayer } from './players.js'
import { nextInt } from './rng.js'
import { blockedHex, hasFancy } from './rules.js'
import { tokenId } from './tokens.js'
import { ACTIVE_FANCIES } from './types.js'
import type { Action, ActiveFancy, GameState, Hex, LogEntry, Pending } from './types.js'

/**
 * Spends the turn's coin: on two cards or on an active fancy, it is the same
 * coin and the same once a turn. With Sterling it is flipped, and heads comes
 * back to its owner — the turn's coin is spent all the same.
 */
export function payCoin(state: GameState, action: Action): GameState {
  const player = state.players[state.current]
  const log: LogEntry[] = [...state.log, { seat: state.current, action }]
  const sterling = hasFancy(state, 'sterling')
  const flip = sterling ? nextInt(state.rng, 2) : null
  const kept = flip?.value === 0
  if (flip) log.push({ seat: state.current, action: { type: 'coinFlip', heads: kept } })
  return {
    ...state,
    rng: flip ? flip.rng : state.rng,
    players: replacePlayer(state.players, state.current, {
      ...player,
      coins: kept ? player.coins : player.coins - 1,
      coinSpentThisTurn: true,
    }),
    log,
  }
}

function flairMoves(state: GameState): Action[] {
  const actions: Action[] = []
  const to = BOARD.filter((hex) => canReceive(state.board, hex, blockedHex(state)))
  for (const from of occupiedHexes(state.board)) {
    for (const hex of to) if (!hexEq(from, hex)) actions.push({ type: 'flairMove', from, to: hex })
  }
  return actions
}

/** Whether a fancy would do anything right now. Whether there is a coin for it is the engine's question. */
function usable(state: GameState, fancy: ActiveFancy): boolean {
  const top = state.pending[state.pending.length - 1]
  switch (fancy) {
    case 'precious':
      // a token in hand to give back, and something in the bag to take for it
      return top?.kind === 'place' && state.bag.length > 0
    case 'starburst':
      return state.deck.length > 0
    case 'flair':
      return flairMoves(state).length > 0
    case 'taylor':
      return state.bag.length > 0 || state.extras.length > 0
  }
}

/** The active fancies a coin could buy now. */
export function fancyActions(state: GameState): Action[] {
  return ACTIVE_FANCIES.filter((fancy) => hasFancy(state, fancy) && usable(state, fancy)).map((fancy) => ({
    type: 'useFancy',
    fancy,
  }))
}

/**
 * A fancy may be used with a decision open under it: a token not yet fired up,
 * an ability half resolved. What it does can then carry off the very token the
 * decision is about, or bury it. So the decisions below are told which level
 * of the stack their token stands at, and from there on are kept up with it
 * (`follow`). Outside a fancy nothing moves under an open decision, and none
 * of them needs to know.
 */
function standOn(state: GameState): Pending[] {
  return state.pending.map((pending) => {
    if (!('at' in pending) || pending.height !== undefined) return pending
    // an iron may already have shifted one token on top of itself
    const above = pending.kind === 'iron' && pending.movedTo.some((hex) => hexEq(hex, pending.at)) ? 1 : 0
    return { ...pending, height: heightAt(state.board, pending.at) - above }
  })
}

type Step = { from: Hex; fromHeight: number; to: Hex; toHeight: number }

/** The open decisions after tokens moved: each keeps to the token it is about. */
export function follow(pending: readonly Pending[], steps: readonly Step[]): Pending[] {
  return pending.map((entry) => {
    if (!('at' in entry) || entry.height === undefined) return entry
    let next = entry
    const own = steps.find((step) => hexEq(step.from, entry.at) && step.fromHeight === entry.height)
    if (own) next = { ...next, at: own.to, height: own.toHeight }
    if (next.kind === 'iron') {
      const movedTo = next.movedTo.map((hex) => steps.find((step) => hexEq(step.from, hex))?.to ?? hex)
      next = { ...next, movedTo }
    }
    return next
  })
}

/** The step `moveTop` takes, for `follow`. `board` is the one before it. */
export function stepOf(board: GameState['board'], from: Hex, to: Hex): Step {
  return { from, fromHeight: heightAt(board, from), to, toHeight: heightAt(board, to) + 1 }
}

export function useFancy(state: GameState, action: Extract<Action, { type: 'useFancy' }>): GameState {
  const paid = { ...payCoin(state, action), pending: standOn(state) }
  const open = (pending: Pending, next: GameState = paid): GameState => ({ ...next, pending: [...next.pending, pending] })

  switch (action.fancy) {
    case 'precious': {
      const top = paid.pending[paid.pending.length - 1]
      if (!top || top.kind !== 'place') throw new Error('precious without a token in hand')
      const returned = returnToBag({ ...paid, pending: paid.pending.slice(0, -1) }, [top.token])
      return open({ kind: 'preciousPick', fireUpAllowed: top.fireUpAllowed }, returned)
    }
    case 'starburst':
      return openDraws(paid, 1, 'starburst')
    case 'flair':
      return open({ kind: 'flair' })
    case 'taylor': {
      const drawn = drawMany(paid, 2)
      const log: LogEntry[] = drawn.tokens.map((token) => ({ seat: state.current, action: { type: 'draw', token } }))
      return open({ kind: 'taylorPick', tokens: drawn.tokens }, { ...drawn.state, log: [...drawn.state.log, ...log] })
    }
  }
}

/** The moves of the decisions the fancies open, or null when `pending` is not one of them. */
export function fancyPendingActions(state: GameState, pending: Pending): Action[] | null {
  switch (pending.kind) {
    case 'preciousPick':
      return [...new Set(state.bag.map(tokenId))].sort().map((token) => ({ type: 'preciousPick', token }))
    case 'flair':
      return flairMoves(state)
    case 'taylorPick':
      return pending.tokens.map((_, index) => ({ type: 'taylorPick', index }))
    default:
      return null
  }
}

export function reduceFancy(state: GameState, action: Action): GameState | null {
  const top = state.pending[state.pending.length - 1]
  const rest = state.pending.slice(0, -1)
  const log: LogEntry[] = [...state.log, { seat: state.current, action }]
  switch (action.type) {
    case 'useFancy':
      return useFancy(state, action)
    case 'preciousPick': {
      if (!top || top.kind !== 'preciousPick') throw new Error('preciousPick outside a preciousPick pending')
      const index = state.bag.findIndex((token) => tokenId(token) === action.token)
      return {
        ...state,
        // searched, not drawn: a token went in for the one that comes out, so the bag is never emptied by it
        bag: state.bag.filter((_, i) => i !== index),
        pending: [...rest, { kind: 'place', token: state.bag[index], fireUpAllowed: top.fireUpAllowed }],
        log,
      }
    }
    case 'flairMove':
      return {
        ...state,
        board: moveTop(state.board, action.from, action.to),
        pending: follow(rest, [stepOf(state.board, action.from, action.to)]),
        log,
      }
    case 'taylorPick': {
      if (!top || top.kind !== 'taylorPick') throw new Error('taylorPick outside a taylorPick pending')
      const returned = returnToBag(state, top.tokens.filter((_, i) => i !== action.index))
      return {
        ...returned,
        pending: [...rest, { kind: 'place', token: top.tokens[action.index], fireUpAllowed: true }],
        log,
      }
    }
    default:
      return null
  }
}
