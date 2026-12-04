import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { fileURLToPath } from 'node:url'
import { easy } from '@dcv/ai'
import { seedFrom, winner, winnerOfView } from '@dcv/engine'
import { RemoteTable } from '@dcv/protocol'
import type { ClientMessage, Sent } from '@dcv/protocol'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { WebSocket } from 'ws'
import { replay } from './matchLog.js'
import { readLines } from './store.js'

/*
 * The server as it is deployed — `main.ts`, bundled and run — killed in the
 * middle of a game two players are at, more than once, and started again over
 * the same folder. On the real clock, unlike the chaos harness.
 */

let dir: string
let server: ChildProcess
let port = 0
const lines: string[] = []

async function start(): Promise<void> {
  server = spawn(process.execPath, [join(dir, 'main.cjs')], {
    env: { ...process.env, PORT: String(port), DATA_DIR: join(dir, 'data'), ALLOWED_ORIGINS: '' },
    stdio: ['ignore', 'pipe', 'inherit'],
  })
  await new Promise<void>((resolve) => {
    createInterface({ input: server.stdout! }).on('line', (line) => {
      lines.push(line)
      const at = /^listening on (\d+)$/.exec(line)
      if (!at) return
      // the players come back to where they were
      port = Number(at[1])
      resolve()
    })
  })
}

function stop(signal: NodeJS.Signals): Promise<void> {
  return new Promise((resolve) => {
    server.once('exit', () => resolve())
    server.kill(signal)
  })
}

/** A player who comes back whenever the line drops, as the browser does, only sooner. */
class Player {
  readonly table: RemoteTable
  private rng = seedFrom('restart')
  moves = 0
  onMove: () => void = () => {}

  constructor(room: string | null, session: string) {
    this.table = new RemoteTable({ room, session, mode: 'fancy-fountain', now: () => performance.now() })
    this.connect()
  }

  private connect(): void {
    const socket = new WebSocket(this.table.address(`ws://127.0.0.1:${port}/`))
    const send = (message: ClientMessage) => socket.send(JSON.stringify(message))
    socket.on('open', () => send(this.table.opened()))
    socket.on('message', (data) => {
      this.table.receive(JSON.parse(data.toString()) as Sent).forEach(send)
      const { view, actions } = this.table.state
      if (!view || actions.length === 0) return
      const chosen = easy.chooseAction(view, actions, this.rng)
      this.rng = chosen.rng
      const message = this.table.ask({ type: 'action', action: chosen.action })
      if (message) send(message)
      this.moves += 1
      this.onMove()
    })
    socket.on('error', () => {})
    socket.on('close', () => {
      this.table.closed()
      if (this.table.state.view?.phase !== 'ended') setTimeout(() => this.connect(), 20)
    })
  }
}

const until = async (what: () => boolean) => {
  while (!what()) await new Promise((resolve) => setTimeout(resolve, 5))
}

describe('the server, killed in the middle of a game', () => {
  beforeAll(async () => {
    dir = mkdtempSync(join(tmpdir(), 'dcv-restart-'))
    const main = fileURLToPath(new URL('main.ts', import.meta.url))
    await build({ entryPoints: [main], bundle: true, platform: 'node', format: 'cjs', outfile: join(dir, 'main.cjs'), logLevel: 'warning' })
    await start()
  }, 30_000)
  afterAll(async () => {
    await stop('SIGKILL')
    rmSync(dir, { recursive: true, force: true })
  })

  it('has it back, and the players finish it', async () => {
    const a = new Player(null, 'a')
    await until(() => a.table.state.room !== null)
    const b = new Player(a.table.state.room, 'b')

    // with a move just sent, wherever it has got to; the third time asked to go, as a deploy asks
    for (const [at, signal] of [[10, 'SIGKILL'], [40, 'SIGKILL'], [60, 'SIGTERM']] as const) {
      await new Promise<void>((resolve) => {
        a.onMove = b.onMove = () => a.moves + b.moves >= at && resolve()
      })
      await stop(signal)
      await start()
    }
    const over = ({ table }: Player) => table.state.view?.phase === 'ended'
    await until(() => over(a) && over(b))
    expect(lines.filter((line) => /room\(s\) back/.test(line)).map((line) => line[0])).toEqual(['0', '1', '1', '1'])
    expect(lines.filter((line) => /internal error|could not|refused/.test(line))).toEqual([])

    const [log] = readdirSync(join(dir, 'data', 'rooms'))
    const [{ match, state }] = replay(readLines(readFileSync(join(dir, 'data', 'rooms', log))).records)
    expect(match.config).toEqual({ mode: 'fancy-fountain' })
    expect(state.log).toEqual(a.table.state.view!.log)
    expect(winner(state)).toBe(winnerOfView(b.table.state.view!))
  }, 60_000)
})
