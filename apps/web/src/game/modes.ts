import type { ActiveFancy, Fancy, GameMode } from '@dcv/engine'

/**
 * Everything the game modes are called and say on screen, in one place.
 *
 * To rename a mode, a fancy, the wild token, the fountain or a solo rank, or to
 * reword what any of them does, change it here and nowhere else: the menu, the
 * table, the cards' details, the prompts, the log and the rules
 * behind the ? button all read these. The keys (`precious`, `fountain`...) are
 * the engine's and are never shown.
 *
 * The pictures are stand-ins, other cards' art with the name written on them.
 * `art` picks which: see ModeSetup (`MODE_ART`) for the menu's and `fancyArt`
 * below for the fancies'.
 */

export type ModeText = {
  name: string
  /** Under the name, on the menu's card. */
  effect: string
}

export const MODES: Record<GameMode, ModeText> = {
  standard: { name: 'Standard', effect: 'The game as you know it' },
  fancy: { name: 'Fancy', effect: 'Each player picks a fancy dragon that changes the game for both' },
  fountain: { name: 'Fountain', effect: 'Race for six shared cards, around a fountain that blocks the board' },
  'fancy-fountain': { name: 'Fancy Fountain', effect: 'The two of them in one game' },
  solo: { name: 'Solo', effect: 'Claim all six fountain cards before the coins, the deck or the bag run out' },
}

/** The two kinds of fancy, as their card says it. */
export const FANCY_KIND = {
  active: { name: 'Active', cost: 'Costs a coin' },
  passive: { name: 'Passive', cost: 'Always on' },
} as const

export type FancyText = {
  name: string
  kind: keyof typeof FANCY_KIND
  /** What it does, on its card. */
  text: string
  /** A detail worth knowing, under it. */
  note?: string
}

export const FANCY_TEXT: Record<Fancy, FancyText> = {
  precious: {
    name: 'Precious',
    kind: 'active',
    text: 'Put the token in your hand back in the bag, and take any token you like out of it.',
    note: 'Only while you hold one token, not placed yet.',
  },
  starburst: {
    name: 'Starburst',
    kind: 'active',
    text: 'Draw a card. If the board completes it, it scores at once and you draw another.',
    note: 'Works once a use, and at any moment of your turn.',
  },
  flair: {
    name: 'Flair',
    kind: 'active',
    text: 'Move any token on the board to any other space.',
    note: 'Even between scoring two cards.',
  },
  taylor: {
    name: 'Taylor',
    kind: 'active',
    text: 'Draw two tokens, place one and fire it up if you like. The other goes back.',
  },
  buddy: {
    name: 'Buddy',
    kind: 'passive',
    text: 'The Buddy token is in the bag. It counts as any type when a card scores.',
    note: 'It has nothing to fire up.',
  },
  trinity: {
    name: 'Trinity',
    kind: 'passive',
    text: 'Hands are three cards, and refill to three.',
    note: 'All three may score in one turn.',
  },
  oracle: {
    name: 'Oracle',
    kind: 'passive',
    text: 'The next two cards of the deck lie face up. Draw one of them, or the one under them.',
    note: 'They are turned up again only when a turn is over.',
  },
  sterling: {
    name: 'Sterling',
    kind: 'passive',
    text: 'A coin spent is flipped: heads, you keep it; tails, it is gone.',
    note: 'At the end coins are worth nothing, and having none is worth 3.',
  },
}

export const isActive = (fancy: Fancy): fancy is ActiveFancy => FANCY_TEXT[fancy].kind === 'active'

/** Stand-in portraits for the fancies' cards: one of the dragons there are, tinted by `hue` (degrees) to tell them apart. */
export const FANCY_ART: Record<Fancy, { portrait: 'you' | 'opponent'; hue: number }> = {
  precious: { portrait: 'opponent', hue: 300 },
  starburst: { portrait: 'you', hue: 100 },
  flair: { portrait: 'you', hue: 0 },
  taylor: { portrait: 'opponent', hue: 200 },
  buddy: { portrait: 'opponent', hue: 330 },
  trinity: { portrait: 'opponent', hue: 35 },
  oracle: { portrait: 'you', hue: 140 },
  sterling: { portrait: 'opponent', hue: 240 },
}

export const BUDDY_TOKEN = { label: FANCY_TEXT.buddy.name, effect: 'Any type, when a card scores. Nothing to fire up', color: '#c2477f', dark: '#6b2346' }

export const FOUNTAIN = {
  name: 'Fountain',
  card: 'Fountain card',
  /** The details of a fountain card. */
  rule: 'Four of the same token in a straight line claims it, from the board, in your turn’s scoring. One a turn.',
  move: 'The fountain then moves to another space. From a stack there you keep one token, and play it next turn instead of drawing.',
  block: 'Nothing can be put on the fountain’s space.',
}

/** What a solo game won is called, by its score. Under the first, it has no name. */
export const SOLO_RANKS: readonly { from: number; name: string }[] = [
  { from: 40, name: 'Freshscale' },
  { from: 50, name: 'Crafty Cutie' },
  { from: 60, name: 'Dualologist' },
  { from: 70, name: 'High Score Hottie' },
  { from: 80, name: 'Flame Born' },
  { from: 90, name: 'Dragon Master' },
  { from: 100, name: 'Legend' },
]

export function soloRank(score: number): string | null {
  return [...SOLO_RANKS].reverse().find((rank) => score >= rank.from)?.name ?? null
}

/** The rules each part adds, for the ? button: only those of the game being played are shown. */
export const MODE_RULES = {
  fancy: [
    'Once a turn a coin buys two cards, as ever, or the effect of an active fancy.',
    'Both players use both fancies, whoever picked them. They wait over your coins: tap one to read it.',
  ],
  fountain: [FOUNTAIN.rule, FOUNTAIN.move, FOUNTAIN.block],
  solo: [
    'There is no opponent: after each turn you take another, if you completed a card in it. If you did not, it costs a coin.',
    'The same three coins buy cards and turns. Out of coins in a turn with no card, you lose.',
    'Fountain cards come one at a time. Claim all six to win; when the deck or the bag runs out, you finish your turn and that is it.',
  ],
} as const
