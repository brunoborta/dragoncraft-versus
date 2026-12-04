import { tokenId } from '@dcv/engine'
import type { Action, PlayerView } from '@dcv/engine'
import { cardName } from '../game/labels.js'
import { bagComposition } from './Bag.js'
import { CardIcon } from './icons.js'
import { PatternGlyph } from './PatternGlyph.js'
import { TokenGlyph, tokenLabel } from './TokenGlyph.js'

/**
 * Choices with more in them than the tray's arch has room for. They open over
 * the tray, between the board and the hand, because both are what the choice
 * is made by; the footer keeps its height, so the board does not move.
 */

/** Precious: one of each token left in the bag, and how many there are. */
export function TokenPicker({ view, actions, onAct }: { view: PlayerView; actions: readonly Action[]; onAct: (action: Action) => void }) {
  return (
    <div className="picker token-picker" role="group" aria-label="Take a token out of the bag">
      {bagComposition(view.bag).map(({ token, count }) => {
        const id = tokenId(token)
        const action = actions.find((candidate) => candidate.type === 'preciousPick' && candidate.token === id)
        return (
          <button key={id} type="button" className="picker-token" aria-label={`Take ${tokenLabel(token)}, ${count} left`} disabled={!action} onClick={() => action && onAct(action)}>
            <svg viewBox="-10 -10 20 21.5" aria-hidden="true">
              <TokenGlyph token={token} radius={9} />
            </svg>
            <span className="picker-count" aria-hidden="true">
              {count}
            </span>
          </button>
        )
      })}
    </div>
  )
}

/** Oracle: the cards face up, and the back of the one under them. */
export function CardPicker({ view, actions, onAct }: { view: PlayerView; actions: readonly Action[]; onAct: (action: Action) => void }) {
  const deck = actions.find((action) => action.type === 'drawCard' && action.from === 'deck')
  return (
    <div className="picker card-picker" role="group" aria-label="Choose a card to draw">
      {(view.fancy?.faceUp ?? []).map((card, index) => {
        const action = actions.find((candidate) => candidate.type === 'drawCard' && candidate.from === index)
        return (
          <button key={card.id} type="button" className="picker-card" aria-label={`Draw ${cardName(card)}, ${card.reputation} reputation`} disabled={!action} onClick={() => action && onAct(action)}>
            <PatternGlyph pattern={card.pattern} />
            <span className="picker-count" aria-hidden="true">
              {card.reputation}
            </span>
          </button>
        )
      })}
      {deck ? (
        <button type="button" className="picker-card picker-deck" aria-label="Draw from the deck" onClick={() => onAct(deck)}>
          <CardIcon />
          <span aria-hidden="true">Deck</span>
        </button>
      ) : null}
    </div>
  )
}
