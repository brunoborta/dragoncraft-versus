import { legalActions, undoTarget } from '@dcv/engine'
import type { GameState } from '@dcv/engine'
import { sessionUrl } from '@dcv/protocol'
import type { Sent, ServerMessage } from '@dcv/protocol'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import type { Room } from './room.js'
import { Rooms } from './rooms.js'
import { startServer } from './server.js'
import type { RunningServer } from './server.js'

/*
 * What happens to a message on the way: it comes twice, or late, or out of
 * order, or down a line its player has given up on. Over real sockets, with
 * the messages put on them by hand.
 */

let server: RunningServer
beforeEach(async () => {
  server = await startServer({ port: 0, allowedOrigins: [], rooms: new Rooms({ newSeed: () => 7 }) })
})
afterEach(() => server.close())

/** One connection. `asleep`: nobody is at the other end any more, and pings go unanswered. */
class Line {
  readonly heard: Sent[] = []
  private constructor(
    readonly socket: WebSocket,
    readonly closed: Promise<number>,
  ) {
    socket.on('message', (data) => this.heard.push(JSON.parse(data.toString()) as Sent))
  }

  static async open(session: string | null, { asleep = false } = {}): Promise<Line> {
    const url = `ws://127.0.0.1:${server.port}/`
    const socket = new WebSocket(session === null ? url : sessionUrl(url, session), { autoPong: !asleep })
    const line = new Line(socket, new Promise((resolve) => socket.once('close', resolve)))
    await new Promise((resolve) => socket.once('open', resolve))
    return line
  }

  send(...messages: object[]): void {
    for (const message of messages) this.socket.send(JSON.stringify(message))
  }

  /** What was said since the last time, once the server has dealt with everything sent. */
  async said(): Promise<Sent[]> {
    for (let i = 0; i < 3; i++) {
      this.socket.ping()
      await new Promise((resolve) => this.socket.once('pong', resolve))
    }
    return this.heard.splice(0)
  }
}

const types = (said: Sent[]) => said.map((message) => (message.type === 'error' ? message.code : message.type))
const of = <T extends ServerMessage['type']>(said: Sent[], type: T) => said.filter((message) => message.type === type) as Extract<Sent, { type: T }>[]

/** A game on, and `mover` whose turn it is. */
async function table() {
  const a = await Line.open('session-a')
  a.send({ type: 'create' })
  const [seated] = of(await a.said(), 'seated')
  const b = await Line.open('session-b')
  b.send({ type: 'join', room: seated.room })
  const tokens = [seated.token, of(await b.said(), 'seated')[0].token]
  await a.said()
  const room = server.rooms.get(seated.room)!
  const state = (): GameState => room['state']
  const first = state().current
  return { room, state, tokens, lines: [a, b], mover: [a, b][first], other: [a, b][1 - first], moverToken: tokens[first] }
}
const revOf = (room: Room) => room['rev']

describe('a message that comes twice', () => {
  it('is done once, and acknowledged twice', async () => {
    const { room, state, mover, other } = await table()
    const move = { type: 'action', action: legalActions(state())[0], id: 1, on: 0 }
    mover.send(move, move)
    const said = await mover.said()
    expect(types(said)).toEqual(['ack', 'view', 'ack'])
    expect(of(said, 'ack')).toMatchObject([{ id: 1, rev: 1 }, { id: 1, rev: 1 }])
    expect(revOf(room)).toBe(1)
    expect(types(await other.said())).toEqual(['view'])
  })

  it('is acknowledged long after, and not taken for a move of now', async () => {
    const { room, state, mover } = await table()
    const move = { type: 'action', action: legalActions(state())[0], id: 1, on: 0 }
    mover.send(move, { type: 'undo', id: 2, on: 1 })
    await mover.said()
    // the table is where it was when the move was first made, and it would be legal again
    mover.send(move)
    expect(types(await mover.said())).toEqual(['ack'])
    expect(revOf(room)).toBe(2)
  })

  it('takes back one play and not two', async () => {
    const { room, state, mover } = await table()
    const two = () => {
      const to = undoTarget(room['history'])
      return to !== null && undoTarget(room['history'].slice(0, to + 1)) !== null
    }
    let id = 0
    while (!two()) {
      // on with the turn, and nothing drawn: what there is to take back stays to be taken back
      const on = legalActions(state()).find(({ type }) => type !== 'spendCoin' && type !== 'endTurn' && type !== 'skipFireUp')!
      mover.send({ type: 'action', action: on, on: id, id: ++id })
      expect(types(await mover.said())).toEqual(['ack', 'view'])
    }
    const history = room['history']
    const undo = { type: 'undo', on: id, id: id + 1 }
    mover.send(undo, undo)
    expect(types(await mover.said())).toEqual(['ack', 'view', 'ack'])
    expect(room['history']).toEqual(history.slice(0, undoTarget(history)! + 1))
  })

  it('is acknowledged again when the first time it was refused', async () => {
    const { state, other } = await table()
    const move = { type: 'action', action: legalActions(state())[0], id: 1, on: 0 }
    other.send(move, move)
    expect(types(await other.said())).toEqual(['not-your-turn', 'view', 'ack'])
  })

  // found by the chaos harness: the seat was gone by the second, which was told to take one before playing
  it('is acknowledged when it was the one that left', async () => {
    const { mover } = await table()
    mover.send({ type: 'leave', id: 1 }, { type: 'leave', id: 1 })
    expect(types(await mover.said())).toEqual(['ack', 'ack'])
  })
})

