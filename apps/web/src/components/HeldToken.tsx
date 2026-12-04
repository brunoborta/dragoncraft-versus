import { abilitiesOf, single } from '@dcv/engine'
import type { DragonType, Token } from '@dcv/engine'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, PointerEvent as ReactPointerEvent } from 'react'
import { useArt } from '../art/ArtContext.js'
import { BUDDY_TOKEN, FOUNTAIN } from '../game/modes.js'
import { DRAGON_THEME } from '../theme.js'
import { FountainGlyph } from './FountainGlyph.js'
import { TokenGlyph, tokenLabel } from './TokenGlyph.js'

const NONE: readonly Token[] = []

/** How long a press has to last before it is a hold, not a tap. */
export const HOLD_MS = 420

/**
 * Press and hold to see: the card shows while the finger stays down and goes
 * when it lifts. A hold that ended is not a tap, so `wasHold` lets a button
 * ignore the click its own long press finishes with.
 *
 * Also suppresses the long-press menu a phone would otherwise open on top.
 */
export function useLongPress(delay = HOLD_MS) {
  const [showing, setShowing] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>()
  const held = useRef(false)

  useEffect(() => () => clearTimeout(timer.current), [])

  const end = () => {
    clearTimeout(timer.current)
    setShowing(false)
  }

  return {
    showing,
    wasHold: () => held.current,
    handlers: {
      onPointerDown: (event: ReactPointerEvent) => {
        // only the primary button or a finger: a right click is not a hold
        if (event.button > 0) return
        held.current = false
        clearTimeout(timer.current)
        timer.current = setTimeout(() => {
          held.current = true
          setShowing(true)
        }, delay)
      },
      onPointerUp: end,
      onPointerLeave: end,
      onPointerCancel: end,
      onContextMenu: (event: { preventDefault: () => void }) => event.preventDefault(),
    },
  }
}

/** What a token does, one line per ability, named when there are two. */
export function effectLines(token: Token): string[] {
  if (token.kind === 'buddy') return [BUDDY_TOKEN.effect]
  const abilities = abilitiesOf(token)
  return abilities.map((ability) =>
    abilities.length > 1 ? `${DRAGON_THEME[ability].label}: ${DRAGON_THEME[ability].effect}` : DRAGON_THEME[ability].effect,
  )
}

/**
 * The small parchment card a hold brings up: the token and what firing it up
 * does. Placed against its trigger, above or below it.
 */
export function TokenInfo({
  token,
  placement = 'above',
}: {
  token: Token
  placement?: 'above' | 'below' | 'below-start'
}) {
  return (
    <div className="token-info" data-placement={placement} role="tooltip">
      <svg className="token-info-glyph" viewBox="-10 -10 20 21" aria-hidden="true">
        <TokenGlyph token={token} radius={8.6} />
      </svg>
      <div className="token-info-text">
        {effectLines(token).map((line) => (
          <p key={line}>{line}</p>
        ))}
      </div>
    </div>
  )
}

/** The card for one ability of a token: what a single fire-up button would do. */
export function AbilityInfo({ ability, placement }: { ability: DragonType; placement?: 'above' | 'below' }) {
  return <TokenInfo token={single(ability)} placement={placement} />
}

/**
 * Where a held token lives (plan: "the token has a home"). Yours on a brass
 * tray under the board, the opponent's in a slot under their portrait at the
 * board's top left. It stays there from the draw that brought it until the
 * placement that takes it, so what each side holds can be seen at any time
 * without reading a word.
 *
 * - `arriving`: a token is flying in from the bag; the one here waits for it,
 *   then appears (`--arrive-ms`).
 * - `away`: yours is hovering over a space (the first tap); the tray keeps an
 *   echo of it, so it is clear where it went and that it is not placed yet.
 *
 * Hold it to see what it does.
 */
