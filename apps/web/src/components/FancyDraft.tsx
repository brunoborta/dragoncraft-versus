import { FANCIES } from '@dcv/engine'
import type { Action, Fancy, PlayerView } from '@dcv/engine'
import { useRef, useState } from 'react'
import { FANCY_KIND, FANCY_TEXT } from '../game/modes.js'
import { playSound } from '../sound/audio.js'
import { FancyCard, FancyPortrait } from './FancyCard.js'
import type { Portrayed } from './FancyCard.js'

/**
 * Before a game with fancies: each side picks one, whoever plays first picking
 * first. All eight are listed with what they do, since picking is reading; the
 * one the other side took stays in the list, said to be theirs. A tap marks
 * one, the button picks it — a pick is for the whole game.
 *
 * Both picked, the two are shown side by side until the player starts: the
 * second pick may well be the opponent's, and the game should not begin on a
 * rule nobody has read.
 */
export function FancyDraft({
  view,
  actions,
  onAct,
  onStart,
  onLeave,
}: {
  view: PlayerView
  actions: readonly Action[]
  onAct: (action: Action) => void
  /** With where the two portraits stand: they go from there to their places on the table. */
  onStart: (leaving: Portrayed[]) => void
  /** Back to the menu. */
  onLeave: () => void
}) {
  const table = useRef<HTMLElement>(null)
  const [marked, setMarked] = useState<Fancy | null>(null)
  const picks = view.fancy?.picks ?? []
  const done = picks.length === 2
  const yours = actions.some((action) => action.type === 'pickFancy')
  const pick = actions.find((action) => action.type === 'pickFancy' && action.fancy === marked)
  const byWho = (fancy: Fancy) => {
    const found = picks.find((entry) => entry.fancy === fancy)
    return found ? (found.seat === view.seat ? 'Your pick' : 'Opponent’s pick') : null
  }

  if (done) {
    return (
      <div className="modal-backdrop menu-backdrop">
        <section ref={table} className="modal fancy-draft" role="dialog" aria-modal="true" aria-label="The fancies in this game">
          <div className="modal-head">
            <h2>In this game</h2>
          </div>
          <p className="modal-note">Both of you can use both. They wait over your coins: tap one to read it again.</p>
          {picks.map(({ fancy }) => (
            <FancyCard key={fancy} fancy={fancy}>
              <p className="fancy-by">{byWho(fancy)}</p>
            </FancyCard>
          ))}
          <button
            type="button"
            className="btn-primary"
            onClick={() => {
              playSound('click')
              onStart(
                picks.flatMap(({ fancy }) => {
                  const from = table.current?.querySelector(`[data-fancy="${fancy}"] .fancy-portrait`)?.getBoundingClientRect()
                  return from ? [{ fancy, from }] : []
                }),
              )
            }}
          >
            Start
          </button>
        </section>
      </div>
    )
  }

  return (
    <div className="modal-backdrop menu-backdrop">
      <section className="modal fancy-draft" role="dialog" aria-modal="true" aria-label="Choose a fancy">
        <div className="modal-head">
          <h2>Choose a fancy</h2>
          <button type="button" className="btn-secondary fancy-leave" onClick={onLeave}>
            Main menu
          </button>
        </div>
        <p className="modal-note" aria-live="polite">
          {yours ? (picks.length ? 'You play second: pick from the seven left.' : 'You play first, so you pick first.') : 'Opponent is choosing…'}
        </p>
        <div className="fancy-list" role="listbox" aria-label="Fancies">
          {FANCIES.map((fancy) => {
            const { name, kind, text } = FANCY_TEXT[fancy]
            const taken = byWho(fancy)
            return (
              <button
                key={fancy}
                type="button"
                role="option"
                aria-selected={marked === fancy}
                className="fancy-option"
                data-kind={kind}
                disabled={!yours || taken !== null}
                onClick={() => {
                  playSound('select')
                  setMarked(fancy)
                }}
              >
                <FancyPortrait fancy={fancy} />
                <span>
                  <span className="fancy-head">
                    <strong>{name}</strong>
                    <span className="fancy-kind">{taken ?? FANCY_KIND[kind].cost}</span>
                  </span>
                  <span className="fancy-text">{text}</span>
                </span>
              </button>
            )
          })}
        </div>
        <button
          type="button"
          className="btn-primary"
          disabled={!pick}
          onClick={() => {
            if (!pick) return
            playSound('click')
            onAct(pick)
          }}
        >
          {marked && yours ? `Play with ${FANCY_TEXT[marked].name}` : 'Pick one'}
        </button>
      </section>
    </div>
  )
}
