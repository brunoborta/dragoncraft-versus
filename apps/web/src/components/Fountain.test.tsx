import { applyAction, createGame, legalActions, single, toPlayerView } from '@dcv/engine'
import type { Action, GameState } from '@dcv/engine'
import { act, fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import type { Table } from '../game/table.js'
import { GameScreen } from './GameScreen.js'

const meat = single('meat')

/** Four meats in a line and a stack to land on, in SCORE, for either seat to claim the meat card. */
function ready(current: 0 | 1): GameState {
  const state = createGame(3, { mode: 'fountain' })
  const board = { '-1,-1': [meat], '0,-1': [meat], '1,-1': [meat], '2,-1': [meat], '0,2': [single('bread'), single('iron')] }
  return { ...state, current, phase: 'score', pending: [], board }
}

/** A move of the other seat's, as it would come from the machine. */
let theirs: (action: Action) => void

function Host({ start }: { start: GameState }) {
  const [state, setState] = useState(start)
  theirs = (action) => setState((now) => applyAction(now, action))
  const view = toPlayerView(state, 0)
  const table: Table = {
    view,
    actions: state.current === 0 ? legalActions(state) : [],
    perform: theirs,
    undo() {},
    canUndo: false,
    undos: 0,
    forfeit() {},
    status: { kind: 'playing' },
    opponentConnected: true,
    opponentLabel: 'Easy AI',
  }
  return <GameScreen table={table} view={view} label="Easy" detail="" restartLabel="Main menu" onRestart={() => {}} />
}

const onBoard = () => document.querySelectorAll('.fountain-piece').length
const cushion = (side: 'you' | 'opponent') => document.querySelector(`.held-slot[data-side="${side}"] .held-glyph[data-fountain]`)

describe('the fountain, moved', () => {
  const beside = () => screen.queryByRole('button', { name: /not on the board yet$/ })

  it('waits beside the board, goes to your cushion when you claim a card, is shown on the space chosen, and lands there', () => {
    render(<Host start={ready(0)} />)
    expect(beside()).not.toBeNull()
    expect(onBoard()).toBe(0)
    expect(cushion('you')).toBeNull()

    // it wears the tab a card in hand does, and the card is behind it
    const medal = screen.getByRole('button', { name: /one to claim now/ })
    fireEvent.click(medal)
    fireEvent.click(screen.getByRole('button', { name: /^Score Fountain card: four Meat/ }))
    expect(document.querySelector('.fountain-drawer')).toBeNull()
    expect(onBoard()).toBe(0)
    expect(beside()).toBeNull()
    expect(cushion('you')).not.toBeNull()
    expect(screen.getByLabelText('Your tray: the fountain, to be put down')).toBeDefined()
    expect(screen.getByText('Move the fountain to another space')).toBeDefined()

    const space = screen.getByLabelText(/^0,2: /)
    fireEvent.click(space)
    expect(document.querySelector('.fountain-piece')?.hasAttribute('data-preview')).toBe(true)
    // alone, as it would stand: the stack it would take the place of is in the corner, and not under it
    expect(space.querySelector('.token-arrive')).toBeNull()
    expect(screen.getByLabelText('Stack at 0,2')).toBeDefined()
    expect(cushion('you')?.hasAttribute('data-away')).toBe(true)

    fireEvent.click(space)
    expect(cushion('you')).toBeNull()
    expect(screen.getByLabelText('0,2: fountain')).toBeDefined()
    // and then the stack it landed on is chosen from, over the same cushion
    expect(document.querySelectorAll('.crystal-slot')).toHaveLength(2)
    fireEvent.click(screen.getByLabelText('Keep Iron'))
    expect(screen.getByRole('img', { name: /^Your token: Iron/ })).toBeDefined()
  })

  it('goes to the opponent’s cushion when they claim one, and from there to its space', () => {
    render(<Host start={ready(1)} />)
    act(() => theirs({ type: 'claimFountain', cardId: 'fountain-meat' }))
    expect(onBoard()).toBe(0)
    expect(cushion('opponent')).not.toBeNull()
    expect(cushion('you')).toBeNull()
    act(() => theirs({ type: 'moveFountain', to: { q: -2, r: 0 } }))
    expect(cushion('opponent')).toBeNull()
    expect(beside()).toBeNull()
    expect(screen.getByLabelText('-2,0: fountain')).toBeDefined()
  })
})
