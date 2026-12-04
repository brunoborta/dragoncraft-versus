import { useEffect, useId, useRef, useState } from 'react'
import type { ButtonHTMLAttributes, ReactNode } from 'react'
import { useArt } from '../art/ArtContext.js'
import { Picture, frontArt } from './Picture.js'

export const LOGO = frontArt('logo')
export const BANNER = frontArt('choice-banner')
export const FLOOR = frontArt('choice-floor')
export const BACK = frontArt('menu-back')
const PLATE = frontArt('menu-play-plate')
const CLAWS = Object.fromEntries((['tl', 'tr', 'bl', 'br'] as const).map((corner) => [corner, frontArt(`menu-play-claw-${corner}`)]))

/**
 * The painted button Play is: a gold plate held by four claws, its name
 * written on it in Cinzel, in the middle of the plate. It drops in, the claws
 * close on it one by one as it lands, and now and then a glint of light runs
 * across the gold. `over`: drawn over it (Play's fire, once pressed). Shut
 * (disabled) its gold is dulled; when it opens, the colour comes back to it,
 * it lifts a little, and the light runs across it at once.
 */
export function PlateButton({
  label,
  lit = false,
  over,
  className = '',
  ...button
}: { label: string; lit?: boolean; over?: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  // the glint's mask is the plate in WebP, which every browser here can read
  const shine = `url(${PLATE.webp})`
  const woke = useWoke(Boolean(button.disabled))
  return (
    <button type="button" className={`menu-play ${className}`.trim()} aria-label={label} data-lit={lit || undefined} data-woke={woke || undefined} {...button}>
      {over}
      <span className="play-art" aria-hidden="true">
        {Object.entries(CLAWS).map(([corner, art]) => (
          <span key={corner} className="play-claw" data-claw={corner}>
            <Picture art={art} />
          </span>
        ))}
        <span className="play-plate">
          <Picture art={PLATE} />
          <span className="play-label">{label}</span>
        </span>
        <span className="play-shine" style={{ maskImage: shine, WebkitMaskImage: shine }} />
      </span>
    </button>
  )
}

/** True for a moment after `shut` goes from true to false: the button just opened. */
function useWoke(shut: boolean): boolean {
  const was = useRef(shut)
  const [woke, setWoke] = useState(false)
  useEffect(() => {
    const opened = was.current && !shut
    was.current = shut
    if (!opened) return
    setWoke(true)
    const done = window.setTimeout(() => setWoke(false), 1200)
    return () => window.clearTimeout(done)
  }, [shut])
  return woke && !shut
}

/**
 * The title, written along the banner's band: the band arches, highest in the
 * middle, so the words do too. The curve is the band's middle line, measured
 * on the 1080 x 274 picture, lowered by half a capital so the letters sit
 * across it.
 */
function BannerTitle({ title }: { title: string }) {
  const arc = useId()
  return (
    <svg className="choice-banner-text" viewBox="0 0 1080 274">
      <path id={arc} d="M140 132 Q540 68 940 132" fill="none" />
      <text>
        <textPath href={`#${arc}`} startOffset="50%" textAnchor="middle">
          {title}
        </textPath>
      </text>
    </svg>
  )
}

/**
 * The game's name over the painting. `dropped`: it falls in as the front door
 * opens; otherwise (a window opened on its own, the lobby) it is already up
 * there, small, where the windows keep it.
 */
export function MenuLogo({ dropped = false }: { dropped?: boolean }) {
  const art = useArt()
  return (
    <div className="menu-logo" role="img" aria-label="Dragoncraft Versus" data-settled={dropped ? undefined : true}>
      {dropped ? <img className="menu-logo-dust" src={art.puff} alt="" draggable={false} /> : null}
      <Picture art={LOGO} className="menu-logo-art" />
    </div>
  )
}

/**
 * One of Play's windows, over the darkened painting: the stone floor at the
 * foot, the way back at the top, the banner with its title under the logo,
 * and what the window holds under that (the cards, or a panel). `stage` keys
 * the banner and what is under it, so each window's is dealt afresh.
 * `settled`: it is already up (it takes over from a window just like it), so
 * nothing in it comes in again.
 */
export function MenuWindow({
  label,
  title,
  note,
  stage,
  onBack,
  backLabel = 'Back',
  leaving = false,
  closing = false,
  settled = false,
  children,
  after,
}: {
  label: string
  title: string
  note?: string
  stage: string
  onBack: () => void
  backLabel?: string
  leaving?: boolean
  closing?: boolean
  settled?: boolean
  children: ReactNode
  /** Beside the stage, not keyed with it (the sparks of the cards). */
  after?: ReactNode
}) {
  return (
    <section className="menu-choice" role="dialog" aria-modal="true" aria-label={label} data-leaving={leaving || undefined} data-closing={closing || undefined} data-settled={settled || undefined}>
      {/* the stone floor the window stands on, its barrels and crates at the ends */}
      <Picture art={FLOOR} className="choice-floor" />
      <button type="button" className="choice-back" aria-label={backLabel} onClick={onBack}>
        <Picture art={BACK} />
      </button>
      <div key={stage} className="choice-stage">
        <h2 className="choice-banner">
          <Picture art={BANNER} className="choice-banner-art" />
          <BannerTitle title={title} />
        </h2>
        {note ? <p className="choice-note">{note}</p> : null}
        {children}
      </div>
      {after}
    </section>
  )
}
