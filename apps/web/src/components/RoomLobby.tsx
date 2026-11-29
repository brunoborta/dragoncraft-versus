import { useState } from 'react'
import { MenuScene } from './MenuScene.js'
import { MenuLogo, MenuWindow, PlateButton } from './MenuWindow.js'
import { PinBoxes, Portal } from './Portal.js'

/**
 * The creator's window until the second player arrives, one of Play's like
 * the ones before it: the portal, and the PIN in its boxes, to be read out or
 * sent. Copying can fail (no clipboard permission), and that is fine — the
 * number is on screen. Back gives the game up.
 */
export function RoomLobby({ pin, onLeave }: { pin: string | null; onLeave: () => void }) {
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

  return (
    <MenuScene away>
      <MenuLogo />
      <MenuWindow label="Waiting for a player" title="Create game" stage="lobby" onBack={onLeave} backLabel="Cancel">
        <Portal>
          <div className="portal-form">
            <p className="portal-title">{pin ? 'Give your friend this PIN' : 'Opening the portal…'}</p>
            <p className="pin-boxes" aria-label="Game PIN">
              <PinBoxes pin={pin ?? ''} />
            </p>
            <PlateButton label={copied ? 'Copied' : 'Copy PIN'} className="portal-button" data-long onClick={copy} disabled={!pin} />
          </div>
        </Portal>
        <p className="choice-note portal-wait" aria-live="polite">
          {pin ? 'Waiting for your friend…' : 'Talking to the server…'}
        </p>
      </MenuWindow>
    </MenuScene>
  )
}
