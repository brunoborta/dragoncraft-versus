import { wouldComplete } from '@dcv/engine'
import type { Action, Fancy, Hex, PlayerView, ShopCard, Token } from '@dcv/engine'
import { single } from '@dcv/engine'
import { useEffect, useState } from 'react'
import { cardName } from '../game/labels.js'
import { FANCY_KIND, FANCY_TEXT, FOUNTAIN, isActive } from '../game/modes.js'
import { ANIMATIONS_OFF } from '../motion.js'
import { CardView } from './CardView.js'
import { FancyPortrait } from './FancyCard.js'
import { FountainGlyph } from './FountainGlyph.js'
import { CrossIcon } from './icons.js'
import { PatternGlyph } from './PatternGlyph.js'
import { TokenGlyph } from './TokenGlyph.js'

type Claim = Extract<Action, { type: 'claimFountain' }>

/** What the medallion, the drawer and the solo plate need to show a fountain card as the hand shows one of its own. */
type FountainShown = {
  actions: readonly Action[]
  onAct: (action: Action) => void
  /** A card's details, on a tap that cannot claim it. */
  onOpen: (card: ShopCard) => void
  /** The card-glow option: whether what can be claimed, or completed, shows it. */
  glow: boolean
  /** The token hovering over a space: the card it would complete there glows. */
  preview?: { hex: Hex; token: Token }
}

function useFountain(view: PlayerView, { actions, onAct, onOpen, glow, preview }: FountainShown) {
  return (card: ShopCard) => {
    const claim = actions.find((action): action is Claim => action.type === 'claimFountain' && action.cardId === card.id)
    const completes =
      glow && preview !== undefined && wouldComplete(view.board, card, preview.hex, preview.token, view.fountain?.at)
    return {
      'data-card': card.id,
      'data-ready': (claim && glow) || undefined,
      'data-completes': completes || undefined,
      'aria-label': claim ? `Claim ${cardName(card)}, ${card.reputation} reputation` : cardName(card),
      onClick: () => (claim ? onAct(claim) : onOpen(card)),
    }
  }
}

function Chip({ type, size }: { type: Parameters<typeof single>[0]; size: number }) {
  return (
    <svg viewBox="-10 -10 20 21.5" width={size} height={size * 1.075} aria-hidden="true">
      <TokenGlyph token={single(type)} radius={9} />
    </svg>
  )
}

/** How long the drawer takes to slide away: it is drawn until then. */
const DRAWER_MS = 260

/**
 * The fountain, as a medallion over your coins: how many of its cards are left
 * to claim, and a tap for the cards themselves. It wears the Score tab a card
 * in hand does when one of them can be claimed now. Until the first is
 * claimed it is also where the fountain stands, and sets off from.
 */
export function FountainMedal({
  view,
  actions,
  glow,
  preview,
  standing,
  open,
  onToggle,
}: Pick<FountainShown, 'actions' | 'glow' | 'preview'> & {
  view: PlayerView
  /** The fountain is still beside the board. */
  standing: boolean
  open: boolean
  onToggle: () => void
}) {
  if (!view.fountain) return null
  const { cards, at } = view.fountain
  const ready = glow && actions.some((action) => action.type === 'claimFountain')
  const completes = glow && preview !== undefined && cards.some((card) => wouldComplete(view.board, card, preview.hex, preview.token, at))
  return (
    <button
      type="button"
      className="table-medal fountain-medal"
      data-ready={ready || undefined}
      data-completes={completes || undefined}
      aria-expanded={open}
      aria-label={`${FOUNTAIN.card}s: ${cards.length} left${ready ? ', one to claim now' : ''}${standing ? `. The ${FOUNTAIN.name.toLowerCase()} is not on the board yet` : ''}`}
      onClick={onToggle}
    >
      <svg viewBox="-8.2 -8 16.4 17" aria-hidden="true">
        <FountainGlyph />
      </svg>
      <span className="medal-count" aria-hidden="true">
        {cards.length}
      </span>
      {ready ? (
        <span className="card-ready" aria-hidden="true">
          Score
        </span>
      ) : null}
    </button>
  )
}

/**
 * The fountain cards still to claim, slid in from off the screen over your
 * side of the table: whole cards, so that each says what it wants — four of
 * the same in a line — and the board above them stays in sight to be compared.
 * The one that can be claimed is pressed as a card in hand is.
 */
