import type { Difficulty } from '@dcv/ai'
import type { GameMode } from '@dcv/engine'
import { useEffect, useRef, useState } from 'react'
import type { CSSProperties, FormEvent } from 'react'
import '@fontsource/cinzel/latin-900.css'
import { MODES } from '../game/modes.js'
import { loadTableOptions, saveTableOptions, tableOptionsOf } from '../game/settings.js'
import type { GameOptions, TableOptions } from '../game/settings.js'
import { COMETS_LEAVE_MS, CardSparks, FireRing } from './FireFx.js'
import { MenuScene } from './MenuScene.js'
import { BANNER, FLOOR, MenuLogo, MenuWindow, PlateButton } from './MenuWindow.js'
import { PIN_LENGTH } from './pin.js'
import { PinBoxes, Portal } from './Portal.js'
import { ANIMATIONS_OFF, useReducedMotion } from '../motion.js'
import { Picture, frontArt } from './Picture.js'
import type { Art } from './Picture.js'
import { SettingsDialog } from './SettingsDialog.js'
import { playSound } from '../sound/audio.js'
import { STEPS } from '../sound/samples.js'

/** The modes played against the machine, in the order their cards are dealt. */
export const COMPUTER_MODES = ['standard', 'fancy', 'fountain', 'fancy-fountain'] as const satisfies readonly GameMode[]
export type ComputerMode = (typeof COMPUTER_MODES)[number]

export type Start =
  /** `opponent`: who sits at the top, when it is someone — Professor Maple, for the warm-up after the tutorial. */
  | { kind: 'computer'; level: Difficulty; options: GameOptions; opponent?: string; mode?: ComputerMode }
  /** Alone at the table: no opponent, so no difficulty. */
  | { kind: 'solo'; options: GameOptions }
  | { kind: 'create'; options: TableOptions }
  | { kind: 'join'; pin: string }
  | { kind: 'tutorial' }

export const LEVELS: { value: Difficulty; label: string; blurb: string }[] = [
  { value: 'easy', label: 'Easy', blurb: 'Plays for the same things as Medium, then fumbles about half of them' },
  { value: 'medium', label: 'Medium', blurb: 'Looks a move ahead and plays to bank reputation' },
  { value: 'hard', label: 'Hard', blurb: 'Plans the whole turn, keeps its coins, and watches what the board gives you' },
]

export const LEVEL_LABEL: Record<Difficulty, string> = {
  easy: 'Easy',
  medium: 'Medium',
  hard: 'Hard',
}

export { PIN_LENGTH } from './pin.js'

type Step = 'front' | 'mode' | 'variant' | 'computer' | 'friend' | 'join'

/** A game given up before it began (Back out of its lobby): the menu opens on Vs. Player's window, on its card. */
export type Resume = 'create' | 'join'

const TUTORIAL = frontArt('menu-tutorial')
const SETTINGS = frontArt('menu-settings')

/** The longest the entrance waits for its pictures: on a slow line it then goes on without them. */
export const ENTRANCE_WAIT_MS = 2000

/**
 * Whether the front door's pictures and Cinzel are in, so its entrance (the
 * logo's drop, its dust, the claws) is not played over nothing on a slow line.
 * It waits on the images on screen, each in the format its browser took.
 * Gives up waiting after ENTRANCE_WAIT_MS. Under test there is nothing to wait for.
 */
function useLoaded(): boolean {
  const [loaded, setLoaded] = useState(ANIMATIONS_OFF)
  useEffect(() => {
    if (ANIMATIONS_OFF) return
    let done = false
    const finish = () => {
      if (done) return
      done = true
      setLoaded(true)
    }
    const timer = window.setTimeout(finish, ENTRANCE_WAIT_MS)
    // a picture that fails is not waited for either
    const decoded = [...document.querySelectorAll<HTMLImageElement>('.menu-scene img')].map((image) => image.decode().catch(() => {}))
    const font = document.fonts?.load("900 1em 'Cinzel'").catch(() => {})
    void Promise.all([...decoded, font]).then(finish)
    return () => {
      done = true
      window.clearTimeout(timer)
    }
  }, [])
  return loaded
}

/** Play: the plate, catching fire once pressed, before the painting darkens. */
function PlayButton({ lit, onClick }: { lit: boolean; onClick: () => void }) {
  return <PlateButton label="Play" lit={lit} over={lit ? <FireRing /> : null} onClick={onClick} />
}

