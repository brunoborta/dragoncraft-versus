import { BOARD, hexEq, key } from '@dcv/engine'
import type { Hex, Seat, ShopCard } from '@dcv/engine'
import { motion } from 'motion/react'
import { useEffect, useId, useLayoutEffect, useState } from 'react'
import { useArt } from '../art/ArtContext.js'
import { HEX_SIZE, hexCenter, hexOnScreen, hexPoints } from '../geometry.js'
import type { PresentationEvent } from '../game/presentation.js'
import { CARD_FLIGHT, FLIGHT, HOLD, LIGHTS_UP } from '../game/presentation.js'
import { useReducedMotion } from '../motion.js'
import { DRAGON_THEME } from '../theme.js'
import { FountainGlyph } from './FountainGlyph.js'
import { STONE_SCALE, TOKEN_RADIUS } from './HexCell.js'
import { DEF } from './SvgDefs.js'
import { StarIcon, UndoIcon } from './icons.js'
import { PatternGlyph } from './PatternGlyph.js'
import { TokenGlyph } from './TokenGlyph.js'

/**
 * The moments drawn over the board while an event plays (plan section 4).
 * None of them is the truth: the cells underneath already show the result,
 * and a tap anywhere skips the lot. Everything here is `aria-hidden`; the
 * screen reader hears the announcement the presentation hook writes.
 */

/* ------------------------------------------------------------------ M2 ----- */

/** A token's size in its slot, in px: the flights start or end at this size. */
function slotSize(selector: string, within: HTMLElement | null): number {
  return within?.querySelector(selector)?.getBoundingClientRect().width || 48
}

const SLOT = { you: '.held-slot[data-side="you"] .held-anchor', opponent: '.held-slot[data-side="opponent"] .held-anchor' }

/**
 * Where the held token actually rests in a tray, and its size — not the tray's
 * anchor plate, which is wider than the token and centred lower. A flight that
 * ends (or starts) anywhere else swaps for the real glyph with a visible jump.
 *
 * Computed from the slot's own CSS variables rather than measured off the
 * glyph, because during a flight the glyph is mounted but held in its arrival
 * keyframe's first frame (shifted and scaled), so its box lies. Mirrors the
 * `.held-glyph` rule: centred, `--token` wide, its bottom `--slot-w * 0.12`
 * above the anchor's.
 */
function heldSpot(side: 'you' | 'opponent', within: HTMLElement | null): { x: number; y: number; size: number } | null {
  const anchor = within?.querySelector(SLOT[side])
  if (!anchor || !within) return null
  const a = anchor.getBoundingClientRect()
  const b = within.getBoundingClientRect()
  const style = getComputedStyle(anchor)
  const size = parseFloat(style.getPropertyValue('--token')) || a.width * (2 / 3) || 48
  const lift = (parseFloat(style.getPropertyValue('--slot-w')) || a.width) * 0.12
  return {
    x: a.left + a.width / 2 - b.left,
    y: a.bottom - lift - (size * 1.075) / 2 - b.top,
    size,
  }
}

/**
 * A token out of the bag (M2), on its way to the hand that drew it: it rises
 * from the bag, shows itself big over the board for a beat — the one moment
 * everybody looks at what came out — and settles into its home: your tray
 * under the board, or the opponent's slot under their portrait. The bag
 * shakes meanwhile (CSS, on the bag). No caption: the token says what it is.
 *
 * Drawn over the whole screen, since it travels from the board's corner to a
 * slot outside the board.
 */
export function DrawFlight({
  event,
  seat,
  within,
  target,
  hold: holdMs,
}: {
  event: Extract<PresentationEvent, { kind: 'draw' }>
  seat: Seat
  within: HTMLElement | null
  /** Where it settles, as a selector: a crystal draw's arch slot. The drawer's tray or slot when absent. */
  target?: string
  /** How long the whole flight takes, ms; the draw's usual slot when absent. */
  hold?: number
}) {
  const reduced = useReducedMotion()
  const mine = event.seat === seat
  const [path, setPath] = useState<{ from: Point; mid: Point; to: Point; size: number; boost: number } | null>(null)

  useLayoutEffect(() => {
    const from = centreOf('.bag-art', within)
    const mid = centreOf('.board', within)
    if (target) {
      const to = centreOf(target, within)
      if (from && mid && to) setPath({ from, mid, to, size: slotSize(target, within), boost: 1 })
      return
    }
    /*
     * To the tray: the flight ends exactly where the token will rest, at the
     * token's own size, so the handover to the glyph is seamless. The reveal
     * over the board keeps the size it had when the flight was measured off
     * the wider anchor plate, hence the boost.
     */
    const spot = heldSpot(mine ? 'you' : 'opponent', within)
    if (from && mid && spot) {
      setPath({
        from,
        mid,
        to: { x: spot.x, y: spot.y },
        size: spot.size,
        boost: slotSize(mine ? SLOT.you : SLOT.opponent, within) / spot.size,
      })
    }
  }, [within, mine, target])

  if (!path) return null
  const hold = (holdMs ?? (mine ? HOLD.draw : HOLD.drawTheirs)) / 1000
  const { from, mid, to, size, boost } = path
  // the reveal: big over the board, bigger for your own draw
  const big = (mine ? 2.3 : 1.8) * boost
  return (
    <div className="draw-flight" data-side={mine ? 'you' : 'opponent'} aria-hidden="true">
      <motion.div
        className="draw-token"
        style={{ left: 0, top: 0, width: size, height: size * 1.075, margin: `${-size / 2}px 0 0 ${-size / 2}px` }}
        initial={reduced ? { x: to.x, y: to.y, opacity: 0 } : { x: from.x, y: from.y, scale: 0.4, rotate: -200, opacity: 0 }}
        animate={
          reduced
            ? { opacity: [0, 1, 0], transition: { duration: hold } }
            : {
                x: [from.x, mid.x, mid.x, to.x],
                y: [from.y, mid.y, mid.y, to.y],
                scale: [0.4, big * 1.08, big, 1],
                rotate: [-200, 8, 0, 0],
                opacity: [0, 1, 1, 1],
                transition: { duration: hold, times: [0, 0.38, 0.66, 1], ease: ['easeOut', 'easeInOut', 'easeIn'] },
              }
        }
      >
        <svg viewBox="-10 -10 20 21.5">
          <TokenGlyph token={event.token} radius={9} />
        </svg>
      </motion.div>
    </div>
  )
}

