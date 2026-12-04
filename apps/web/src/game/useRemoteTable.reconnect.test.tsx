import { createGame, legalActions, toPlayerView } from '@dcv/engine'
import { DEFAULT_TABLE_OPTIONS } from '@dcv/protocol'
import type { ClientMessage, Sent } from '@dcv/protocol'
import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useRemoteTable } from './useRemoteTable.js'
import type { SocketLike } from './useRemoteTable.js'

const state = createGame(5)
const seat = state.current
const offers = legalActions(state)

function harness() {
  const lines: { url: string; sent: ClientMessage[]; socket: SocketLike }[] = []
  const connect = (url: string) => {
    const sent: ClientMessage[] = []
    const socket: SocketLike = { send: (data) => sent.push(JSON.parse(data) as ClientMessage), close: () => {}, onopen: null, onmessage: null, onclose: null, onerror: null }
    lines.push({ url, sent, socket })
    return socket
  }
  const storage = { remember: () => {}, recall: () => null }
  const { result } = renderHook(() => useRemoteTable({ url: 'ws://test', room: '042137', connect, storage }))
  const latest = () => lines[lines.length - 1]
  const hear = (message: Sent) => act(() => latest().socket.onmessage?.({ data: JSON.stringify(message) }))
  /** The server's welcome: `acked` messages had from this seat, and the table at `rev`. */
  const welcome = (acked: number, rev: number) => {
    act(() => latest().socket.onopen?.())
    hear({ type: 'seated', room: '042137', seat, token: 'tok', role: 'player', options: DEFAULT_TABLE_OPTIONS, acked, seq: 1 })
    hear({ type: 'view', view: toPlayerView(state, seat), actions: offers, opponentConnected: true, canUndo: false, game: 0, rev, seq: 2 })
  }
  const drop = () => {
    act(() => latest().socket.onclose?.())
    act(() => vi.advanceTimersByTime(1000))
  }
  return { result, lines, latest, hear, welcome, drop }
}

describe('a table whose line drops', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is the same client to the server every time it connects', () => {
    const { lines, welcome, drop } = harness()
    welcome(0, 0)
    drop()
    expect(lines).toHaveLength(2)
    expect(lines[0].url).toMatch(/^ws:\/\/test\?session=.{10,}$/)
    expect(lines[1].url).toBe(lines[0].url)
  })

  it('makes the move that was on its way, once it is back', () => {
    const { result, latest, welcome, drop } = harness()
    welcome(0, 0)
    act(() => result.current.perform(offers[0]))
    const sent = latest().sent.at(-1)
    expect(sent).toEqual({ type: 'action', action: offers[0], on: 0, id: 1 })
    drop()
    welcome(0, 0)
    expect(latest().sent.slice(1)).toEqual([sent])
    expect(result.current.actions).toEqual([])
  })

  it('does not make it again when the server had it', () => {
    const { result, latest, welcome, drop } = harness()
    welcome(0, 0)
    act(() => result.current.perform(offers[0]))
    drop()
    welcome(1, 1)
    expect(latest().sent).toHaveLength(1)
    expect(result.current.actions).toHaveLength(offers.length)
  })

  it('draws nothing from a line it has given up on', () => {
    const { result, lines, welcome, drop, hear } = harness()
    welcome(0, 3)
    const old = lines[0].socket.onmessage
    drop()
    welcome(0, 3)
    hear({ type: 'presence', opponentConnected: true, seq: 3 })
    act(() => old?.({ data: JSON.stringify({ type: 'presence', opponentConnected: false, seq: 99 }) }))
    expect(result.current.opponentConnected).toBe(true)
  })
})
