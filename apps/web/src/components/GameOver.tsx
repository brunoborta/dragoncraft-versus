import { FOUNTAIN_CARDS, STARTING_COINS, bankedReputation, coinPoints, finalScore, forfeitedBy, single, winnerOfView } from '@dcv/engine'
import type { PlayerView, Variant } from '@dcv/engine'
import type { Scorable } from '@dcv/engine'
import { motion } from 'motion/react'
import { useId } from 'react'
import { useArt } from '../art/ArtContext.js'
import type { GameResult as Result } from '../art/ArtContext.js'
import { endCause } from '../game/endSignal.js'
import { FOUNTAIN, SOLO_RANKS, soloRank } from '../game/modes.js'
import { useCountUp } from '../game/useCountUp.js'
import { useReducedMotion } from '../motion.js'
import { CheckIcon, CoinIcon, CrossIcon } from './icons.js'
import { TokenGlyph } from './TokenGlyph.js'

const HEADLINE: Record<Result, string> = { win: 'You win', lose: 'You lose', draw: 'Shared victory' }

const STAR = 'M0 -26 l6.5 13.2 14.5 2.1-10.5 10.2 2.5 14.5L0 7.2l-13 6.8 2.5-14.5L-21 -10.7l14.5-2.1z'

/**
 * The emblem in the laurels, its own for each result so it reads before the
 * headline: a gold star for a win, the star split gold and silver for a draw,
 * a dull cracked star for a loss.
 */
function Emblem({ result }: { result: Result }) {
  if (result === 'draw') {
    return (
      <g className="crest-emblem">
        <clipPath id="crest-left">
          <rect x="-30" y="-30" width="30" height="50" />
        </clipPath>
        <path className="crest-star" d={STAR} />
        <path className="crest-star crest-star-silver" d={STAR} clipPath="url(#crest-left)" />
        <line className="crest-split" x1="0" y1="-26" x2="0" y2="7.2" />
      </g>
    )
  }
  return (
    <g className="crest-emblem">
      <path className="crest-star" d={STAR} />
      {result === 'lose' ? <path className="crest-crack" d="M1 -20 L-3 -10 L3 -4 L-2 6" /> : null}
    </g>
  )
}

/**
 * A laurel crest: green for a win or a draw, wine for a loss. Painted art for
 * the result replaces it when it exists.
 */
function Crest({ result }: { result: Result }) {
  const art = useArt().crest[result]
  if (art) return <img className="crest crest-art" data-result={result} src={art} alt="" aria-hidden="true" draggable={false} />
  const leaf = 'M0 0 C 6 -5.5 14 -5.5 17 0 C 14 5.5 6 5.5 0 0 Z'
  const leaves = Array.from({ length: 6 }, (_, i) => i)
  return (
    <svg className="crest" data-result={result} viewBox="-50 -42 100 70" aria-hidden="true">
      {[-1, 1].map((side) => (
        <g key={side} transform={`scale(${side} 1)`}>
          {leaves.map((i) => {
            const angle = 200 - i * 22
            const rad = (angle * Math.PI) / 180
            return (
              <path
                key={i}
                className="crest-leaf"
                d={leaf}
                transform={`translate(${Math.cos(rad) * 32} ${Math.sin(rad) * 30 + 4}) rotate(${angle - 90 - 30})`}
              />
            )
          })}
        </g>
      ))}
      <Emblem result={result} />
    </svg>
  )
}

/** When the coins join the sum: after the card points have finished counting. */
const COINS_JOIN_MS = 1900

/**
 * A final total in two counts (M14): up from zero to what the cards banked,
 * a beat, then the coins join one by one — the one moment they turn into
 * points, shown as the turning.
 */
function FinalTotal({ player, game, delay }: { player: Scorable; game: Variant; delay: number }) {
  const cards = useCountUp(bankedReputation(player), { from: 0, delay, duration: 900 })
  const coins = useCountUp(coinPoints(player, game), { from: 0, delay: COINS_JOIN_MS, duration: 600 })
  return <dd>{cards + coins}</dd>
}

/** What a card can be worth: every row of the table is one of these, scored or not. */
export const WORTHS = [2, 3] as const

/** A fountain card, among the cards a player scored. */
const isFountainCard = (card: Scorable['scored'][number]) => FOUNTAIN_CARDS.some((fountain) => fountain.id === card.id)

