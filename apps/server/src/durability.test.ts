import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { legalActions, nextInt, toPlayerView } from '@dcv/engine'
import type { GameState, Seat } from '@dcv/engine'
import { FUSE_MS, ONLINE_MODES, TURN_MS } from '@dcv/protocol'
import type { OnlineMode, ServerMessage } from '@dcv/protocol'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { replay } from './matchLog.js'
import type { Outbound, Room } from './room.js'
import { IDLE_MS, Rooms } from './rooms.js'
import { FileStore, readLines } from './store.js'
import type { FileStoreOptions } from './store.js'

let dir: string
let time: { now: number }
let seeds: number
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'dcv-rooms-'))
  time = { now: 1_000_000 }
  seeds = 1
})
afterEach(() => rmSync(dir, { recursive: true, force: true }))

/** A server's rooms, on the disk. Another over the same folder is that server started again after being killed. */
function boot(options: FileStoreOptions = {}) {
  const lines: string[] = []
  const store = new FileStore(dir, { log: (line) => lines.push(line), ...options })
  const rooms = new Rooms({ store, now: () => time.now, newSeed: () => seeds++, log: (line) => lines.push(line) })
  const restored = rooms.restore()
  return { rooms, restored, lines, only: () => rooms.get(readdirSync(join(dir, 'rooms'))[0].replace('.jsonl', ''))! }
}

/** Two people at a table: A opened it and B came. */
function table(server: ReturnType<typeof boot>, mode: OnlineMode = 'standard') {
  const room = server.rooms.create(time.now, undefined, mode)!
  const tokens = ['A', 'B'].map((client) => {
    const seated = room.sit(client).find(({ to, message }) => to === client && message.type === 'seated')
    return (seated!.message as Extract<ServerMessage, { type: 'seated' }>).token
  }) as [string, string]
  return { room, tokens }
}

/** What the room really holds: for a test, which is held against it. */
const stateOf = (room: Room): GameState => room['state']
const clockOf = (room: Room) => room['clock']!
const mover = (room: Room) => (stateOf(room).current === 0 ? 'A' : 'B')
const last = (out: Outbound[], to: string, type: ServerMessage['type']) =>
  out.filter((each) => each.to === to && each.message.type === type).pop()?.message as never as Record<string, never>
const codes = (out: Outbound[]) => out.flatMap(({ message }) => (message.type === 'error' ? [message.code] : []))

/** Moves at random, with a takeback here and there and now and then a turn run out, `count` of them or to the end. */
function play(room: Room, count = Infinity, seed = 99): void {
  let rng = seed
  const roll = (bound: number) => {
    const drawn = nextInt(rng, bound)
    rng = drawn.rng
    return drawn.value
  }
  for (let i = 0; i < count && stateOf(room).phase !== 'ended'; i++) {
    time.now += 1 + roll(2000)
    const who = mover(room)
    if (roll(40) === 0) {
      time.now = clockOf(room).deadline
      room.tick()
    } else if (roll(12) === 0 && room['undoable']) expect(codes(room.undo(who))).toEqual([])
    else {
      const moves = legalActions(stateOf(room))
      expect(codes(room.act(who, moves[roll(moves.length)]))).toEqual([])
    }
  }
}

const logOf = (room: Room, folder = 'rooms') => {
  const name = readdirSync(join(dir, folder)).find((each) => each.includes(room.id))!
  return readLines(readFileSync(join(dir, folder, name))).records
}

