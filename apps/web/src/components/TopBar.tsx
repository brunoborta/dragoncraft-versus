import { bankedReputation } from '@dcv/engine'
import type { PlayerView } from '@dcv/engine'
import { useCountUp } from '../game/useCountUp.js'
import { Avatar } from './Avatar.js'
import { CardIcon, CoinIcon, GearIcon, HelpIcon, LogIcon, StarIcon } from './icons.js'

/** Whose move it is, said out loud: the pending stack is shared. */
function turnLine(view: PlayerView): string {
  if (view.phase === 'ended') return 'Game over'
  return view.current === view.seat ? 'Your turn' : "Opponent's turn"
}

/**
 * A number with an icon, as on the plates: the icon and figure are what the eye
 * reads, the hidden phrase ("3 coins") is what a screen reader says.
 */
export function Stat({
  icon,
  value,
  phrase,
  countUp,
}: {
  icon: React.ReactNode
  value: number
  phrase: string
  /** Count up to a higher value after this many ms (reputation, when a scored card lands). */
  countUp?: number
}) {
  const shown = useCountUp(value, { delay: countUp ?? 0, duration: countUp === undefined ? 0 : 600 })
  return (
    <span className="stat" data-counting={shown !== value || undefined}>
      {icon}
      <span className="stat-value" aria-hidden="true">
        {countUp === undefined ? value : shown}
      </span>
      <span className="sr-only">{phrase}</span>
    </span>
  )
}

/**
 * Everything above the board: the opponent's plate, with the log, help and
 * settings buttons beside it. No title — the game's name belongs to the
 * screens before the game. Nothing in here changes height during a game.
 *
 * No line of the latest move under it any more: "Opponent: Drew Meat" in a
 * corner was text nobody read. What they drew now sits in their slot under the
 * portrait, and flies from there to the board; a screen reader hears each move
 * from the presentation's announcement; the whole log is behind its button.
 *
 * The turn is not a line of text any more: the turn banner is an overlay, and
 * between banners the turn is told by the End turn button, the glow on your
 * avatar and "Opponent is thinking…" — with the sentence kept for screen
 * readers.
 */
export function TopBar({
  view,
  onOpenLog,
  onOpenSettings,
  onOpenHelp,
  showReputation = true,
  reputation,
  label = '',
  detail = '',
  opponentName = 'Opponent',
  opponentAvatar,
  plate,
}: {
  /** What stands where the opponent's plate does, when there is no opponent: solo's. */
  plate?: React.ReactNode
  /** Their portrait, when it is not the opponent's own: Maple's. */
  opponentAvatar?: string
  /** Who sits at the top: "Professor Maple" in the tutorial and its warm-up. */
  opponentName?: string
  view: PlayerView
  onOpenLog: () => void
  onOpenSettings?: () => void
  onOpenHelp?: () => void
  /** The table option: off, reputation stays hidden until the end. */
  showReputation?: boolean
  /**
   * The opponent's reputation as the screen should show it: behind the real
   * figure while a scored card is still to land (M10). Defaults to the real one.
   */
  reputation?: number
  /** "Opponent: Medium", or empty before the choice is made. */
  label?: string
  /** The seed against the machine, the room code online: what names this game. */
  detail?: string
}) {
  const theirTurn = view.phase !== 'ended' && view.current !== view.seat

  return (
    <header className="top-bar">
      <p className="turn sr-only" aria-live="polite">
        {turnLine(view)}
      </p>
      <div className="top-row">
        {plate ?? (
        <section className="plate" data-side="opponent" aria-label={opponentName}>
          <Avatar side="opponent" active={theirTurn} src={opponentAvatar} />
          <div className="plate-body">
            <span className="plate-name">{opponentName}</span>
            {/* who this is and which game: the second line of the plate */}
            <p className="level">
              {label ? <span>{label}</span> : null}
              {detail ? <span className="seed">{detail}</span> : null}
            </p>
          </div>
          {/* centred in the room the plate has left */}
          <span className="plate-stats">
            <Stat icon={<CardIcon />} value={view.opponent.handCount} phrase={`${view.opponent.handCount} cards`} />
            <Stat icon={<CoinIcon />} value={view.opponent.coins} phrase={`${view.opponent.coins} coins`} />
            {showReputation ? (
              <Stat
                icon={<StarIcon />}
                value={reputation ?? bankedReputation(view.opponent)}
                phrase={`${bankedReputation(view.opponent)} reputation`}
                countUp={0}
              />
            ) : null}
          </span>
        </section>
        )}
        <div className="top-buttons">
          <button type="button" className="icon-button" data-coach="log" onClick={onOpenLog}>
            <LogIcon />
            <span className="sr-only">Full log</span>
          </button>
          {onOpenHelp ? (
            <button type="button" className="icon-button" data-coach="help" onClick={onOpenHelp}>
              <HelpIcon />
              <span className="sr-only">How to play</span>
            </button>
          ) : null}
          {onOpenSettings ? (
            <button type="button" className="icon-button" data-coach="settings" onClick={onOpenSettings}>
              <GearIcon />
              <span className="sr-only">Settings</span>
            </button>
          ) : null}
        </div>
      </div>
    </header>
  )
}