/**
 * The crystal's pick resolving (your own): the kept token slides from its arch
 * slot onto the tray's cushion, shrinking to the size a held token has there;
 * the others fly back into the bag, getting smaller until they vanish behind
 * it. The arch keeps its slots mounted but hidden while this plays, so each
 * flight starts exactly where its token stood.
 *
 * Taken back (`crystalUnkeep`), the same moment runs backwards: the kept token
 * rises off the cushion and settles into its slot, the others come out of the
 * bag, growing back to their size. Each slot shows its token as its flight
 * lands there.
 */
export function CrystalKeepMoment({
  event,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'crystalKeep' | 'crystalUnkeep' }>
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const backwards = event.kind === 'crystalUnkeep'
  type Leg = { from: Point; to: Point; size: number; end: number; kept: boolean }
  const [legs, setLegs] = useState<Leg[] | null>(null)

  useLayoutEffect(() => {
    const bag = centreOf('.bag-art', within)
    const cushion = heldSpot('you', within)
    const found: Leg[] = []
    for (const index of event.tokens.keys()) {
      const slot = `.crystal-slot[data-slot="${index}"]`
      const from = centreOf(slot, within)
      const kept = index === event.index
      const to = kept ? cushion : bag
      if (!from || !to) return
      const size = slotSize(slot, within)
      // the kept token ends exactly at the size it will have resting on the cushion
      found.push({ from, to, size, end: kept ? (cushion?.size ?? size) / size : 0.3, kept })
    }
    setLegs(found)
  }, [within, event])

  if (!legs || reduced) return null
  const hold = HOLD.crystalKeep / 1000
  return (
    <div className="draw-flight" data-side="you" aria-hidden="true">
      {legs.map((leg, index) => (
        <motion.div
          key={index}
          className="draw-token"
          style={{ left: 0, top: 0, width: leg.size, height: leg.size * 1.075, margin: `${-leg.size / 2}px 0 0 ${-leg.size / 2}px` }}
          initial={
            backwards
              ? { x: leg.to.x, y: leg.to.y, scale: leg.end, opacity: leg.kept ? 1 : 0 }
              : { x: leg.from.x, y: leg.from.y, scale: 1, opacity: 1 }
          }
          animate={
            backwards
              ? leg.kept
                ? {
                    // off the cushion, up and big over the arch, then down into its slot
                    x: [leg.to.x, (leg.from.x + leg.to.x) / 2, leg.from.x],
                    y: [leg.to.y, leg.from.y - 24, leg.from.y],
                    scale: [leg.end, 1.55, 1],
                    opacity: 1,
                    transition: { duration: hold, times: [0, 0.55, 1], ease: 'easeInOut' },
                  }
                : {
                    // out of the bag, growing back to the size of a slot
                    x: [leg.to.x, leg.to.x, leg.from.x],
                    y: [leg.to.y, leg.to.y, leg.from.y],
                    scale: [leg.end, leg.end, 1],
                    opacity: [0, 0.9, 1],
                    transition: { duration: hold, times: [0, 0.18, 1], ease: 'easeInOut' },
                  }
              : leg.kept
              ? {
                  // the keep, celebrated: it rises and grows, then settles onto the cushion at its resting size
                  x: [leg.from.x, (leg.from.x + leg.to.x) / 2, leg.to.x],
                  y: [leg.from.y, leg.from.y - 24, leg.to.y],
                  scale: [1, 1.55, leg.end],
                  opacity: 1,
                  transition: { duration: hold, times: [0, 0.45, 1], ease: 'easeInOut' },
                }
              : {
                  // the others are swallowed by the bag, getting smaller on the way
                  x: [leg.from.x, leg.to.x, leg.to.x],
                  y: [leg.from.y, leg.to.y, leg.to.y],
                  scale: [1, leg.end, leg.end],
                  opacity: [1, 0.9, 0],
                  transition: { duration: hold, times: [0, 0.82, 1], ease: 'easeInOut' },
                }
          }
        >
          <svg viewBox="-10 -10 20 21.5">
            <TokenGlyph token={event.tokens[index]} radius={9} />
          </svg>
        </motion.div>
      ))}
    </div>
  )
}

/**
 * The opponent's token leaving their slot for the space it lands on, before it
 * drops there (`FLIGHT` long; the cell's own drop takes over after). Yours
 * needs no flight: it was already hovering over the space. Drawn over the
 * whole screen, since the slot is outside the board.
 */
