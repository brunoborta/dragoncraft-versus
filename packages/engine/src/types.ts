export const DRAGON_TYPES = ['bread', 'crystal', 'meat', 'iron', 'potion', 'plant'] as const

export type DragonType = (typeof DRAGON_TYPES)[number]

/**
 * The eight fancies, by what they do. These are the rules' own names for them
 * and never reach the screen: what each is called there is the interface's
 * business, kept in one file (`apps/web/src/game/modes.ts`).
 *
 * Active: a coin buys their effect. Passive: they change the rules all game.
 */
export const ACTIVE_FANCIES = ['precious', 'starburst', 'flair', 'taylor'] as const
export const PASSIVE_FANCIES = ['buddy', 'trinity', 'oracle', 'sterling'] as const
export const FANCIES = [...ACTIVE_FANCIES, ...PASSIVE_FANCIES] as const

export type ActiveFancy = (typeof ACTIVE_FANCIES)[number]
export type Fancy = (typeof FANCIES)[number]

export type GameMode = 'standard' | 'fancy' | 'fountain' | 'fancy-fountain' | 'solo'

/**
 * What kind of game this is. With the seed and the moves it is all a replay
 * needs. `fancies` skips the draft and opens the game with those two, the
 * first player's first; without it the two are picked by the players, through
 * the pending stack like any other decision.
 */
export type GameConfig = { mode: GameMode; fancies?: readonly [Fancy, Fancy] }

export type Token =
  | { kind: 'single'; type: DragonType }
  | { kind: 'dual'; types: [DragonType, DragonType] }
  /** Wild for scoring, and with no ability of its own. One of it, and only when Buddy is in play. */
  | { kind: 'buddy'; types: [] }

/** Axial coordinate. The board is the set where max(|q|,|r|,|q+r|) <= 2. */
export type Hex = { q: number; r: number }

/** `${q},${r}` — canonical key for a space. */
export type HexKey = string

/** Stack from bottom to top, at most 3 tokens. Empty spaces are absent from the map. */
export type Board = Record<HexKey, Token[]>

export type PatternCell = { offset: Hex; type: DragonType }

export type ShopCard = {
  id: string
  reputation: number
  pattern: PatternCell[]
}

export type Seat = 0 | 1

export type RngState = number

export type PlayerState = {
  hand: ShopCard[]
  scored: ShopCard[]
  coins: number
  coinSpentThisTurn: boolean
}

export type Phase = 'play' | 'score' | 'final-score' | 'ended'

/**
 * Stack of open decisions. The last element is the top, and it is the only
 * one `legalActions` ever reads.
 */
export type Pending =
  | { kind: 'place'; token: Token; fireUpAllowed: boolean }
  /**
   * `height`, here and on the three abilities that stand on a space, is the
   * level of the stack their token is at. Only set once a fancy has been used
   * over the open decision: then tokens may move under it, and the space alone
   * no longer says which token it is about.
   */
  | { kind: 'mayFireUp'; at: Hex; height?: number }
  | { kind: 'crystalPick'; tokens: Token[] }
  | { kind: 'meat'; at: Hex; height?: number }
  /**
   * `movedTo` is the trail of the tokens this iron has already shifted: the
   * rule asks for 2 *distinct* tokens, and a moved token often lands on
   * another space adjacent to the iron.
   */
  | { kind: 'iron'; at: Hex; movesLeft: number; movedTo: Hex[]; height?: number }
  | { kind: 'potion' }
  /**
   * `activated` is the trail of plants this chain has already fired up,
   * starting with the plant that opened it. The rules make plant recursive —
   * a plant may activate another plant, and so on — but two plants whose only
   * occupied neighbour is each other would hand each other the turn forever,
   * and `legalActions` would offer that as the single legal move. Barring a
   * space the chain has already used is what ends it, exactly as `iron`'s
   * `movedTo` ends a run of moves.
   */
  | { kind: 'plant'; at: Hex; activated: Hex[]; height?: number }
  | { kind: 'coinDiscard' }
  /** Before the game: the current seat picks a fancy. */
  | { kind: 'pickFancy' }
  /**
   * Cards to draw with Oracle in play, one choice each: which of the cards it
   * shows, or the one under them. `reason`: a Starburst's first card is looked
   * at to be scored as it comes.
   */
  | { kind: 'drawCard'; left: number; reason: 'coin' | 'refresh' | 'starburst' | 'starburstAgain' }
  /** Under the draws of a REFRESH that has choices: the turn is handed on once they are made. Never offers a move. */
  | { kind: 'finishTurn' }
  /** The token that was in hand is back in the bag: any token in it may be taken. */
  | { kind: 'preciousPick'; fireUpAllowed: boolean }
  | { kind: 'flair' }
  | { kind: 'taylorPick'; tokens: Token[] }
  /** A fountain card was claimed: the fountain goes somewhere else. */
  | { kind: 'moveFountain' }
  /** The stack the fountain landed on: one token of it is kept for the next turn. */
  | { kind: 'fountainKeep'; tokens: Token[] }

