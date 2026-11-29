import type { Action, PlayerView } from '@dcv/engine'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HOLD } from '../game/presentation.js'
import { useReducedMotion } from '../motion.js'
import { playSound } from '../sound/audio.js'
import { CardView } from './CardView.js'

/** How far each card turns from the middle of the fan, in degrees. */
const FAN_STEP = 4

/** When cards come into the hand (a coin's two): the first as the coin's moment ends, the next after it. */
export const DEAL_FIRST = HOLD.coin * 0.6
export const DEAL_GAP = 320

/**
 * The cards that came into the hand, held back and let in one at a time
 * (DEAL_FIRST, then every DEAL_GAP), each heard as it lands; the cards
 * already there stay as they are. Those on the first showing are simply
 * there, and so is everything under reduced motion.
 */
function useDealt(ids: readonly string[]): { waiting: ReadonlySet<string>; dealt: ReadonlySet<string> } {
  const still = useReducedMotion()
  const known = useRef<Set<string> | null>(null)
  const [waiting, setWaiting] = useState<ReadonlySet<string>>(new Set())
  const [dealt, setDealt] = useState<ReadonlySet<string>>(new Set())
  const timers = useRef<number[]>([])
  const key = ids.join(' ')
  // before the paint: a card come in is never seen before its turn
  useLayoutEffect(() => {
    const seen = known.current
    if (!seen) {
      known.current = new Set(ids)
      return
    }
    const fresh = ids.filter((id) => !seen.has(id))
    for (const id of fresh) seen.add(id)
    if (!fresh.length || still) return
    setWaiting((current) => new Set([...current, ...fresh]))
    fresh.forEach((id, i) => {
      timers.current.push(
        window.setTimeout(() => {
          setWaiting((current) => new Set([...current].filter((each) => each !== id)))
          setDealt((current) => new Set([...current, id]))
          playSound('card')
        }, DEAL_FIRST + i * DEAL_GAP),
      )
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, still])
  useEffect(() => () => timers.current.forEach((timer) => window.clearTimeout(timer)), [])
  return { waiting, dealt }
}

/**
 * Your cards in a fan above your bar. Sized for two or three — the Fancy
 * token that allows a third does not exist in the engine yet, but the hand is
 * built so a third card fits without squeezing (plan 1.1, Konzepttafel).
 *
 * The hand stays on screen through every decision: the cards are what tell you
 * whether the space you are about to pick completes one.
 */
export function Hand({
  view,
  actions,
  onAct,
  completing = new Set(),
  picking,
  highlightScoreable = true,
}: {
  view: PlayerView
  actions: readonly Action[]
  onAct: (action: Action) => void
  /** Cards the hovering token would complete: they glow and rise (the card-glow option). */
  completing?: ReadonlySet<string>
  /**
   * After a coin: the cards are the choice, here in the hand. A tap marks a
   * card to keep; the bar confirms once all but two are marked, and those two
   * go back under the deck.
   */
  picking?: { picked: readonly string[]; onToggle: (cardId: string) => void }
  /** The card-glow option: a card you can score now stands out. Off, it still scores on a tap. */
  highlightScoreable?: boolean
}) {
  const scoring = actions.filter((action) => action.type === 'scoreCard')
  const { waiting, dealt } = useDealt(view.you.hand.map((card) => card.id))
  const cards = view.you.hand.filter((card) => !waiting.has(card.id))
  const middle = (cards.length - 1) / 2

  return (
    <section className="hand" aria-label="Your hand" data-count={cards.length} data-picking={picking ? 'true' : undefined}>
      <div className="hand-cards">
        {cards.map((card, index) => {
          const action = scoring.find((candidate) => candidate.cardId === card.id)
          const offset = index - middle
          return (
            <div
              key={card.id}
              className="fan-slot"
              data-completes={completing.has(card.id) || undefined}
              data-dealt={dealt.has(card.id) || undefined}
              style={{ '--fan-angle': `${offset * FAN_STEP}deg`, '--fan-drop': `${Math.abs(offset) * 4}px` } as React.CSSProperties}
            >
              <CardView
                card={card}
                scoreable={action !== undefined}
                highlight={highlightScoreable}
                completes={completing.has(card.id)}
                onScore={action ? () => onAct(action) : undefined}
                picked={picking?.picked.includes(card.id)}
                onPick={picking ? () => picking.onToggle(card.id) : undefined}
              />
            </div>
          )
        })}
      </div>
    </section>
  )
}
