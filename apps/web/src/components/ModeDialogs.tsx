import type { Action, Fancy, PlayerView, ShopCard } from '@dcv/engine'
import type { ReactNode } from 'react'
import { cardName } from '../game/labels.js'
import { FANCY_KIND, FANCY_TEXT, FOUNTAIN, isActive } from '../game/modes.js'
import { FancyCard } from './FancyCard.js'
import { CoinIcon, CrossIcon } from './icons.js'
import { CardView } from './CardView.js'

function Dialog({ title, label, onClose, children }: { title: string; label: string; onClose: () => void; children: ReactNode }) {
  return (
    <div className="modal-backdrop menu-backdrop" onClick={onClose}>
      <section className="modal" role="dialog" aria-modal="true" aria-label={label} onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close">
            <CrossIcon />
          </button>
        </div>
        {children}
      </section>
    </div>
  )
}

/** A fancy's medallion tapped: its whole card, and for an active one the way to use it, when it can be used now. */
export function FancyDialog({
  fancy,
  view,
  actions,
  onAct,
  onClose,
}: {
  fancy: Fancy
  view: PlayerView
  actions: readonly Action[]
  onAct: (action: Action) => void
  onClose: () => void
}) {
  const use = actions.find((action) => action.type === 'useFancy' && action.fancy === fancy)
  const why =
    view.current !== view.seat
      ? 'On your turn'
      : view.you.coins === 0
        ? 'No coins left'
        : view.you.coinSpentThisTurn
          ? 'One coin a turn, and this turn’s is spent'
          : 'Not right now'
  const faceUp = fancy === 'oracle' ? (view.fancy?.faceUp ?? []) : []
  return (
    <Dialog title={`${FANCY_KIND[FANCY_TEXT[fancy].kind].name} fancy`} label={`About ${FANCY_TEXT[fancy].name}`} onClose={onClose}>
      <FancyCard fancy={fancy} />
      {fancy === 'oracle' ? (
        <div className="dialog-cards">
          {faceUp.map((card) => (
            <CardView key={card.id} card={card} scoreable={false} />
          ))}
          {faceUp.length === 0 ? <p className="modal-note">No cards left to show.</p> : null}
        </div>
      ) : null}
      {isActive(fancy) && view.phase !== 'ended' ? (
        <button type="button" className="btn-primary use-fancy" disabled={!use} onClick={() => use && onAct(use)}>
          {use ? (
            <>
              <CoinIcon /> Use it
            </>
          ) : (
            why
          )}
        </button>
      ) : null}
    </Dialog>
  )
}

/** A fountain card tapped while it cannot be claimed: the shape it asks for, and what claiming it does. */
export function FountainDialog({ card, onClose }: { card: ShopCard; onClose: () => void }) {
  return (
    <Dialog title={FOUNTAIN.card} label={cardName(card)} onClose={onClose}>
      <div className="dialog-cards">
        <CardView card={card} scoreable={false} />
      </div>
      <p className="modal-note">{FOUNTAIN.rule}</p>
      <p className="modal-note">{FOUNTAIN.move}</p>
      <p className="modal-note">{FOUNTAIN.block}</p>
    </Dialog>
  )
}
