import { bankedReputation, blockedHex, hexEq, key, parseKey, tokenId, winnerOfView, wouldComplete } from '@dcv/engine'
import type { Action, DragonType, Fancy, Hex, PlayerView, ShopCard } from '@dcv/engine'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import { boardTargets, resolveTap } from '../game/selection.js'
import type { Table } from '../game/table.js'
import { ANIMATIONS_OFF, useReducedMotion } from '../motion.js'
import { DEFAULT_TABLE_OPTIONS } from '../game/settings.js'
import type { GameOptions, TableOptions } from '../game/settings.js'
import { usePresentation } from '../game/usePresentation.js'
import { FLIGHT, HOLD, asideFromView } from '../game/presentation.js'
import { Ambience } from './Ambience.js'
import { Bag, BagDialog, DeckCount } from './Bag.js'
import { Board } from './Board.js'
import { CoinPurse } from './CoinPurse.js'
import { CrystalArch } from './CrystalArch.js'
import { GameOver } from './GameOver.js'
import { Hand } from './Hand.js'
import { keepCount } from './CardView.js'
import type { Highlight } from './HexCell.js'
import { LogDialog } from './LogDialog.js'
import {
  CoinMoment,
  CrystalKeepMoment,
  DrawFlight,
  FlipMoment,
  FountainFlight,
  DeckFlight,
  PlaceFlight,
  ScoreMoment,
  UndoMoment,
  UnplaceFlight,
  landingDelay,
} from './Moments.js'
import { FireChoice } from './FireChoice.js'
import { TokenBlaze, useBlaze, useLastFire, useSmoulder } from './TokenBlaze.js'
import { TurnFuse } from './TurnFuse.js'
import { HeldSlot } from './HeldToken.js'
import { PlayerBar } from './PlayerBar.js'
import { FancyZoom } from './FancyCard.js'
import type { Portrayed } from './FancyCard.js'
import { FancyDraft } from './FancyDraft.js'
import { FancyDialog, FountainDialog } from './ModeDialogs.js'
import { FancyMedals, FountainDrawer, FountainMedal, OracleCards, SoloPlate } from './TableCards.js'
import { CardPicker, TokenPicker } from './Pickers.js'
import { OpponentThinking, Prompt, SpendPrompt, StarburstPrompt } from './Prompt.js'
import { HelpDialog } from './HelpDialog.js'
import { SettingsDialog } from './SettingsDialog.js'
import { StackPeek } from './StackPeek.js'
import { TurnBanner, useTurnBanner } from './TurnBanner.js'
import { EndBanner, useEndBanner } from './EndBanner.js'
import type { Coaching } from '../game/tutorial/script.js'
import { endCause, endMarks } from '../game/endSignal.js'
import { TopBar } from './TopBar.js'
import { playSound, useLoopSound } from '../sound/audio.js'
import { useTableSounds } from '../sound/cues.js'
import { useMusic } from '../sound/music.js'

/** What a tap can land on and mean something: the rest of the screen is "beside the board". */
const ANSWERS_A_TAP = '.hex-cell, button, [role="button"], .fire-choice, .stack-peek, .modal'

/**
 * A game in progress, drawn from a `Table` and nothing else. Whether the
 * other seat is the machine in this browser or a person on another phone
 * is decided above here; this screen only sees a view and the moves it may
 * make.
 */
