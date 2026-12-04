import type { Action, PlayerView, ShopCard } from '@dcv/engine'
import { useEffect, useLayoutEffect, useRef, useState } from 'react'
import { HOLD, LIGHTS_UP } from '../game/presentation.js'
import { useReducedMotion } from '../motion.js'
import { playSound } from '../sound/audio.js'
import { CardView } from './CardView.js'

const NOBODY: ReadonlySet<string> = new Set()

/** How far each card turns from the middle of the fan, in degrees. */
const FAN_STEP = 4

/** When cards come into the hand (a coin's two): the first as the coin's moment ends, the next after it. */
export const DEAL_FIRST = HOLD.coin * 0.6
export const DEAL_GAP = 320

/**
 * The cards that came into the hand, held back and let in one at a time
 * (DEAL_FIRST, then every DEAL_GAP), each heard as it lands; the cards
 * already there stay as they are. A card `told` on its own is in the fan by
 * then, as its guest: it simply stays. Those on the first showing are simply
 * there, and so is everything under reduced motion.
 */
function useDealt(ids: readonly string[], told: ReadonlySet<string>): { waiting: ReadonlySet<string>; dealt: ReadonlySet<string> } {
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
    const fresh = ids.filter((id) => !seen.has(id) && !told.has(id))
    for (const id of ids) seen.add(id)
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
 * Your cards in a fan above your bar. Two, or three when Trinity is in play;
 * a coin's two more, or a Starburst's one, stand beside them for a while.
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
  onTheWay = NOBODY,
  guest = null,
}: {
  /**
   * A card a Starburst is showing, in the fan while it does: it comes off the
   * deck, and one that scores lights up as any card that can (`scores`) and
   * leaves an empty place behind as it goes (`leaving`).
   */
  guest?: { card: ShopCard; scores: boolean; leaving: boolean } | null
  /** Cards in hand by the rules and not yet on screen: a Starburst is still showing them. */
  onTheWay?: ReadonlySet<string>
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
  const told = useRef(new Set<string>())
  for (const id of onTheWay) told.current.add(id)
  const here = view.you.hand.filter((card) => !onTheWay.has(card.id))
  const { waiting, dealt } = useDealt(
    here.map((card) => card.id),
    told.current,
  )
  const cards = here.filter((card) => !waiting.has(card.id))
  if (guest) cards.push(guest.card)
  // lit once it has landed and been read, not as it lands
  const [lit, setLit] = useState<string | null>(null)
  const lights = guest?.scores ? guest.card.id : null
  useEffect(() => {
    if (!lights) return setLit(null)
    const timer = setTimeout(() => setLit(lights), LIGHTS_UP)
    return () => clearTimeout(timer)
  }, [lights])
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
              data-guest={card === guest?.card ? (guest.leaving ? 'leaving' : 'here') : undefined}
              style={{ '--fan-angle': `${offset * FAN_STEP}deg`, '--fan-drop': `${Math.abs(offset) * 4}px` } as React.CSSProperties}
            >
              <CardView
                card={card}
                scoreable={action !== undefined || lit === card.id}
                highlight={highlightScoreable || lit === card.id}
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
