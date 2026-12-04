import { roomId, seatToken } from './ids.js'
import type { OnlineMode, TableOptions } from '@dcv/protocol'
import { NotSaved, Room } from './room.js'
import type { Outbound, TimeOut } from './room.js'
import { NO_STORE } from './store.js'
import type { Journal, Store } from './store.js'

/** A room nobody is connected to for this long is gone. Phones sleep; half an hour is not a dropped wifi. */
export const IDLE_MS = 30 * 60 * 1000
/** A room whose second seat never filled. */
export const WAITING_MS = 2 * 60 * 60 * 1000
export const MAX_ROOMS = 500

type Options = {
  newId?: () => string
  newToken?: () => string
  newSeed?: () => number
  maxRooms?: number
  /** The time, for the rooms' turn clocks. */
  now?: () => number
  /** Where the rooms are kept. Nowhere, when left out: they end with the process. */
  store?: Store
  log?: (line: string) => void
}

/**
 * Every live game. They are played in memory and kept in the store, from
 * which a server starting up has them back (`restore`). What this guards
 * against is the memory growing forever, so a sweep runs on a timer and there
 * is a ceiling.
 */
export class Rooms {
  private readonly rooms = new Map<string, Room>()
  private readonly newId: () => string
  private readonly newToken: () => string
  private readonly newSeed: () => number
  private readonly maxRooms: number
  private readonly now: () => number
  private readonly store: Store
  private readonly log: (line: string) => void

  constructor(options: Options = {}) {
    this.newId = options.newId ?? roomId
    this.newToken = options.newToken ?? seatToken
    this.newSeed = options.newSeed ?? (() => Math.floor(Math.random() * 0x7fffffff))
    this.maxRooms = options.maxRooms ?? MAX_ROOMS
    this.now = options.now ?? Date.now
    this.store = options.store ?? NO_STORE
    this.log = options.log ?? (() => {})
  }

  /** The room's journal, saying so when it cannot write: the room only says that something did not happen. */
  private journal(room: string): Journal {
    const journal = this.store.journal(room)
    return (records) => {
      try {
        journal(records)
      } catch (error) {
        this.log(`room ${room} could not write its log: ${error instanceof Error ? error.message : String(error)}`)
        throw error
      }
    }
  }

  /**
   * Every room the store has open, back as it was, with nobody connected yet.
   * One whose log makes no sense is put aside and costs the others nothing;
   * one nobody ever sat in is not a room. Returns how many came back.
   */
  restore(): number {
    const lastUp = this.store.lastAlive()
    for (const { room: id, records } of this.store.load()) {
      // the server went down with it half opened, and nobody was told of it
      if (!records.some((record) => record.t === 'seat')) {
        this.store.retire(id)
        continue
      }
      try {
        this.rooms.set(id, Room.rebuild(records, { newToken: this.newToken, newSeed: this.newSeed, now: this.now, journal: this.journal(id), lastUp }))
      } catch (error) {
        this.store.setAside(id, error)
      }
    }
    return this.rooms.size
  }

  get size(): number {
    return this.rooms.size
  }

  /** `null` when the ceiling is reached: the caller answers `busy`. */
  create(now: number, options?: TableOptions, mode: OnlineMode = 'standard'): Room | null {
    if (this.rooms.size >= this.maxRooms) return null
    let id = this.newId()
    while (this.rooms.has(id) || this.store.has(id)) id = this.newId()
    try {
      const room = new Room(id, this.newSeed(), this.newToken, now, options, this.newSeed, this.now, {
        config: { mode },
        journal: this.journal(id),
      })
      this.rooms.set(id, room)
      return room
    } catch (error) {
      if (!(error instanceof NotSaved)) throw error
      // nothing can be written: not a time to open games. What there is of its log is no room
      this.store.retire(id)
      return null
    }
  }

  /** The room a client already opened under this name. */
  openedAs(session: string): Room | undefined {
    for (const room of this.rooms.values()) if (room.holds(session)) return room
    return undefined
  }

  get(id: string): Room | undefined {
    return this.rooms.get(id)
  }

  /** Every room's clock, checked: what the turns that ran out came to. */
  tick(): { out: Outbound[]; timedOut: TimeOut[] } {
    this.store.alive(this.now())
    const out: Outbound[] = []
    const timedOut: TimeOut[] = []
    for (const room of this.rooms.values()) {
      try {
        const result = room.tick()
        out.push(...result.out)
        if (result.timedOut) timedOut.push(result.timedOut)
      } catch (error) {
        // a turn that could not be written down is still running out: the next tick tries again
        if (!(error instanceof NotSaved)) this.log(`internal error: the clock of room ${room.id}: ${error instanceof Error ? error.stack : String(error)}`)
      }
    }
    return { out, timedOut }
  }

  /** Removes what nobody will come back to, and hands them over so anyone still in one can be told. */
  sweep(now: number): Room[] {
    const gone: Room[] = []
    for (const room of this.rooms.values()) {
      const abandoned = room.connectedCount() === 0 && now - room.idleSince >= IDLE_MS
      const neverFilled = !room.started && now - room.createdAt >= WAITING_MS
      if (abandoned || neverFilled) gone.push(room)
    }
    for (const room of gone) {
      this.rooms.delete(room.id)
      this.store.retire(room.id)
    }
    return gone
  }
}