export function GameScreen({
  table,
  view,
  label,
  detail,
  restartLabel,
  onRestart,
  playAgain,
  extras,
  paused = false,
  options = DEFAULT_TABLE_OPTIONS,
  onOptionsChange,
  opponentName,
  opponentAvatar,
  coaching,
}: {
  /** Their portrait on the plate, when someone in particular sits there. */
  opponentAvatar?: string
  /** Who sits at the top, on the plate and in their turn banner: "Professor Maple" in the tutorial. */
  opponentName?: string
  /** Present in the tutorial only: all the screen does for it — what it reports, what it opens with. */
  coaching?: Coaching
  table: Table
  /** The table's view, already known not to be null. */
  view: PlayerView
  /** Under "Opponent" on its plate: the level against the machine, "Friend" online. */
  label: string
  detail: string
  restartLabel: string
  onRestart: () => void
  /**
   * Another game at the same table. Against the machine `act` starts it;
   * online it asks the opponent, and `waiting`/`opponentWants` say where
   * that asking stands.
   */
  playAgain?: { act: () => void; waiting?: boolean; opponentWants?: boolean; opponentLeft?: boolean }
  /** Anything the host wants under the board: the debug hatch, a connection notice. */
  extras?: ReactNode
  /**
   * True while something covers the game before it starts (choosing the
   * opponent). The opening turn banner waits for it, or it plays unseen.
   */
  paused?: boolean
  /** How the table is shown: bag composition, card glow, reputation. */
  options?: TableOptions | GameOptions
  /** Present against the machine; absent online, where the host's choice holds for both. */
  onOptionsChange?: (next: GameOptions) => void
}) {
  // the tutorial's Back rebuilds the screen: it opens with what that page had open
  const reopen = coaching?.reopen
  const onUi = coaching?.onUi
  const [selected, setSelected] = useState<Hex | null>(() => (reopen?.select ? parseKey(reopen.select) : null))
  const [inspecting, setInspecting] = useState<Hex | null>(() => (reopen?.inspect ? parseKey(reopen.inspect) : null))
  const [logOpen, setLogOpen] = useState(false)
  const [bagOpen, setBagOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(reopen?.settings ?? false)
  const [helpOpen, setHelpOpen] = useState(false)
  // the end screen opens over the board; this puts it away to look at the board
  const [viewingBoard, setViewingBoard] = useState(false)
  // the cards marked to stay in hand after a coin: the rest, always two, go back under the deck
  const [keeping, setKeeping] = useState<string[]>(() => reopen?.keep ?? [])

  // the modes': the fancy or the fountain card being read, and the coin being spent on one thing or another
  const [reading, setReading] = useState<Fancy | ShopCard | null>(null)
  const [spending, setSpending] = useState(false)
  // the fountain cards, slid in over your side of the table
  const [drawerOpen, setDrawerOpen] = useState(false)
  /*
   * The fancies are picked before anything else: over the whole screen, which
   * waits behind it — except for the machine, whose pick may be the one waited
   * for. Then the two stay up until the player has read them.
   */
  const drafting = view.pending[view.pending.length - 1]?.kind === 'pickFancy'
  const [draftRead, setDraftRead] = useState(!drafting)
  useEffect(() => {
    if (drafting) setDraftRead(false)
  }, [drafting])
  // started, the two go from the cards they were read on to their place over the coins, and the game waits for them
  const [zooming, setZooming] = useState<readonly Portrayed[] | null>(null)
  const introducing = drafting || !draftRead
  const draftOpen = introducing || zooming !== null

  const ended = view.phase === 'ended'
  // a new turn starts with every stack shut: what was looked at belonged to the last one —
  // but not as the screen opens, where a stack may be opened on purpose (`reopen`)
  const turnSeen = useRef(view.current)
  useEffect(() => {
    if (view.current === turnSeen.current) return
    turnSeen.current = view.current
    setInspecting(null)
    setSpending(false)
  }, [view.current])

  /*
   * The board as it is being shown: the real one, or a step behind it while
   * moves play. The turn banner and the queue take turns: the banner waits for
   * the previous turn's moves to land, and the new turn's moves wait behind the
   * banner. `gate` reads the banner through a ref, since each hook needs the
   * other's result.
   */
  const bannerPending = useRef(false)
  // the final-turn banner: the plays from its trigger on wait behind it, and so does the next turn's banner after a deck ran out
  const endHolds = useRef<(seq: number) => boolean>(() => false)
  const endBeforeTurn = useRef(false)
  const [wake, setWake] = useState(0)
  /*
   * A menu (settings, help, log, bag) covers the whole game. Against the
   * machine the game freezes under it: the machine stops, and what was still
   * playing waits, all of it resuming when the menu closes. Online nobody can
   * stop the other player, so the game goes on under the cover.
   */
  const menuOpen = settingsOpen || helpOpen || logOpen || bagOpen || reading !== null
  const canFreeze = table.setScreenBusy !== undefined
  const menuOver = paused || draftOpen || (menuOpen && canFreeze)
  const presentation = usePresentation(view, {
    gate: (event) => menuOver || (event.seat === view.current && bannerPending.current) || endHolds.current(event.seq),
    wake: wake,
  })
  const turnBanner = useTurnBanner({
    current: view.current,
    seat: view.seat,
    ended: view.phase === 'ended',
    blocked: menuOver || presentation.remaining.some((event) => event.seat !== view.current) || endBeforeTurn.current,
    opening: coaching?.opening ?? true,
  })
  bannerPending.current = turnBanner.pending
  const endBanner = useEndBanner({
    view,
    remaining: presentation.remaining,
    menuOver,
    turn: { pending: turnBanner.pending, up: turnBanner.banner !== null },
  })
  endHolds.current = endBanner.holds
  endBeforeTurn.current = endBanner.pending && endBanner.cause === 'deck'
  const ranOut = endMarks(view, endBanner.revealed)
  useEffect(() => setWake((n) => n + 1), [turnBanner.pending, endBanner.pending, menuOver])
  /*
   * The screen catches up before it offers anything. While the opponent's
   * moves are still landing, while a turn banner is up, and while your own
   * token is still coming out of the bag, the real view may already be your
   * turn — but the panel says what the screen shows, and offers nothing yet.
   * Under test nothing is ever staged, so nothing is ever held.
   */
  const theirsLanding = presentation.remaining.some((queued) => queued.seat !== view.seat)
  // your own draw, including each of a crystal's three on their way to its arch — and the pick resolving
  const yourDrawLanding = presentation.remaining.some(
    (queued) => queued.seat === view.seat && (queued.kind === 'draw' || queued.kind === 'crystalKeep'),
  )
  /*
   * A takeback plays as moves do (`takeBack`): the arrow turns, then the play
   * runs backwards. Until the last of it has played, the board shows the
   * position being left, so nothing is offered on it — whoever asked.
   */
  const undoer = presentation.remaining.find((queued) => queued.undo)?.seat ?? null
  // a Starburst is being told: what it drew is not in your hand yet, nor its score on your plate
  const revealing = presentation.remaining.some((queued) => queued.kind === 'reveal')
  const catchingUp =
    !ANIMATIONS_OFF && (theirsLanding || yourDrawLanding || revealing || turnBanner.pending || endBanner.pending || undoer !== null)
  const actions = catchingUp ? [] : table.actions
  const myTurn = actions.length > 0

  // the machine waits for the screen: it never moves under a banner, a landing move, a takeback or a menu
  const busy = drafting ? settingsOpen : draftOpen || menuOpen || (!ANIMATIONS_OFF && (presentation.playing || turnBanner.pending || endBanner.pending))
  useEffect(() => table.setScreenBusy?.(busy), [busy, table.setScreenBusy])

  const targets = boardTargets(actions, selected)
  const pending = view.pending[view.pending.length - 1]

  /*
   * A coin discard is answered on the cards in your hand: you mark the ones
   * you keep, and the two left unmarked go back under the deck. The bar
   * carries only the confirmation, once exactly that many are marked. M11: the
   * cards are picked only after the coin has landed and the two new ones have
   * arrived.
   */
  const discarding = myTurn && pending?.kind === 'coinDiscard'
  const coinLanding = presentation.remaining.some((queued) => queued.kind === 'coin')
  const keepWanted = keepCount(view.you.hand)
  const returned = view.you.hand.filter((card) => !keeping.includes(card.id)).map((card) => card.id)
  const returnAction = actions.find(
    (candidate) =>
      candidate.type === 'coinDiscard' &&
      keeping.length === keepWanted &&
      candidate.cardIds.every((id) => returned.includes(id)),
  )
  const barActions = discarding ? (returnAction ? [returnAction] : []) : actions

  /*
   * The crystal's choice: the tokens it drew, in an arch over the tray, where
   * the drawn token's cushion lives. Drawn as soon as the pick is open — the
   * flights out of the bag aim at its slots — with each token hidden until its
   * own flight lands. While the pick resolves (`crystalKeep`), the arch stays
   * mounted with every slot hidden, so the resolving flights can start exactly
   * where the tokens stood.
   */
  const keepEvent = presentation.event?.kind === 'crystalKeep' && presentation.event.seat === view.seat ? presentation.event : null
  /*
   * Your pick taken back: the view has the pick open again at once, but the
   * arch shows nothing until the Undo arrow is done, and then each token as
   * its flight back lands in its slot.
   */
  const unkeep = presentation.remaining.find(
    (queued): queued is Extract<typeof queued, { kind: 'crystalUnkeep' }> => queued.kind === 'crystalUnkeep' && queued.seat === view.seat,
  )
  const unkeepEvent = unkeep && unkeep === presentation.event ? unkeep : null
  const choice =
    pending?.kind === 'crystalPick' || pending?.kind === 'taylorPick' || pending?.kind === 'fountainKeep' ? pending : null
  const crystalTokens = choice && view.current === view.seat ? choice.tokens : (keepEvent?.tokens ?? null)
  // in the fountain's stack, two tokens alike are one choice: either slot makes it
  const twins =
    choice?.kind === 'fountainKeep' ? choice.tokens.map((token) => choice.tokens.findIndex((other) => tokenId(other) === tokenId(token))) : undefined
  const crystalArrival = (index: number): number => {
    if (keepEvent) return -1
    if (unkeep) return unkeepEvent ? HOLD.crystalKeep : -1
    const queued = presentation.remaining.find(
      (candidate) => candidate.kind === 'draw' && candidate.crystal && candidate.drawIndex === index,
    )
    if (!queued) return 0
    return queued === presentation.event ? HOLD.crystalDraw : -1
  }

  // the board marks what is legal, and nothing else: the printed game does not
  // point out where a card would complete, so neither does this one
  const highlights: Record<string, Highlight> = {}
  for (const hex of targets) highlights[key(hex)] = 'legal'
  if (selected) highlights[key(selected)] = 'selected'
  // the stack being peeked at keeps a quiet ring, so the corner points somewhere
  if (inspecting && !highlights[key(inspecting)]) highlights[key(inspecting)] = 'inspected'

  /*
   * The token the open decision is about glows (M4, M5): gold with sparks while
   * "Fire up this token?" is open; while its ability is resolving it keeps
   * burning, low, in its colour, until its target is chosen (or, the crystal's,
   * its token picked). The crystal's and the potion's pendings name no space:
   * theirs is the token that fired last.
   */
  const lastFire = useLastFire(presentation.event)
  const glows: Record<string, 'gold'> = {}
  let smoulder: { at: Hex; ability: DragonType } | null = null
  // the other side's burns too, once its fire-up has been shown (their pending comes in before the moment that shows it)
  const fireShown = myTurn || !presentation.remaining.some((queued) => queued.kind === 'fireUp')
  if (pending && 'at' in pending) {
    if (myTurn && pending.kind === 'mayFireUp') glows[key(pending.at)] = 'gold'
    if (fireShown && (pending.kind === 'meat' || pending.kind === 'iron' || pending.kind === 'plant')) smoulder = { at: pending.at, ability: pending.kind }
  }
  // the crystal's from its first draw: the three are still flying in, and nothing offered yet, while it burns
  if (fireShown && lastFire && pending && (pending.kind === 'crystalPick' || pending.kind === 'potion')) {
    if (lastFire.ability === (pending.kind === 'crystalPick' ? 'crystal' : 'potion')) smoulder = lastFire
  }
  // and once it is no longer wanted it dies down rather than vanishing
  const smouldering = useSmoulder(smoulder)
  // and the fire is heard burning as long as its ability waits, on either side
  useLoopSound('fire-burn', smoulder !== null)

  // the board trembles when a token lands (M4): a one-off, driven from the event
  const boardArea = useRef<HTMLDivElement>(null)
  const screenRef = useRef<HTMLElement>(null)
  const reduced = useReducedMotion()
  const event = presentation.event
  // what the table plays, heard as it plays
  useTableSounds(event, view.seat)
  useMusic('game')
  // the result, once a game, as it comes up; a lesson has none
  const resultHeard = useRef(false)
  useEffect(() => {
    if (!ended) {
      resultHeard.current = false
      return
    }
    if (coaching || resultHeard.current) return
    resultHeard.current = true
    const winner = winnerOfView(view)
    playSound(winner === 'draw' || winner === view.seat ? 'win' : 'lose')
  }, [ended])
  // a fire-up's flames, kept until they have burnt out
  const blaze = useBlaze(event)
  useEffect(() => {
    if (reduced || event?.kind !== 'place') return
    // as the token hits: after its flight from the slot, when it is the opponent's
    boardArea.current?.animate(
      [{ transform: 'translateY(0)' }, { transform: 'translateY(2px)' }, { transform: 'translateY(-1px)' }, { transform: 'translateY(0)' }],
      { duration: 220, delay: landingDelay(event.seat === view.seat) - 60, easing: 'ease-out' },
    )
  }, [event, reduced, view.seat])

  /*
   * M10: a plate's reputation stays behind the real figure while a scored card
   * is still to land on it — queued or flying — and counts up when it does.
   */
  const unlanded = (seat: number) =>
    presentation.remaining.reduce(
      (sum, queued) => (queued.kind === 'score' && queued.seat === seat ? sum + (queued.card?.reputation ?? 0) : sum),
      0,
    )
  const opponentSeat = (1 - view.seat) as 0 | 1

  // the spec's preview: the held token, hovering over the space it would land on
  const preview =
    selected && pending?.kind === 'place' ? { hex: selected, token: pending.token } : undefined

  /*
   * The token each side holds, as the screen shows it: yours in the tray under
   * the board, the opponent's in the slot under their portrait. It reaches its
   * home at the end of the draw's flight, so while that flight is on it waits.
   */
  const held = presentation.held
  // a token kept from under the fountain waits on its owner's cushion for their next turn
  // — and stays there while the turns before it are still playing, though the view has it in hand already
  const keptBy = (seat: 0 | 1) => {
    if (!view.fountain) return null
    const opening = presentation.remaining.find((queued) => queued.seat === seat && queued.entry.action.type === 'playKept')
    return opening?.entry.action.type === 'playKept' ? opening.entry.action.token : view.fountain.kept[seat]
  }
  const yourHeld = held?.seat === view.seat ? held.token : keptBy(view.seat)
  const theirHeld = held?.seat === opponentSeat ? held.token : keptBy(opponentSeat)
  /*
   * Where the fountain is, on screen. Like a token it is picked up before it is
   * put down: a card claimed, it leaves its space for the cushion of whoever
   * claimed it, hovers over the space they choose, and lands there. The view
   * has it on its old space until then, so which it is comes from what is open
   * and what is still to play.
   */
  const claimShowing = presentation.remaining.some((queued) => queued.entry.action.type === 'claimFountain')
  const fountainQueued = presentation.remaining.find((queued) => queued.kind === 'fountain')
  const fountainShown = useRef<{ at: Hex | null } | null>(null)
  const fountainAt = ((): { at: Hex | null; landing?: boolean } | { inHand: 0 | 1 } | null => {
    if (!view.fountain) return null
    const stands = fountainShown.current ? fountainShown.current.at : view.fountain.at
    if (fountainQueued?.kind === 'fountain') {
      if (fountainQueued !== event) return claimShowing ? { at: stands } : { inHand: fountainQueued.seat }
      // yours drops from the hover; theirs is on its way from their cushion
      return fountainQueued.seat === view.seat || reduced ? { at: fountainQueued.to, landing: true } : null
    }
    // a card's own moment first, and a move being taken back stays until its arrow has turned
    if (pending?.kind === 'moveFountain') return claimShowing || undoer !== null ? { at: stands } : { inHand: view.current }
    return { at: view.fountain.at }
  })()
  const fountainHolder = fountainAt && 'inHand' in fountainAt ? fountainAt.inHand : null
  const fountainSpace = fountainAt && 'at' in fountainAt && fountainAt.at ? { at: fountainAt.at, landing: fountainAt.landing } : null
  // with two players it waits beside the board, on the bar of its cards, for the first of them to be claimed
  const fountainBeside = fountainAt !== null && 'at' in fountainAt && fountainAt.at === null
  // picked up: where from, for its flight to the cushion, and only for as long as that takes
  const [lifting, setLifting] = useState<{ at: Hex | null; seat: 0 | 1 } | null>(null)
  useLayoutEffect(() => {
    const from = fountainShown.current
    if (fountainHolder === null || !from || reduced) {
      setLifting(null)
      return
    }
    setLifting({ at: from.at, seat: fountainHolder })
    const timer = setTimeout(() => setLifting(null), FLIGHT)
    return () => clearTimeout(timer)
  }, [fountainHolder, reduced])
  // after the one above, which wants the space it was on before this
  const shownSpace = fountainSpace ? key(fountainSpace.at) : fountainBeside ? 'beside' : null
  useLayoutEffect(() => {
    if (shownSpace) fountainShown.current = { at: shownSpace === 'beside' ? null : parseKey(shownSpace) }
  }, [shownSpace])

  const drawingFor = event?.kind === 'draw' && !event.crystal ? event.seat : null
  // the bag also shakes while your crystal pulls its three out of it, and while a pick taken back gives two back
  const bagDrawing = (event?.kind === 'draw' && (!event.crystal || event.seat === view.seat)) || unkeepEvent !== null
  const arrivingIn = (seat: number) => {
    if (reduced) return 0
    // the fountain, on its way up from the board
    if (lifting?.seat === seat) return FLIGHT
    if (drawingFor === seat) return seat === view.seat ? HOLD.draw : HOLD.drawTheirs
    // the kept token is still sliding from the arch: the cushion waits for it
    if (keepEvent && seat === view.seat) return HOLD.crystalKeep
    // a placement taken back is flying home: the pillow waits for it
    if (event?.kind === 'unplace' && event.seat === seat) return FLIGHT
    return 0
  }

  // "Fire up this token?" is asked on the board, around the token that just landed
  const firing = myTurn && pending?.kind === 'mayFireUp' ? pending : null
  /*
   * A plant's chosen neighbour gets the fire-up treatment over it: a fire per
   * ability it could lend, the same I or Y as "Fire up this token?".
   */
  const borrowing =
    myTurn && pending?.kind === 'plant' && selected
      ? { at: selected, token: view.board[key(selected)]?.at(-1) }
      : null
  const firedToken = firing ? view.board[key(firing.at)]?.at(-1) : undefined

  /*
   * The card-glow option (plan 1.1, Konzepttafel): with a token hovering over
   * a space, the cards in hand it would complete there light up. The engine
   * decides, so the glow never disagrees with what Score will accept.
   */
  const completing =
    options.cardGlow && preview
      ? new Set(
          view.you.hand.filter((card) => wouldComplete(view.board, card, preview.hex, preview.token, blockedHex(view))).map((card) => card.id),
        )
      : new Set<string>()

  // every commit, wherever it comes from, closes the preview and the stack inspector
  function handleAct(action: Action): void {
    setSelected(null)
    setInspecting(null)
    setKeeping([])
    setSpending(false)
    setReading(null)
    setDrawerOpen(false)
    table.perform(action)
  }

  function toggleKeep(cardId: string): void {
    setKeeping((current) => {
      if (current.includes(cardId)) return current.filter((id) => id !== cardId)
      // one too many does nothing: exactly two go back, so unmark one first
      return current.length < keepWanted ? [...current, cardId] : current
    })
  }

  // the hand chosen, before it is confirmed: the tutorial lights the confirmation only then
  useEffect(() => {
    if (keepWanted > 0 && keeping.length === keepWanted) onUi?.({ kind: 'keep', cards: keeping })
    // eslint-disable-next-line react-hooks/exhaustive-deps -- said once per change of the marked cards
  }, [keeping])

  /**
   * A stack, opened or shut by a tap. Only a space with something buried has
   * anything to show — unless your token is about to land there, when a single
   * token is already a stack of two in the making and the corner shows both.
   */
  function lookAt(hex: Hex, landing = false): void {
    const open = inspecting !== null && hexEq(inspecting, hex)
    const height = (view.board[key(hex)] ?? []).length
    const opens = !open && height >= (landing ? 1 : 2)
    setInspecting(opens ? hex : null)
    if (opens) onUi?.({ kind: 'inspect', hex: key(hex) })
  }

  function selectHex(hex: Hex): void {
    const outcome = resolveTap(actions, selected, hex)

    if (outcome.action) {
      handleAct(outcome.action)
      return
    }

    setSpending(false)
    setSelected(outcome.select)
    if (outcome.select) onUi?.({ kind: 'select', hex: key(outcome.select) })
    // a space chosen (or a token picked up), not yet played: the play itself is heard as it lands
    if (outcome.select && !(selected && hexEq(selected, outcome.select))) playSound('select')
    /*
     * Whatever the board is being used for, a tap on a stack also shows what
     * is buried in it: choosing a space to place on, picking a token up to
     * move, or only looking. Knowing what lies underneath is never wrong,
     * and hiding it cost more games than it saved taps.
     */
    const landing = pending?.kind === 'place' && outcome.select !== null && hexEq(outcome.select, hex)
    lookAt(hex, landing)
  }

  function undo(): void {
    setSpending(false)
    setSelected(null)
    setInspecting(null)
    // one play at a time, and never across a draw or into the other turn
    table.undo()
  }

  /** Clears everything this screen was holding, for whatever comes next. */
  function freshStart(next: () => void): void {
    setSelected(null)
    setInspecting(null)
    setKeeping([])
    setLogOpen(false)
    setBagOpen(false)
    setSettingsOpen(false)
    setViewingBoard(false)
    setReading(null)
    setSpending(false)
    setDrawerOpen(false)
    next()
  }

  function decision() {
    if (ended) {
      // the result itself is a dialog over the board; this is what is left under it
      return (
        <section className="prompt" aria-label="Current decision">
          <div className="prompt-head">
            <p className="prompt-text">Game over</p>
            {viewingBoard ? (
              <button type="button" className="btn-secondary" onClick={() => setViewingBoard(false)}>
                Show result
              </button>
            ) : null}
          </div>
        </section>
      )
    }
    if (!myTurn) {
      // the real turn may be yours already; this says what the screen is showing
      const theirCoin = view.current !== view.seat && (pending?.kind === 'coinDiscard' || pending?.kind === 'drawCard')
      // their crystal: the pick is theirs, and the panel says a token is being chosen
      const theirCrystal = view.current !== view.seat && (choice !== null || pending?.kind === 'preciousPick')
      // a takeback says so until it has played; then the panel is the play before it
      if (undoer !== null) return <OpponentThinking mode="undoing" side={undoer === view.seat ? 'you' : 'opponent'} />
      if (revealing) return <StarburstPrompt event={event ?? presentation.remaining[0] ?? null} mine={presentation.remaining.some((queued) => queued.kind === 'reveal' && queued.seat === view.seat)} />
      const mode = theirsLanding
        ? 'playing'
        : catchingUp && view.current === view.seat
          ? 'drawing'
          : theirCrystal
            ? 'choosingToken'
            : theirCoin
              ? 'choosingCards'
              : 'thinking'
      return <OpponentThinking mode={mode} name={opponentName} />
    }
    if (spending && purchases.length > 0) return <SpendPrompt actions={purchases} onAct={handleAct} onCancel={() => setSpending(false)} />
    return <Prompt view={view} actions={barActions} onAct={handleAct} />
  }

  // drawn, and put aside for a Taylor: it comes back to the cushion once that is done with
  const aside = asideFromView(view)
  // a Starburst's cards, in hand by the rules and still on their way to it
  const onTheWay = new Set(
    presentation.remaining.flatMap((queued) => (queued.kind === 'reveal' && queued.outcome !== 'scores' && queued.card ? [queued.card.id] : [])),
  )

  // and the one it shows now, in the fan while it does; scored, it keeps its place until its flight has left from it
  const told = presentation.remaining[0]
  let guest: { card: ShopCard; scores: boolean; leaving: boolean } | null = null
  if (told?.seat === view.seat) {
    if (told.kind === 'reveal' && told === event && told.card) guest = { card: told.card, scores: told.outcome === 'scores', leaving: false }
    if (told.kind === 'score' && told.revealed && told.card) guest = { card: told.card, scores: true, leaving: true }
  }
  // the fancy being used: its coin is on the way, or its cards are
  const used = event?.entry.action.type === 'useFancy' ? event.entry.action.fancy : revealing ? 'starburst' : null

  // what the turn's coin can buy: two cards, and in a game with active fancies one of those
  const purchases = actions.filter((action) => action.type === 'spendCoin' || action.type === 'useFancy')
  const choosesPurchase = purchases.some((action) => action.type === 'useFancy')

  const fountainCards = {
    actions,
    onAct: handleAct,
    onOpen: (card: ShopCard) => setReading(card),
    glow: options.cardGlow,
    preview,
  }

  return (
    // a tap anywhere plays whatever is left of the queue at once: nothing waits on an animation
    <main
      ref={screenRef}
      className="app"
      data-playing={presentation.playing || undefined}
      data-event={event?.kind}
      onPointerDownCapture={() => {
        if (presentation.playing) presentation.skip()
        if (turnBanner.banner) turnBanner.dismiss()
        if (endBanner.banner) endBanner.dismiss()
      }}
      // the drawer is put away by a tap anywhere else, which does what it would have done
      onPointerUpCapture={(event) => {
        if (drawerOpen && !(event.target as Element).closest('.fountain-drawer, .fountain-medal')) setDrawerOpen(false)
      }}
      // a tap beside the board, where nothing answers it, lets go of a picked-up token or a chosen space
      onClick={(event) => {
        if (selected && !(event.target as Element).closest(ANSWERS_A_TAP)) setSelected(null)
      }}
    >
      <p className="sr-only" aria-live="polite">
        {presentation.announcement}
      </p>
      {/* the final turn, said once it is on screen: the banner itself is decorative */}
      <p className="sr-only" aria-live="polite">
        {endBanner.revealed && view.endTriggered && view.phase !== 'ended'
          ? `${view.solo ? 'Last turn' : 'Final round'}: the ${endCause(view)} is empty`
          : ''}
      </p>
      <Ambience />
      <TopBar
        view={view}
        label={label}
        detail={detail}
        opponentName={opponentName}
        opponentAvatar={opponentAvatar}
        onOpenLog={() => setLogOpen(true)}
        onOpenSettings={() => {
          setSettingsOpen(true)
          onUi?.({ kind: 'openSettings' })
        }}
        onOpenHelp={() => setHelpOpen(true)}
        showReputation={options.showReputation}
        reputation={bankedReputation(view.opponent) - unlanded(opponentSeat)}
        plate={view.solo ? <SoloPlate view={view} detail={detail} {...fountainCards} /> : undefined}
      />
      {/*
        The coins and the bag sit in the board's lower corners, which the
        hexagon leaves empty. They are absolutely placed inside this row, so
        they never take height from the board.
      */}
      <div className="board-area" ref={boardArea}>
        <Board
          board={presentation.board}
          ids={presentation.ids}
          event={presentation.event}
          glows={glows}
          highlights={highlights}
          preview={preview}
          viewer={view.seat}
          fountain={fountainSpace}
          fountainPreview={pending?.kind === 'moveFountain' ? selected : null}
          onSelectHex={myTurn ? selectHex : lookAt}
        />
        {/* what the tapped stack holds, in the corner the hexagon leaves empty; keyed so a new stack deals in afresh */}
        {inspecting ? (
          <StackPeek
            key={key(inspecting)}
            hex={inspecting}
            stack={view.board[key(inspecting)] ?? []}
            // the held token, while this is the space it would land on: the corner agrees with the hover
            ghost={preview && hexEq(preview.hex, inspecting) ? preview.token : undefined}
          />
        ) : null}
        {/* over the coins: the fancies they buy, and over them the fountain and its cards */}
        <div className="table-medals">
          {view.solo ? null : (
            <FountainMedal
              view={view}
              actions={actions}
              glow={options.cardGlow}
              preview={preview}
              standing={fountainBeside}
              open={drawerOpen}
              onToggle={() => {
                playSound('card')
                setDrawerOpen((open) => !open)
              }}
            />
          )}
          <FancyMedals view={view} actions={actions} onOpen={setReading} firing={used} away={zooming !== null} />
        </div>
        {/* under their portrait, in the corner the hexagon leaves empty */}
        {view.solo ? null : <HeldSlot side="opponent" token={theirHeld} fountain={fountainHolder === opponentSeat} aside={view.current === view.seat ? undefined : aside} arriving={arrivingIn(opponentSeat)} />}
        {/* online, the turn's clock: its fuse, lit for the last stretch, round the board */}
        {table.clock ? <TurnFuse clock={table.clock} area={boardArea} /> : null}
        {/* a token firing up, set alight */}
        {blaze ? <TokenBlaze key={blaze.seq} at={blaze.at} ability={blaze.ability} delay={blaze.delay} area={boardArea} /> : null}
        {/* and it keeps burning, low, while its ability waits on a target */}
        {smouldering ? (
          <TokenBlaze
            key={`smoulder-${key(smouldering.at)}`}
            at={smouldering.at}
            ability={smouldering.ability}
            delay={0}
            area={boardArea}
            smoulder
            out={smouldering.out}
          />
        ) : null}
        {firing && firedToken ? (
          <FireChoice key={key(firing.at)} at={firing.at} token={firedToken} actions={actions} onAct={handleAct} area={boardArea} />
        ) : null}
        {borrowing?.token ? (
          <FireChoice
            key={`plant-${key(borrowing.at)}`}
            at={borrowing.at}
            token={borrowing.token}
            actions={actions}
            onAct={handleAct}
            area={boardArea}
          />
        ) : null}
      </div>
      <footer className="bottom">
        {extras}
        {/* one line under the board: the coin, your token's home, the bag */}
        <div className="tray-row">
          <CoinPurse
            coins={view.you.coins}
            canSpend={purchases.length > 0 && !discarding}
            open={choosesPurchase ? spending : undefined}
            onSpend={() => {
              if (choosesPurchase) setSpending((open) => !open)
              else if (purchases[0]) handleAct(purchases[0])
            }}
          />
          <HeldSlot
            side="you"
            token={yourHeld}
            aside={view.current === view.seat ? aside : undefined}
            fountain={fountainHolder === view.seat}
            arriving={arrivingIn(view.seat)}
            away={preview !== undefined || (pending?.kind === 'moveFountain' && selected !== null)}
            onInfo={() => onUi?.({ kind: 'tokenInfo' })}
          />
          {/* the crystal's choice, over the cushion the kept token will land on */}
          {crystalTokens ? (
            <CrystalArch tokens={crystalTokens} actions={actions} onAct={handleAct} arrival={crystalArrival} twins={twins} />
          ) : null}
          {myTurn && pending?.kind === 'preciousPick' ? <TokenPicker view={view} actions={actions} onAct={handleAct} /> : null}
          {myTurn && pending?.kind === 'drawCard' ? <CardPicker view={view} actions={actions} onAct={handleAct} /> : null}
          {/* the two things that run out and end the game: the bag, the deck under it */}
          <div className="bag-corner">
            <Bag
              bag={view.bag}
              onOpen={options.bagComposition ? () => setBagOpen(true) : undefined}
              drawing={bagDrawing}
              spent={ranOut.bag}
            />
            {/* the next two lie on the deck they come from */}
            <OracleCards view={view} onOpen={setReading} />
            <DeckCount count={view.deckCount} spent={ranOut.deck} />
          </div>
        </div>
        <Hand
          view={view}
          actions={actions}
          onAct={handleAct}
          completing={completing}
          highlightScoreable={options.cardGlow}
          onTheWay={onTheWay}
          guest={guest}
          picking={discarding && !coinLanding ? { picked: keeping, onToggle: toggleKeep } : undefined}
        />
        {decision()}
        {view.solo ? null : (
          <FountainDrawer view={view} actions={actions} onAct={handleAct} glow={options.cardGlow} preview={preview} open={drawerOpen} onClose={() => setDrawerOpen(false)} />
        )}
        <PlayerBar
          reputationShown={bankedReputation(view.you) - unlanded(view.seat)}
          view={view}
          actions={actions}
          myTurn={myTurn && !ended}
          onAct={handleAct}
          canUndo={table.canUndo}
          onUndo={undo}
          revealsScoring={options.cardGlow}
        />
      </footer>
      {zooming ? <FancyZoom leaving={zooming} onLanded={() => setZooming(null)} /> : null}
      {introducing && view.fancy ? (
        <FancyDraft view={view} actions={table.actions} onAct={handleAct} onStart={(leaving) => {
            setDraftRead(true)
            if (!reduced && !ANIMATIONS_OFF && leaving.length > 0) setZooming(leaving)
          }} onLeave={() => freshStart(onRestart)} />
      ) : null}
      {typeof reading === 'string' ? (
        <FancyDialog fancy={reading} view={view} actions={actions} onAct={handleAct} onClose={() => setReading(null)} />
      ) : reading ? (
        <FountainDialog card={reading} onClose={() => setReading(null)} />
      ) : null}
      {helpOpen ? <HelpDialog mode={view.mode} onClose={() => setHelpOpen(false)} /> : null}
      {settingsOpen ? (
        <SettingsDialog
          options={options}
          onChange={onOptionsChange}
          onForfeit={
            ended || paused
              ? undefined
              : () => {
                  setSettingsOpen(false)
                  setSelected(null)
                  setInspecting(null)
                  table.forfeit()
                }
          }
          onClose={() => {
            setSettingsOpen(false)
            onUi?.({ kind: 'closeSettings' })
          }}
        />
      ) : null}
      {logOpen ? <LogDialog view={view} onClose={() => setLogOpen(false)} /> : null}
      {bagOpen ? <BagDialog bag={view.bag} onClose={() => setBagOpen(false)} /> : null}
      {/* the flights between the bag, the hands and the board cross rows, so they are drawn over the whole screen */}
      {event?.kind === 'draw' && !event.crystal ? (
        <DrawFlight key={event.seq} event={event} seat={view.seat} within={screenRef.current} />
      ) : null}
      {/* your crystal's draws fly from the bag to their slots in the arch instead */}
      {event?.kind === 'draw' && event.crystal && event.seat === view.seat ? (
        <DrawFlight
          key={event.seq}
          event={event}
          seat={view.seat}
          within={screenRef.current}
          target={`.crystal-slot[data-slot="${event.drawIndex}"]`}
          hold={HOLD.crystalDraw}
        />
      ) : null}
      {/* the pick resolving: the kept token to the cushion, the others back into the bag */}
      {keepEvent ? <CrystalKeepMoment key={keepEvent.seq} event={keepEvent} within={screenRef.current} /> : null}
      {/* the pick taken back: the same flights, the other way */}
      {unkeepEvent ? <CrystalKeepMoment key={unkeepEvent.seq} event={unkeepEvent} within={screenRef.current} /> : null}
      {event?.kind === 'place' && event.seat !== view.seat ? (
        <PlaceFlight key={event.seq} event={event} within={screenRef.current} />
      ) : null}
      {event?.kind === 'score' ? <ScoreMoment key={event.seq} event={event} seat={view.seat} within={screenRef.current} /> : null}
      {event?.kind === 'reveal' ? <DeckFlight key={event.seq} event={event} seat={view.seat} within={screenRef.current} /> : null}
      {event?.kind === 'coin' ? <CoinMoment key={event.seq} event={event} seat={view.seat} within={screenRef.current} /> : null}
      {lifting ? (
        <FountainFlight
          key={`lift-${lifting.at ? key(lifting.at) : 'beside'}`}
          way="up"
          at={lifting.at}
          side={lifting.seat === view.seat ? 'you' : 'opponent'}
          duration={FLIGHT}
          within={screenRef.current}
        />
      ) : null}
      {event?.kind === 'fountain' && event.seat !== view.seat ? (
        <FountainFlight key={event.seq} way="down" at={event.to} side="opponent" duration={HOLD.fountain} within={screenRef.current} />
      ) : null}
      {event?.kind === 'flip' ? <FlipMoment key={event.seq} event={event} within={screenRef.current} /> : null}
      {/* a takeback: the arrow first, then the placement it takes back flying home */}
      {event?.kind === 'undo' ? (
        <UndoMoment key={event.seq} event={event} seat={view.seat} within={screenRef.current} />
      ) : null}
      {event?.kind === 'unplace' ? (
        <UnplaceFlight key={event.seq} event={event} seat={view.seat} within={screenRef.current} />
      ) : null}
      <TurnBanner
        banner={turnBanner.banner}
        onDismiss={turnBanner.dismiss}
        opponentTitle={opponentName ? `${opponentName.split(' ')[0]}'s Turn` : undefined}
      />
      <EndBanner banner={endBanner.banner} onDismiss={endBanner.dismiss} title={view.solo ? 'Last Turn!' : undefined} />
      {/* a lesson ends without a winner: Maple goes straight on, with no result to read */}
      {ended && !viewingBoard && !coaching ? (
        // a tap outside the result puts it away, the same as its X
        <div
          className="modal-backdrop game-over-backdrop"
          onClick={(event) => {
            if (event.target === event.currentTarget) setViewingBoard(true)
          }}
        >
          <GameOver
            view={view}
            // whoever sits there by name and face, when it is someone: Professor Maple
            opponentLabel={opponentName ?? table.opponentLabel}
            opponentAvatar={opponentAvatar}
            restartLabel={restartLabel}
            onRestart={() => freshStart(onRestart)}
            playAgain={
              playAgain
                ? {
                    act: () => freshStart(playAgain.act),
                    waiting: playAgain.waiting ?? false,
                    opponentWants: playAgain.opponentWants ?? false,
                    opponentLeft: playAgain.opponentLeft ?? false,
                    opponentGone: !table.opponentConnected,
                  }
                : undefined
            }
            onClose={() => setViewingBoard(true)}
          />
        </div>
      ) : null}
    </main>
  )
}