export function PlaceFlight({
  event,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'place' }>
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const [path, setPath] = useState<{ from: Point; to: Point; size: number; land: number; boost: number } | null>(null)

  useLayoutEffect(() => {
    // it lifts off exactly where it rested, at the token's own size, not the anchor plate's
    const spot = heldSpot('opponent', within)
    const to = hexOnScreen(within?.querySelector<SVGSVGElement>('svg.board'), within, event.at)
    if (spot && to)
      setPath({
        from: { x: spot.x, y: spot.y },
        to,
        size: spot.size,
        land: TOKEN_RADIUS * 2 * to.unit,
        boost: slotSize(SLOT.opponent, within) / spot.size,
      })
  }, [within, event.at])

  if (!path || reduced) return null
  const { from, to, size, land, boost } = path
  const lift = Math.max(40, Math.abs(to.x - from.x) * 0.25)
  return (
    <div className="draw-flight" data-side="opponent" aria-hidden="true">
      <motion.div
        className="draw-token place-flight"
        style={{ left: 0, top: 0, width: size, height: size * 1.075, margin: `${-size / 2}px 0 0 ${-size / 2}px` }}
        initial={{ x: from.x, y: from.y, scale: 1, opacity: 1 }}
        animate={{
          x: [from.x, (from.x + to.x) / 2, to.x, to.x],
          y: [from.y, Math.min(from.y, to.y) - lift, to.y, to.y],
          // up to the size it used to fly at, then lands a little bigger than its
          // cell's token: the cell's drop shrinks it into place
          scale: [1, 1.35 * boost, (land / size) * 1.3, (land / size) * 1.3],
          // solid all the way down; it hands over to the cell's token only as it arrives
          opacity: [1, 1, 1, 0],
          transition: { duration: FLIGHT / 1000, times: [0, 0.5, 0.94, 1], ease: 'easeInOut' },
        }}
      >
        <svg viewBox="-10 -10 20 21.5">
          <TokenGlyph token={event.token} radius={9} />
        </svg>
      </motion.div>
    </div>
  )
}

/**
 * The fountain between its space and a cushion: `up` from the space it leaves
 * to the cushion of whoever claimed a card, and `down` from the opponent's to
 * the space they chose. (Yours needs no flight down: like your tokens it is
 * hovering over the space already.) Takes `duration`, and whatever it flies to
 * shows it once it is there.
 */
export function FountainFlight({
  way,
  at,
  side,
  duration,
  within,
}: {
  way: 'up' | 'down'
  /** Its space; null, up from beside the board, where it stood until now. */
  at: Hex | null
  side: 'you' | 'opponent'
  duration: number
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const [path, setPath] = useState<{ from: Point; to: Point; size: number; scale: [number, number] } | null>(null)
  useLayoutEffect(() => {
    const home = heldSpot(side, within)
    const hex = at && hexOnScreen(within?.querySelector<SVGSVGElement>('svg.board'), within, at)
    const space = hex ?? (at ? null : centreOf('.fountain-medal', within))
    if (!space || !home) return
    // the glyph's box is 20 board units wide: that is its size on its space, and the cushion's own on the cushion
    const onBoard = (hex ? 20 * hex.unit : slotSize('.fountain-medal svg', within)) / home.size
    const spot = { x: home.x, y: home.y }
    setPath(
      way === 'up'
        ? { from: space, to: spot, size: home.size, scale: [onBoard, 1] }
        : { from: spot, to: space, size: home.size, scale: [1, onBoard] },
    )
  }, [way, at, side, within])

  if (!path || reduced) return null
  const { from, to, size, scale } = path
  const top = Math.min(from.y, to.y) - 40
  return (
    <div className="draw-flight" data-side={side} aria-hidden="true">
      <motion.div
        className="draw-token fountain-flight"
        style={{ left: 0, top: 0, width: size, height: size * 1.075, margin: `${-size / 2}px 0 0 ${-size / 2}px` }}
        initial={{ x: from.x, y: from.y, scale: scale[0] }}
        animate={{
          x: [from.x, (from.x + to.x) / 2, to.x],
          y: [from.y, top, to.y],
          scale: [scale[0], Math.max(...scale) * 1.25, scale[1]],
          transition: { duration: duration / 1000, times: [0, 0.5, 1], ease: 'easeInOut' },
        }}
      >
        <svg viewBox="-10 -10 20 21.5">
          <FountainGlyph />
        </svg>
      </motion.div>
    </div>
  )
}

/* ------------------------------------------------------- M7, M8: travel ----- */

/**
 * A token on its way from one space to another, in board units. The cell it
 * lands on keeps its own token hidden until this arrives (`arrival="slide"`),
 * so what the eye sees is one token travelling. The arc lifts it off the board
 * and scales it up a little at the top, as if it came toward you.
 */
function Traveller({
  id,
  from,
  to,
  token,
  duration,
  delay = 0,
  trail,
}: {
  id: string
  from: Hex
  to: Hex
  token: Extract<PresentationEvent, { kind: 'place' }>['token']
  duration: number
  delay?: number
  /** A colour for the glow left behind it (the potion's purple). */
  trail?: string
}) {
  const reduced = useReducedMotion()
  const a = hexCenter(from)
  const b = hexCenter(to)
  const lift = HEX_SIZE * 1.1
  const midX = (a.x + b.x) / 2
  const midY = (a.y + b.y) / 2 - lift
  if (reduced) return null
  return (
    <motion.g
      key={id}
      className="traveller"
      initial={{ x: a.x, y: a.y, scale: 1 }}
      animate={{
        x: [a.x, midX, b.x],
        y: [a.y, midY, b.y],
        scale: [1, 1.25, 1],
        transition: { duration: duration / 1000, delay: delay / 1000, times: [0, 0.5, 1], ease: 'easeInOut' },
      }}
    >
      {trail ? <circle r={TOKEN_RADIUS * 1.25} fill={trail} opacity={0.45} filter={`url(#${DEF.glow})`} /> : null}
      <TokenGlyph token={token} radius={TOKEN_RADIUS} shadow={false} />
    </motion.g>
  )
}

/* --------------------------------------------------------- M5: fire up ----- */

// the token catching fire is drawn over the board in HTML, where WebGL can burn: TokenBlaze

/* ---------------------------------------------------------- M9: vine ----- */

/** How long the vine takes to reach the neighbour and wrap it: its fire catches as it closes (TokenBlaze). */
export const VINE_GROW_MS = 420

type VinePoint = { x: number; y: number }

/**
 * The vine's course, in board units: from the plant's rim it bows out towards
 * the neighbour, meandering a little, and on reaching it wraps most of the way
 * round it, closing in to a curl. `side` (1 or -1) is which way it bows and
 * wraps. Points closely spaced, with the distance along them.
 */
function vineCourse(a: VinePoint, b: VinePoint, side: number): { points: VinePoint[]; along: number[] } {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const gap = Math.hypot(dx, dy) || 1
  const ux = dx / gap
  const uy = dy / gap
  // across the line, on the side it bows to
  const nx = -uy * side
  const ny = ux * side
  const rim = TOKEN_RADIUS * 1.14
  // it leaves the plant on its side of the line, and reaches the neighbour on the same side
  const start = { x: a.x + ux * rim * 0.85 + nx * rim * 0.5, y: a.y + uy * rim * 0.85 + ny * rim * 0.5 }
  const end = { x: b.x - ux * rim * 0.85 + nx * rim * 0.5, y: b.y - uy * rim * 0.85 + ny * rim * 0.5 }
  const bow = { x: (start.x + end.x) / 2 + nx * 4.5, y: (start.y + end.y) / 2 + ny * 4.5 }
  const points: VinePoint[] = []
  const STEM = 22
  for (let i = 0; i <= STEM; i++) {
    const t = i / STEM
    const x = (1 - t) * (1 - t) * start.x + 2 * (1 - t) * t * bow.x + t * t * end.x
    const y = (1 - t) * (1 - t) * start.y + 2 * (1 - t) * t * bow.y + t * t * end.y
    // a meander along it, fading at either end
    const wave = Math.sin(t * Math.PI * 2.2) * Math.sin(t * Math.PI) * 0.7
    points.push({ x: x + nx * wave, y: y + ny * wave })
  }
  // the wrap: round the neighbour, away from the plant, from where it arrived, closing in to a curl
  const from = Math.atan2(end.y - b.y, end.x - b.x)
  const WRAP = 34
  const sweep = Math.PI * 1.45
  for (let i = 1; i <= WRAP; i++) {
    const t = i / WRAP
    const curling = t > 0.82 ? (t - 0.82) / 0.18 : 0
    const angle = from + side * sweep * t
    const radius = rim * (1 - 0.1 * t) - curling * curling * 2.4
    points.push({ x: b.x + radius * Math.cos(angle), y: b.y + radius * Math.sin(angle) })
  }
  const along = [0]
  for (let i = 1; i < points.length; i++) along.push(along[i - 1] + Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y))
  return { points, along }
}

