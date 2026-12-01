import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'
import { SettingsDialog } from '../components/SettingsDialog.js'
import { DEFAULT_GAME_OPTIONS } from '../game/settings.js'
import type { PresentationEvent } from '../game/presentation.js'
import { landingDelay } from '../components/Moments.js'
import { nextScoreRun, soundFor } from './cues.js'
import type { ScoreRun } from './cues.js'
import { reloadSoundPrefs, soundPrefs } from './prefs.js'

const event = (over: Partial<PresentationEvent> & Pick<PresentationEvent, 'kind'>, seat: 0 | 1 = 0) =>
  ({ seat, entry: {} as PresentationEvent['entry'], seq: 1, board: {}, ...over }) as PresentationEvent

describe('the cards scored in a turn', () => {
  const score = (seat: 0 | 1 = 0) => event({ kind: 'score', cardId: 'x', card: null, hexes: [] }, seat)
  const through = (...events: PresentationEvent[]) =>
    events.reduce<ScoreRun | null>((run, next) => nextScoreRun(run, next), null)

  it('count up through a turn, each a step higher than the last', () => {
    expect(through(score())).toEqual({ seat: 0, scored: 0 })
    expect(through(score(), score(), score())).toEqual({ seat: 0, scored: 2 })
    // what else the turn does between them does not start it over
    expect(through(score(), event({ kind: 'coin' }), score())).toEqual({ seat: 0, scored: 1 })
  })

  it('start over on a new turn, and for the other side', () => {
    expect(through(score(), score(), event({ kind: 'endTurn' }), score(1))).toEqual({ seat: 1, scored: 0 })
    expect(through(score(), score(1))).toEqual({ seat: 1, scored: 0 })
  })
})

describe('what the table sounds like', () => {
  it('a placement lands with its token, a clack when it goes on a stack', () => {
    const at = { q: 0, r: 1 }
    const token = { kind: 'single', type: 'iron' } as const
    const lone = { '0,1': [{ id: 'a', token }] }
    const stacked = { '0,1': [{ id: 'b', token }, { id: 'a', token }] }
    expect(soundFor(event({ kind: 'place', at, id: 'a', token, board: lone }), 0)).toEqual({ name: 'place', delay: landingDelay(true) })
    expect(soundFor(event({ kind: 'place', at, id: 'a', token, board: stacked }, 1), 0)).toEqual({
      name: 'stack',
      delay: landingDelay(false),
    })
  })

  it('each fire-up its own, and a score is louder when it is yours', () => {
    expect(soundFor(event({ kind: 'fireUp', ability: 'potion', at: null }), 0)?.name).toBe('fire-potion')
    expect(soundFor(event({ kind: 'score', cardId: 'x', card: null, hexes: [] }), 0)?.name).toBe('score')
    expect(soundFor(event({ kind: 'score', cardId: 'x', card: null, hexes: [] }, 1), 0)?.name).toBe('scoreTheirs')
  })

  it('a takeback is heard once, as its arrow turns', () => {
    expect(soundFor(event({ kind: 'undo', undo: true }), 0)?.name).toBe('undo')
    const token = { kind: 'single', type: 'iron' } as const
    expect(soundFor(event({ kind: 'unplace', at: { q: 0, r: 0 }, id: 'a', token, undo: true }), 0)).toBeNull()
    expect(soundFor(event({ kind: 'other' }), 0)).toBeNull()
  })
})

describe('the sound setting', () => {
  beforeEach(() => {
    localStorage.clear()
    reloadSoundPrefs()
  })

  it('is on unless turned off, and turned off it stays off on this device, online too', () => {
    expect(soundPrefs().effects).toBe(true)
    render(<SettingsDialog options={DEFAULT_GAME_OPTIONS} onClose={() => {}} />)
    const box = screen.getByRole<HTMLInputElement>('checkbox', { name: /Sound effects/ })
    expect(box.checked).toBe(true)
    fireEvent.click(box)
    expect(box.checked).toBe(false)
    reloadSoundPrefs()
    expect(soundPrefs().effects).toBe(false)
  })
})

