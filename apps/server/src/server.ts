import { createServer } from 'node:http'
import type { IncomingMessage, Server } from 'node:http'
import type { Duplex } from 'node:stream'
import { winnerOfView } from '@dcv/engine'
import { SESSION_PARAM, parseClientMessage } from '@dcv/protocol'
import type { ClientMessage, Sent, ServerMessage } from '@dcv/protocol'
import { WebSocket, WebSocketServer } from 'ws'
import { errorMessage } from './room.js'
import type { ClientId, Outbound, Room } from './room.js'
import { Rooms } from './rooms.js'

export type ServerOptions = {
  port: number
  /** Empty means anyone, which is what local development wants. */
  allowedOrigins: string[]
  rooms?: Rooms
  now?: () => number
  /** How often each of these is done by itself; 0 is never, for someone who says when (`RunningServer`). */
  pingMs?: number
  sweepMs?: number
  /** How often the turn clocks are checked. */
  clockMs?: number
  log?: (line: string) => void
}

export type RunningServer = {
  port: number
  rooms: Rooms
  /** Checks every turn clock, as the server does by itself twice a second. */
  tick: () => void
  /** Closes the rooms nobody will come back to, as it does once a minute. */
  sweep: () => void
  close: () => Promise<void>
}

type Connection = {
  socket: WebSocket
  room: Room | null
  alive: boolean
  timedOut: boolean
  /** The name the client goes by (`SESSION_PARAM`), and with it numbers to what it is sent. */
  session: string | null
  seq: number
  /** Numbered messages that got here before one sent earlier, waiting for it. */
  early: Map<number, ClientMessage>
  /** The last thing it was told at a table it left: its messages there may still be arriving again. */
  farewell: Extract<ServerMessage, { type: 'ack' }> | null
  /** A ping it has to answer before what it asked for is done: see `takesOver`. */
  proof: { key: string; then: () => void } | null
}

/** More than a player can be waiting on at once: whoever sends this many out of turn is not one. */
const MAX_EARLY = 32

function sessionOf(req: IncomingMessage): string | null {
  const named = new URL(req.url ?? '/', 'http://localhost').searchParams.get(SESSION_PARAM)
  return named && named.length <= 100 ? named : null
}

/** The number on a message, for those that may carry one. */
function idOf(message: ClientMessage): number | undefined {
  return 'id' in message ? message.id : undefined
}

/** Why a socket closed, in words someone reading the host's logs can act on. */
function closeReason(code: number, timedOut: boolean): string {
  if (timedOut) return 'no answer to ping'
  // 1005 is a close with no code, which is what a bare `socket.close()` sends
  if (code === 1000 || code === 1001 || code === 1005) return 'closed by the client'
  if (code === 4000) return 'replaced by a newer connection'
  if (code === 1006) return 'connection lost'
  return `code ${code}`
}

/**
 * Sockets in, sockets out, and nothing about the game: every decision is
 * the room's. This layer only knows which socket is which client, refuses
 * origins it was not told about, and keeps the connections honest with a
 * ping. The HTTP server underneath exists for the host's health check.
 *
 * It is also what logs: one line per thing that happened to a player, so
 * "I dropped" can be traced in the host's logs to when and why.
 */