/** The stem as a shape: thick at the plant, thinning to a fine tip. */
function stemShape(points: VinePoint[], along: number[]): string {
  const total = along[along.length - 1] || 1
  const left: string[] = []
  const right: string[] = []
  points.forEach((point, i) => {
    const before = points[Math.max(0, i - 1)]
    const after = points[Math.min(points.length - 1, i + 1)]
    const tx = after.x - before.x
    const ty = after.y - before.y
    const length = Math.hypot(tx, ty) || 1
    const half = (2.1 * (1 - along[i] / total) ** 0.8 + 0.4) / 2
    const ox = (-ty / length) * half
    const oy = (tx / length) * half
    left.push(`${(point.x + ox).toFixed(2)},${(point.y + oy).toFixed(2)}`)
    right.unshift(`${(point.x - ox).toFixed(2)},${(point.y - oy).toFixed(2)}`)
  })
  return `M${left.join(' L')} L${right.join(' L')} Z`
}

/** Where along the course a fraction of its length falls, and which way it runs there (degrees). */
function pointAt(points: VinePoint[], along: number[], fraction: number): { x: number; y: number; angle: number } {
  const target = fraction * along[along.length - 1]
  let i = 1
  while (i < along.length - 1 && along[i] < target) i++
  const a = points[i - 1]
  const b = points[i]
  const t = (target - along[i - 1]) / (along[i] - along[i - 1] || 1)
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, angle: (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI }
}

/** A leaf: pointed, from its stalk at the origin out along x. */
const LEAF = 'M0 0 C 1.2 -1.6 3.6 -1.9 5 0 C 3.6 1.9 1.2 1.6 0 0 Z'

/**
 * A vine growing from the plant to the neighbour whose ability it borrows
 * (M9): it sprouts from the plant's rim, thick there and thinning, bows across
 * to the neighbour and wraps round it, closing to a curl; its leaves unfold as
 * it passes and a tendril or two coils off it. Once the neighbour has caught,
 * it fades.
 */
