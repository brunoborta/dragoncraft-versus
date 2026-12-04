import { writeSync } from 'node:fs'
import { Rooms } from '../rooms.js'
import { startServer } from '../server.js'
import { FileStore } from '../store.js'
import { Dice } from './dice.js'
import { keepPositions, look } from './look.js'

/**
 * The server under test, in a process of its own so that it can be killed. It
 * is the real one — `startServer`, `Rooms`, `FileStore` — with what would come
 * from outside given to it instead: the time, the names and seeds it makes up,
 * and when to look at its clocks. Whatever it is asked over here it is asked
 * by the harness; the players only have their sockets.
 */

/** When to die, in the middle of writing a line down: before any of it, after half, or after all but before a word to anyone. */
export type DeathAt = 'before' | 'torn' | 'after'

export type Order =
  /** The time it is, and the seed of the next game, if one begins. */
  | { do: 'set'; now: number; seed: number }
  | { do: 'die'; at: DeathAt }
  | { do: 'tick' }
  | { do: 'sweep' }
  /** `since`: the last revision already known. */
  | { do: 'look'; room: string; since: number }
  | { do: 'state'; room: string }
  | { do: 'rooms' }

async function main(): Promise<void> {
  const [, , dir, boot, seed, startAt, stillborn] = process.argv
  keepPositions()
  const dice = new Dice(`${seed}/boot ${boot}`)
  const names = dice.of('names')
  let now = Number(startAt)
  let nextSeed: number | null = null
  let death: DeathAt | null = null
  const say = (message: unknown) => process.send!(message)
  const log = (line: string) => say({ log: line })

  function die(): never {
    process.kill(process.pid, 'SIGKILL')
    for (;;);
  }

  const store = new FileStore(dir, {
    log,
    write: (fd, bytes, offset) => {
      if (death === 'before') die()
      if (death === 'torn') {
        writeSync(fd, bytes, offset, Math.floor((bytes.length - offset) / 2))
        die()
      }
      const written = writeSync(fd, bytes, offset)
      if (death === 'after') die()
      return written
    },
  })
  const rooms = new Rooms({
    store,
    log,
    now: () => now,
    newId: () => String(names.below(1_000_000)).padStart(6, '0'),
    newToken: () => `token-${boot}-${names.below(1_000_000_000)}`,
    newSeed: () => nextSeed ?? dice.below(0x7fffffff),
  })
  const restored = rooms.restore()
  if (stillborn) die()
  const server = await startServer({ port: 0, allowedOrigins: [], rooms, now: () => now, log, pingMs: 0, sweepMs: 0, clockMs: 0 })

  function obey(order: Order): unknown {
    switch (order.do) {
      case 'set':
        now = order.now
        nextSeed = order.seed
        return null
      case 'die':
        death = order.at
        return null
      case 'tick':
        server.tick()
        return null
      case 'sweep':
        server.sweep()
        return null
      case 'look': {
        const room = rooms.get(order.room)
        return room ? look(room, order.since) : null
      }
      case 'state': {
        const room = rooms.get(order.room)
        return room ? JSON.stringify(room['state']) : null
      }
      case 'rooms':
        return rooms.size
    }
  }

  process.on('message', ({ n, order }: { n: number; order: Order }) => say({ n, answer: obey(order) }))
  process.on('disconnect', () => process.exit(0))
  say({ up: server.port, restored })
}

void main()