describe('a match on the disk', () => {
  it.each(ONLINE_MODES)('replays from its seed and its plays to the very bytes it ended in: %s', (mode) => {
    const { room } = table(boot(), mode)
    play(room)
    expect(stateOf(room).phase).toBe('ended')

    const records = logOf(room)
    expect(records.filter((record) => record.t === 'match')).toEqual([{ t: 'match', game: 0, seed: 1, config: { mode }, at: 1_000_000 }])
    const [{ state }] = replay(records)
    expect(JSON.stringify(state)).toBe(JSON.stringify(stateOf(room)))
  })

  it('is only ever added to', () => {
    const { room } = table(boot())
    const path = join(dir, 'rooms', `${room.id}.jsonl`)
    let before = readFileSync(path, 'utf8')
    for (let i = 0; i < 30; i++) {
      play(room, 1, i)
      const after = readFileSync(path, 'utf8')
      expect(after.startsWith(before)).toBe(true)
      before = after
    }
  })

  it('is there before anybody hears of it', () => {
    let written = ''
    const server = boot({
      write: (fd, bytes, offset) => {
        written += bytes.toString('utf8', offset)
        return writeSync(fd, bytes, offset)
      },
    })
    const { room } = table(server)
    const who = mover(room)
    const move = legalActions(stateOf(room))[0]
    const out = room.act(who, move, { id: 1, on: 0 })
    expect(out.length).toBeGreaterThan(0)
    expect(JSON.parse(written.trim().split('\n').pop()!)).toEqual({ t: 'action', seat: stateOf(room).current, action: move, id: 1, at: time.now })
  })
})

describe('a server started again', () => {
  it.each(ONLINE_MODES)('has the room back as it was, at any moment of it, and plays on to the same end: %s', (mode) => {
    const { tokens } = table(boot(), mode)
    for (let i = 0; i < 400; i += 1) {
      const before = boot().only()
      before.rejoin('A', tokens[0])
      before.rejoin('B', tokens[1])
      if (stateOf(before).phase === 'ended') break
      play(before, 1 + (i % 7), i)

      const after = boot().only()
      expect(JSON.stringify(stateOf(after))).toBe(JSON.stringify(stateOf(before)))
      expect(after['undoable']).toBe(before['undoable'])
      expect(after['rev']).toBe(before['rev'])
      expect(after.connectedCount()).toBe(0)
    }
    expect(stateOf(boot().only()).phase).toBe('ended')
  })

  it('lets both players back with the tokens they had, each to their own view', () => {
    const { room, tokens } = table(boot(), 'fancy')
    play(room, 20)
    const state = stateOf(room)

    const again = boot()
    expect(again.restored).toBe(1)
    const back = again.only()
    for (const [seat, client] of [[0, 'a2'], [1, 'b2']] as const) {
      const out = back.rejoin(client, tokens[seat])
      expect(last(out, client, 'seated')).toMatchObject({ seat, room: room.id })
      expect(last(out, client, 'view').view).toEqual(toPlayerView(state, seat))
    }
    expect(codes(back.rejoin('C', 'some other token'))).toEqual(['bad-token'])
  })

  // found by the chaos harness: a seat was put back at a table whose first game had been skipped, and the room was lost
  it('has a room back in the middle of a rematch', () => {
    const { room, tokens } = table(boot())
    play(room)
    room.rematch('A')
    room.rematch('B')
    play(room, 15)
    expect(room['gameNumber']).toBe(1)

    const again = boot()
    expect(again.lines).toEqual([])
    expect(JSON.stringify(stateOf(again.only()))).toBe(JSON.stringify(stateOf(room)))
    expect(again.only()['rev']).toBe(room['rev'])
    expect(last(again.only().rejoin('A', tokens[0]), 'A', 'view').game).toBe(1)
    expect(replay(logOf(room))).toHaveLength(2)
  })

  it('starts the rematch both had asked for, when it went down between the asking and the game', () => {
    const { room } = table(boot())
    play(room)
    room.rematch('A')
    const path = join(dir, 'rooms', `${room.id}.jsonl`)
    const asked = readFileSync(path)
    room.rematch('B')
    // all of B's asking, and half of the game that came of it
    const whole = readFileSync(path)
    const line = whole.indexOf('\n', asked.length) + 1
    writeFileSync(path, whole.subarray(0, line + 20))

    const back = boot().only()
    expect(back['gameNumber']).toBe(1)
    expect(stateOf(back).phase).not.toBe('ended')
    expect(replay(logOf(room))).toHaveLength(2)
    expect(boot().only()['gameNumber']).toBe(1)
  })

  it('does not let back a player who had left', () => {
    const { room, tokens } = table(boot())
    play(room, 5)
    room.leave('B', time.now)
    const back = boot().only()
    expect(codes(back.rejoin('B', tokens[1]))).toEqual(['left'])
    expect(back.rejoin('A', tokens[0]).map(({ message }) => message.type)).toContain('opponentLeft')
  })

  it('still waits for the second player, and still finds a first who never heard of their seat', () => {
    const before = boot()
    const room = before.rooms.create(time.now)!
    room.sit('A', 'session-a')
    const again = boot()
    const back = again.only()
    expect(back.started).toBe(false)
    expect(again.rooms.openedAs('session-a')).toBe(back)
    expect(last(back.sit('A2', 'session-a'), 'A2', 'seated')).toMatchObject({ seat: 0 })
    expect(last(back.sit('B', 'session-b'), 'B', 'seated')).toMatchObject({ seat: 1 })
  })

  it('does not take up a room nobody ever sat in, and lets go of one left for half an hour', () => {
    const before = boot()
    before.rooms.create(time.now)
    const { room } = table(before)
    const again = boot()
    expect(again.restored).toBe(1)
    expect(readdirSync(join(dir, 'closed'))).toHaveLength(1)

    time.now += IDLE_MS - 1
    expect(again.rooms.sweep(time.now)).toEqual([])
    time.now += 1
    expect(again.rooms.sweep(time.now).map(({ id }) => id)).toEqual([room.id])
    expect(readdirSync(join(dir, 'rooms'))).toEqual([])
    // over, and still there to be read
    expect(logOf(room, 'closed')[0]).toMatchObject({ t: 'room', room: room.id })
    expect(boot().restored).toBe(0)
  })
})

