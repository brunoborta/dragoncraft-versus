import { createGame, legalActions, toPlayerView } from '@dcv/engine'
import type { Action } from '@dcv/engine'
import { describe, expect, it } from 'vitest'
import { parseClientMessage } from './parse.js'
import { DEFAULT_TABLE_OPTIONS } from './messages.js'
import type { ClientMessage, Sent } from './messages.js'
import { RemoteTable } from './remote.js'

const game = createGame(5)
const mine = game.current
const offers = legalActions(game)
const [move] = offers

function seated(acked: number, seq = 1): Sent {
  return { type: 'seated', room: '042137', seat: mine, token: 'tok', role: 'player', options: DEFAULT_TABLE_OPTIONS, acked, seq }
}
function view(rev: number, seq: number, more: { actions?: Action[]; connected?: boolean; game?: number } = {}): Sent {
  return {
    type: 'view',
    view: toPlayerView(game, mine),
    actions: more.actions ?? offers,
    canUndo: false,
    opponentConnected: more.connected ?? true,
    game: more.game ?? 0,
    rev,
    seq,
  }
}

/** At the table, their turn, having heard `seated` and revision 4, with `acked` messages taken from them so far. */
function atTable(acked = 0) {
  const table = new RemoteTable({ room: '042137', token: 'tok', session: 's', now: () => 0 })
  expect(table.opened()).toEqual({ type: 'join', room: '042137', token: 'tok' })
  expect(table.receive(seated(acked))).toEqual([])
  table.receive(view(4, 2))
  expect(table.state.actions).toBe(offers)
  return table
}

describe('what a player’s end of a table asks for', () => {
  it('is numbered on from what the server has had, and says what it was made on', () => {
    const table = atTable(7)
    expect(table.ask({ type: 'awake' })).toEqual({ type: 'awake', id: 8 })
    expect(table.ask({ type: 'action', action: move })).toEqual({ type: 'action', action: move, on: 4, id: 9 })
  })

  it('is one thing at a time: nothing is offered until it is answered, and the table it is answered with has been seen', () => {
    const table = atTable()
    table.ask({ type: 'action', action: move })
    expect(table.state.actions).toEqual([])
    // somebody else's news is not the answer
    table.receive(view(4, 3))
    expect(table.state.actions).toEqual([])
    table.receive({ type: 'ack', id: 1, rev: 5, seq: 4 })
    expect(table.state.actions).toEqual([])
    table.receive(view(5, 5))
    expect(table.state.actions).toBe(offers)
  })

  it('is offered again when it was refused, with the view that came behind the refusal', () => {
    const table = atTable()
    table.ask({ type: 'undo' })
    table.receive({ type: 'error', code: 'stale', message: '', id: 1, seq: 3 })
    expect(table.state.actions).toEqual([])
    table.receive(view(6, 4))
    expect(table.state.actions).toBe(offers)
  })

  it('is sent again when the connection went before it was answered, and only if it never got there', () => {
    for (const [acked, again] of [[0, [{ type: 'action', action: move, on: 4, id: 1 }]], [1, []]] as [number, ClientMessage[]][]) {
      const table = atTable()
      table.ask({ type: 'action', action: move })
      table.closed()
      expect(table.state).toMatchObject({ status: 'connecting', actions: [] })
      table.opened()
      expect(table.receive(seated(acked))).toEqual(again)
      expect(table.waiting).toBe(again.length)
      table.receive(view(4 + acked, 2))
      // with the move on its way again, it is not there to be made twice
      expect(table.state.actions.length > 0).toBe(again.length === 0)
    }
  })

  it('takes new numbers when the server has forgotten some it did nothing about', () => {
    const table = atTable(3)
    table.ask({ type: 'awake' })
    table.ask({ type: 'rematch' })
    table.closed()
    table.opened()
    expect(table.receive(seated(3))).toEqual([{ type: 'rematch', id: 4 }])
  })

  it('is kept while there is nobody to tell, but for being there, which is no news by then', () => {
    const table = atTable()
    table.closed()
    expect(table.ask({ type: 'awake' })).toBeNull()
    expect(table.ask({ type: 'leave' })).toBeNull()
    table.opened()
    expect(table.receive(seated(0))).toEqual([{ type: 'leave', id: 1 }])
  })
})