export function HeldSlot({
  side,
  token,
  arriving = 0,
  away = false,
  onInfo,
  fountain = false,
  aside = NONE,
}: {
  /** Tokens waiting beside the cushion, to come back to it: the last is the next. */
  aside?: readonly Token[]
  /**
   * The fountain is here, picked up to be put down somewhere else: it waits on
   * the cushion as a drawn token does, `arriving` and `away` as one too.
   */
  fountain?: boolean
  side: 'you' | 'opponent'
  token: Token | null
  /** Milliseconds until the flying token lands here; 0 when nothing is flying. */
  arriving?: number
  away?: boolean
  /**
   * What the token does came up — by a tap (which focuses it, and the card
   * stays while it is focused) or by a hold — and the finger is off the screen
   * again: the tutorial waits for this. Said as the tap or the hold ends, never
   * while the finger is down, so the screen does not change under it.
   */
  onInfo?: () => void
}) {
  const press = useLongPress()
  const wasShowing = useRef(false)
  useEffect(() => {
    if (!press.showing && wasShowing.current) onInfo?.()
    wasShowing.current = press.showing
    // eslint-disable-next-line react-hooks/exhaustive-deps -- said once per hold, as it ends
  }, [press.showing])
  const [focused, setFocused] = useState(false)
  // back from beside the cushion, and not out of the bag: it comes from where it waited
  const last = useRef({ key: '', aside: 0, back: false })
  const now = token ? `${tokenLabel(token)} ${aside.length}` : ''
  if (now !== last.current.key || aside.length > last.current.aside) {
    last.current = {
      key: now,
      // with the cushion empty the count stays: what comes back next is judged against it
      aside: token ? aside.length : Math.max(aside.length, last.current.aside),
      back: token !== null && aside.length < last.current.aside,
    }
  }
  const back = last.current.back
  const plate = useArt().plate[side]
  const label = fountain
    ? `${side === 'you' ? 'Your tray' : "Opponent's slot"}: the ${FOUNTAIN.name.toLowerCase()}, to be put down`
    : token
    ? `${side === 'you' ? 'Your token' : "Opponent's token"}: ${tokenLabel(token)}. ${effectLines(token).join('. ')}`
    : side === 'you'
      ? 'Your tray: empty'
      : "Opponent's slot: empty"
  return (
    <div className="held-slot" data-side={side} data-empty={token || fountain ? undefined : 'true'}>
      <div
        className="held-anchor"
        role="img"
        aria-label={label}
        tabIndex={token ? 0 : -1}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
        {...(token ? press.handlers : {})}
        // a tap: it focused the token, so the card is up — said once the finger lifts (a hold says so itself)
        onClick={() => {
          if (token && !press.wasHold()) onInfo?.()
        }}
      >
        <span
          className="held-plinth"
          aria-hidden="true"
          data-art={plate ? '' : undefined}
          style={plate ? { backgroundImage: `url("${plate}")` } : undefined}
        />
        {fountain ? (
          <svg
            key={`fountain-${arriving}`}
            className="held-glyph"
            data-fountain=""
            data-arriving={arriving > 0 || undefined}
            data-away={away || undefined}
            style={{ '--arrive-ms': `${arriving}ms` } as CSSProperties}
            viewBox="-10 -10 20 21.5"
            aria-hidden="true"
          >
            <FountainGlyph />
          </svg>
        ) : token ? (
          <svg
            // keyed on the token, so a new one arrives as a new element
            key={tokenLabel(token) + arriving}
            className="held-glyph"
            data-arriving={arriving > 0 || undefined}
            data-away={away || undefined}
            data-back={back || undefined}
            style={{ '--arrive-ms': `${arriving}ms` } as CSSProperties}
            viewBox="-10 -10 20 21.5"
            aria-hidden="true"
          >
            <TokenGlyph token={token} radius={9} />
          </svg>
        ) : null}
      </div>
      {aside.length > 0 ? (
        <div className="held-aside" role="img" aria-label={`Waiting to be placed: ${aside.map(tokenLabel).join(', ')}`}>
          {aside.map((each, index) => (
            <svg key={index} viewBox="-10 -10 20 21.5" aria-hidden="true">
              <TokenGlyph token={each} radius={9} />
            </svg>
          ))}
          <span aria-hidden="true">Next</span>
        </div>
      ) : null}
      {token && (press.showing || focused) ? (
        <TokenInfo token={token} placement={side === 'you' ? 'above' : 'below-start'} />
      ) : null}
    </div>
  )
}
