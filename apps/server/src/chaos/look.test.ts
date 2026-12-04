import { legalActions } from '@dcv/engine'
import { describe, expect, it } from 'vitest'
import type { LogRecord } from '../matchLog.js'
import { Room } from '../room.js'
import { keepPositions, look } from './look.js'

keepPositions()

describe('the positions a room is held against', () => {
  // it cried desync over a server killed as a rematch began: a game that is over is not played again, and was looked at all the same
  it('are the same of a room read back as of the room there was, in a rematch too', () => {
    const records: LogRecord[] = []
    const given = { newToken: () => 'token', newSeed: () => 8, now: () => 0 }
    const room = new Room('1', 7, given.newToken, 0, undefined, given.newSeed, given.now, { journal: (lines) => records.push(...lines) })
    room.sit('A')
    room.sit('B')
    const move = () => room.act(room['state'].current === 0 ? 'A' : 'B', legalActions(room['state'])[0])
    move()
    move()
    room.forfeit('A')
    const ended = look(room, 2)
    room.rematch('A')
    room.rematch('B')
    const again = () => Room.rebuild(records, { ...given, journal: () => {} })

    expect(ended.positions.map(({ rev, ended: over }) => [rev, over])).toEqual([[3, true]])
    expect(look(room, 2).positions.map(({ rev, game }) => [rev, game])).toEqual([[3, 0], [4, 1]])
    // what there was of the first game is not there to be asked about any more
    expect(look(again(), 2).positions).toEqual(look(room, 3).positions)

    move()
    expect(look(again(), 3).positions).toEqual(look(room, 3).positions)
  })
})
