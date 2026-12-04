import { DECK, createGame, toPlayerView } from '@dcv/engine'
import { act, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LIGHTS_UP } from '../game/presentation.js'
import type { PresentationEvent } from '../game/presentation.js'
import { Hand } from './Hand.js'
import { StarburstPrompt } from './Prompt.js'

const view = toPlayerView(createGame(4, { mode: 'fancy', fancies: ['starburst', 'flair'] }), 0)
const drawn = DECK.find((card) => !view.you.hand.some((held) => held.id === card.id))!
const slots = () => [...document.querySelectorAll<HTMLElement>('.hand .fan-slot')]

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

describe('a Starburst’s card in the hand', () => {
  it('stands in the fan, lights up as one that scores once it has been seen, and leaves its place empty', () => {
    const hand = (guest: Parameters<typeof Hand>[0]['guest']) => <Hand view={view} actions={[]} onAct={() => {}} guest={guest} />
    const { rerender } = render(hand({ card: drawn, scores: true, leaving: false }))
    expect(slots()).toHaveLength(3)
    expect(slots()[2].dataset.guest).toBe('here')
    expect(screen.queryByText('Score')).toBeNull()
    act(() => void vi.advanceTimersByTime(LIGHTS_UP))
    expect(slots()[2].textContent).toContain('Score')
    rerender(hand({ card: drawn, scores: true, leaving: true }))
    expect(slots()[2].dataset.guest).toBe('leaving')
    rerender(hand(null))
    expect(slots()).toHaveLength(2)
  })

  it('kept, it is the same card in the same place, before and after it is the hand’s', () => {
    const later = { ...view, you: { ...view.you, hand: [...view.you.hand, drawn] } }
    const { rerender } = render(<Hand view={later} actions={[]} onAct={() => {}} onTheWay={new Set([drawn.id])} guest={{ card: drawn, scores: false, leaving: false }} />)
    expect(slots()).toHaveLength(3)
    const card = slots()[2]
    act(() => void vi.advanceTimersByTime(LIGHTS_UP * 2))
    expect(screen.queryByText('Score')).toBeNull()
    rerender(<Hand view={later} actions={[]} onAct={() => {}} />)
    expect(slots()).toHaveLength(3)
    expect(slots()[2]).toBe(card)
    expect(card.dataset.guest).toBeUndefined()
  })
})

describe('what the panel says meanwhile', () => {
  const base = { seat: 0 as const, entry: { seat: 0 as const, action: { type: 'useFancy' as const, fancy: 'starburst' as const } }, board: {} }
  const reveal = (outcome: 'scores' | 'again' | 'kept', seq: number): PresentationEvent => ({ ...base, seq, kind: 'reveal', outcome, card: drawn, hexes: [] })
  const says = () => document.querySelector('.prompt-text')?.textContent

  it('a line a step, and whose it is', () => {
    const { rerender } = render(<StarburstPrompt event={reveal('scores', 1)} mine />)
    expect(says()).toBe('Starburst draws a card…')
    act(() => void vi.advanceTimersByTime(LIGHTS_UP))
    expect(says()).toBe('The board completes it: it scores!')
    rerender(<StarburstPrompt event={reveal('again', 2)} mine />)
    expect(says()).toBe('…and draws another')
    rerender(<StarburstPrompt event={reveal('kept', 3)} mine={false} />)
    expect(says()).toBe('Opponent draws a card…')
    act(() => void vi.advanceTimersByTime(LIGHTS_UP))
    expect(says()).toBe('It stays in their hand')
  })
})
