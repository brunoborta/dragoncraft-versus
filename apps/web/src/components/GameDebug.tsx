import { BUDDY, DRAGON_TYPES, FANCIES } from '@dcv/engine'
import type { DragonType, Fancy } from '@dcv/engine'
import { useEffect, useState } from 'react'
import type { ReactNode } from 'react'
import type { FancyPair, Outcome } from '../game/debug.js'
import { BUDDY_TOKEN, FANCY_TEXT } from '../game/modes.js'
import type { FuseLight } from '../game/useDebugFuse.js'
import { DRAGON_THEME } from '../theme.js'
import { TokenGlyph } from './TokenGlyph.js'

/**
 * The game's debug panel, with `#debug` in the address (against the machine):
 * floats at the side like the tutorial's, and folds away to a tab. Tricks to
 * reach what is slow to reach by playing: a token of your choice in hand, the
 * turn's fuse (online only, otherwise), the machine held still, a coin, a
 * card to score, the final round, the ending — and, in a game with fancies,
 * which two they are.
 */
export function GameDebug({
  where,
  canHold,
  onHeld,
  onFuse,
  fuseLit,
  onFuseOut,
  machineHeld,
  onMachineHeld,
  onCoin,
  canScorable,
  onScorable,
  canFinalRound,
  onFinalRound,
  onOutcome,
  onLastTokens,
  fancies,
  nextScores,
  onNextScores,
}: {
  /** The next card of the deck is one the board completes. */
  nextScores: boolean
  onNextScores: () => void
  /** Only in a game with fancies. */
  fancies?: {
    /** The ones in play, or picked so far, in order. */
    picked: readonly Fancy[]
    /** Not in the middle of drawing cards or of a fancy's own choice. */
    canSet: boolean
    onSet: (pair: FancyPair) => void
    /** The pair is kept: new games open with it, and nothing is drafted. */
    kept: boolean
    onForget: () => void
  }
  /** A line on where the game is: whose turn, what it waits on. */
  where: string
  /** A token is in hand, so it may be swapped. */
  canHold: boolean
  onHeld: (type: DragonType | 'buddy') => void
  onFuse: (how: FuseLight) => void
  fuseLit: boolean
  onFuseOut: () => void
  machineHeld: boolean
  onMachineHeld: (held: boolean) => void
  onCoin: () => void
  /** A card can be handed over that the board fits now: none in hand does, and the board has one. */
  canScorable: boolean
  onScorable: () => void
  /** The end is not set off yet, and the bag holds more than its last token. */
  canFinalRound: boolean
  onFinalRound: () => void
  onOutcome: (outcome: Outcome) => void
  onLastTokens: () => void
}) {
  const [open, setOpen] = useState(true)

  if (!open) {
    return (
      <button type="button" className="tutorial-debug-tab" onClick={() => setOpen(true)}>
        Debug
      </button>
    )
  }

  return (
    <aside className="tutorial-debug game-debug" aria-label="Game debug">
      <div className="tutorial-debug-head">
        <strong>Debug</strong>
        <button type="button" onClick={() => setOpen(false)} aria-label="Fold the debug panel">
          ×
        </button>
      </div>
      <p className="tutorial-debug-where">{where}</p>

      {fancies ? <FancyPicker {...fancies} /> : null}

      <Section title="You">
        <div className="game-debug-tokens">
          {DRAGON_TYPES.map((type) => (
            <button
              key={type}
              type="button"
              disabled={!canHold}
              title={DRAGON_THEME[type].label}
              aria-label={`Hold ${DRAGON_THEME[type].label}`}
              onClick={() => onHeld(type)}
            >
              <svg viewBox="-12 -13 24 24" aria-hidden="true">
                <TokenGlyph token={{ kind: 'single', type }} radius={10} shadow={false} />
              </svg>
            </button>
          ))}
          {fancies?.picked.includes('buddy') ? (
            <button type="button" disabled={!canHold} title={BUDDY_TOKEN.label} aria-label={`Hold ${BUDDY_TOKEN.label}`} onClick={() => onHeld('buddy')}>
              <svg viewBox="-12 -13 24 24" aria-hidden="true">
                <TokenGlyph token={BUDDY} radius={10} shadow={false} />
              </svg>
            </button>
          ) : null}
        </div>
        <button type="button" onClick={onCoin}>
          +1 coin
        </button>
        <button type="button" disabled={!canScorable} onClick={onScorable}>
          A card to score
        </button>
        <button type="button" data-current={nextScores || undefined} onClick={onNextScores}>
          {nextScores ? 'The next card scores ✓' : 'Make the next card score'}
        </button>
      </Section>

      <Section title="Turn fuse">
        <button type="button" onClick={() => onFuse('last')}>
          Last 30s
        </button>
        <button type="button" onClick={() => onFuse('end')}>
          Last 5s (burst)
        </button>
        <button type="button" onClick={() => onFuse('away')}>
          Away (a touch puts it out)
        </button>
        <button type="button" onClick={() => onFuse('awayAgain')}>
          Away again (15s)
        </button>
        <button type="button" disabled={!fuseLit} onClick={onFuseOut}>
          No clock
        </button>
      </Section>

      <Section title="Machine">
        <button type="button" data-current={machineHeld || undefined} onClick={() => onMachineHeld(!machineHeld)}>
          {machineHeld ? 'Held: let it play' : 'Hold it still'}
        </button>
      </Section>

      <Section title="Ending">
        <button type="button" disabled={!canFinalRound} onClick={onFinalRound}>
          Final round on the next draw
        </button>
        <span className="game-debug-row">
          <button type="button" onClick={() => onOutcome('win')}>
            Win now
          </button>
          <button type="button" onClick={() => onOutcome('lose')}>
            Lose now
          </button>
          <button type="button" onClick={() => onOutcome('draw')}>
            Draw now
          </button>
        </span>
        <button type="button" onClick={onLastTokens}>
          Last tokens
        </button>
      </Section>
    </aside>
  )
}

/**
 * The two fancies in play. Always two: a tap on another takes the place of the
 * one chosen longer ago, at once, in the game going on. Before the draft is
 * over the first tap only marks one, and the second makes the pair and starts.
 */
function FancyPicker({ picked, canSet, onSet, kept, onForget }: NonNullable<Parameters<typeof GameDebug>[0]['fancies']>) {
  // oldest first, which is the order they are replaced in: not the order they are in play
  const [chosen, setChosen] = useState<readonly Fancy[]>(picked)
  const inPlay = picked.join(' ')
  useEffect(() => {
    setChosen((now) => (now.length === picked.length && picked.every((fancy) => now.includes(fancy)) ? now : picked))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- by what they are, not by the array
  }, [inPlay])

  function choose(fancy: Fancy): void {
    if (chosen.includes(fancy)) return
    const next = [...chosen, fancy].slice(-2)
    setChosen(next)
    if (next.length < 2) return
    const [first, second] = next
    // the one that stays keeps its place on the table
    onSet(picked[1] === first ? [second, first] : [first, second])
  }

  return (
    <Section title="Fancies">
      <span className="game-debug-fancies">
        {FANCIES.map((fancy) => (
          <button
            key={fancy}
            type="button"
            disabled={!canSet}
            aria-pressed={chosen.includes(fancy)}
            data-current={chosen.includes(fancy) || undefined}
            onClick={() => choose(fancy)}
          >
            {FANCY_TEXT[fancy].name}
          </button>
        ))}
      </span>
      <button type="button" disabled={!kept} onClick={onForget}>
        {kept ? 'New games use these: draft again' : 'New games are drafted'}
      </button>
    </Section>
  )
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="game-debug-section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}