export function Vine({ from, to }: { from: Hex; to: Hex }) {
  const reveal = useId()
  const a = hexCenter(from)
  const b = hexCenter(to)
  // which way it bows: fixed for a pair of spaces, so a redraw does not flip it
  const side = Math.abs(from.q * 7 + from.r * 13 + to.q * 3 + to.r * 5) % 2 === 0 ? 1 : -1
  const { points, along } = vineCourse(a, b, side)
  const line = `M${points.map((point) => `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' L')}`
  // leaves along the stem and on the wrap, alternating sides, smaller towards the tip
  const leaves = [0.1, 0.22, 0.34, 0.48, 0.62, 0.76].map((fraction, index) => {
    const at = pointAt(points, along, fraction)
    const flip = index % 2 === 0 ? 1 : -1
    return { ...at, fraction, turn: at.angle + flip * 55, size: 1.0 - fraction * 0.38 }
  })
  const tendrils = [0.28, 0.42].map((fraction, index) => {
    const at = pointAt(points, along, fraction)
    const flip = index % 2 === 0 ? -1 : 1
    return { ...at, fraction, turn: at.angle + flip * 60, flip }
  })
  return (
    <g className="vine" style={{ '--grow-ms': `${VINE_GROW_MS}ms` } as React.CSSProperties}>
      <defs>
        {/* the stem is shown as far as it has grown: a line along its course, drawn on */}
        <mask id={reveal} maskUnits="userSpaceOnUse" x={-1000} y={-1000} width={2000} height={2000}>
          <path className="vine-reveal" d={line} pathLength={1} />
        </mask>
      </defs>
      <path className="vine-stem" d={stemShape(points, along)} mask={`url(#${reveal})`} />
      {tendrils.map((tendril) => (
        <g key={tendril.fraction} transform={`translate(${tendril.x.toFixed(2)} ${tendril.y.toFixed(2)}) rotate(${tendril.turn.toFixed(1)})`}>
          <path
            className="vine-tendril"
            style={{ '--t': tendril.fraction } as React.CSSProperties}
            d={`M0 0 C 1.2 0 2.2 ${0.4 * tendril.flip} 2.4 ${1.2 * tendril.flip} C 2.6 ${2 * tendril.flip} 1.6 ${2.4 * tendril.flip} 1.3 ${1.7 * tendril.flip} C 1.1 ${1.2 * tendril.flip} 1.7 ${1 * tendril.flip} 1.9 ${1.4 * tendril.flip}`}
            pathLength={1}
          />
        </g>
      ))}
      {leaves.map((leaf) => (
        <g key={leaf.fraction} transform={`translate(${leaf.x.toFixed(2)} ${leaf.y.toFixed(2)}) rotate(${leaf.turn.toFixed(1)}) scale(${leaf.size.toFixed(2)})`}>
          <g className="vine-leaf" style={{ '--t': leaf.fraction } as React.CSSProperties}>
            <path className="vine-leaf-blade" d={LEAF} />
            <path className="vine-leaf-rib" d="M0.3 0 L 4.4 0" />
          </g>
        </g>
      ))}
    </g>
  )
}

/* ------------------------------------------------------- M4: landing ----- */

/** Milliseconds from the start of a placement to the moment the token hits the stone. */
export function landingDelay(mine: boolean): number {
  // the drop squashes at 55% of its 400ms; theirs flies in from the slot first
  return (mine ? 0 : FLIGHT) + 220
}

/** How long a landing stays drawn: until its dust has settled, well after the placement's own slot. */
export function landingLife(mine: boolean): number {
  return landingDelay(mine) + 950
}

export type LandingSpot = { at: Hex; mine: boolean; seq: number }

/**
 * The landing of the latest placement, kept after its event: the placement
 * holds the screen for less time than its dust takes to settle, and dust that
 * vanishes mid-air looks like a glitch.
 */
export function useLanding(event: PresentationEvent | null, viewer?: Seat): LandingSpot | null {
  const [spot, setSpot] = useState<LandingSpot | null>(null)
  useEffect(() => {
    if (event?.kind === 'place') setSpot({ at: event.at, mine: viewer === undefined || event.seat === viewer, seq: event.seq })
  }, [event, viewer])
  useEffect(() => {
    if (!spot) return
    const timer = setTimeout(() => setSpot(null), landingLife(spot.mine))
    return () => clearTimeout(timer)
  }, [spot])
  return spot
}

/**
 * A token hitting the board (M4): a puff of gold dust, the space flashing in
 * the colour of whoever put it there — gold for you, wine for the opponent —
 * and, for the opponent's, the rest of the board dimming for a moment so the
 * eye goes to where they played. Starts as the token hits (`--land-ms`).
 */
export function Landing({ at, mine }: { at: Hex; mine: boolean }) {
  const art = useArt()
  const c = hexCenter(at)
  const width = HEX_SIZE * 4.4
  const height = width * (123 / 320)
  const style = { '--land-ms': `${landingDelay(mine)}ms` } as React.CSSProperties
  return (
    <g className="landing" data-side={mine ? 'you' : 'opponent'} style={style}>
      {mine ? null : (
        // the other spaces of the board, and only those: a rectangle would darken a square around it
        <g className="landing-dim">
          {BOARD.filter((hex) => !hexEq(hex, at)).map((hex) => (
            <polygon key={key(hex)} points={hexPoints(hex)} />
          ))}
        </g>
      )}
      <polygon className="landing-flash" points={hexPoints(at, STONE_SCALE)} />
      {/* the dust sits low, at the token's foot, and spreads */}
      <image
        className="landing-puff"
        href={art.puff}
        x={c.x - width / 2}
        y={c.y + TOKEN_RADIUS * 0.45 - height / 2}
        width={width}
        height={height}
        preserveAspectRatio="none"
      />
    </g>
  )
}

/* ------------------------------------------------- the overlay for the board */

/**
 * Whatever the current event needs drawn on the board, in board units:
 * travellers for moves and swaps, the vine of a plant (its fire, and any
 * fire-up's, is TokenBlaze).
 * (A placement's landing outlives its event: `useLanding`. The flights to and
 * from a hand are HTML: `DrawFlight`, `PlaceFlight`.)
 */
