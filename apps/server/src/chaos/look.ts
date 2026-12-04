import { createHash } from 'node:crypto'
import { legalActions, toPlayerView, undoTarget } from '@dcv/engine'
import type { GameState } from '@dcv/engine'
import type { LogRecord } from '../matchLog.js'
import { Room } from '../room.js'

/** A position the table has been in, as each seat should see it: digests, to be compared and not read. */
export type Position = {
  rev: number
  game: number
  ended: boolean
  /** Of `toPlayerView` for each seat. */
  views: [string, string]
  /** Of the moves on offer to each seat. */
  offers: [string, string]
  canUndo: [boolean, boolean]
  /** The decision waiting to be made, for choosing when to do harm. */
  deciding: string | null
}

/** What a room really is, as the server has it: what the two players are held against. */
export type Look = {
  /** Every position since the one asked about, the last being where the table stands. */
  positions: Position[]
  rev: number
  started: boolean
  connected: [boolean, boolean]
  wants: [boolean, boolean]
  left: [boolean, boolean]
  clock: { seat: 0 | 1; deadline: number; startedAt: number } | null
}

export const digest = (value: unknown) => createHash('md5').update(JSON.stringify(value)).digest('base64')

const seats = [0, 1] as const

/*
 * The harness is the one reader allowed past the door: it holds what the room
 * sends against what the room has. One message can move a table twice, and
 * what was between is seen too, so each room's last few positions are kept as
 * it takes them.
 */
type Taken = { rev: number; game: number; history: readonly GameState[] }
const taken = new WeakMap<Room, Taken[]>()
const KEPT = 8

/** From now on. Once, and before there is any room. */
export function keepPositions(): void {
  const rooms = Room.prototype as unknown as { take: (record: LogRecord) => void; takeAll: (records: readonly LogRecord[], lastUp: number) => void }
  const { take, takeAll } = rooms
  rooms.take = function (this: Room, record: LogRecord) {
    take.call(this, record)
    const known = taken.get(this) ?? []
    const rev = this['rev']
    if (known.length > 0 && known[known.length - 1].rev === rev) known.pop()
    known.push({ rev, game: this['gameNumber'], history: this['history'] })
    if (known.length > KEPT) known.shift()
    taken.set(this, known)
  }
  rooms.takeAll = function (this: Room, records: readonly LogRecord[], lastUp: number) {
    takeAll.call(this, records, lastUp)
    // the games before the last are not played again, and what was taken of them is nowhere the table ever was
    taken.set(this, (taken.get(this) ?? []).filter(({ game }) => game === this['gameNumber']))
  }
}

function position({ rev, game, history }: Taken): Position {
  const state = history[history.length - 1]
  const ended = state.phase === 'ended'
  const offer = (seat: 0 | 1) => (state.current === seat && !ended ? legalActions(state) : [])
  const undoable = !ended && undoTarget(history) !== null
  return {
    rev,
    game,
    ended,
    views: [digest(toPlayerView(state, 0)), digest(toPlayerView(state, 1))],
    offers: [digest(offer(0)), digest(offer(1))],
    canUndo: [undoable && state.current === 0, undoable && state.current === 1],
    deciding: state.pending[state.pending.length - 1]?.kind ?? null,
  }
}

export function look(room: Room, since: number): Look {
  const clock = room['clock']
  return {
    positions: (taken.get(room) ?? []).filter(({ rev }) => rev > since).map(position),
    rev: room['rev'],
    started: room.started,
    connected: seats.map((seat) => room['seats'][seat]?.client != null) as [boolean, boolean],
    wants: [...room['wantsRematch']],
    left: [...room['left']],
    clock: clock && { seat: clock.seat, deadline: clock.deadline, startedAt: clock.startedAt },
  }
}