export type Action =
  | { type: 'place'; at: Hex }
  | { type: 'fireUp'; ability: DragonType }
  | { type: 'skipFireUp' }
  | { type: 'crystalPick'; index: number }
  | { type: 'meatMove'; from: Hex; to: Hex }
  | { type: 'ironMove'; from: Hex; to: Hex }
  | { type: 'ironDone' }
  | { type: 'potionSwap'; a: Hex; b: Hex }
  | { type: 'plantTarget'; at: Hex; ability: DragonType }
  | { type: 'spendCoin' }
  | { type: 'coinDiscard'; cardIds: [string, string] }
  | { type: 'scoreCard'; cardId: string }
  | { type: 'endTurn' }
  | { type: 'pickFancy'; fancy: Fancy }
  /** Spend the turn's coin on an active fancy instead of on two cards. */
  | { type: 'useFancy'; fancy: ActiveFancy }
  /** With Oracle: the `from`th card it shows, or the first of the deck it does not. */
  | { type: 'drawCard'; from: number | 'deck' }
  /** `token` is a `tokenId`: two tokens alike are the same choice. */
  | { type: 'preciousPick'; token: string }
  | { type: 'flairMove'; from: Hex; to: Hex }
  | { type: 'taylorPick'; index: number }
  | { type: 'claimFountain'; cardId: string }
  | { type: 'moveFountain'; to: Hex }
  | { type: 'fountainKeep'; index: number }
  /** Solo: no card was completed this turn, and a coin pays for the next one. Ends the turn. */
  | { type: 'buyTurn' }

/** What the log tells that nobody chose. */
export type LogEvent =
  | { type: 'draw'; token: Token }
  | { type: 'gameOver' }
  | { type: 'forfeit' }
  | { type: 'timeOut' }
  /** Sterling: the coin just spent was flipped. Heads, it is kept. */
  | { type: 'coinFlip'; heads: boolean }
  /** A turn that opens with the token kept from the fountain, and not with a draw. */
  | { type: 'playKept'; token: Token }
  /** Solo: the next fountain card turned up. */
  | { type: 'revealFountain'; cardId: string }

export type LogEntry = {
  seat: Seat
  action: Action | LogEvent
}

export type FancyPick = { seat: Seat; fancy: Fancy }

/**
 * The parts a mode adds, each on its own, so that a mode is only a choice of
 * parts: solo is the fountain and a lone player, and a game with both the
 * fountain and the fancies is the two of them together.
 */
export type FancyState = {
  /** In the order they were picked. Both players use both. */
  picks: FancyPick[]
  /** With Oracle: how many cards at the head of the deck are face up. They are still the deck's. */
  faceUp: number
}

export type FountainState = {
  /**
   * The space it blocks; while it is being moved, the one it is leaving. `null`
   * while it stands beside the board: with two players it only comes onto it
   * when the first fountain card is claimed.
   */
  at: Hex | null
  /** Face up, to be claimed. */
  cards: ShopCard[]
  /** Solo: the ones still face down, in order. */
  pile: ShopCard[]
  /** Per seat: the token kept from under the fountain, which opens that seat's next turn. */
  kept: [Token | null, Token | null]
  /** One fountain card a turn. */
  claimed: boolean
}

/** `earned`: this turn has paid for the next one, with a card completed or with a coin. */
export type SoloState = { earned: boolean }

export type GameState = {
  rng: RngState
  board: Board
  bag: Token[]
  extras: Token[]
  extrasAdded: boolean
  deck: ShopCard[]
  players: [PlayerState, PlayerState]
  current: Seat
  phase: Phase
  pending: Pending[]
  endTriggered: boolean
  log: LogEntry[]
  /**
   * Absent in a standard game, all four: a standard state is the same, byte
   * for byte, as before there were modes.
   */
  mode?: Exclude<GameMode, 'standard'>
  fancy?: FancyState
  fountain?: FountainState
  solo?: SoloState
}

export type PlayerView = {
  seat: Seat
  board: Board
  /** Bag composition, canonically ordered: derivable from the board, therefore public. */
  bag: Token[]
  extrasAdded: boolean
  deckCount: number
  you: PlayerState
  opponent: {
    handCount: number
    scored: ShopCard[]
    coins: number
    coinSpentThisTurn: boolean
  }
  current: Seat
  phase: Phase
  pending: Pending[]
  endTriggered: boolean
  log: LogEntry[]
  mode?: Exclude<GameMode, 'standard'>
  /** `faceUp`: the cards Oracle shows, the head of the deck. */
  fancy?: { picks: FancyPick[]; faceUp: ShopCard[] }
  /** The pile's order is hidden, and its count is not. */
  fountain?: Omit<FountainState, 'pile'> & { pileCount: number }
  solo?: SoloState
}