/** How many of the cards scored were worth `worth`. */
export function scoredWorth(scored: Scorable['scored'], worth: number): number {
  return scored.filter((card) => card.reputation === worth).length
}

const plural = (count: number, one: string) => `${count} ${one}${count === 1 ? '' : 's'}`

/** The most cards drawn in a fan: past it the count says the rest. */
const FAN_MAX = 5

/** How a card lies in a fan of `shown`: the `i`th, from left to right. */
const fanned = (i: number, shown: number) => {
  const turn = shown === 1 ? 0 : (i / (shown - 1) - 0.5) * 2
  return { transform: `translateX(${turn * 0.5 * shown}cqw) rotate(${turn * (10 + 3 * shown)}deg)` }
}

/**
 * A fan of as many cards as were scored, up to five; none, a dashed outline
 * where one would be. `fountain` of them are fountain cards, and blue: they
 * are the last dealt, on top, and the first kept when there are more than
 * five, so a fan never hides one behind a card of the hand.
 */
function Fan({ count, fountain = 0 }: { count: number; fountain?: number }) {
  const card = useArt().gameOver.card
  const shown = Math.min(count, FAN_MAX)
  const blue = Math.min(fountain, shown)
  if (!shown) {
    return (
      <span className="final-fan" data-empty aria-hidden="true">
        <span className="final-card-slot" />
      </span>
    )
  }
  return (
    <span className="final-fan" aria-hidden="true">
      {Array.from({ length: shown }, (_, i) => (
        <img key={i} src={card} alt="" draggable={false} data-fountain={i >= shown - blue || undefined} style={fanned(i, shown)} />
      ))}
    </span>
  )
}

/** The coins kept, as coins, the way the purse shows them in the game: a dashed slot for each one spent. */
function Purse({ coins }: { coins: number }) {
  const slots = Math.max(STARTING_COINS, coins)
  return (
    <span className="final-purse" data-crowded={slots > STARTING_COINS || undefined} aria-hidden="true">
      {Array.from({ length: slots }, (_, i) =>
        i < coins ? <CoinIcon key={i} className="final-coin" /> : <span key={i} className="final-coin-slot" />,
      )}
    </span>
  )
}

/** What a row added, always two digits, so every number sits the same in its stone. */
const added = (points: number) => `+${String(points).padStart(2, '0')}`

/**
 * Where a total came from, a row each: the cards worth 2, the cards worth 3,
 * the coins kept to the end, each with what it added.
 */
function Breakdown({ player, game }: { player: Scorable; game: Variant }) {
  const art = useArt().gameOver
  return (
    <div className="final-table">
      {WORTHS.map((worth) => {
        const count = scoredWorth(player.scored, worth)
        const fountain = scoredWorth(player.scored.filter(isFountainCard), worth)
        return (
          <div key={worth} className="final-row" role="img" aria-label={`${plural(count, 'card')} worth ${worth}${fountain ? `, ${fountain} from the ${FOUNTAIN.name.toLowerCase()}` : ''}`}>
            <img className="final-worth" src={art.worth[worth]} alt="" draggable={false} />
            <Fan count={count} fountain={fountain} />
            <span className="final-what">{plural(count, 'card')}</span>
            <span className="final-sum">{added(count * worth)}</span>
          </div>
        )
      })}
      <div className="final-row" role="img" aria-label={`${plural(player.coins, 'coin')} kept`}>
        <Purse coins={player.coins} />
        <span className="final-what">Coins</span>
        <span className="final-sum">{added(coinPoints(player, game))}</span>
      </div>
    </div>
  )
}

/**
 * A name along the ribbon under a dragon, as the menu's titles go along theirs:
 * the band arches a little, highest in the middle, and the words with it. The
 * curve is the cloth's middle line, measured on the 360 x 360 ring, lowered by
 * half a capital so the letters sit across it. A long name is set smaller to fit.
 */
function RibbonName({ name }: { name: string }) {
  const arc = useId()
  // about half an em a letter at 41: the band has room for 220 of its 360, so a longer name is set smaller
  const size = Math.min(41, 220 / (name.length * 0.5))
  return (
    <svg className="final-name" viewBox="0 0 360 360">
      <path id={arc} d="M40 318 Q180 290 320 318" fill="none" />
      <text fontSize={size}>
        <textPath href={`#${arc}`} startOffset="50%" textAnchor="middle">
          {name}
        </textPath>
      </text>
    </svg>
  )
}

