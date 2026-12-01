import { createInitialState, DECK, toPlayerView } from '@dcv/engine'
import type { PlayerView } from '@dcv/engine'
import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ArtProvider } from '../art/ArtContext.js'
import { CHOSEN_ART } from '../art/chosen.js'
import { GameOver } from './GameOver.js'

const card = (id: string) => {
  const found = DECK.find((c) => c.id === id)
  if (!found) throw new Error(`no card with id ${id}`)
  return found
}

function finished(scoredA: string[], scoredB: string[], coinsA = 0, coinsB = 0): PlayerView {
  const base = createInitialState(1)
  return toPlayerView({
    ...base,
    phase: 'ended',
    players: [
      { ...base.players[0], scored: scoredA.map(card), coins: coinsA },
      { ...base.players[1], scored: scoredB.map(card), coins: coinsB },
    ],
  }, 0)
}

/** Both final totals, yours first. */
const totals = () => [...document.querySelectorAll('.final-score dd')].map((total) => total.textContent)

describe('GameOver', () => {
  it('announces the winner and both totals', () => {
    render(<GameOver opponentLabel="Machine" restartLabel="New game" view={finished(['tri-bread'], [])} onRestart={() => {}} />)
    expect(screen.getByText('You win')).toBeDefined()
    expect(totals()).toEqual(['3', '0'])
  })

  it('announces a loss', () => {
    render(<GameOver opponentLabel="Machine" restartLabel="New game" view={finished([], ['tri-bread'])} onRestart={() => {}} />)
    expect(screen.getByText('You lose')).toBeDefined()
  })

  it('announces a shared victory, under a crest of its own', () => {
    const { container } = render(
      <GameOver opponentLabel="Machine" restartLabel="New game" view={finished(['tri-bread'], ['tri-plant'])} onRestart={() => {}} />,
    )
    expect(screen.getByText('Shared victory')).toBeDefined()
    expect(container.querySelector('.crest')?.getAttribute('data-result')).toBe('draw')
  })

  it('shows the painted crest for the result', () => {
    const { container } = render(
      <GameOver opponentLabel="Machine" restartLabel="New game" view={finished([], ['tri-bread'])} onRestart={() => {}} />,
    )
    expect(container.querySelector('img.crest')?.getAttribute('src')).toBe(CHOSEN_ART.crest.lose)
  })

  /** The art is optional: without it the crest is drawn, and each result still has its own emblem. */
  it('draws a crest, with its own emblem, when the art is missing', () => {
    const art = { ...CHOSEN_ART, crest: { win: null, lose: null, draw: null } }
    const draw = render(
      <ArtProvider art={art}>
        <GameOver opponentLabel="Machine" restartLabel="New game" view={finished(['tri-bread'], ['tri-plant'])} onRestart={() => {}} />
      </ArtProvider>,
    )
    expect(draw.container.querySelector('.crest-star-silver')).not.toBeNull()
    expect(draw.container.querySelector('.crest-crack')).toBeNull()

    const lost = render(
      <ArtProvider art={art}>
        <GameOver opponentLabel="Machine" restartLabel="New game" view={finished([], ['tri-bread'])} onRestart={() => {}} />
      </ArtProvider>,
    )
    expect(lost.container.querySelector('.crest-crack')).not.toBeNull()
    expect(lost.container.querySelector('.crest-star-silver')).toBeNull()
  })

  it('offers a new game', () => {
    render(<GameOver opponentLabel="Machine" restartLabel="New game" view={finished([], [])} onRestart={() => {}} />)
    expect(screen.getByRole('button', { name: 'New game' })).toBeDefined()
  })

  it('counts the coins into the totals and says where each came from', () => {
    render(
      <GameOver opponentLabel="Machine" restartLabel="New game" view={finished(['tri-bread'], [], 2, 1)} onRestart={() => {}} />,
    )
    // tri-bread banks 3; 2 coins kept make 5 against 0 + 1
    expect(totals()).toEqual(['5', '1'])
    expect(screen.getByRole('img', { name: '2 coins kept' })).toBeDefined()
    expect(screen.getByRole('img', { name: '1 coin kept' })).toBeDefined()
  })

  it('a row for each worth, scored or not, with what it added', () => {
    const two = DECK.filter((c) => c.reputation === 2)[0].id
    const threes = DECK.filter((c) => c.reputation === 3).slice(0, 2).map((c) => c.id)
    render(
      <GameOver
        opponentLabel="Machine"
        restartLabel="Main menu"
        view={finished([two, ...threes], [])}
        onRestart={() => {}}
      />,
    )
    const you = document.querySelector('.final-score[data-side="you"]') as HTMLElement
    const rows = [...you.querySelectorAll('.final-row')].map((row) => [row.getAttribute('aria-label'), row.querySelector('.final-sum')?.textContent])
    expect(rows).toEqual([
      ['1 card worth 2', '+02'],
      ['2 cards worth 3', '+06'],
      ['0 coins kept', '+00'],
    ])
    // as many cards in the fan as were scored; none, a dashed outline
    expect(you.querySelectorAll('.final-fan')[1].querySelectorAll('img')).toHaveLength(2)
    const them = document.querySelector('.final-score[data-side="opponent"]') as HTMLElement
    expect(them.querySelectorAll('.final-fan')[0].querySelectorAll('.final-card-slot')).toHaveLength(1)
  })

  it('shows the coins kept as coins, and a dashed slot for each spent', () => {
    render(<GameOver opponentLabel="Machine" restartLabel="New game" view={finished([], [], 1, 0)} onRestart={() => {}} />)
    const purses = [...document.querySelectorAll('.final-purse')]
    expect(purses.map((purse) => [purse.querySelectorAll('.final-coin').length, purse.querySelectorAll('.final-coin-slot').length])).toEqual([
      [1, 2],
      [0, 3],
    ])
  })
})