export function FountainDrawer({ view, actions, onAct, glow, preview, open, onClose }: Omit<FountainShown, 'onOpen'> & { view: PlayerView; open: boolean; onClose: () => void }) {
  const [drawn, setDrawn] = useState(open)
  useEffect(() => {
    if (open) {
      setDrawn(true)
      return
    }
    const timer = setTimeout(() => setDrawn(false), ANIMATIONS_OFF ? 0 : DRAWER_MS)
    return () => clearTimeout(timer)
  }, [open])
  if (!view.fountain || (!open && (!drawn || ANIMATIONS_OFF))) return null
  const { cards, at } = view.fountain
  const claimed = (scored: readonly ShopCard[]) => scored.filter((card) => card.pattern.length === 4).length
  return (
    <section className="fountain-drawer" data-leaving={!open || undefined} aria-label={`${FOUNTAIN.card}s to claim`}>
      <div className="drawer-head">
        <h2>{FOUNTAIN.card}s</h2>
        <span className="drawer-claimed">
          You {claimed(view.you.scored)} · Opponent {claimed(view.opponent.scored)}
        </span>
        <button type="button" className="drawer-close" aria-label={`Close the ${FOUNTAIN.card.toLowerCase()}s`} onClick={onClose}>
          <CrossIcon />
        </button>
      </div>
      <div className="drawer-cards" data-count={cards.length}>
        {cards.map((card) => {
          const claim = actions.find((action): action is Claim => action.type === 'claimFountain' && action.cardId === card.id)
          return (
            <CardView
              key={card.id}
              card={card}
              scoreable={claim !== undefined}
              highlight={glow}
              completes={glow && preview !== undefined && wouldComplete(view.board, card, preview.hex, preview.token, at)}
              onScore={claim ? () => onAct(claim) : undefined}
            />
          )
        })}
        {cards.length === 0 ? <p className="modal-note">All six are claimed.</p> : null}
      </div>
      <p className="drawer-note">Four in a line, in your turn’s scoring. One a turn.</p>
    </section>
  )
}

/**
 * The two fancies, as medallions in the board's corner over your coins: a coin
 * is what buys an active one, and its ring lights up while one could. No
 * words — a fancy is read once or twice a game, and a tap opens its card.
 */
export function FancyMedals({
  view,
  actions,
  onOpen,
  firing = null,
  away = false,
}: {
  view: PlayerView
  actions: readonly Action[]
  onOpen: (fancy: Fancy) => void
  /** The one being used now, by either side: the coin goes to it, and it swells. */
  firing?: Fancy | null
  /** They are on their way here from the screen that introduced them. */
  away?: boolean
}) {
  const picks = view.fancy?.picks ?? []
  if (picks.length === 0) return null
  return (
    <div className="fancy-medals" role="group" aria-label="Fancies" data-away={away || undefined}>
      {picks.map(({ fancy }) => {
        const { name, kind } = FANCY_TEXT[fancy]
        const usable = isActive(fancy) && actions.some((action) => action.type === 'useFancy' && action.fancy === fancy)
        return (
          <button
            key={fancy}
            type="button"
            className="table-medal fancy-medal"
            data-firing={firing === fancy || undefined}
            data-fancy={fancy}
            data-kind={kind}
            data-usable={usable || undefined}
            title={name}
            aria-label={`${name}: ${FANCY_KIND[kind].cost}`}
            onClick={() => onOpen(fancy)}
          >
            <FancyPortrait fancy={fancy} />
          </button>
        )
      })}
    </div>
  )
}

/** The cards Oracle shows, lying on the deck they are the next of: under the bag, over the deck's count. */
export function OracleCards({ view, onOpen }: { view: PlayerView; onOpen: (fancy: Fancy) => void }) {
  const cards = view.fancy?.faceUp ?? []
  if (cards.length === 0) return null
  return (
    <button type="button" className="oracle-cards" aria-label={`${FANCY_TEXT.oracle.name}: next in the deck, ${cards.map(cardName).join(', ')}`} onClick={() => onOpen('oracle')}>
      {cards.map((card) => (
        <span key={card.id} className="oracle-card">
          <PatternGlyph pattern={card.pattern} />
        </span>
      ))}
    </button>
  )
}

/**
 * Solo there is nobody at the top of the table, and what stands there is what
 * you play against: the fountain card up now, and how many are behind you.
 */
export function SoloPlate({ view, detail, ...fountain }: { view: PlayerView; detail: string } & FountainShown) {
  const describe = useFountain(view, fountain)
  const claimed = view.you.scored.filter((card) => card.pattern.length === 4).length
  const card = view.fountain?.cards[0]
  return (
    <section className="plate solo-plate" aria-label={`${FOUNTAIN.name}: ${claimed} of 6 claimed`}>
      {card ? (
        <button type="button" className="solo-goal" {...describe(card)}>
          {card.pattern.map((cell, index) => (
            <Chip key={index} type={cell.type} size={22} />
          ))}
        </button>
      ) : (
        <span className="solo-goal" data-waiting={claimed < 6 || undefined}>
          {claimed < 6 ? '?' : 'All six'}
        </span>
      )}
      <span className="solo-count">
        <strong>{claimed} / 6 claimed</strong>
        <span className="seed">{detail}</span>
      </span>
    </section>
  )
}
