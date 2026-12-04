import type { Dice } from './dice.js'

/** Everything that is done to a match, in the order the report has it. */
export const FAULTS = [
  'connection cut, both ends know',
  'connection cut, the server does not know',
  'connection cut, the player does not know',
  'page reloaded, nothing kept but PIN and token',
  'old connection heard after the new one',
  'connection refused, server down',
  'frame lost with its connection',
  'latency spike, 0.5 to 8 s',
  'duplicated on the way to the server',
  'duplicated on the way to a player',
  'reordered on the way to the server',
  'reordered on the way to a player',
  'server killed between messages',
  'server killed before a write',
  'server killed half way through a write',
  'server killed after a write, before the answer',
  'server killed again while starting',
  'move sent to arrive as the clock runs out',
  'turn left to run out',
  'player gave up',
  'player gone for good',
  'stranger at the door',
] as const
export type Fault = (typeof FAULTS)[number]

/** What a match was in the middle of when a player came back with their token, or when the server was killed: the first that fits. */
export const MOMENTS = [
  'between drawing and picking one (Crystal, Taylor, Precious)',
  'mid-chain',
  'within half a second of the clock running out',
  'with a move of theirs unanswered',
  'after the end',
  'any other time',
] as const
export type Moment = (typeof MOMENTS)[number]

export type Count<Name extends string> = Partial<Record<Name, number>>

export function add<Name extends string>(into: Count<Name>, name: Name, by = 1): void {
  into[name] = (into[name] ?? 0) + by
}

/** How bad it is out there, for one match: how likely each thing is, each time it could happen. */
export type Weather = {
  /** The mean trip, one way, in ms. */
  latency: number
  spike: number
  duplicate: number
  overtaken: number
  /** On any message to a player. */
  cut: number
  /** On a view that has them picking from what they drew, and on one in the middle of a chain. */
  cutOnPick: number
  cutInChain: number
  /** On sending a move, and on being shown the end. */
  cutOnMove: number
  cutAfter: number
  /** On coming back: cut before they are heard, and heard all the same when they are already back by another way. */
  cutOnGreeting: number
  /** On a turn: played at its last moment; the player dropped, and back at that moment; slept through. */
  lastMoment: number
  backAtLastMoment: number
  asleep: number
  stranger: number
  /** On a message to the server, on one sent from the middle of a chain or a pick, and on a turn running out. */
  kill: number
  killOnPick: number
  killOnClock: number
}

export function weather(dice: Dice): Weather {
  const storm = dice.pick([0.2, 1, 1, 1, 2.5])
  return {
    latency: dice.pick([5, 40, 40, 120, 300]),
    spike: 0.01 * storm,
    duplicate: 0.04 * storm,
    overtaken: 0.05 * storm,
    cut: 0.004 * storm,
    cutOnPick: 0.12 * storm,
    cutInChain: 0.02 * storm,
    cutOnMove: 0.01 * storm,
    cutAfter: 0.05 * storm,
    cutOnGreeting: 0.04 * storm,
    lastMoment: 0.015 * storm,
    backAtLastMoment: 0.015 * storm,
    asleep: 0.015 * storm,
    stranger: 0.002 * storm,
    kill: 0.001 * storm,
    killOnPick: 0.004 * storm,
    killOnClock: 0.05 * storm,
  }
}