describe('playing again from the end screen', () => {
  const idle = { waiting: false, opponentWants: false, opponentGone: false }
  const at = (playAgain: Partial<typeof idle> & { opponentLeft?: boolean }, act = vi.fn(), onRestart = vi.fn()) => {
    render(
      <GameOver
        opponentLabel="Friend"
        restartLabel="New game"
        view={finished([], [])}
        onRestart={onRestart}
        playAgain={{ ...idle, ...playAgain, act }}
      />,
    )
    return { act, onRestart }
  }

  it('offers it first, with New game beside it', () => {
    const { act } = at({})
    fireEvent.click(screen.getByRole('button', { name: 'Rematch' }))
    expect(act).toHaveBeenCalled()
    const buttons = document.querySelector('.game-over-buttons')!
    expect(buttons.children).toHaveLength(2)
    expect(screen.getByRole('button', { name: 'New game' })).toBeDefined()
  })

  it('once asked, the button says so and waits; New game is still there', () => {
    const { onRestart } = at({ waiting: true })
    const asked = screen.getByRole('button', { name: 'Requested…' }) as HTMLButtonElement
    expect(asked.disabled).toBe(true)
    fireEvent.click(screen.getByRole('button', { name: 'New game' }))
    expect(onRestart).toHaveBeenCalled()
  })

  it('when the opponent asks: their note, a tick to agree and a cross to go', () => {
    const { act, onRestart } = at({ opponentWants: true })
    expect(screen.getByText('Friend wants a rematch')).toBeDefined()
    expect(screen.queryByRole('button', { name: 'Rematch' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Accept rematch' }))
    expect(act).toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Decline rematch' }))
    expect(onRestart).toHaveBeenCalled()
  })

  it('when the opponent left the room, New game is all there is', () => {
    at({ opponentLeft: true, opponentWants: true })
    expect(screen.getByText('Friend left the room')).toBeDefined()
    expect(screen.getAllByRole('button').map((b) => b.getAttribute('aria-label') ?? b.textContent)).toEqual(['New game'])
  })

  it('says when the opponent it waits on is not connected', () => {
    at({ waiting: true, opponentGone: true })
    expect(screen.getByText('Friend is not connected')).toBeDefined()
  })
})

describe('GameOver after giving up', () => {
  function givenUp(by: 0 | 1): PlayerView {
    const view = finished(['tri-bread'], [])
    return { ...view, log: [...view.log, { seat: by, action: { type: 'forfeit' } }] }
  }

  it('gives the game to the other side whatever the score, and says who gave up', () => {
    // seat 0 is ahead on cards but gave up
    const { container } = render(<GameOver opponentLabel="Machine" restartLabel="New game" view={givenUp(0)} onRestart={() => {}} />)
    expect(screen.getByText('You lose')).toBeDefined()
    expect(screen.getByText('You gave up')).toBeDefined()
    // the same crest as any loss, for now
    expect(container.querySelector('.crest')?.getAttribute('data-result')).toBe('lose')
  })

  it('names the opponent when they gave up', () => {
    render(<GameOver opponentLabel="Opponent" restartLabel="Back to menu" view={givenUp(1)} onRestart={() => {}} />)
    expect(screen.getByText('You win')).toBeDefined()
    expect(screen.getByText('Opponent gave up')).toBeDefined()
  })

  it('says nothing of the kind after a game played to the end', () => {
    render(<GameOver opponentLabel="Machine" restartLabel="New game" view={finished(['tri-bread'], [])} onRestart={() => {}} />)
    expect(screen.queryByText(/gave up/)).toBeNull()
  })

  it("shows the face of whoever sat across, when it is someone's", () => {
    const { container } = render(
      <GameOver
        opponentLabel="Professor Maple"
        opponentAvatar="maple.webp"
        restartLabel="New game"
        view={finished(['tri-bread'], [])}
        onRestart={() => {}}
      />,
    )
    expect(screen.getByText('Professor Maple')).toBeDefined()
    expect(container.querySelector('.final-score[data-side="opponent"] img')?.getAttribute('src')).toBe('maple.webp')
  })
})