export function startServer(options: ServerOptions): Promise<RunningServer> {
  const now = options.now ?? Date.now
  const rooms = options.rooms ?? new Rooms({ now })
  const log = options.log ?? (() => {})
  const connections = new Map<ClientId, Connection>()
  let nextClient = 1

  const http: Server = createServer((req, res) => {
    if (req.method === 'GET' && req.url === '/health') {
      res.writeHead(200, { 'content-type': 'text/plain' })
      res.end('ok')
      return
    }
    res.writeHead(404)
    res.end()
  })

  const wss = new WebSocketServer({ noServer: true })

  function originAllowed(req: IncomingMessage): boolean {
    if (options.allowedOrigins.length === 0) return true
    const origin = req.headers.origin
    return origin !== undefined && options.allowedOrigins.includes(origin)
  }

  http.on('upgrade', (req: IncomingMessage, socket: Duplex, head: Buffer) => {
    if (!originAllowed(req)) {
      socket.write('HTTP/1.1 403 Forbidden\r\n\r\n')
      socket.destroy()
      return
    }
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req))
  })

  function send(client: ClientId, message: ServerMessage): void {
    const connection = connections.get(client)
    if (!connection || connection.socket.readyState !== WebSocket.OPEN) return
    const sent: Sent = connection.session === null ? message : { ...message, seq: ++connection.seq }
    connection.socket.send(JSON.stringify(sent))
    // the seat is someone else's now; keeping this socket would only confuse it
    if (message.type === 'error' && message.code === 'replaced') {
      log(`${client} replaced in room ${connection.room?.id ?? '-'}`)
      connection.room = null
      connection.socket.close(4000, 'replaced')
    }
  }

  function deliver(out: Outbound[]): void {
    for (const { to, message } of out) send(to, message)
  }

  /** Binds the client to the room once the room said they are in it. */
  function bind(client: ClientId, room: Room, out: Outbound[]): void {
    const seated = out.some((o) => o.to === client && o.message.type === 'seated')
    const connection = connections.get(client)
    if (seated && connection) connection.room = room
  }

  /** What a join came to, from the messages the room answered with. */
  function logJoin(client: ClientId, room: Room, out: Outbound[], rejoin: boolean): void {
    for (const { to, message } of out) {
      if (to !== client) continue
      if (message.type === 'seated') {
        log(`${client} ${rejoin ? 'rejoined' : 'joined'} room ${room.id} as seat ${message.seat}`)
        return
      }
      if (message.type === 'error') {
        log(`${client} refused in room ${room.id}: ${message.code}`)
        return
      }
    }
  }

  /** A refused move, or the move that ended the game. */
  function logAction(client: ClientId, room: Room, out: Outbound[]): void {
    const refused = out.find((o) => o.message.type === 'error')
    if (refused?.message.type === 'error') {
      log(`${client} move refused in room ${room.id}: ${refused.message.code}`)
      return
    }
    // once ended every move is refused, so a view that says ended here is the last move
    const view = out.find((o) => o.message.type === 'view')?.message
    if (view?.type === 'view' && view.view.phase === 'ended') {
      const result = winnerOfView(view.view)
      log(`room ${room.id} game over: ${result === 'draw' ? 'draw' : `seat ${result} won`}`)
    }
  }

  /**
   * A message as it came off the socket. Those with a number are taken in
   * order, and each of them once. One already had is acknowledged and left at
   * that: doing it again is not what was asked, and refusing it would be
   * answering a question nobody put. One that overtook another waits for it.
   */
  function handle(client: ClientId, text: string): void {
    const message = parseClientMessage(text)
    if (!message) {
      log(`${client} sent a message the server cannot read`)
      send(client, errorMessage('bad-message'))
      return
    }
    const connection = connections.get(client)
    if (!connection) return

    const id = idOf(message)
    if (id !== undefined && connection.room) {
      const where = connection.room.turnstile(client, id)
      if (where === 'had') {
        log(`${client} sent message ${id} again in room ${connection.room.id}: already had it`)
        deliver(connection.room.ack(client, id))
        return
      }
      if (where === 'early') {
        if (connection.early.size < MAX_EARLY) connection.early.set(id, message)
        else connection.socket.close(4001, 'out of order')
        return
      }
    }
    if (id !== undefined && !connection.room && connection.farewell && id <= connection.farewell.id) {
      send(client, { ...connection.farewell, id })
      return
    }
    act(client, connection, message)
    // and whatever was waiting for it
    for (let next = id; next !== undefined && connection.room; ) {
      next += 1
      const waiting = connection.early.get(next)
      if (!waiting) return
      connection.early.delete(next)
      act(client, connection, waiting)
    }
  }

  /**
   * Whether what a client asks for would take the seat from a connection that
   * still has it. Then it has to show it is there, by answering a ping, and
   * `then` is done when it has. A player whose line is slow gives up on it and
   * comes back on another; what they had said on the first may still arrive,
   * and must not put out the player who is there for one who is not.
   */
  function takesOver(client: ClientId, connection: Connection, room: Room, token: string | undefined, then: () => void): boolean {
    const holder = room.holder(token, connection.session)
    if (holder === null || holder === client) return false
    const key = `${client} for ${holder}`
    connection.proof = { key, then }
    connection.socket.ping(key)
    return true
  }

  function act(client: ClientId, connection: Connection, message: ClientMessage, proven = false): void {
    switch (message.type) {
      case 'create': {
        // asked twice, or again because the answer was lost: the same room is the answer
        const asked = connection.room ?? (connection.session === null ? undefined : rooms.openedAs(connection.session))
        if (asked) {
          if (!proven && takesOver(client, connection, asked, undefined, () => act(client, connection, message, true))) return
          const out = asked.sit(client, connection.session)
          bind(client, asked, out)
          logJoin(client, asked, out, true)
          deliver(out)
          return
        }
        const room = rooms.create(now(), message.options, message.mode)
        if (!room) {
          log(`${client} could not open a room: busy (${rooms.size} live)`)
          send(client, errorMessage('busy'))
          return
        }
        const out = room.sit(client, connection.session)
        bind(client, room, out)
        deliver(out)
        log(`room ${room.id} opened by ${client} (${rooms.size} live)`)
        return
      }
      case 'join': {
        const room = rooms.get(message.room)
        if (!room) {
          log(`${client} tried room ${message.room}: not found`)
          send(client, errorMessage('room-not-found'))
          return
        }
        if (!proven && takesOver(client, connection, room, message.token, () => act(client, connection, message, true))) return
        const rejoin = message.token !== undefined
        const out = message.token === undefined ? room.sit(client, connection.session) : room.rejoin(client, message.token)
        bind(client, room, out)
        logJoin(client, room, out, rejoin)
        deliver(out)
        return
      }
      case 'action': {
        if (!connection.room) {
          send(client, errorMessage('not-seated', message.id))
          return
        }
        const out = connection.room.act(client, message.action, message)
        logAction(client, connection.room, out)
        deliver(out)
        return
      }
      case 'undo': {
        if (!connection.room) {
          send(client, errorMessage('not-seated', message.id))
          return
        }
        const out = connection.room.undo(client, message)
        const refused = out.find((o) => o.message.type === 'error')
        if (refused?.message.type === 'error') {
          log(`${client} undo refused in room ${connection.room.id}: ${refused.message.code}`)
        }
        deliver(out)
        return
      }
      case 'forfeit': {
        if (!connection.room) {
          send(client, errorMessage('not-seated', message.id))
          return
        }
        const out = connection.room.forfeit(client, message)
        if (!out.some((o) => o.message.type === 'error')) log(`${client} gave up in room ${connection.room.id}`)
        deliver(out)
        return
      }
      case 'leave': {
        if (!connection.room) {
          send(client, errorMessage('not-seated', message.id))
          return
        }
        const room = connection.room
        const out = room.leave(client, now(), message)
        if (!out.some((o) => o.message.type === 'error')) {
          log(`${client} left room ${room.id}`)
          // the seat is gone: its socket's close later is not a disconnect from the room
          connection.room = null
          for (const { message: said } of out) if (said.type === 'ack') connection.farewell = said
        }
        deliver(out)
        return
      }
      case 'awake': {
        if (connection.room) deliver(connection.room.awake(client, message))
        return
      }
      case 'rematch': {
        if (!connection.room) {
          send(client, errorMessage('not-seated', message.id))
          return
        }
        const out = connection.room.rematch(client, message)
        // a fresh view with no error means both seats agreed and a new game began
        if (out.some((o) => o.message.type === 'view')) {
          log(`room ${connection.room.id} rematch: a new game begins`)
        }
        deliver(out)
        return
      }
    }
  }

  /**
   * One message, or one drop, going wrong must not take every other room down
   * with it. It is a bug all the same: the line to look for is the one that
   * says so.
   */
  function guarded(client: ClientId, what: string, run: () => void): void {
    try {
      run()
    } catch (error) {
      log(`internal error: ${what} of ${client}: ${error instanceof Error ? error.stack : String(error)}`)
    }
  }

  wss.on('connection', (socket, req: IncomingMessage) => {
    const client: ClientId = `c${nextClient++}`
    const connection: Connection = { socket, room: null, alive: true, timedOut: false, session: sessionOf(req), seq: 0, early: new Map(), farewell: null, proof: null }
    connections.set(client, connection)
    log(`${client} connected (${connections.size} online)`)

    socket.on('pong', (data) => {
      connection.alive = true
      const { proof } = connection
      if (proof?.key !== data.toString()) return
      connection.proof = null
      guarded(client, 'a takeover', proof.then)
    })
    socket.on('message', (data) => guarded(client, 'a message', () => handle(client, data.toString())))
    socket.on('close', (code) => {
      connections.delete(client)
      const where = connection.room ? ` from room ${connection.room.id}` : ''
      log(`${client} disconnected${where}: ${closeReason(code, connection.timedOut)} (${connections.size} online)`)
      const { room } = connection
      if (room) guarded(client, 'the drop', () => deliver(room.disconnect(client, now())))
    })
    socket.on('error', (error) => {
      log(`${client} socket error: ${error.message}`)
      socket.terminate()
    })
  })

  const every = (ms: number, run: () => void) => (ms > 0 ? setInterval(run, ms) : undefined)

  const pinger = every(options.pingMs ?? 30_000, () => {
    for (const connection of connections.values()) {
      if (!connection.alive) {
        connection.timedOut = true
        connection.socket.terminate()
        continue
      }
      connection.alive = false
      connection.socket.ping()
    }
  })

  function sweep(): void {
    for (const room of rooms.sweep(now())) {
      for (const client of room.clients()) {
        send(client, errorMessage('room-not-found'))
        const connection = connections.get(client)
        if (connection) connection.room = null
      }
      log(`room ${room.id} swept (${rooms.size} live)`)
    }
  }
  const sweeper = every(options.sweepMs ?? 60_000, sweep)

  function tick(): void {
    const { out, timedOut } = rooms.tick()
    for (const each of timedOut) {
      const how = each.forfeited ? 'gave the game up, away too long' : each.away ? 'ran out of time, away from the table' : 'ran out of time'
      log(`room ${each.room} seat ${each.seat} ${how}`)
    }
    deliver(out)
  }
  const clocks = every(options.clockMs ?? 500, tick)

  return new Promise((resolve) => {
    http.listen(options.port, () => {
      const address = http.address()
      const port = typeof address === 'object' && address ? address.port : options.port
      log(`listening on ${port}`)
      resolve({
        port,
        rooms,
        tick,
        sweep,
        close: () =>
          new Promise<void>((done) => {
            clearInterval(pinger)
            clearInterval(sweeper)
            clearInterval(clocks)
            for (const connection of connections.values()) connection.socket.terminate()
            wss.close(() => http.close(() => done()))
          }),
      })
    })
  })
}
