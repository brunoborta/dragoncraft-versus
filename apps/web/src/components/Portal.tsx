import type { ReactNode } from 'react'
import { PIN_LENGTH } from './pin.js'
import { Picture, frontArt } from './Picture.js'
import { PortalSwirl } from './PortalSwirl.js'

const FRAME = frontArt('portal-frame')
// the arch's opening, as a mask: the swirl shows only through it (scripts/art.mjs, `portal`)
const HOLE = frontArt('portal-hole')

/**
 * The portal a game between friends is opened through: a stone arch hung with
 * banners, a swirl of blue light turning in it, and under it the green panel
 * that holds the window's PIN and its button. `shut`: it has closed (a join
 * that never got in), its light drained to a cold grey.
 */
export function Portal({ children, shut = false }: { children: ReactNode; shut?: boolean }) {
  const hole = `url(${HOLE.webp})`
  return (
    <div className="portal" data-shut={shut || undefined}>
      <div className="portal-opening" style={{ maskImage: hole, WebkitMaskImage: hole }}>
        <PortalSwirl className="portal-swirl" eye={[0.5, 0.42]} />
      </div>
      <Picture art={FRAME} className="portal-frame" />
      <div className="portal-panel">{children}</div>
    </div>
  )
}

/**
 * A PIN's six digits, each in a box of its own, in two threes (as the PIN is
 * read out). `next`: the box the next digit goes in, lit while typing.
 */
export function PinBoxes({ pin, next }: { pin: string; next?: number }) {
  const box = (i: number) => (
    <span key={i} className="pin-box" data-filled={pin[i] ? true : undefined} data-next={next === i || undefined}>
      {pin[i] ?? ''}
    </span>
  )
  const half = PIN_LENGTH / 2
  return (
    <>
      {Array.from({ length: half }, (_, i) => box(i))}
      <span className="pin-gap"> </span>
      {Array.from({ length: half }, (_, i) => box(half + i))}
    </>
  )
}