export function BoardMoment({ event, viewer }: { event: PresentationEvent | null; viewer?: Seat }) {
  if (!event) return null
  // what the opponent's Starburst drew is not seen before it scores, nor where it fits
  if (event.kind === 'reveal' && viewer !== undefined && event.seat !== viewer) return null
  const tokenAt = (hex: Hex, id: string) => event.board[`${hex.q},${hex.r}`]?.find((entry) => entry.id === id)?.token

  switch (event.kind) {
    case 'move': {
      const token = tokenAt(event.to, event.id)
      return token ? <Traveller id={event.id} from={event.from} to={event.to} token={token} duration={HOLD.move - 60} /> : null
    }
    case 'swap': {
      const [idA, idB] = event.ids
      // after the swap, a's old token is on b and b's on a
      const tokenToB = tokenAt(event.b, idA)
      const tokenToA = tokenAt(event.a, idB)
      const purple = DRAGON_THEME.potion.color
      return (
        <>
          {tokenToB ? <Traveller id={idA} from={event.a} to={event.b} token={tokenToB} duration={HOLD.swap - 80} trail={purple} /> : null}
          {tokenToA ? <Traveller id={idB} from={event.b} to={event.a} token={tokenToA} duration={HOLD.swap - 80} trail={purple} /> : null}
        </>
      )
    }
    case 'reveal':
    case 'score':
      // M10: the three spaces of the pattern light up one after the other
      return (
        // a card lit up in the hand keeps them lit until it leaves
        <g className="score-rings" data-side={event.seat} data-hold={event.kind === 'reveal' || undefined} style={{ '--lights-up': `${LIGHTS_UP}ms` } as React.CSSProperties}>
          {event.hexes.map((hex, index) => {
            const c = hexCenter(hex)
            return (
              <circle
                key={`${hex.q},${hex.r}`}
                className="score-ring"
                style={{ '--i': index } as React.CSSProperties}
                cx={c.x}
                cy={c.y}
                r={TOKEN_RADIUS * 1.2}
                filter={`url(#${DEF.glow})`}
              />
            )
          })}
        </g>
      )
    case 'fireUp':
      return event.at && event.from ? <Vine from={event.from} to={event.at} /> : null
    default:
      return null
  }
}

/**
 * How the top token of a cell got there: decides the arrival animation.
 * `fly` is the opponent's: it waits for the token flying in from their slot,
 * then drops like yours.
 */
export type Arrival = 'drop' | 'fly' | 'slide' | 'swap' | 'uncover'

/**
 * The arrival of each space's top token under the current event: the placed
 * token drops in (after its flight, if it is the opponent's), a moved token
 * appears when its traveller lands, swapped tokens the same, and the token a
 * move leaves on top of its old stack simply stays (`uncover`).
 */
export function arrivals(event: PresentationEvent | null, viewer?: Seat): Record<string, Arrival> {
  if (!event) return {}
  const k = (hex: Hex) => `${hex.q},${hex.r}`
  switch (event.kind) {
    case 'place':
      return { [k(event.at)]: viewer === undefined || event.seat === viewer ? 'drop' : 'fly' }
    case 'move':
      // the token left on top where it came from was there all along: it is uncovered, not arriving
      return { [k(event.to)]: 'slide', [k(event.from)]: 'uncover' }
    case 'swap':
      return { [k(event.a)]: 'swap', [k(event.b)]: 'swap' }
    case 'unplace':
      // a placement taken back: what it covered was there all along
      return { [k(event.at)]: 'uncover' }
    default:
      return {}
  }
}

/* ------------------------------------------------------- M10: scoring ----- */

type Point = { x: number; y: number }

/** Where an element is, relative to `within`, in px: the centre of its box. */
function centreOf(selector: string, within: HTMLElement | null): { x: number; y: number } | null {
  const target = within?.querySelector(selector)
  if (!target || !within) return null
  const a = target.getBoundingClientRect()
  const b = within.getBoundingClientRect()
  return { x: a.left + a.width / 2 - b.left, y: a.top + a.height / 2 - b.top }
}

/**
 * The scored card (M10): it appears over the board, big, then flies to the
 * scorer's plate and shrinks into it, where stars burst — and the reputation
 * figure counts up (the plate's own `useCountUp`). Drawn over the whole game
 * screen, since it travels from the board to a plate.
 */
export function ScoreMoment({
  event,
  seat,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'score' }>
  seat: Seat
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const mine = event.seat === seat
  const [path, setPath] = useState<{ hand: Point | null; from: Point; to: Point } | null>(null)

  useLayoutEffect(() => {
    const from = centreOf('.board', within)
    // a Starburst's card of yours stands lit in the hand: it sets off from there, and from there on it is any card scored
    const hand = event.revealed && mine ? centreOf('.fan-slot[data-guest]', within) : null
    const to = centreOf(mine ? '.player-bar .plate' : '.top-row .plate', within)
    if (from && to) setPath({ hand, from, to })
  }, [within, mine, event.revealed])

  if (!event.card || !path) return null
  const hold = (event.seat === seat ? HOLD.score : HOLD.score * 0.8) / 1000
  return (
    <div className="score-moment" data-side={mine ? 'you' : 'opponent'} aria-hidden="true">
      <motion.div
        className="score-card"
        style={{ left: 0, top: 0 }}
        initial={path.hand && !reduced ? { ...path.hand, scale: 0.85, opacity: 1 } : { x: path.from.x, y: path.from.y, scale: 0.6, opacity: 0 }}
        animate={
          reduced
            ? { opacity: [0, 1, 1, 0], transition: { duration: hold } }
            : {
                x: [(path.hand ?? path.from).x, path.from.x, path.from.x, path.to.x],
                y: [(path.hand ?? path.from).y, path.from.y - 10, path.from.y - 10, path.to.y],
                scale: [path.hand ? 0.85 : 0.6, 1.1, 1, 0.25],
                opacity: [path.hand ? 1 : 0, 1, 1, 0.2],
                transition: { duration: hold, times: [0, 0.3, 0.6, 0.92], ease: 'easeInOut' },
              }
        }
      >
        <CardFace card={event.card} />
      </motion.div>
      {reduced ? null : (
        <div className="score-burst" style={{ left: path.to.x, top: path.to.y }}>
          {Array.from({ length: 8 }, (_, i) => (
            <span key={i} className="score-star" style={{ '--i': i } as React.CSSProperties}>
              <StarIcon />
            </span>
          ))}
        </div>
      )}
    </div>
  )
}