/** How long Play's fire winds round it before the painting darkens (as the comets leave), and how long the cards take to leave before the next ones come. */
const IGNITE_MS = COMETS_LEAVE_MS
const CARDS_OUT_MS = 300
/** Back to the front door: the floor sinks away as it rose (its rise played backwards), so this takes longer. */
const CLOSE_MS = 450

/** The windows that are cards dealt over the darkened painting; the rest are forms in a window. */
type CardStep = 'mode' | 'variant' | 'computer' | 'friend'
const isCardStep = (step: Step): step is CardStep => step === 'mode' || step === 'variant' || step === 'computer' || step === 'friend'

/** How deep each window of cards is: the first is 0, each one opened from it one more. */
const DEPTH: Record<CardStep, number> = { mode: 0, variant: 1, computer: 2, friend: 1 }

/** The window whose card starts the game (a difficulty): picked, it is silent, the game taking over at once. */
const LAST: CardStep = 'computer'

// the menu's cards, a step higher for each window deeper: as chosen in the playground, else a semitone
const MENU_STEP = STEPS['menu-cards'] || 1

/** The cards' pictures (scripts/art.mjs, `choice`). */
const CARD = {
  frame: frontArt('choice-frame'),
  computer: { frame: frontArt('choice-frame-computer'), arena: frontArt('choice-arena-computer'), dragon: frontArt('choice-dragon-computer') },
}
/** The machine's dragons, one per difficulty, little to large: on the plain frame, in the machine's arena. */
const ROBOT: Record<Difficulty, { frame: Art; arena: Art; dragon: Art }> = Object.fromEntries(
  LEVELS.map((entry) => [entry.value, { frame: CARD.frame, arena: CARD.computer.arena, dragon: frontArt(`choice-robot-${entry.value}`) }]),
) as Record<Difficulty, { frame: Art; arena: Art; dragon: Art }>
/**
 * The modes' cards, until each has a painting of its own: the machine's
 * dragons again, with the mode's name on the plate. To give one its art, put
 * its picture here: `painted` as the others are, or `whole`, one picture for
 * the lot (see `Choice`).
 */
const MODE_ART: Record<GameMode, { painted?: { frame: Art; arena: Art; dragon: Art }; whole?: Art }> = {
  standard: { painted: CARD.computer },
  fancy: { painted: ROBOT.medium },
  fountain: { painted: ROBOT.easy },
  'fancy-fountain': { painted: ROBOT.hard },
  solo: { painted: ROBOT.hard },
}
/** Vs. Player (two dragons arm wrestling), Create and Join, painted whole. */
const WHOLE = { player: frontArt('choice-card-player'), create: frontArt('choice-card-create'), join: frontArt('choice-card-join') }

/**
 * One card. `art` names it (its placeholder colour, until it has a painting);
 * `painted`, when it has one, is its frame with its mark, the arena in its
 * window and the dragon standing in it.
 */
interface Choice {
  key: string
  name: string
  effect: string
  art: string
  painted?: { frame: Art; arena: Art; dragon: Art }
  /** A card painted whole: frame, scene and its mark in one picture. */
  whole?: Art
  disabled?: boolean
  pick: () => void
}

/**
 * A card: its arena in the window, its dragon in front of that (its horns may
 * rise past the frame's top), the frame over both, and its name and what it
 * does written on the frame's plate.
 */
function ChoiceCard({
  card,
  index,
  leaving,
  active,
  onClick,
  button,
}: {
  card: Choice
  index: number
  leaving: boolean
  active: boolean
  onClick: () => void
  button: (element: HTMLButtonElement | null) => void
}) {
  const painted = card.painted
  return (
    <button
      ref={button}
      type="button"
      className="choice-card"
      data-art={card.art}
      // a mark on the plate (the swords, the monitor) puts the name under it
      data-marked={card.whole || (painted && painted.frame !== CARD.frame) ? true : undefined}
      aria-current={active || undefined}
      // only the card in front is in the tab order: the arrows bring the others to it
      tabIndex={active ? 0 : -1}
      style={{ '--i': index } as CSSProperties}
      disabled={card.disabled || leaving}
      onClick={onClick}
    >
      {card.whole ? (
        <Picture art={card.whole} className="choice-layer" />
      ) : (
        <>
          {painted ? <Picture art={painted.arena} className="choice-layer" /> : <span className="choice-blank" aria-hidden="true" />}
          {painted ? (
            <span className="choice-window" aria-hidden="true">
              <Picture art={painted.dragon} className="choice-dragon" />
            </span>
          ) : null}
          <Picture art={painted?.frame ?? CARD.frame} className="choice-layer" />
        </>
      )}
      <span className="choice-text">
        <span className="choice-name">{card.name}</span>
        {card.effect ? <span className="choice-effect">{card.effect}</span> : null}
      </span>
    </button>
  )
}

