import {
  closeSync,
  existsSync,
  fdatasync,
  fdatasyncSync,
  fstatSync,
  ftruncateSync,
  mkdirSync,
  openSync,
  readFileSync,
  readdirSync,
  renameSync,
  truncateSync,
  unlinkSync,
  writeFileSync,
  writeSync,
} from 'node:fs'
import { join } from 'node:path'
import { LOG_VERSION } from './matchLog.js'
import type { LogRecord } from './matchLog.js'

/** Writes a room's next lines down. Throws when it cannot, and then none of them are. */
export type Journal = (records: readonly LogRecord[]) => void

/** Where rooms are kept. */
export type Store = {
  /** Whether a room of this name is being kept: its PIN is taken, in memory or not. */
  has: (room: string) => boolean
  /** The journal of a room, new or being gone on with. */
  journal: (room: string) => Journal
  /** The room is over. Its log stays, out of the way of the next room with its PIN. */
  retire: (room: string) => void
  /** A log that cannot be read back costs its own room, and no other: put aside, for someone to look at. */
  setAside: (room: string, error: unknown) => void
  /** Every room still open, as its log has it. */
  load: () => { room: string; records: LogRecord[] }[]
  /** The server is up, and it is this time: said often, and written now and then. */
  alive: (now: number) => void
  /** When it last was, before this one started. 0 when that is not known. */
  lastAlive: () => number
  close: () => void
}

/** Keeps nothing: what the server was before it kept anything, and what most tests want. */
export const NO_STORE: Store = {
  has: () => false,
  journal: () => () => {},
  retire: () => {},
  setAside: () => {},
  load: () => [],
  alive: () => {},
  lastAlive: () => 0,
  close: () => {},
}

/** How long a line may be in the system's hands before it is asked to be on the disk itself. */
const SYNC_MS = 100

/** How often the time is written down while nothing else is: as much of a turn as a crash can give back. */
const ALIVE_MS = 2000

const SUFFIX = '.jsonl'

export type FileStoreOptions = {
  log?: (line: string) => void
  /** Writes the bytes; the chaos harness's dies in the middle of it. */
  write?: (fd: number, bytes: Buffer, offset: number) => number
}

/**
 * A file a room, a line a record, only ever added to.
 *
 *     rooms/<PIN>.jsonl               open
 *     closed/<created>-<PIN>.jsonl    over: every game it played, from seed to result
 *     broken/<PIN>-<when>.jsonl       could not be read back; set aside, never thrown away
 *     alive                           the last time the server was known to be up
 *
 * A line is written before anyone is told what it says. The write goes
 * straight to the system, so it outlives the process however that ends; the
 * disk itself is asked to have it a moment later, together with whatever else
 * came in, since waiting for it at every move would hold up every room.
 */
export class FileStore implements Store {
  private readonly open = new Map<string, { fd: number; size: number }>()
  private readonly unsynced = new Set<string>()
  private syncing: ReturnType<typeof setTimeout> | null = null
  private aliveAt = 0
  private readonly log: (line: string) => void
  private readonly write: NonNullable<FileStoreOptions['write']>

  constructor(
    private readonly dir: string,
    options: FileStoreOptions = {},
  ) {
    this.log = options.log ?? (() => {})
    this.write = options.write ?? ((fd, bytes, offset) => writeSync(fd, bytes, offset))
    // tokens are in here: nobody else's business
    for (const each of ['rooms', 'closed', 'broken']) mkdirSync(join(dir, each), { recursive: true, mode: 0o700 })
  }

  private path(room: string): string {
    return join(this.dir, 'rooms', room + SUFFIX)
  }

  has(room: string): boolean {
    return this.open.has(room) || existsSync(this.path(room))
  }

  journal(room: string): Journal {
    return (records) => this.append(room, records)
  }