''/**
 * A card drawn, on its way from the deck to the hand of whoever drew it, face
 * down: yours to its place in the fan, where it turns up (Hand), theirs to
 * their plate. What comes of it is told there, and by the same moments as
 * always: a Starburst is only cards drawn and a card scored.
 */
export function DeckFlight({ event, seat, within }: { event: Extract<PresentationEvent, { kind: 'reveal' }>; seat: Seat; within: HTMLElement | null }) {
  const reduced = useReducedMotion()
  const mine = event.seat === seat
  const [path, setPath] = useState<{ from: Point; to: Point } | null>(null)
  useLayoutEffect(() => {
    const from = centreOf('.deck-count', within)
    const to = (mine && centreOf('.fan-slot[data-guest]', within)) || centreOf(mine ? '.hand' : '.top-row .plate-stats', within)
    if (from && to) setPath({ from, to })
  }, [within, mine])
  if (!path || reduced) return null
  const { from, to } = path
  return (
    <div className="score-moment" aria-hidden="true">
      <motion.div
        className="deck-card"
        style={{ left: 0, top: 0 }}
        initial={{ x: from.x, y: from.y, scale: 0.5, opacity: 0 }}
        animate={{
          x: [from.x, (from.x + to.x) / 2, to.x],
          y: [from.y, Math.min(from.y, to.y) - 46, to.y],
          scale: [0.5, 1.15, mine ? 1 : 0.45],
          rotate: [0, mine ? -10 : 8, 0],
          opacity: 1,
          transition: { duration: CARD_FLIGHT / 1000, times: [0, 0.5, 1], ease: 'easeInOut' },
        }}
        onAnimationComplete={() => setPath(null)}
      />
    </div>
  )
}

/** A card as it looks in the hand, for the moments: no controls, no names. */
function CardFace({ card }: { card: ShopCard }) {
  return (
    <div className="card score-card-face">
      <PatternGlyph pattern={card.pattern} />
      <div className="card-foot">
        <span className="card-rep">
          <StarIcon />
          <span>{card.reputation}</span>
        </span>
      </div>
    </div>
  )
}

/* ---------------------------------------------------------- M11: coin ----- */

/**
 * A coin spent (M11): it leaves the purse (or the opponent's plate) spinning
 * and flies to the middle of the board, where it grows, turns and fades — the
 * same for whoever spent it, so neither side misses it. For you, the two cards
 * it buys then arrive in your hand, which cannot be marked until this ends.
 *
 * Spent on a fancy it goes to that fancy's medallion, whoever's coin it is:
 * that is what says which one was used.
 */
export function CoinMoment({
  event,
  seat,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'coin' }>
  seat: Seat
  within: HTMLElement | null
}) {
  const art = useArt()
  const reduced = useReducedMotion()
  const mine = event.seat === seat
  const { action } = event.entry
  const fancy = action.type === 'useFancy' ? action.fancy : null
  const [path, setPath] = useState<{ from: { x: number; y: number }; to: { x: number; y: number } } | null>(null)

  useLayoutEffect(() => {
    const from = centreOf(mine ? '.coin-purse' : '.top-row .plate-stats', within)
    const to = (fancy && centreOf(`.fancy-medal[data-fancy="${fancy}"]`, within)) || centreOf('.board-area svg.board', within) || centreOf('.board-area', within)
    setPath(from && to ? { from, to } : null)
  }, [within, mine, fancy])

  if (!path) return null
  const { from, to } = path
  const hold = HOLD.coin / 1000
  return (
    <div className="coin-moment" aria-hidden="true">
      <motion.img
        className="coin-flying"
        src={art.coin}
        alt=""
        style={{ left: 0, top: 0 }}
        initial={{ x: reduced ? to.x : from.x, y: reduced ? to.y : from.y, scale: 0.6, rotateY: 0, opacity: 0 }}
        animate={
          reduced
            ? { opacity: [0, 1, 0], scale: 1.8, transition: { duration: hold } }
            : {
                // out of its place, across to the middle of the board, a turn there, and gone
                x: [from.x, to.x, to.x, to.x],
                y: [from.y, to.y, to.y, to.y],
                scale: fancy ? [0.8, 1.5, 1.3, 0.5] : [0.8, 2, 2.3, 1.6],
                rotateY: [0, 540, 900, 1080],
                opacity: [1, 1, 1, 0],
                transition: { duration: hold, times: [0, 0.45, 0.75, 1], ease: 'easeInOut' },
              }
        }
      />
    </div>
  )
}

/**
 * Sterling's flip: the coin turns over the board and comes up one way or the
 * other, with what that means written under it. The same for both sides.
 */
export function FlipMoment({ event, within }: { event: Extract<PresentationEvent, { kind: 'flip' }>; within: HTMLElement | null }) {
  const art = useArt()
  const reduced = useReducedMotion()
  const [at, setAt] = useState<Point | null>(null)
  useLayoutEffect(() => setAt(centreOf('.board-area', within)), [within])
  if (!at) return null
  return (
    <div className="coin-moment" aria-hidden="true">
      <motion.div
        className="flip"
        data-heads={event.heads}
        style={{ left: at.x, top: at.y }}
        initial={{ opacity: 0 }}
        animate={{ opacity: [0, 1, 1, 0], transition: { duration: (reduced ? HOLD.reduced * 3 : HOLD.flip) / 1000, times: [0, 0.1, 0.85, 1] } }}
      >
        <motion.img
          src={art.coin}
          alt=""
          initial={{ rotateX: 0 }}
          animate={reduced ? {} : { rotateX: [0, 900, event.heads ? 1080 : 1260], transition: { duration: 0.6, ease: 'easeOut' } }}
        />
        <span>{event.heads ? 'Heads: kept' : 'Tails: gone'}</span>
      </motion.div>
    </div>
  )
}

