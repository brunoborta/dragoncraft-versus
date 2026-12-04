import { DECK, FOUNTAIN_CARDS, createInitialState, toPlayerView } from '@dcv/engine'
import type { GameMode, ShopCard } from '@dcv/engine'
import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { SOLO_RANKS } from '../game/modes.js'
import { GameOver } from './GameOver.js'

const THREES = DECK.filter((card) => card.reputation === 3)
const TWOS = DECK.filter((card) => card.reputation === 2)

/** The end screen for these cards; the cards of each fan of yours, bottom to top: blue or not. */
function fans(scored: ShopCard[], mode: GameMode = 'fountain') {
  const base = createInitialState(1, { mode })
  const view = toPlayerView({ ...base, phase: 'ended', players: [{ ...base.players[0], scored }, base.players[1]] }, 0)
  const { container, unmount } = render(<GameOver opponentLabel="Machine" restartLabel="Main menu" view={view} onRestart={() => {}} />)
  const rows = [...container.querySelectorAll('.final-score[data-side="you"] .final-fan')]
  const result = rows.map((fan) => [...fan.querySelectorAll('img')].map((card) => card.hasAttribute('data-fountain')))
  const labels = [...container.querySelectorAll('.final-score[data-side="you"] .final-row')].map((row) => row.getAttribute('aria-label'))
  unmount()
  return { twos: result[0], threes: result[1], labels }
}

describe('fountain cards on the end screen', () => {
  it('are blue among the threes: seven, two of them the fountain’s, are five cards with two blue on top', () => {
    const { twos, threes, labels } = fans([...FOUNTAIN_CARDS.slice(0, 2), ...THREES.slice(0, 5), ...TWOS.slice(0, 3)])
    expect(threes).toEqual([false, false, false, true, true])
    expect(twos).toEqual([false, false, false])
    expect(labels.slice(0, 2)).toEqual(['3 cards worth 2', '7 cards worth 3, 2 from the fountain'])
  })

  it('are never left out for the others: with all six and two more, all five shown are blue', () => {
    expect(fans([...THREES.slice(0, 2), ...FOUNTAIN_CARDS]).threes).toEqual([true, true, true, true, true])
    expect(fans([...THREES.slice(0, 2), ...FOUNTAIN_CARDS], 'solo').threes).toEqual([true, true, true, true, true])
  })

  it('and no card is blue without one', () => {
    expect(fans(THREES.slice(0, 7), 'standard').threes).toEqual([false, false, false, false, false])
    expect(screen.queryByRole('dialog')).toBeNull()
  })
})

describe('the end of a solo game', () => {
  function solo(scored: ShopCard[], won: boolean) {
    const base = createInitialState(1, { mode: 'solo' })
    const fountain = { ...base.fountain!, cards: [], pile: won ? [] : [FOUNTAIN_CARDS[0]] }
    const view = toPlayerView({ ...base, phase: 'ended', fountain, players: [{ ...base.players[0], scored, coins: 0 }, base.players[1]] }, 0)
    const { container, unmount } = render(<GameOver opponentLabel="Machine" restartLabel="Main menu" view={view} onRestart={() => {}} />)
    const ranks = [...container.querySelectorAll('.final-ranks tr')]
    const found = {
      ranks: ranks.length,
      yours: ranks.filter((rank) => rank.hasAttribute('aria-current')).map((rank) => rank.textContent),
      result: container.querySelector('.game-over')?.getAttribute('data-result'),
    }
    unmount()
    return found
  }
  const named = (index: number) => `${SOLO_RANKS[index].from}${SOLO_RANKS[index].name}`

  it('has the table of ranks with yours marked, won or lost: only the colour says which', () => {
    // lost, with three of the six and 45 points
    expect(solo([...FOUNTAIN_CARDS.slice(0, 3), ...THREES.slice(0, 12)], false)).toEqual({ ranks: 7, yours: [named(0)], result: 'lose' })
    // won, with all six and 62
    expect(solo([...FOUNTAIN_CARDS, ...THREES.slice(0, 12), ...TWOS.slice(0, 4)], true)).toEqual({ ranks: 7, yours: [named(2)], result: 'win' })
  })

  it('marks none under the first', () => {
    expect(solo([FOUNTAIN_CARDS[0]], false)).toEqual({ ranks: 7, yours: [], result: 'lose' })
  })
})
