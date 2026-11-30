import { createGame, key, single, toPlayerView } from '@dcv/engine'
import type { PlayerView } from '@dcv/engine'
import { render } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { Table } from '../game/table.js'
import { GameScreen } from './GameScreen.js'

// the fire is drawn and heard on one rule; in tests nothing is drawn (animations are off), so it is heard
const loops = vi.hoisted(() => [] as [string, boolean][])
vi.mock('../sound/audio.js', async (actual) => ({
  ...(await actual<typeof import('../sound/audio.js')>()),
  useLoopSound: (name: string, on: boolean) => loops.push([name, on]),
}))
const burning = () => loops.some(([name, on]) => name === 'fire-burn' && on)

const base = toPlayerView(createGame(2), 0)
const at = { q: 0, r: 0 }

function screenFor(current: 0 | 1) {
  const view: PlayerView = { ...base, current, board: { [key(at)]: [single('meat')] }, pending: [{ kind: 'meat', at }] }
  const table: Table = {
    view,
    // the other side's turn offers you nothing
    actions: current === base.seat ? [{ type: 'skipFireUp' }] : [],
    perform: () => {},
    undo: () => {},
    canUndo: false,
    undos: 0,
    forfeit: () => {},
    status: { kind: 'playing' },
    opponentConnected: true,
    opponentLabel: 'Opponent',
  }
  render(<GameScreen table={table} view={view} label="Online" detail="" restartLabel="Main menu" onRestart={() => {}} />)
}

describe('a fired-up token waiting on its ability', () => {
  beforeEach(() => {
    loops.length = 0
  })

  it('burns on while you choose its target', () => {
    screenFor(0)
    expect(burning()).toBe(true)
  })

  it('burns on for the other side too, while they choose theirs', () => {
    screenFor(1)
    expect(burning()).toBe(true)
  })
})