  private append(room: string, records: readonly LogRecord[]): void {
    let file = this.open.get(room)
    if (!file) {
      const fd = openSync(this.path(room), 'a', 0o600)
      file = { fd, size: fstatSync(fd).size }
      this.open.set(room, file)
    }
    const bytes = Buffer.from(records.map((record) => `${JSON.stringify(record)}\n`).join(''))
    let written = 0
    try {
      while (written < bytes.length) written += this.write(file.fd, bytes, written)
    } catch (error) {
      // a full disk may take half a line: what was not written whole was not written
      ftruncateSync(file.fd, file.size)
      throw error
    }
    file.size += bytes.length
    this.unsynced.add(room)
    this.syncing ??= setTimeout(() => this.sync(), SYNC_MS).unref()
  }

  private sync(): void {
    this.syncing = null
    for (const room of this.unsynced) {
      const file = this.open.get(room)
      if (file) fdatasync(file.fd, (error) => error && this.open.get(room) === file && this.log(`room ${room}: the disk did not take its log: ${error.message}`))
    }
    this.unsynced.clear()
  }

  private release(room: string): void {
    const file = this.open.get(room)
    if (!file) return
    this.open.delete(room)
    this.unsynced.delete(room)
    fdatasyncSync(file.fd)
    closeSync(file.fd)
  }

  retire(room: string): void {
    this.release(room)
    const path = this.path(room)
    if (!existsSync(path)) return
    const first = readLines(readFileSync(path)).records[0]
    // its first line was never whole: there was no room, and there is nothing to keep of it
    if (first?.t !== 'room') return unlinkSync(path)
    renameSync(path, join(this.dir, 'closed', `${first.createdAt}-${room}${SUFFIX}`))
  }

  load(): { room: string; records: LogRecord[] }[] {
    const rooms: { room: string; records: LogRecord[] }[] = []
    for (const name of readdirSync(join(this.dir, 'rooms')).sort()) {
      if (!name.endsWith(SUFFIX)) continue
      const room = name.slice(0, -SUFFIX.length)
      try {
        rooms.push({ room, records: this.read(room) })
      } catch (error) {
        this.setAside(room, error)
      }
    }
    return rooms
  }

  private read(room: string): LogRecord[] {
    const path = this.path(room)
    const bytes = readFileSync(path)
    const { records, good } = readLines(bytes)
    if (good < bytes.length) {
      // the server went down writing it: nobody was told what it said, so it never happened
      this.log(`room ${room}: dropped an unfinished line at the end of its log`)
      truncateSync(path, good)
    }
    const first = records[0]
    if (first && first.t !== 'room') throw new Error('it does not begin with the room')
    if (first && first.v !== LOG_VERSION) throw new Error(`it is version ${first.v}, and this server reads ${LOG_VERSION}`)
    this.open.set(room, { fd: openSync(path, 'a', 0o600), size: good })
    return records
  }

  alive(now: number): void {
    if (now - this.aliveAt < ALIVE_MS) return
    this.aliveAt = now
    try {
      writeFileSync(join(this.dir, 'alive'), String(now))
    } catch {
      // it only makes a clock kinder; a disk that takes nothing is said where it matters
    }
  }

  lastAlive(): number {
    try {
      return Number(readFileSync(join(this.dir, 'alive'), 'utf8')) || 0
    } catch {
      return 0
    }
  }

  setAside(room: string, error: unknown): void {
    this.release(room)
    const aside = join(this.dir, 'broken', `${room}-${Date.now()}${SUFFIX}`)
    renameSync(this.path(room), aside)
    this.log(`room ${room} could not be rebuilt, its log is in ${aside}: ${error instanceof Error ? error.message : String(error)}`)
  }

  close(): void {
    if (this.syncing) clearTimeout(this.syncing)
    for (const room of [...this.open.keys()]) this.release(room)
  }
}

/**
 * The records of a log, and how many of its bytes they take. Only what comes
 * after the last line end may be unfinished; a bad line before that is damage.
 */
export function readLines(bytes: Buffer): { records: LogRecord[]; good: number } {
  const good = bytes.lastIndexOf(10) + 1
  const records = bytes
    .subarray(0, good)
    .toString('utf8')
    .split('\n')
    .slice(0, -1)
    .map((line) => JSON.parse(line) as LogRecord)
  return { records, good }
}
