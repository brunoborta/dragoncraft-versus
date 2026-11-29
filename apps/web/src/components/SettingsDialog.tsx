import type { GameOptions, TableOptions } from '../game/settings.js'
import { HoldButton } from './HoldButton.js'
import { OptionsForm } from './OptionsForm.js'
import { CrossIcon } from './icons.js'
import { setSoundPrefs, useSoundPrefs } from '../sound/prefs.js'

/** The sound, this device's own: always the player's to change, online too. */
function SoundForm() {
  const prefs = useSoundPrefs()
  return (
    <div className="options-form sound-form">
      <label className="setting">
        <input
          type="checkbox"
          checked={prefs.effects}
          onChange={(event) => setSoundPrefs({ ...prefs, effects: event.target.checked })}
        />
        <span className="setting-text">
          <span className="setting-name">Sound effects</span>
          <span className="setting-note">The table’s sounds: draws, placements, fire-ups, scores, the fuse.</span>
        </span>
      </label>
      <label className="setting">
        <input
          type="checkbox"
          checked={prefs.music}
          onChange={(event) => setSoundPrefs({ ...prefs, music: event.target.checked })}
        />
        <span className="setting-text">
          <span className="setting-name">Music</span>
          <span className="setting-note">The music of the menu, and of the table.</span>
        </span>
      </label>
    </div>
  )
}

/**
 * The table's options during a game. Against the machine they can still be
 * changed; online they are the host's choice for both players, shown but not
 * editable (no `onChange`). Giving up lives here too, out of the way of the
 * buttons used every turn, and only happens when held.
 */
export function SettingsDialog({
  options,
  onChange,
  onForfeit,
  onClose,
}: {
  options: TableOptions | GameOptions
  onChange?: (next: GameOptions) => void
  /** Present while the game is on. */
  onForfeit?: () => void
  onClose: () => void
}) {
  return (
    <div className="modal-backdrop menu-backdrop" onClick={onClose}>
      <section className="modal" role="dialog" aria-modal="true" aria-label="Settings" onClick={(event) => event.stopPropagation()}>
        <div className="modal-head">
          <h2>Settings</h2>
          <button type="button" className="modal-close" data-coach="settings-close" onClick={onClose} aria-label="Close settings">
            <CrossIcon />
          </button>
        </div>
        <SoundForm />
        {onChange ? null : <p className="modal-note">Chosen by whoever opened this game, for both players.</p>}
        <OptionsForm options={options as GameOptions} onChange={onChange} />
        {onForfeit ? (
          <div className="forfeit">
            <HoldButton onConfirm={onForfeit}>Hold to give up</HoldButton>
            <p className="modal-note">The game ends here and the other side wins.</p>
          </div>
        ) : null}
      </section>
    </div>
  )
}