/* ---------------------------------------------------------- takebacks ----- */

type Spot = { x: number; y: number; size: number }

/**
 * Where the Undo arrow turns: on the pillow of whoever asked — yours under
 * the board, the opponent's under their portrait — at the size of a token
 * resting there. A placement taken back then lands exactly where the arrow
 * just was, which is why the pillow is the place and not the token itself.
 */
function undoSpot(event: Extract<PresentationEvent, { kind: 'undo' }>, seat: Seat, within: HTMLElement | null): Spot | null {
  const pillow = heldSpot(event.seat === seat ? 'you' : 'opponent', within)
  if (pillow) return pillow
  const middle = centreOf('.board-area svg.board', within)
  return middle ? { ...middle, size: 48 } : null
}

/**
 * A takeback announced (`kind: 'undo'`): the arrow alone — no disc, no ring —
 * turns once backwards on the pillow of whoever asked, and fades. Until it is
 * gone the board stays as it was; only then does the play run backwards, so
 * the arrow is never in the way of the token coming home. Both seats see it
 * online, since the board changes under the one who did not ask.
 *
 * Drawn for as long as the event holds the screen (`HOLD.undo`); its own
 * timing fills exactly that.
 */
export function UndoMoment({
  event,
  seat,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'undo' }>
  seat: Seat
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const [spot, setSpot] = useState<Spot | null>(null)

  useLayoutEffect(() => setSpot(undoSpot(event, seat, within)), [event, seat, within])

  const hold = (reduced ? HOLD.reduced * 2 : HOLD.undo) / 1000
  return (
    <div className="undo-moment" aria-hidden="true">
      {spot ? (
        <motion.div
          className="undo-spinning"
          style={{ left: 0, top: 0, x: spot.x, y: spot.y, width: spot.size, height: spot.size, margin: `${-spot.size / 2}px 0 0 ${-spot.size / 2}px` }}
          // there from the first frame: the tap and the arrow are one gesture
          initial={{ scale: reduced ? 1 : 0.7, rotate: 0, opacity: reduced ? 0 : 1 }}
          animate={
            reduced
              ? { opacity: [0, 1, 0], transition: { duration: hold } }
              : {
                  // a short swell, so it catches the eye without leaving its place
                  scale: [0.7, 1.15, 1],
                  rotate: [0, -360, -360],
                  opacity: [1, 1, 0],
                  transition: {
                    scale: { duration: hold, times: [0, 0.6, 1], ease: 'easeOut' },
                    rotate: { duration: hold, times: [0, 0.8, 1], ease: 'easeInOut' },
                    opacity: { duration: hold, times: [0, 0.75, 1], ease: 'easeIn' },
                  },
                }
          }
        >
          <UndoIcon />
        </motion.div>
      ) : null}
    </div>
  )
}

/**
 * A placement taken back (`kind: 'unplace'`): the token lifts off its space
 * and flies home to its owner's pillow — the opponent's placement run
 * backwards, for either side. The space shows what was under it from the
 * first frame (`uncover`), the pillow shows the token once this lands
 * (`arriving`, `FLIGHT`): one token, travelling.
 */
export function UnplaceFlight({
  event,
  seat,
  within,
}: {
  event: Extract<PresentationEvent, { kind: 'unplace' }>
  seat: Seat
  within: HTMLElement | null
}) {
  const reduced = useReducedMotion()
  const side = event.seat === seat ? 'you' : 'opponent'
  const [path, setPath] = useState<{ from: Point; to: Point; size: number; start: number } | null>(null)

  useLayoutEffect(() => {
    const from = hexOnScreen(within?.querySelector<SVGSVGElement>('svg.board'), within, event.at)
    const home = heldSpot(side, within)
    // drawn at the pillow's size, so it lands at exactly the size the pillow shows it
    if (from && home) setPath({ from, to: { x: home.x, y: home.y }, size: home.size, start: (TOKEN_RADIUS * 2 * from.unit) / home.size })
  }, [within, event.at, side])

  if (!path || reduced) return null
  const { from, to, size, start } = path
  const lift = Math.max(40, Math.abs(to.x - from.x) * 0.25)
  return (
    <div className="draw-flight" data-side={side} aria-hidden="true">
      <motion.div
        className="draw-token unplace-flight"
        style={{ left: 0, top: 0, width: size, height: size * 1.075, margin: `${-size / 2}px 0 0 ${-size / 2}px` }}
        initial={{ x: from.x, y: from.y, scale: start, opacity: 1 }}
        animate={{
          x: [from.x, (from.x + to.x) / 2, to.x, to.x],
          y: [from.y, Math.min(from.y, to.y) - lift, to.y, to.y],
          // off the board a little bigger, as if picked up, then down to the pillow's size
          scale: [start, Math.max(start, 1) * 1.25, 1, 1],
          // solid all the way; it hands over to the pillow's token only as it arrives
          opacity: [1, 1, 1, 0],
          transition: { duration: FLIGHT / 1000, times: [0, 0.5, 0.96, 1], ease: 'easeInOut' },
        }}
      >
        <svg viewBox="-10 -10 20 21.5">
          <TokenGlyph token={event.token} radius={9} />
        </svg>
      </motion.div>
    </div>
  )
}
