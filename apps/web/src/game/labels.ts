import { areAdjacent, key } from '@dcv/engine'
import type { Action, DragonType, PatternCell, PlayerView, ShopCard } from '@dcv/engine'
import { DRAGON_THEME } from '../theme.js'
import { BUDDY_TOKEN, FANCY_TEXT, FOUNTAIN } from './modes.js'

function isTriangle(pattern: readonly PatternCell[]): boolean {
  const [a, b, c] = pattern.map((cell) => cell.offset)
  return areAdjacent(a, b) && areAdjacent(b, c) && areAdjacent(a, c)
}

/** A readable name built from the pattern, so no card id ever reaches the screen. */
export function cardName(card: ShopCard): string {
  const types = card.pattern.map((cell) => cell.type)
  const unique = [...new Set(types)]

  if (card.pattern.length === 4) return `${FOUNTAIN.card}: four ${DRAGON_THEME[types[0]].label} in a line`

  if (unique.length === 1) {
    const shape = isTriangle(card.pattern) ? 'triangle' : 'line'
    return `Three ${DRAGON_THEME[unique[0]].label} in a ${shape}`
  }

  const repeated = types.find((type, i) => types.indexOf(type) !== i)
  if (!repeated) throw new Error(`mixed card ${card.id} has no repeated type`)
  const odd = unique.find((type) => type !== repeated)
  if (!odd) throw new Error(`mixed card ${card.id} has no odd type`)

  return `Two ${DRAGON_THEME[repeated].label} and one ${DRAGON_THEME[odd].label}`
}

/** A token by its engine id, as the screen names it. */
function tokenName(id: string): string {
  if (id === 'buddy') return BUDDY_TOKEN.label
  return id.split('+').map((type) => DRAGON_THEME[type as DragonType].label).join('/')
}

export function describeAction(action: Action): string {
  switch (action.type) {
    case 'place':
      return `Place on ${key(action.at)}`
    case 'fireUp':
      return `Fire up ${DRAGON_THEME[action.ability].label}`
    case 'skipFireUp':
      return 'Do not fire up'
    case 'crystalPick':
      return `Keep token ${action.index + 1}`
    case 'meatMove':
      return `Move ${key(action.from)} to ${key(action.to)}`
    case 'ironMove':
      return `Shift ${key(action.from)} to ${key(action.to)}`
    case 'ironDone':
      return 'Stop moving'
    case 'potionSwap':
      return `Swap ${key(action.a)} with ${key(action.b)}`
    case 'plantTarget':
      // the board already picked the neighbour; a coordinate here means nothing
      return `Use ${DRAGON_THEME[action.ability].label}`
    case 'spendCoin':
      return 'Spend a coin'
    case 'coinDiscard':
      // which two is said by the cards themselves, marked on screen
      return 'Put these two back'
    case 'scoreCard':
      return 'Scored a card'
    case 'endTurn':
      return 'End turn'
    case 'pickFancy':
      return `Picked ${FANCY_TEXT[action.fancy].name}`
    case 'useFancy':
      return `Spent a coin on ${FANCY_TEXT[action.fancy].name}`
    case 'drawCard':
      return action.from === 'deck' ? 'Drew from the deck' : 'Drew a face-up card'
    case 'preciousPick':
      return `Took ${tokenName(action.token)} out of the bag`
    case 'flairMove':
      return `Move ${key(action.from)} to ${key(action.to)}`
    case 'taylorPick':
    case 'fountainKeep':
      return `Keep token ${action.index + 1}`
    case 'claimFountain':
      return `Claimed a ${FOUNTAIN.card.toLowerCase()}`
    case 'moveFountain':
      return `Moved the ${FOUNTAIN.name.toLowerCase()} to ${key(action.to)}`
    case 'buyTurn':
      return 'Paid a coin for another turn'
  }
}

/** The question the top of the pending stack is asking right now. */
export function promptFor(view: PlayerView): string {
  const pending = view.pending[view.pending.length - 1]
  if (!pending) {
    if (view.phase === 'final-score') return 'Last chance to score'
    if (view.phase === 'ended') return 'Game over'
    if (view.solo && !view.solo.earned && !view.endTriggered) {
      return view.you.coins > 0 ? 'Score a card, or pay a coin to go on' : 'Score a card, or the game ends here'
    }
    return 'Score what you can, then end your turn'
  }

  // a token put aside for a Taylor: there is one more to place after this
  const waiting = view.pending.filter((below) => below !== pending && below.kind === 'place').length > 0

  switch (pending.kind) {
    case 'place':
      return waiting ? 'Place this one first, then the other' : 'Choose where to place the token'
    case 'mayFireUp':
      return 'Fire up this token?'
    case 'crystalPick':
      return 'Choose a token to keep'
    case 'meat':
      return 'Move one neighbour anywhere'
    case 'iron':
      return `Shift a neighbour one space (${pending.movesLeft} left)`
    case 'potion':
      return 'Swap any two tokens'
    case 'plant':
      return 'Use a neighbouring ability'
    case 'coinDiscard':
      return 'Choose the cards to keep'
    case 'pickFancy':
      return 'Choose a fancy'
    case 'drawCard':
      if (pending.reason === 'starburst') return `${FANCY_TEXT.starburst.name}: choose a card to draw`
      if (pending.reason === 'starburstAgain') return 'It scored! Choose another card'
      return pending.left > 1 ? `Choose a card to draw (${pending.left} left)` : 'Choose a card to draw'
    case 'finishTurn':
      return 'End turn'
    case 'preciousPick':
      return 'Take any token out of the bag'
    case 'flair':
      return 'Move any token to any space'
    case 'taylorPick':
      return waiting ? 'Choose one to place first' : 'Choose a token to place'
    case 'moveFountain':
      return `Move the ${FOUNTAIN.name.toLowerCase()} to another space`
    case 'fountainKeep':
      return 'Keep one for your next turn'
  }
}
