import { key } from '@dcv/engine'
import type { Seat } from '@dcv/engine'
import { useEffect, useRef } from 'react'
import { landingDelay } from '../components/Moments.js'
import { CARD_FLIGHT, HOLD } from '../game/presentation.js'
import type { PresentationEvent } from '../game/presentation.js'
import { playSound } from './audio.js'
import { STEPS } from './samples.js'
import type { SoundName } from './voices.js'

/**
 * What a moment of the table sounds like, and how long after it begins: the
 * sound goes with what the screen shows, so a placement is heard as the token
 * lands, not as it sets off. A takeback is heard once, as its arrow turns;
 * the moves it runs backwards are silent. Nothing for what shows nothing.
 */
export function soundFor(event: PresentationEvent, seat: Seat): { name: SoundName; delay: number } | null {
  const mine = event.seat === seat
  if (event.undo) return event.kind === 'undo' ? { name: 'undo', delay: 0 } : null
  switch (event.kind) {
    case 'draw':
      return { name: 'draw', delay: 0 }
    case 'place': {
      const stacked = (event.board[key(event.at)]?.length ?? 0) > 1
      return { name: stacked ? 'stack' : 'place', delay: landingDelay(mine) }
    }
    case 'fireUp':
      return { name: `fire-${event.ability}`, delay: 0 }
    case 'crystalKeep':
      return { name: 'pick', delay: 0 }
    case 'move':
      return { name: 'move', delay: 0 }
    case 'swap':
      return { name: 'swap', delay: 0 }
    case 'score':
      return { name: mine ? 'score' : 'scoreTheirs', delay: 0 }
    case 'coin':
      return { name: 'coin', delay: 0 }
    case 'reveal':
      return { name: 'card', delay: CARD_FLIGHT }
    case 'flip':
      return { name: 'coin', delay: 0 }
    case 'fountain':
      return { name: 'stack', delay: mine ? 220 : HOLD.fountain }
    case 'endTurn':
      return { name: 'turn', delay: 0 }
    default:
      return null
  }
}

/** A turn's cards scored so far: whose turn, and how many before the one now. */
export type ScoreRun = { seat: Seat; scored: number }

/**
 * The cards scored in a turn climb: each one a step higher than the one before
 * (by the sound's step in steps.json, set in the playground), from the turn's
 * first. A turn ending, or the other side's moment, starts it over.
 */
export function nextScoreRun(run: ScoreRun | null, event: PresentationEvent): ScoreRun | null {
  if (event.undo) return run
  if (event.kind === 'endTurn' || (run && run.seat !== event.seat)) run = null
  if (event.kind !== 'score') return run
  return { seat: event.seat, scored: run ? run.scored + 1 : 0 }
}

/** How far a scored card is raised, in semitones: a semitone a card unless the playground set otherwise. */
export function scorePitch(name: SoundName, run: ScoreRun): number {
  return run.scored * (STEPS[name] || 1)
}

// when each of a coin's two cards is heard, after the coin's own moment is mostly over
const CARDS_IN = [0, 320]

/** The table's sounds: each moment once, as it starts playing on screen. */
export function useTableSounds(event: PresentationEvent | null, seat: Seat): void {
  const heard = useRef<number | null>(null)
  const run = useRef<ScoreRun | null>(null)
  useEffect(() => {
    if (!event || heard.current === event.seq) return
    heard.current = event.seq
    run.current = nextScoreRun(run.current, event)
    const cue = soundFor(event, seat)
    if (cue) playSound(cue.name, cue.delay, event.kind === 'score' && run.current ? scorePitch(cue.name, run.current) : 0)
    // the two cards the other side's coin buys, one at a time, as the coin goes (yours are heard as your hand deals them in: Hand)
    if (event.kind === 'coin' && event.entry.action.type === 'spendCoin' && !event.undo && event.seat !== seat) for (const at of CARDS_IN) playSound('card', HOLD.coin * 0.8 + at)
  }, [event, seat])
}
