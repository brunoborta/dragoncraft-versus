import { fork } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import type { Order } from './host.js'

/** What a question to the server is answered with when it went before answering. */
export const DEAD = Symbol('dead')

/** Longer than anything the server does: past it, it is stuck. */
const STUCK_MS = 30_000

type FromHost = { log?: string; up?: number; restored?: number; n?: number; answer?: unknown }

/** The server's process, from outside: started, asked things, and killed. */
export class ServerProcess {
  private child: ChildProcess | null = null
  private readonly asked = new Map<number, (answer: unknown) => void>()
  private n = 0
  private boot = 0
  private died: (() => void)[] = []
  /** It was told to die: going is not a crash. */
  private doomed = false
  private stderr = ''
  /** What this boot has said, by the first two words, and who is waiting for it. */
  private said = new Set<string>()
  private awaited = new Map<string, () => void>()
  port = 0
  /** How many rooms it had back on starting. */
  restored = 0
  /** Every line it logged, all boots. */
  readonly log: string[] = []
  /** The first line it logged that it never should. */
  alarm: string | null = null
  /** How it went without being told to. */
  crash: string | null = null

  constructor(
    /** The bundled `host.ts`. */
    private readonly script: string,
    private readonly dir: string,
    private readonly seed: string,
  ) {}

  get up(): boolean {
    return this.child !== null && this.port > 0
  }

  /** Starts it, and answers once it can be connected to. `stillborn`: it is killed with the rooms read back and no port open. */
  start(now: number, stillborn = false): Promise<void> {
    this.boot += 1
    this.doomed = stillborn
    this.port = 0
    this.said = new Set()
    const args = [this.dir, String(this.boot), this.seed, String(now), ...(stillborn ? ['stillborn'] : [])]
    const child = fork(this.script, args, { stdio: ['ignore', 'ignore', 'pipe', 'ipc'] })
    this.child = child
    child.on('error', () => {})
    child.stderr!.on('data', (data) => {
      this.stderr = (this.stderr + String(data)).slice(-4000)
    })
    return new Promise((resolve, reject) => {
      child.on('message', (message: FromHost) => {
        if (message.log !== undefined) this.hear(message.log)
        else if (message.up !== undefined) {
          this.port = message.up
          this.restored = message.restored ?? 0
          resolve()
        } else {
          const answered = this.asked.get(message.n!)
          this.asked.delete(message.n!)
          answered?.(message.answer)
        }
      })
      // not `exit`: what it had said before going is still to be read
      child.on('close', (code, signal) => {
        this.child = null
        this.port = 0
        if (!this.doomed || signal !== 'SIGKILL') this.crash = `the server went down by itself (${signal ?? `exit ${code}`})\n${this.stderr}`
        for (const answered of this.asked.values()) answered(DEAD)
        this.asked.clear()
        for (const each of this.awaited.values()) each()
        this.awaited.clear()
        for (const each of this.died.splice(0)) each()
        if (stillborn && !this.crash) resolve()
        else reject(new Error(this.crash ?? 'killed while starting'))
      })
    })
  }

  private hear(line: string): void {
    this.log.push(line)
    if (/internal error|could not|did not take/.test(line)) this.alarm ??= line
    const about = line.split(' ', 2).join(' ').replace(/:$/, '')
    this.said.add(about)
    this.awaited.get(about)?.()
    this.awaited.delete(about)
  }

  /** Once it has logged a line that begins with these two words, or is gone. */
  says(about: string): Promise<void> {
    if (!this.child || this.said.has(about)) return Promise.resolve()
    return new Promise((resolve) => {
      this.awaited.set(about, resolve)
    })
  }

  /** What it says, or `DEAD` when it went before saying it. */
  ask(order: Order): Promise<unknown> {
    const { child } = this
    if (!child) return Promise.resolve(DEAD)
    if (order.do === 'die') this.doomed = true
    const n = ++this.n
    return new Promise((resolve, reject) => {
      const stuck = setTimeout(() => reject(new Error(`the server has not answered "${order.do}" in ${STUCK_MS / 1000} s: it is stuck`)), STUCK_MS)
      this.asked.set(n, (answer) => {
        clearTimeout(stuck)
        resolve(answer)
      })
      // a channel that breaks is a process going, and `close` is on its way
      child.send({ n, order }, () => {})
    })
  }

  /** Told when the process is gone; at once if it is. The answer takes it back. */
  onDeath(run: () => void): () => void {
    if (!this.child) {
      run()
      return () => {}
    }
    this.died.push(run)
    return () => {
      this.died = this.died.filter((each) => each !== run)
    }
  }

  /** SIGKILL: no goodbye, no last words to the disk. */
  kill(): Promise<void> {
    return new Promise((resolve) => {
      if (!this.child) return resolve()
      this.doomed = true
      this.onDeath(resolve)
      this.child.kill('SIGKILL')
    })
  }
}