describe('what it is asked for before it has been greeted', () => {
  const shown = () => {
    const table = new RemoteTable({ room: '042137', token: 'tok', session: 's', now: () => 0 })
    table.opened()
    // the view has overtaken the greeting
    table.receive(view(4, 2))
    return table
  }

  // found by the chaos harness: a rematch asked for just then went without a number, and when it arrived twice was asked for twice
  it('waits for the greeting, and goes with a number', () => {
    const table = shown()
    expect(table.ask({ type: 'rematch' })).toBeNull()
    expect(table.state.youWant).toBe(true)
    expect(table.ask({ type: 'awake' })).toBeNull()
    expect(table.receive(seated(6))).toEqual([{ type: 'rematch', id: 7 }])
    expect(table.ask({ type: 'leave' })).toEqual({ type: 'leave', id: 8 })
  })

  it('goes as it is to a server from before there were numbers', () => {
    const table = shown()
    expect(table.ask({ type: 'forfeit' })).toBeNull()
    expect(table.receive({ type: 'seated', room: '1', seat: mine, token: 't', role: 'player', options: DEFAULT_TABLE_OPTIONS, seq: 1 })).toEqual([{ type: 'forfeit' }])
  })
})

describe('what it is told', () => {
  it('is left alone when something later has been heard, each part of it by itself', () => {
    const table = atTable()
    table.receive(view(6, 5))
    table.receive(view(5, 3, { actions: [] }))
    expect(table.state).toMatchObject({ rev: 6, actions: offers })

    // the opponent left (4) after the view that overtook it was sent (5): the view knows
    table.receive({ type: 'presence', opponentConnected: false, seq: 4 })
    expect(table.state.opponentConnected).toBe(true)
    table.receive({ type: 'presence', opponentConnected: false, seq: 7 })
    table.receive(view(7, 6, { connected: true }))
    expect(table.state).toMatchObject({ rev: 7, opponentConnected: false })
  })

  it('is nothing new the second time', () => {
    const table = atTable()
    const before = table.state
    table.receive(view(4, 2))
    table.receive(seated(0))
    expect(table.state).toBe(before)
  })

  it('is not offered before the server has said who we are, whichever comes first', () => {
    const table = new RemoteTable({ room: '042137', token: 'tok', session: 's', now: () => 0 })
    table.opened()
    table.receive(view(4, 2))
    expect(table.state.actions).toEqual([])
    table.receive(seated(0))
    expect(table.state.actions).toBe(offers)
  })

  it('starts counting again on every connection', () => {
    const table = atTable()
    table.receive(view(9, 40))
    table.closed()
    table.opened()
    table.receive(seated(0))
    table.receive(view(10, 2))
    expect(table.state.rev).toBe(10)
  })

  it('forgets who wanted a rematch once it has begun', () => {
    const table = atTable()
    table.receive({ type: 'rematch', youWant: true, opponentWants: true, seq: 3 })
    table.receive(view(5, 4, { game: 1 }))
    expect(table.state).toMatchObject({ game: 1, youWant: false, opponentWants: false })
  })
})

describe('a server from before there were numbers', () => {
  it('is sent none, and nothing twice', () => {
    const table = new RemoteTable({ room: null, session: 's', now: () => 0 })
    expect(table.opened()).toEqual({ type: 'create' })
    table.receive({ type: 'seated', room: '1', seat: mine, token: 't', role: 'player', options: DEFAULT_TABLE_OPTIONS })
    table.receive({ type: 'view', view: toPlayerView(game, mine), actions: offers, opponentConnected: true })
    expect(table.ask({ type: 'action', action: move })).toEqual({ type: 'action', action: move })
    expect(table.state.actions).toEqual([])
    table.closed()
    table.opened()
    expect(table.receive({ type: 'seated', room: '1', seat: mine, token: 't', role: 'player', options: DEFAULT_TABLE_OPTIONS })).toEqual([])
  })
})

describe('the numbers on a message', () => {
  it('are kept when they are numbers, and the message refused when they are not', () => {
    const numbered = { type: 'action', action: move, id: 3, on: 0 }
    expect(parseClientMessage(JSON.stringify(numbered))).toEqual(numbered)
    expect(parseClientMessage('{"type":"leave","id":1,"on":4}')).toEqual({ type: 'leave', id: 1 })
    for (const id of ['0', '-1', '1.5', '"1"', 'null', '1e99']) expect(parseClientMessage(`{"type":"undo","id":${id}}`)).toBeNull()
    for (const on of ['-1', '0.5', '"0"']) expect(parseClientMessage(`{"type":"undo","on":${on}}`)).toBeNull()
  })

  it('do not come with a mode two people cannot play', () => {
    expect(parseClientMessage('{"type":"create","mode":"fountain"}')).toEqual({ type: 'create', mode: 'fountain' })
    expect(parseClientMessage('{"type":"create","mode":"solo"}')).toBeNull()
  })
})