describe('a log that is not whole', () => {
  it('loses the line the server died in the middle of, and nothing else', () => {
    const { room, tokens } = table(boot())
    play(room, 10)
    const path = join(dir, 'rooms', `${room.id}.jsonl`)
    const good = readFileSync(path)
    const state = JSON.stringify(stateOf(room))

    writeFileSync(path, Buffer.concat([good, Buffer.from('{"t":"action","seat":0,"act')]))
    const again = boot()
    expect(again.lines).toEqual([`room ${room.id}: dropped an unfinished line at the end of its log`])
    expect(JSON.stringify(stateOf(again.only()))).toBe(state)

    // and what comes next begins on a line of its own
    again.only().rejoin('A', tokens[0])
    again.only().rejoin('B', tokens[1])
    play(again.only(), 10)
    expect(JSON.stringify(stateOf(boot().only()))).toBe(JSON.stringify(stateOf(again.only())))
  })

  // found by the chaos harness: half of a room's very first line was taken for damage, and put aside
  it('is taken up wherever it was cut, down to the first byte', () => {
    const { room } = table(boot())
    play(room, 3)
    const path = join(dir, 'rooms', `${room.id}.jsonl`)
    const whole = readFileSync(path)
    const lines = (bytes: Buffer) => readLines(bytes).records
    for (let cut = 0; cut <= whole.length; cut++) {
      writeFileSync(path, whole.subarray(0, cut))
      const kept = lines(whole.subarray(0, cut))
      const again = boot()
      expect(again.lines.filter((line) => !line.includes('dropped an unfinished line'))).toEqual([])
      expect(again.restored).toBe(kept.some((record) => record.t === 'seat') ? 1 : 0)
      if (again.restored) expect(JSON.stringify(stateOf(again.only()))).toBe(JSON.stringify(replay(kept)[0].state))
    }
    expect(readdirSync(join(dir, 'broken'))).toEqual([])
  })

  it('is put aside when it makes no sense, and costs the other rooms nothing', () => {
    const server = boot()
    const { room: broken } = table(server)
    const { room: fine } = table(server)
    play(broken, 10)
    const path = join(dir, 'rooms', `${broken.id}.jsonl`)
    const lines = readFileSync(path, 'utf8').split('\n')
    writeFileSync(path, [...lines.slice(0, 4), 'not a record', ...lines.slice(5)].join('\n'))

    const again = boot()
    expect(again.restored).toBe(1)
    expect(again.rooms.get(fine.id)).toBeDefined()
    expect(again.lines.join()).toContain(`room ${broken.id} could not be rebuilt`)
    expect(readdirSync(join(dir, 'broken'))).toHaveLength(1)
    expect(readdirSync(join(dir, 'rooms'))).toEqual([`${fine.id}.jsonl`])
  })
})