const ARROW = { left: frontArt('choice-arrow-left'), right: frontArt('choice-arrow-right') }
/** How far a finger has to slide across the cards to turn them. */
const SWIPE_PX = 40

/**
 * The cards as a carousel: one in front, lit, and its neighbours behind it to
 * either side, smaller and in shadow. The arrows, a swipe
 * or the arrow keys bring another to the front (at either end, that arrow is out); a tap on one behind does too,
 * and a tap on the one in front picks it.
 */
function Carousel({ cards, start, leaving, depth }: { cards: Choice[]; start?: number; leaving: boolean; depth: number | null }) {
  const [at, setAt] = useState(() => start ?? Math.max(0, cards.findIndex((card) => !card.disabled)))
  const buttons = useRef<(HTMLButtonElement | null)[]>([])
  const swipe = useRef<{ x: number; turned: boolean } | null>(null)
  const turn = (to: number, focus = false) => {
    const next = Math.max(0, Math.min(cards.length - 1, to))
    setAt(next)
    // turned from the keyboard, the focus goes with the card to the front
    if (focus) requestAnimationFrame(() => buttons.current[next]?.focus())
  }
  return (
    <div
      className="choice-carousel"
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        turn(at + (event.key === 'ArrowLeft' ? -1 : 1), true)
      }}
    >
      <div
        className="choice-row"
        onPointerDown={(event) => {
          swipe.current = { x: event.clientX, turned: false }
        }}
        onPointerMove={(event) => {
          const slide = swipe.current
          if (!slide || slide.turned || Math.abs(event.clientX - slide.x) < SWIPE_PX) return
          slide.turned = true
          turn(at + (event.clientX < slide.x ? 1 : -1))
        }}
        // a swipe that ends on a card does not also tap it
        onClickCapture={(event) => {
          if (swipe.current?.turned) {
            event.stopPropagation()
            event.preventDefault()
          }
          swipe.current = null
        }}
      >
        <button type="button" className="choice-arrow" data-side="left" aria-label="Previous" disabled={at === 0 || leaving} onClick={() => {
            playSound('click')
            turn(at - 1)
          }}>
          <Picture art={ARROW.left} />
        </button>
        <div className="choice-track">
          {cards.map((card, index) => {
            const offset = index - at
            return (
              <span
                key={card.key}
                className="choice-slot"
                data-active={offset === 0 || undefined}
                data-far={Math.abs(offset) > 1 || undefined}
                style={{ '--o': offset, '--d': Math.abs(offset) } as CSSProperties}
              >
                <ChoiceCard
                  card={card}
                  index={index}
                  leaving={leaving}
                  active={offset === 0}
                  onClick={() => {
                    // the card picked: its hammer blows, higher the deeper its window; one beside it only turns to it
                    if (offset === 0) {
                      if (depth !== null) playSound('menu-cards', 0, depth * MENU_STEP)
                      card.pick()
                    } else {
                      playSound('click')
                      turn(index)
                    }
                  }}
                  button={(element) => {
                    buttons.current[index] = element
                  }}
                />
              </span>
            )
          })}
        </div>
        <button
          type="button"
          className="choice-arrow"
          data-side="right"
          aria-label="Next"
          disabled={at === cards.length - 1 || leaving}
          onClick={() => {
            playSound('click')
            turn(at + 1)
          }}
        >
          <Picture art={ARROW.right} />
        </button>
      </div>
    </div>
  )
}

/**
 * The front door, over the living painting: the logo, and under it the
 * tutorial, Play and the settings. Play asks the rest one question per window:
 * who you are playing, then the detail of that — which game and how hard the machine is, or
 * whether you are opening a game or joining one by PIN. Every window has a way
 * back.
 *
 * The opponent is fixed once chosen: changing it mid-game would let a losing
 * position be walked back by lowering the difficulty.
 */
