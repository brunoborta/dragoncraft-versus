import { WebSocket } from 'ws'
import type { Player } from './player.js'
import type { ServerProcess } from './process.js'

const STUCK_MS = 30_000

/**
 * One connection between a player and the server: a real socket to a real
 * port, with a made-up road in between. The socket itself never fails or
 * waits. What a message goes through on the way — how long it takes, what it
 * meets, whether it gets there — is decided by whoever carries it, on the
 * harness's clock. `fromServer` is what came out of the socket and has still
 * to set out for the player.
 */
export class Wire {
  readonly fromServer: (string | { ping: string })[] = []
  /** Its player has a token and has asked for their seat with it: not yet answered. */
  comingBack = false
  /** Whose it is; nobody's, for a stranger's. */
  player: Player | null = null
  /** The server's end is there: what is sent gets to it. */
  serverEnd = true
  /** The player's end is there: what is sent gets to them. */
  playerEnd = true
  /** When it was cut. Nothing sent after, from either side, gets anywhere. */
  cutAt: number | null = null
  /** On the road now, each way, and the latest any of them arrives: those that do not overtake come after it. */
  flying = { up: 0, down: 0 }
  lastArrival = { up: 0, down: 0 }
  /** How many have set out, and the latest of them to have arrived. */
  sent = { up: 0, down: 0 }
  arrived = { up: 0, down: 0 }
  private pongs = new Map<string, () => void>()
  private pings = 0
  private closed: (() => void)[] = []

  private constructor(
    private readonly socket: WebSocket,
    /** What the server calls it. */
    readonly client: string,
  ) {
    socket.on('message', (data) => this.fromServer.push(data.toString()))
    // a browser answers by itself, when it gets there and if there is still a browser
    socket.on('ping', (data) => this.fromServer.push({ ping: data.toString() }))
    socket.on('pong', (data) => {
      const key = data.toString()
      this.pongs.get(key)?.()
      this.pongs.delete(key)
    })
    socket.on('close', () => {
      for (const each of this.pongs.values()) each()
      this.pongs.clear()
      for (const each of this.closed.splice(0)) each()
    })
    // `close` comes after it, and says all there is to say
    socket.on('error', () => {})
  }

  /** A connection the server has taken. `client`: the name it will be given. */
  static async open(server: ServerProcess, path: string, client: string): Promise<Wire> {
    const socket = new WebSocket(`ws://127.0.0.1:${server.port}${path}`, { perMessageDeflate: false, autoPong: false })
    const wire = new Wire(socket, client)
    await new Promise<void>((resolve, reject) => {
      socket.once('open', resolve)
      socket.once('error', reject)
    })
    await server.says(`${client} connected`)
    return wire
  }

  /** The server closed it, from its end. */
  get hungUp(): boolean {
    return this.socket.readyState !== WebSocket.OPEN
  }

  send(text: string): void {
    this.socket.send(text)
  }

  answerPing(ping: string): void {
    this.socket.pong(ping)
  }

  /** Once the server has dealt with everything sent to it here, and all it had to say here has come. Or once it is gone. */
  settled(): Promise<void> {
    if (this.socket.readyState === WebSocket.CLOSED) return Promise.resolve()
    if (this.socket.readyState === WebSocket.CLOSING) return this.close()
    return new Promise((resolve, reject) => {
      const key = String(++this.pings)
      const stuck = setTimeout(() => reject(new Error(`the server has not answered a ping in ${STUCK_MS / 1000} s: it is stuck`)), STUCK_MS)
      this.pongs.set(key, () => {
        clearTimeout(stuck)
        resolve()
      })
      this.socket.ping(key)
    })
  }

  /** Once the socket is closed and read to its end. */
  private close(): Promise<void> {
    return new Promise((resolve) => {
      if (this.socket.readyState === WebSocket.CLOSED) resolve()
      else this.closed.push(resolve)
    })
  }

  /** The line goes dead for the server, with no goodbye. */
  async drop(server: ServerProcess): Promise<void> {
    this.serverEnd = false
    this.socket.terminate()
    await this.close()
    await server.says(`${this.client} disconnected`)
  }

  /** The server's process is gone: whatever it managed to say is read first. */
  async orphaned(): Promise<void> {
    this.serverEnd = false
    await this.close()
  }
}