/** One side of the table: the dragon in its ring, its name on the ribbon, the total, and where it came from. */
function Side({
  side,
  label,
  avatar,
  player,
  game,
}: {
  side: 'you' | 'opponent'
  label: string
  avatar: string
  player: Scorable
  /** What coins are worth is the game's to say: with Sterling, not what they usually are. */
  game: Variant
}) {
  const art = useArt().gameOver
  return (
    <div className="final-score" data-side={side}>
      <div className="final-portrait">
        <img className="final-dragon" src={avatar} alt="" draggable={false} />
        <img className="final-ring" src={art.ring} alt="" draggable={false} />
        <span className="final-cloth" aria-hidden="true" />
        <dt>
          <RibbonName name={label} />
        </dt>
      </div>
      <div className="final-total">
        <img className="final-star" src={art.star} alt="" draggable={false} />
        <FinalTotal player={player} game={game} delay={700} />
      </div>
      <Breakdown player={player} game={game} />
    </div>
  )
}

/**
 * Solo, beside your own score: what you played against. The six fountain
 * cards, the ones you claimed lit, and the whole table of ranks with yours
 * marked. It is there won or lost — claiming all six is what wins, which the
 * colour of the screen says, and how many points you made is its own thing.
 */
function SoloSide({ view }: { view: PlayerView }) {
  const claimed = FOUNTAIN_CARDS.filter((card) => view.you.scored.some((scored) => scored.id === card.id))
  const rank = soloRank(finalScore(view.you, view))
  return (
    <div className="final-score final-solo" data-side="solo">
      <p className="final-solo-count">
        {claimed.length} / {FOUNTAIN_CARDS.length} <small>{FOUNTAIN.card.toLowerCase()}s</small>
      </p>
      <div className="final-fountains" aria-hidden="true">
        {FOUNTAIN_CARDS.map((card) => (
          <svg key={card.id} viewBox="-10 -10 20 21.5" data-claimed={claimed.includes(card) || undefined}>
            <TokenGlyph token={single(card.pattern[0].type)} radius={9} />
          </svg>
        ))}
      </div>
      <table className="final-ranks" aria-label="Ranks">
        <tbody>
          {[...SOLO_RANKS].reverse().map(({ from, name }) => (
            <tr key={from} aria-current={name === rank || undefined}>
              <td>{from}</td>
              <td>{name}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Why a solo game was lost, in a line. */
function soloEnd(view: PlayerView): string {
  if (view.endTriggered) return `The ${endCause(view)} ran out`
  return 'No card that turn, and no coins left'
}

/**
 * The end of the game (plan M14): the crest drops in, the result appears,
 * both totals count up from zero, and the buttons come in right behind them. A tap does not skip it:
 * it is short, and it is the one moment the game is about. It opens over the board, and
 * its X, or a tap outside it, puts it away to look at the final position — the
 * decision panel then offers it back.
 */
export function GameOver({
  view,
  opponentLabel,
  opponentAvatar,
  restartLabel,
  onRestart,
  playAgain,
  onClose,
}: {
  view: PlayerView
  opponentLabel: string
  /** Someone else's face in the other seat: Professor Maple, after the tutorial. */
  opponentAvatar?: string
  restartLabel: string
  onRestart: () => void
  /**
   * Another game at this table. `waiting`: this side asked and waits.
   * `opponentWants`: the other side asked, and this one answers yes or no.
   * `opponentLeft`: the other side is gone, and a new game elsewhere is all that is left.
   */
  playAgain?: { act: () => void; waiting: boolean; opponentWants: boolean; opponentLeft?: boolean; opponentGone: boolean }
  /** Puts the result away to look at the board; the decision panel offers it back. */
  onClose?: () => void
}) {
  const winner = winnerOfView(view)
  const result: Result = winner === 'draw' ? 'draw' : winner === view.seat ? 'win' : 'lose'
  // a game given up keeps the same crest and headline; a line under it says why
  const quitter = forfeitedBy(view.log)
  const reason = quitter === null ? null : quitter === view.seat ? 'You gave up' : `${opponentLabel} gave up`
  const why = reason ?? (view.solo && result === 'lose' ? soloEnd(view) : null)

  /*
   * Online, the asking for another game: asked by nobody, Rematch and Main menu
   * side by side; asked by this side, Rematch says so and waits; asked by the
   * other side, a yes and a no; the other side gone, Main menu alone.
   */
  const leaving = (
    <button type="button" className="btn-secondary" onClick={onRestart}>
      {restartLabel}
    </button>
  )
  const leavingAlone = (
    <button type="button" className="btn-primary" onClick={onRestart}>
      {restartLabel}
    </button>
  )
  let note: string | null = null
  let buttons: React.ReactNode
  if (playAgain?.opponentLeft) {
    note = `${opponentLabel} left the room`
    buttons = leavingAlone
  } else if (playAgain?.opponentWants) {
    note = `${opponentLabel} wants a rematch`
    buttons = (
      <>
        <button type="button" className="btn-primary rematch-yes" aria-label="Accept rematch" onClick={playAgain.act}>
          <CheckIcon />
        </button>
        <button type="button" className="btn-secondary rematch-no" aria-label="Decline rematch" onClick={onRestart}>
          <CrossIcon />
        </button>
      </>
    )
  } else if (playAgain) {
    if (playAgain.waiting && playAgain.opponentGone) note = `${opponentLabel} is not connected`
    buttons = (
      <>
        <button type="button" className="btn-primary" onClick={playAgain.act} disabled={playAgain.waiting}>
          {playAgain.waiting ? 'Requested…' : view.solo ? 'Play again' : 'Rematch'}
        </button>
        {leaving}
      </>
    )
  } else {
    buttons = leavingAlone
  }

  const reduced = useReducedMotion()
  // each step after the one before: crest, headline, totals, buttons
  const step = (delay: number) =>
    reduced
      ? { initial: { opacity: 0 }, animate: { opacity: 1 }, transition: { duration: 0.2 } }
      : { initial: { opacity: 0, y: 10 }, animate: { opacity: 1, y: 0 }, transition: { delay, duration: 0.35 } }

  const art = useArt()
  const look = {
    '--go-frame': `url("${art.gameOver.frame}")`,
    '--go-fill': `url("${art.gameOver.fill}")`,
    '--go-cloth': `url("${art.gameOver.cloth}")`,
    '--go-badge': `url("${art.gameOver.badge}")`,
    '--go-gold': `url("${art.gameOver.button.gold}")`,
    '--go-parchment': `url("${art.gameOver.button.parchment}")`,
  } as React.CSSProperties

  return (
    <div className="game-over" role="dialog" aria-label="Final score" data-result={result} style={look}>
      <span className="game-over-fill" aria-hidden="true" />
      <img className="game-over-frame" src={art.gameOver.frame} alt="" aria-hidden="true" draggable={false} />
      {onClose ? (
        <button type="button" className="game-over-close" aria-label="Close" onClick={onClose} />
      ) : null}
      <motion.div
        className="crest-wrap"
        initial={reduced ? { opacity: 0 } : { y: -80, scale: 0.5, opacity: 0 }}
        animate={reduced ? { opacity: 1 } : { y: 0, scale: 1, opacity: 1 }}
        transition={reduced ? { duration: 0.2 } : { type: 'spring', stiffness: 260, damping: 14 }}
      >
        {result !== 'lose' && !reduced ? <span className="crest-rays" /> : null}
        <Crest result={result} />
      </motion.div>
      <motion.h2 {...step(0.35)}>{HEADLINE[result]}</motion.h2>
      {why ? (
        <motion.p className="game-over-reason" {...step(0.45)}>
          {why}
        </motion.p>
      ) : null}
      <motion.dl className="final-scores" {...step(0.55)}>
        <Side side="you" label="You" avatar={art.avatarYou} player={view.you} game={view} />
        {view.solo ? (
          <SoloSide view={view} />
        ) : (
          <Side side="opponent" label={opponentLabel} avatar={opponentAvatar ?? art.avatarOpponent} player={view.opponent} game={view} />
        )}
      </motion.dl>
      <motion.div className="game-over-actions" {...step(0.9)}>
        {note ? <p className="rematch-note">{note}</p> : null}
        <div className="game-over-buttons">{buttons}</div>
      </motion.div>
    </div>
  )
}
