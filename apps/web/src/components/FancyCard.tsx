import type { Fancy } from '@dcv/engine'
import { useLayoutEffect, useRef, useState } from 'react'
import type { CSSProperties, ReactNode } from 'react'
import { useArt } from '../art/ArtContext.js'
import { FANCY_ART, FANCY_KIND, FANCY_TEXT } from '../game/modes.js'

/** A fancy's picture: a stand-in, one of the dragons there are in a colour of its own. */
export function FancyPortrait({ fancy, className = 'fancy-portrait', style }: { fancy: Fancy; className?: string; style?: CSSProperties }) {
  const art = useArt()
  const { portrait, hue } = FANCY_ART[fancy]
  return (
    <img
      className={className}
      src={portrait === 'you' ? art.avatarYou : art.avatarOpponent}
      style={{ filter: `hue-rotate(${hue}deg)`, ...style }}
      alt=""
      draggable={false}
    />
  )
}

/**
 * A fancy, whole: its picture, its name, whether it is paid for or always on,
 * and what it does. The one face it has everywhere it can be read — the draft
 * and its details — with room under it for who picked it or a button.
 */
export function FancyCard({ fancy, children }: { fancy: Fancy; children?: ReactNode }) {
  const { name, kind, text, note } = FANCY_TEXT[fancy]
  return (
    <article className="fancy-card" data-kind={kind} data-fancy={fancy}>
      <FancyPortrait fancy={fancy} />
      <div className="fancy-body">
        <p className="fancy-head">
          <strong>{name}</strong>
          <span className="fancy-kind">{FANCY_KIND[kind].cost}</span>
        </p>
        <p className="fancy-text">{text}</p>
        {note ? <p className="fancy-note">{note}</p> : null}
        {children}
      </div>
    </article>
  )
}

/** Where a fancy's portrait stood when its card was put away. */
export type Portrayed = { fancy: Fancy; from: DOMRect }

/** How long they take to their places: a little more than Maple to his, there being two and further to go. */
export const ZOOM_MS = 900

/**
 * The two fancies leaving the screen that introduced them for their place over
 * the coins, getting smaller on the way: what Professor Maple does when the
 * class is over and he takes the opponent's seat.
 */
export function FancyZoom({ leaving, onLanded }: { leaving: readonly Portrayed[]; onLanded: () => void }) {
  const [places, setPlaces] = useState<DOMRect[] | null>(null)
  const landed = useRef(onLanded)
  landed.current = onLanded
  useLayoutEffect(() => {
    const found = leaving.map(({ fancy }) => document.querySelector(`.fancy-medal[data-fancy="${fancy}"]`)?.getBoundingClientRect())
    if (found.some((place) => !place)) {
      landed.current()
      return
    }
    setPlaces(found as DOMRect[])
    const timer = setTimeout(() => landed.current(), ZOOM_MS)
    return () => clearTimeout(timer)
  }, [leaving])
  if (!places) return null
  return (
    <>
      {leaving.map(({ fancy, from }, index) => (
        <FancyPortrait
          key={fancy}
          fancy={fancy}
          className="coach-flight fancy-flight"
          style={
            {
              '--from-x': `${from.left}px`,
              '--from-y': `${from.top}px`,
              '--from-size': `${from.width}px`,
              '--to-x': `${places[index].left}px`,
              '--to-y': `${places[index].top}px`,
              '--to-size': `${places[index].width}px`,
              animationDuration: `${ZOOM_MS}ms`,
            } as CSSProperties
          }
        />
      ))}
    </>
  )
}