export function ModeSetup({
  online,
  resume = null,
  onStart,
}: {
  online: boolean
  resume?: Resume | null
  onStart: (start: Start) => void
}) {
  const [step, setStep] = useState<Step>(resume ? 'friend' : 'front')
  // the card last picked in each window: Back comes into it with that card in front
  const [picked, setPicked] = useState<Partial<Record<CardStep, string>>>(() => (resume ? { mode: 'player', friend: resume } : {}))
  // the mode picked on the way to the difficulty, which is what starts the game
  const [variant, setVariant] = useState<ComputerMode>('standard')
  const [settingsOpen, setSettingsOpen] = useState(false)
  const loaded = useLoaded()
  const still = useReducedMotion()
  // Play burning, and the cards on their way out
  const [lit, setLit] = useState(false)
  const [leaving, setLeaving] = useState(false)
  // leaving for the front door: the whole window goes, not just its cards
  const [closing, setClosing] = useState(false)
  const timer = useRef(0)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const frontButtons = useRef<HTMLElement>(null)
  // React 18 does not know `inert`: set on the element, it keeps taps and focus out while a window is open
  useEffect(() => {
    if (frontButtons.current) frontButtons.current.inert = step !== 'front'
  }, [step])
  const [pin, setPin] = useState('')
  const [pinFocused, setPinFocused] = useState(false)
  // a window of cards dealt: the sound of a token set down
  useEffect(() => {
    if (isCardStep(step)) playSound('place')
  }, [step])
  // the table's options, as set under the cog: every game is played with them, none asked before it
  const [options, setOptions] = useState<GameOptions>(loadTableOptions)

  /** To another window: the cards leave first, then the next ones are dealt. */
  function go(to: Step): void {
    if (to === 'front') setLit(false)
    if (still) {
      setStep(to)
      return
    }
    window.clearTimeout(timer.current)
    setLeaving(true)
    setClosing(to === 'front')
    timer.current = window.setTimeout(
      () => {
        setLeaving(false)
        setClosing(false)
        setStep(to)
      },
      to === 'front' ? CLOSE_MS : CARDS_OUT_MS,
    )
  }

  /** Play catches fire, and only then does the painting darken for the cards. */
  function play(): void {
    if (lit) return
    playSound('play')
    if (still) {
      setStep('mode')
      return
    }
    setLit(true)
    timer.current = window.setTimeout(() => setStep('mode'), IGNITE_MS)
  }

  // `start`: the card in front when the window opens (else the first that can be chosen)
  const choices: Record<CardStep, { title: string; note?: string; back: Step; start?: number; cards: Choice[] }> = {
    mode: {
      title: 'Choose game mode',
      back: 'front',
      cards: [
        {
          key: 'computer',
          name: 'Vs. Computer',
          // its picture says it: only a card that cannot be chosen says why
          effect: '',
          art: 'computer',
          painted: CARD.computer,
          pick: () => go('variant'),
        },
        {
          key: 'player',
          name: 'Vs. Player',
          effect: online ? '' : 'Not available in this build',
          art: 'player',
          whole: WHOLE.player,
          disabled: !online,
          pick: () => go('friend'),
        },
        {
          key: 'solo',
          name: MODES.solo.name,
          effect: MODES.solo.effect,
          art: 'solo',
          ...MODE_ART.solo,
          // nobody to choose: the game is next
          pick: () => onStart({ kind: 'solo', options }),
        },
      ],
    },
    variant: {
      title: 'Vs. Computer',
      back: 'mode',
      cards: COMPUTER_MODES.map((mode) => ({
        key: mode,
        name: MODES[mode].name,
        effect: MODES[mode].effect,
        art: mode,
        ...MODE_ART[mode],
        pick: () => {
          setVariant(mode)
          go('computer')
        },
      })),
    },
    computer: {
      title: 'Choose a difficulty',
      note: 'Fixed for the whole game.',
      back: 'variant',
      cards: LEVELS.map((entry) => ({
        key: entry.value,
        name: entry.label,
        effect: entry.blurb,
        art: entry.value,
        painted: ROBOT[entry.value],
        pick: () => onStart({ kind: 'computer', level: entry.value, options, mode: variant }),
      })),
    },
    friend: {
      title: 'Vs. Player',
      back: 'mode',
      cards: [
        {
          key: 'create',
          name: 'Create',
          effect: 'Get a PIN to give your friend',
          art: 'create',
          whole: WHOLE.create,
          // the friend plays by the same options, the ones under the cog
          pick: () => onStart({ kind: 'create', options: tableOptionsOf(options) }),
        },
        { key: 'join', name: 'Join', effect: 'Enter the PIN your friend gave you', art: 'join', whole: WHOLE.join, pick: () => go('join') },
      ],
    },
  }

  // each window's cards, remembering which was picked, and opening on it
  const windows = (Object.keys(choices) as CardStep[]).reduce(
    (all, name) => {
      const entry = choices[name]
      const cards = entry.cards.map((card) => ({
        ...card,
        pick: () => {
          setPicked((current) => ({ ...current, [name]: card.key }))
          card.pick()
        },
      }))
      const last = cards.findIndex((card) => card.key === picked[name] && !card.disabled)
      all[name] = { ...entry, cards, start: last >= 0 ? last : entry.start }
      return all
    },
    {} as typeof choices,
  )

  function submitPin(event: FormEvent): void {
    event.preventDefault()
    if (pin.length !== PIN_LENGTH) return
    playSound('click')
    onStart({ kind: 'join', pin })
  }

  // closing, the painting brightens and the logo goes back down as the floor sinks
  return (
    <MenuScene waiting={!loaded} away={step !== 'front' && !closing}>
      <MenuLogo dropped />
      {/* always there: Play's windows draw them away, and Back brings them in again */}
      <nav ref={frontButtons} className="menu-actions" aria-label="Main menu">
        {/* first in line: someone opening the game for the first time should meet the lesson */}
        <button type="button" className="menu-round" aria-label="Tutorial" onClick={() => {
          playSound('click')
          onStart({ kind: 'tutorial' })
        }}>
          <Picture art={TUTORIAL} />
        </button>
        <PlayButton lit={lit} onClick={play} />
        <button type="button" className="menu-round" aria-label="Settings" onClick={() => {
          playSound('click')
          setSettingsOpen(true)
        }}>
          <Picture art={SETTINGS} />
        </button>
      </nav>
      {isCardStep(step) ? (
        <MenuWindow
          label="Choose your opponent"
          title={windows[step].title}
          note={windows[step].note}
          stage={step}
          onBack={() => {
            playSound('click')
            go(windows[step].back)
          }}
          leaving={leaving}
          closing={closing}
          // the sparks the cards throw as they are dealt: a fresh hand, fresh sparks
          after={still ? null : <CardSparks key={`sparks-${step}`} deal={step} />}
        >
          <Carousel key={step} cards={windows[step].cards} start={windows[step].start} leaving={leaving} depth={step === LAST ? null : DEPTH[step]} />
        </MenuWindow>
      ) : null}
      {step === 'join' ? (
        <MenuWindow label="Join a game" title="Join game" stage="join" onBack={() => {
          playSound('click')
          go('friend')
        }} leaving={leaving}>
          <Portal>
            <form className="portal-form" onSubmit={submitPin}>
              <p className="portal-title">Enter your friend’s game PIN</p>
              {/* one field under the six boxes: typing, pasting and the phone's number pad all just work */}
              <label className="pin-boxes" data-focused={pinFocused || undefined}>
                <PinBoxes pin={pin} next={pinFocused ? Math.min(pin.length, PIN_LENGTH - 1) : undefined} />
                <input
                  id="pin"
                  className="pin-boxes-input"
                  aria-label="Game PIN"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  autoFocus
                  maxLength={PIN_LENGTH}
                  value={pin}
                  onFocus={() => setPinFocused(true)}
                  onBlur={() => setPinFocused(false)}
                  // digits only, whatever the keyboard or a paste brings
                  onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, PIN_LENGTH))}
                />
              </label>
              <PlateButton type="submit" label="Join" className="portal-button" disabled={pin.length !== PIN_LENGTH} />
            </form>
          </Portal>
        </MenuWindow>
      ) : null}
      {/* the cards' pictures, fetched once the front door is in, to be there when Play is pressed */}
      {loaded && step === 'front' ? (
        <div hidden>
          {[BANNER, FLOOR, CARD.frame, ARROW.left, ARROW.right, ...Object.values(CARD.computer), ...Object.values(ROBOT).map((robot) => robot.dragon), WHOLE.player, WHOLE.create, WHOLE.join].map((art) => (
            <Picture key={art.webp} art={art} />
          ))}
        </div>
      ) : null}
      {settingsOpen ? (
        <SettingsDialog
          options={options}
          onChange={(next) => {
            setOptions(next)
            saveTableOptions(next)
          }}
          onClose={() => setSettingsOpen(false)}
        />
      ) : null}
    </MenuScene>
  )
}