describe('a message that comes out of turn', () => {
  it('waits for the one it overtook', async () => {
    const { room, state, mover } = await table()
    const move = { type: 'action', action: legalActions(state())[0], id: 2, on: 0 }
    mover.send(move)
    expect(await mover.said()).toEqual([])
    expect(revOf(room)).toBe(0)
    mover.send({ type: 'awake', id: 1 })
    expect(of(await mover.said(), 'ack').map(({ id }) => id)).toEqual([1, 2])
    expect(revOf(room)).toBe(1)
  })

  it('is not waited for without end', async () => {
    const { mover } = await table()
    for (let id = 2; id <= 40; id++) mover.send({ type: 'awake', id })
    expect(await mover.closed).toBe(4001)
  })
})

describe('a move that comes late', () => {
  it('is not made on another position, even where it is legal', async () => {
    const { room, state, mover } = await table()
    const move = legalActions(state())[0]
    mover.send({ type: 'action', action: move, id: 1, on: 0 }, { type: 'undo', id: 2, on: 1 }, { type: 'action', action: move, id: 3, on: 0 })
    expect(types(await mover.said())).toEqual(['ack', 'view', 'ack', 'view', 'stale', 'view'])
    expect(revOf(room)).toBe(2)
  })
})

describe('an answer that never came', () => {
  it('is given again: asking for a room under the same name is answered with the same room', async () => {
    const a = await Line.open('session-a')
    a.send({ type: 'create', mode: 'fountain' })
    const [first] = of(await a.said(), 'seated')
    a.socket.terminate()

    const again = await Line.open('session-a')
    again.send({ type: 'create', mode: 'fountain' })
    expect(of(await again.said(), 'seated')).toMatchObject([{ room: first.room, seat: 0, token: first.token }])
    expect(server.rooms.size).toBe(1)
  })

  it('is given again to the second player too, and not "this game already has two players"', async () => {
    const a = await Line.open('session-a')
    a.send({ type: 'create' })
    const { room } = of(await a.said(), 'seated')[0]
    const b = await Line.open('session-b')
    b.send({ type: 'join', room })
    const [first] = of(await b.said(), 'seated')
    b.socket.terminate()

    const again = await Line.open('session-b')
    again.send({ type: 'join', room })
    expect(of(await again.said(), 'seated')).toMatchObject([{ seat: 1, token: first.token }])

    const stranger = await Line.open('session-c')
    stranger.send({ type: 'join', room })
    expect(types(await stranger.said())).toEqual(['room-full'])
  })

  it('is made up for when the player is back: the server says how far it got', async () => {
    const { room, state, mover, moverToken } = await table()
    mover.send({ type: 'action', action: legalActions(state())[0], id: 1, on: 0 })
    await mover.said()
    mover.socket.terminate()
    const back = await Line.open('session-b2')
    back.send({ type: 'join', room: room.id, token: moverToken })
    expect(of(await back.said(), 'seated')).toMatchObject([{ acked: 1 }])
  })
})

describe('a line its player has given up on', () => {
  // found by the chaos harness: what had been said on it put out the player who was back, and their game was closed for good
  it('does not take the seat from the one they came back on', async () => {
    const { room, mover, moverToken } = await table()
    const given = await Line.open('session-a', { asleep: true })
    mover.socket.terminate()
    const back = await Line.open('session-a')
    back.send({ type: 'join', room: room.id, token: moverToken })
    expect(types(await back.said())).toContain('seated')

    given.send({ type: 'join', room: room.id, token: moverToken })
    expect(await given.said()).toEqual([])
    expect(await back.said()).toEqual([])
    back.send({ type: 'awake', id: 1 })
    expect(types(await back.said())).toEqual(['ack'])
  })

  it('is put out by someone who is there', async () => {
    const { room, mover, moverToken } = await table()
    const back = await Line.open('another-session')
    back.send({ type: 'join', room: room.id, token: moverToken })
    expect(types(await back.said())).toContain('seated')
    expect(await mover.closed).toBe(4000)
    expect(types(mover.heard)).toEqual(['replaced'])
  })

  // found by the chaos harness: the room was another one, with a seat taken in it by nobody
  it('does not open a second room', async () => {
    const late = await Line.open('session-a', { asleep: true })
    const { lines } = await table()
    // a numbered message: its player has the token, and the name has done its work
    lines[0].send({ type: 'awake', id: 1 })
    await lines[0].said()

    late.send({ type: 'create' })
    expect(await late.closed).toBe(4000)
    expect(server.rooms.size).toBe(1)
    expect(await lines[0].said()).toEqual([])
  })
})

describe('a client from before there were numbers', () => {
  it('is spoken to as it always was', async () => {
    const a = await Line.open(null)
    a.send({ type: 'create' })
    const said = await a.said()
    expect(types(said)).toEqual(['seated', 'waiting'])
    expect(said.some((message) => 'seq' in message)).toBe(false)
    const b = await Line.open(null)
    b.send({ type: 'join', room: of(said, 'seated')[0].room })
    await b.said()
    await a.said()

    const room = [...server.rooms['rooms'].values()][0]
    const state: GameState = room['state']
    const mover = [a, b][state.current]
    mover.send({ type: 'action', action: legalActions(state)[0] })
    expect(types(await mover.said())).toEqual(['view'])
    // and has its second of two taps refused, as ever
    mover.send({ type: 'action', action: { type: 'pass' } })
    expect(types(await mover.said())).toEqual(['illegal-action', 'view'])
  })
})
