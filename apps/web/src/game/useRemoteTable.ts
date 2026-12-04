import type { Action, Seat } from '@dcv/engine'
import { RemoteTable as Remote, retryDelay } from '@dcv/protocol'
import type { ClientMessage, Intent, RemoteState, Sent, TableOptions } from '@dcv/protocol'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { roomStorage } from './roomStorage.js'
import type { RoomStorage } from './roomStorage.js'
import type { Table, TableClock, TableStatus } from './table.js'

/** The slice of `WebSocket` this hook touches, so a test can hand in a fake. */
export type SocketLike = {
  send: (data: string) => void
  close: () => void
  onopen: (() => void) | null
  onmessage: ((event: { data: unknown }) => void) | null
  onclose: (() => void) | null
  onerror: (() => void) | null
}

export type Connect = (url: string) => SocketLike

export type RemoteTable = Table & {
  /** Known once the server has seated us; the share link needs it. */
  roomId: string | null
  seat: Seat | null
  /** The table's options as the room's creator chose them: read-only for both players. */
  options: TableOptions
  /** Counts the games this table has seen: a rematch moves it, and the screen starts afresh. */
  game: number
  /** Who is asking to play again, and the asking itself. */
  /**
   * `opponentLeft`: the other seat is done with this table, so no rematch.
   * `leave` says this seat is done with it, before the screen moves on.
   */
  rematch: { youWant: boolean; opponentWants: boolean; opponentLeft: boolean; request: () => void; leave: () => void }
}

/** How often, at most, a touch of the screen is told to the server: it only needs to know someone is there. */
export const AWAKE_EVERY_MS = 4000

/** A name for this table's connections, which nobody else could guess (see `SESSION_PARAM`). */
function newSession(): string {
  // not `randomUUID`: a page served over plain http on the local network does not have it
  return [...crypto.getRandomValues(new Uint32Array(4))].map((part) => part.toString(36)).join('-')
}

const defaultConnect: Connect = (url) => new WebSocket(url) as unknown as SocketLike

/**
 * A table whose game lives on the server. What is known of it, and what has
 * been asked of it, is `RemoteTable`'s, in the protocol package; here is the
 * browser's part: a socket held open, reopened when it drops, and the state
 * put where React can draw it. A phone that slept through three turns is
 * current on waking, and a move made as the line went is made once.
 *
 * `room` null means "open a new one"; the id the server picks is exposed
 * as `roomId`. Later changes to `room` are ignored: the table is bound to
 * the room it started in.
 */
export function useRemoteTable({
  url,
  room,
  connect = defaultConnect,
  storage = roomStorage,
  options: chosen,
}: {
  url: string
  room: string | null
  /** For a new room: the options it opens with. Ignored when joining. */
  options?: TableOptions
  connect?: Connect
  storage?: RoomStorage
}): RemoteTable {
  const remoteRef = useRef<Remote | null>(null)
  remoteRef.current ??= new Remote({
    room,
    session: newSession(),
    token: room === null ? null : (storage.recall(room)?.token ?? null),
    options: chosen,
    now: () => performance.now(),
  })
  const remote = remoteRef.current
  const [state, setState] = useState<RemoteState>(remote.state)
  const socketRef = useRef<SocketLike | null>(null)

  useEffect(() => {
    let cancelled = false
    let attempt = 0
    let timer: ReturnType<typeof setTimeout> | undefined

    function open(): void {
      if (cancelled || remote.state.status === 'closed') return
      const socket = connect(remote.address(url))
      socketRef.current = socket
      const send = (message: ClientMessage) => socket.send(JSON.stringify(message))

      socket.onopen = () => {
        attempt = 0
        send(remote.opened())
      }
      socket.onmessage = (event) => {
        // a line given up on has nothing more to say
        if (typeof event.data !== 'string' || socketRef.current !== socket) return
        try {
          const message = JSON.parse(event.data) as Sent
          remote.receive(message).forEach(send)
          const { room: at, token, seat } = remote.state
          if (message.type === 'seated' && at !== null && token !== null && seat !== null) storage.remember(at, { token, seat })
        } catch {
          // not ours to understand; the next view sets things right
        }
        setState(remote.state)
        if (remote.state.status === 'closed') socket.close()
      }
      socket.onerror = () => {
        // `close` follows an error on every browser; the retry lives there
      }
      socket.onclose = () => {
        if (socketRef.current !== socket) return
        socketRef.current = null
        remote.closed()
        if (cancelled || remote.state.status === 'closed') return
        setState(remote.state)
        timer = setTimeout(open, retryDelay(attempt))
        attempt += 1
      }
    }

    open()

    return () => {
      cancelled = true
      clearTimeout(timer)
      const socket = socketRef.current
      socketRef.current = null
      remote.closed()
      socket?.close()
    }
    // bound to the room it started in, on purpose — see the doc comment
  }, [url, connect, storage, remote])

  const ask = useCallback(
    (intent: Intent) => {
      const message = remote.ask(intent)
      if (message) socketRef.current?.send(JSON.stringify(message))
      setState(remote.state)
    },
    [remote],
  )
  const perform = useCallback((action: Action) => ask({ type: 'action', action }), [ask])
  const undo = useCallback(() => ask({ type: 'undo' }), [ask])
  const forfeit = useCallback(() => ask({ type: 'forfeit' }), [ask])
  const requestRematch = useCallback(() => ask({ type: 'rematch' }), [ask])
  const leave = useCallback(() => ask({ type: 'leave' }), [ask])

  /*
   * Someone is here: on our turn, a touch or a key tells the server so (at
   * most every AWAKE_EVERY_MS), and a turn begun with only a fuse, after one
   * we were away for, gets its full time.
   */
  const { view, seat } = state
  const ourTurn = view !== null && seat !== null && view.phase !== 'ended' && view.current === seat
  useEffect(() => {
    if (!ourTurn) return
    let last = -Infinity
    const awake = () => {
      const now = Date.now()
      if (now - last < AWAKE_EVERY_MS) return
      last = now
      ask({ type: 'awake' })
    }
    window.addEventListener('pointerdown', awake, true)
    window.addEventListener('keydown', awake, true)
    return () => {
      window.removeEventListener('pointerdown', awake, true)
      window.removeEventListener('keydown', awake, true)
    }
  }, [ourTurn, ask])

  // the time left as the server said it, counted from when it was heard on this device's own clock: the time it took to arrive is not counted against anyone
  const clock = useMemo<TableClock | null>(
    () => state.clock && { seat: state.clock.clock.seat, deadline: state.clock.heardAt + state.clock.clock.remainingMs, totalMs: state.clock.clock.totalMs },
    [state.clock],
  )

  const status = useMemo<TableStatus>(
    () => (state.status === 'closed' ? { kind: 'closed', reason: state.reason ?? '' } : { kind: state.status }),
    [state.status, state.reason],
  )

  return {
    view,
    actions: state.actions,
    perform,
    undo,
    canUndo: state.canUndo,
    undos: state.undos,
    forfeit,
    status,
    opponentConnected: state.opponentConnected,
    opponentLabel: 'Opponent',
    clock,
    roomId: state.room,
    seat,
    options: state.options,
    game: state.game,
    rematch: {
      youWant: state.youWant,
      opponentWants: state.opponentWants,
      opponentLeft: state.opponentLeft,
      request: requestRematch,
      leave,
    },
  }
}
