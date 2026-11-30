import { useState } from 'react'
import { MenuScene } from './MenuScene.js'
import { MenuLogo, MenuWindow, PlateButton } from './MenuWindow.js'
import { PinBoxes, Portal } from './Portal.js'

/**
 * The portal's window while a game between friends has not begun, one of
 * Play's like the ones before it. Three things it can show, in the one window
 * so that going from one to the next changes only its panel (the portal stays
 * where it is, and shuts where it stands):
 *  - the creator's wait: the PIN in its boxes, to be read out or sent, and
 *    Copy PIN. Copying can fail (no clipboard permission), and that is fine:
 *    the number is on screen;
 *  - a join on its way in: the PIN typed, while the server is asked;
 *  - a join that never got in (a wrong PIN, a full game): why, and Menu.
 * Back gives it up.
 */
export function RoomLobby({
  pin,
  joining = null,
  closed,
  onLeave,
  onBack = onLeave,
}: {
  /** The room's PIN, once there is one. */
  pin: string | null
  /** The PIN typed in Join, when this is a join: its window is already up, so nothing comes in again. */
  joining?: string | null
  /** Why the game closed before it began. */
  closed?: string
  /** To the main menu. */
  onLeave: () => void
  /** One window back, to the one the game was opened or joined from; the main menu if not given. */
  onBack?: () => void
}) {
  const [copied, setCopied] = useState(false)

  async function copy(): Promise<void> {
    if (!pin) return
    try {
      await navigator.clipboard.writeText(pin)
      setCopied(true)
    } catch {
      setCopied(false)
    }
  }

  const told = closed !== undefined
  // the creator's wait, once the room is open (a creator back after a reload has the PIN in hand too)
  const waiting = !told && (joining === null || pin !== null)
  const label = told ? 'Game closed' : waiting ? 'Waiting for a player' : 'Joining a game'

  return (
    <MenuScene away>
      <MenuLogo />
      <MenuWindow
        label={label}
        title={joining === null ? 'Create game' : 'Join game'}
        stage="portal"
        onBack={told ? onLeave : onBack}
        backLabel={told ? 'Back to menu' : 'Cancel'}
        settled={joining !== null}
      >
        <Portal shut={told}>
          {told ? (
            <div className="portal-form">
              <p className="portal-title">Could not join</p>
              <p className="portal-reason">{closed}</p>
              <PlateButton label="Menu" className="portal-button" onClick={onLeave} />
            </div>
          ) : waiting ? (
            <div className="portal-form">
              <p className="portal-title">{pin ? 'Give your friend this PIN' : 'Opening the portal…'}</p>
              <p className="pin-boxes" aria-label="Game PIN">
                <PinBoxes pin={pin ?? ''} />
              </p>
              <PlateButton label={copied ? 'Copied' : 'Copy PIN'} className="portal-button" data-long onClick={copy} disabled={!pin} />
            </div>
          ) : (
            <div className="portal-form">
              <p className="portal-title">Opening the portal…</p>
              <p className="pin-boxes" aria-label="Game PIN">
                <PinBoxes pin={joining ?? ''} />
              </p>
              <PlateButton label="Join" className="portal-button" disabled />
            </div>
          )}
        </Portal>
        {told ? null : (
          <p className="choice-note portal-wait" aria-live="polite">
            {waiting && pin ? 'Waiting for your friend…' : 'Talking to the server…'}
          </p>
        )}
      </MenuWindow>
    </MenuScene>
  )
}