describe('a disk that takes nothing', () => {
  it('has the move refused rather than made and forgotten, and takes it when it can again', () => {
    let full = false
    const server = boot({
      write: (fd, bytes, offset) => {
        if (!full) return writeSync(fd, bytes, offset)
        // half a line fits, and then no more does
        if (offset === 0) return writeSync(fd, bytes, 0, 12)
        throw new Error('ENOSPC: no space left on device')
      },
    })
    const { room } = table(server)
    const path = join(dir, 'rooms', `${room.id}.jsonl`)
    const [before, bytes, who] = [stateOf(room), readFileSync(path), mover(room)]
    const move = legalActions(before)[0]

    full = true
    const out = room.act(who, move, { id: 1, on: 0 })
    expect(codes(out)).toEqual(['not-saved'])
    expect(last(out, who, 'view').rev).toBe(0)
    expect(stateOf(room)).toBe(before)
    expect(readFileSync(path)).toEqual(bytes)
    expect(server.rooms.create(time.now)).toBeNull()
    // a turn running out is tried again at the next look
    time.now += TURN_MS
    expect(server.rooms.tick().timedOut).toEqual([])

    full = false
    expect(codes(room.act(who, move, { id: 2, on: 0 }))).toEqual([])
    expect(JSON.stringify(stateOf(boot().only()))).toBe(JSON.stringify(stateOf(room)))
  })
})

describe('the turn clock over a restart', () => {
  const left = (room: Room) => clockOf(room).deadline - time.now

  it('does not run while the server is down, and does while it is up with nobody moving', () => {
    const server = boot()
    table(server)
    time.now += 60_000
    server.rooms.tick()
    time.now += 10 * 60_000
    expect(left(boot().only())).toBe(TURN_MS - 60_000)
  })

  // found by the chaos harness: the second restart did not know of the time the first had given back
  it('gives the time back for every restart, with no move made in between', () => {
    const first = boot()
    table(first)
    first.rooms.tick()
    for (let i = 1; i <= 5; i++) {
      time.now += 50_000
      const server = boot()
      expect(left(server.only())).toBe(TURN_MS - (i - 1) * 10_000)
      server.rooms.tick()
      time.now += 10_000
      server.rooms.tick()
    }
  })

  // found by the chaos harness: a server that restarted more often than a turn is long never ended a game whose player had gone
  it('runs out in the end, however often the server restarts', () => {
    const { tokens } = table(boot())
    let restarts = 0
    for (; restarts < 60; restarts++) {
      const server = boot()
      const room = server.only()
      if (stateOf(room).phase === 'ended') break
      room.rejoin('A', tokens[0])
      for (let i = 0; i < 60; i++) {
        time.now += 1000
        server.rooms.tick()
      }
    }
    expect(restarts).toBeLessThan(60)
  })

  it('leaves at least a fuse: there is a connection to get back first', () => {
    const server = boot()
    table(server)
    time.now += TURN_MS - 10
    server.rooms.tick()
    time.now += 5000
    expect(left(boot().only())).toBe(FUSE_MS)
  })
})

describe('what was heard from whom', () => {
  it('outlives a restart: a move made and never answered is not made again, nor refused', () => {
    const { room, tokens } = table(boot())
    const seat = stateOf(room).current as Seat
    const who = mover(room)
    const move = legalActions(stateOf(room))[0]
    room.act(who, move, { id: 1, on: 0 })
    const state = JSON.stringify(stateOf(room))

    const back = boot().only()
    expect(last(back.rejoin(who, tokens[seat]), who, 'seated').acked).toBe(1)
    expect(back.turnstile(who, 1)).toBe('had')
    expect(back.turnstile(who, 2)).toBe('next')
    expect(back.turnstile(who, 3)).toBe('early')
    expect(JSON.stringify(stateOf(back))).toBe(state)
  })
})
