import { act, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { App } from './App.js'
import { MODE_PARTS } from '@dcv/engine'
import { FANCY_TEXT, MODES } from './game/modes.js'

function pick(name: string) {
  const card = screen.getByText(name, { selector: '.choice-name' }).closest('button') as HTMLButtonElement
  if (card.getAttribute('aria-current') !== 'true') fireEvent.click(card)
  fireEvent.click(card)
}

function start(mode: 'fancy' | 'fountain' | 'fancy-fountain' | 'solo', seed: number, debug = false) {
  const rendered = render(<App seed={seed} debug={debug} />)
  fireEvent.click(screen.getByRole('button', { name: 'Play' }))
  if (mode === 'solo') pick(MODES.solo.name)
  else {
    pick('Vs. Computer')
    pick('Easy')
    // the mode is Standard with what it adds turned on, and Start starts it
    if (MODE_PARTS[mode].fancy) pick(MODES.fancy.name)
    if (MODE_PARTS[mode].fountain) pick(MODES.fountain.name)
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
  }
  return rendered
}

const $ = (selector: string) => document.querySelector<HTMLElement>(selector)
const wait = (ms = 500) => act(() => void vi.advanceTimersByTime(ms))

/** Through the draft, picking the first free of these, and on to the game. */
function draft(...wanted: string[]) {
  for (let i = 0; i < 10 && !$('.fancy-option:enabled'); i++) wait()
  const option = [...document.querySelectorAll<HTMLElement>('.fancy-option:enabled')].find((each) =>
    wanted.some((name) => each.querySelector('strong')?.textContent === name),
  )
  fireEvent.click(option ?? $('.fancy-option:enabled')!)
  fireEvent.click(screen.getByRole('button', { name: /^Play with / }))
  for (let i = 0; i < 10 && !screen.queryByRole('button', { name: 'Start' }); i++) wait()
  fireEvent.click(screen.getByRole('button', { name: 'Start' }))
}

const used = new Set<string>()

/** Clicks something the interface offers: false when it offers nothing, and the machine is to be waited for. */
function tap(turn: number): boolean {
  const click = (element: Element | null) => {
    if (!element) return false
    fireEvent.click(element)
    return true
  }
  if ($('.hand[data-picking]')) {
    return click($('.prompt-actions button')) || click($('.hand .card[data-picked="false"]'))
  }
  if (click($('.picker button:enabled'))) {
    used.add('picker')
    return true
  }
  if (click($('.crystal-slot:enabled'))) return true
  if ($('.drawer-cards .card[data-ready]')) {
    used.add('claim')
    return click($('.drawer-cards .card[data-ready]'))
  }
  if (click($('.fountain-medal[data-ready][aria-expanded="false"], .solo-goal[data-ready]'))) return true
  if (click($('.hand .card[data-ready]'))) return true
  // the coin goes on something different each time it can
  const bought = document.querySelectorAll<HTMLElement>('.spend-prompt .prompt-actions button:not(.spend-cancel)')
  if (bought.length > 0) {
    const what = bought[turn % bought.length]
    used.add(what.textContent ?? '')
    return click(what)
  }
  if (turn % 3 === 0 && click($('.coin-purse:enabled'))) return true
  if (click($('.fire-choice .fire-up'))) return true
  if (click($('.prompt-actions button'))) return true
  const legal = [...document.querySelectorAll('.hex-cell[data-highlight="legal"]')]
  if (legal.length === 0) return click($('.end-turn[data-state="ready"]'))
  const first = legal[turn % legal.length]
  fireEvent.click(first)
  if ($('.fire-choice')) return true
  if ($('.fountain-piece[data-preview]')) {
    // it is in your hands, not on the board: on the cushion, and hovering over the space chosen
    expect(document.querySelectorAll('.fountain-piece')).toHaveLength(1)
    expect($('.held-slot[data-side="you"] .held-glyph[data-fountain]')?.hasAttribute('data-away')).toBe(true)
    used.add('cushion')
    return click(first)
  }
  if ($('.token-preview')) return click(first)
  const other = [...document.querySelectorAll('.hex-cell[data-highlight="legal"]')]
  return click(other[turn % Math.max(1, other.length)] ?? null) || true
}

function playToTheEnd() {
  let steps = 0
  while (!screen.queryByRole('dialog', { name: 'Final score' })) {
    steps += 1
    expect(steps, `stuck on "${$('.prompt-text')?.textContent}"`).toBeLessThan(3000)
    if (!tap(steps)) wait()
  }
  return steps
}

beforeEach(() => {
  vi.useFakeTimers()
  used.clear()
})
afterEach(() => void vi.useRealTimers())

describe('the menu', () => {
  const names = () => [...document.querySelectorAll('.choice-name')].map((name) => name.textContent)
  const card = (name: string) => screen.getByText(name, { selector: '.choice-name' }).closest('button') as HTMLButtonElement
  /** What the row under the cards shows lit, by name. */
  const summary = () => [...document.querySelectorAll('.mode-summary [data-on]')].map((medal) => medal.getAttribute('aria-label'))

  function atModes() {
    render(<App seed={2} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    pick('Vs. Computer')
    pick('Easy')
  }

  it('offers Solo beside the two opponents, and against the machine the difficulty, then Standard with Fancy and Fountain to add', () => {
    render(<App seed={2} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    expect(names()).toEqual(['Solo', 'Vs. Computer', 'Vs. Player'])
    pick('Vs. Computer')
    expect(names()).toEqual(['Easy', 'Medium', 'Hard'])
    pick('Easy')
    expect(screen.getByText('Choose game mode')).toBeDefined()
    expect(names()).toEqual(['Standard', 'Fancy', 'Fountain'])
    // and Start is the game
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect(screen.getByText('Choose where to place the token')).toBeDefined()
  })

  it('has Standard always on, and Fancy and Fountain turned on and off by a tap', () => {
    atModes()
    expect(card('Standard').getAttribute('aria-pressed')).toBe('true')
    expect(card('Fancy').getAttribute('aria-pressed')).toBe('false')
    expect(card('Fountain').getAttribute('aria-pressed')).toBe('false')
    expect(summary()).toEqual(['Standard'])
    // Standard cannot be turned off
    pick('Standard')
    expect(card('Standard').getAttribute('aria-pressed')).toBe('true')
    pick('Fancy')
    expect(card('Fancy').getAttribute('aria-pressed')).toBe('true')
    pick('Fountain')
    expect(summary()).toEqual(['Standard', 'Fancy', 'Fountain'])
    pick('Fancy')
    expect(card('Fancy').getAttribute('aria-pressed')).toBe('false')
    expect(summary()).toEqual(['Standard', 'Fountain'])
  })

  it('keeps what was turned on through Back to the difficulty and on again', () => {
    atModes()
    pick('Fountain')
    fireEvent.click(screen.getByLabelText('Back'))
    expect(names()).toEqual(['Easy', 'Medium', 'Hard'])
    pick('Medium')
    expect(card('Fountain').getAttribute('aria-pressed')).toBe('true')
    expect(summary()).toEqual(['Standard', 'Fountain'])
  })

  it('a standard game shows nothing of the modes', () => {
    render(<App seed={2} />)
    fireEvent.click(screen.getByRole('button', { name: 'Play' }))
    pick('Vs. Computer')
    pick('Easy')
    fireEvent.click(screen.getByRole('button', { name: 'Start' }))
    expect($('.table-medal, .oracle-cards, .fountain-drawer, .solo-plate, .fountain-piece, .fancy-draft')).toBeNull()
    expect(screen.getByText('Choose where to place the token')).toBeDefined()
  })
})

describe('Fancy', () => {
  it('is drafted before it starts, the first player first, and the machine’s pick is the seed’s', () => {
    const machines = new Set<string>()
    const order = new Set<string>()
    for (let seed = 1; seed <= 8; seed++) {
      const once = () => {
        const { unmount } = start('fancy', seed)
        const first = $('.modal-note')?.textContent ?? ''
        order.add(first)
        draft('Oracle', 'Trinity')
        const chips = [...document.querySelectorAll('.fancy-medal')].map((medal) => medal.getAttribute('title')!)
        expect(chips).toHaveLength(2)
        unmount()
        return chips.join(' ')
      }
      const chips = once()
      expect(once(), `seed ${seed} played twice`).toBe(chips)
      machines.add(chips)
    }
    expect(order).toEqual(new Set(['You play first, so you pick first.', 'Opponent is choosing…']))
    expect(machines.size).toBeGreaterThan(3)
  })

  it('opens a fancy’s details from its medallion over the coins, and its button uses it', () => {
    start('fancy', 4)
    draft('Flair', 'Taylor', 'Starburst')
    for (let i = 0; i < 80 && !$('.fancy-medal[data-usable]'); i++) wait()
    const chip = $('.fancy-medal[data-usable]')!
    fireEvent.click(chip)
    const name = chip.getAttribute('title')!
    const about = screen.getByRole('dialog', { name: `About ${name}` })
    expect(within(about).getByText(Object.values(FANCY_TEXT).find((text) => text.name === name)!.text)).toBeDefined()
    fireEvent.click(within(about).getByRole('button', { name: 'Use it' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(document.querySelectorAll('.coin-purse .coin').length).toBe(2)
  })

  it('asks what to spend the coin on, and keeps it if the answer is nothing', () => {
    start('fancy', 4)
    draft('Flair', 'Taylor', 'Starburst')
    for (let i = 0; i < 80 && !$('.coin-purse:enabled'); i++) wait()
    fireEvent.click($('.coin-purse')!)
    expect(screen.getByRole('button', { name: '2 cards' })).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Keep the coin' }))
    expect(screen.queryByRole('button', { name: '2 cards' })).toBeNull()
    expect(document.querySelectorAll('.coin-purse .coin').length).toBe(3)
  })

  // every fancy is picked in one of these, whatever the machine answers with
  it.each(Object.values(FANCY_TEXT).map((text, index) => [text.name, index + 20] as const))(
    'plays to the end with %s, by what the screen offers',
    (name, seed) => {
      start('fancy', seed)
      draft(name)
      expect(playToTheEnd()).toBeGreaterThan(40)
    },
    60_000,
  )
})

describe('the debug panel’s fancies', () => {
  afterEach(() => localStorage.clear())
  const inPlay = () => [...document.querySelectorAll('.fancy-medal')].map((medal) => medal.getAttribute('title'))
  const set = (name: string) => fireEvent.click(within($('.game-debug')!).getByRole('button', { name }))

  it('skip the draft, change in the game going on, and open the next ones until they are let go', () => {
    const first = start('fancy', 4, true)
    expect($('.fancy-list')).not.toBeNull()
    set('Flair')
    expect($('.fancy-list')).not.toBeNull()
    set('Oracle')
    // straight into the game: they were just chosen, there is nothing to read
    expect($('.fancy-draft')).toBeNull()
    expect(inPlay()).toEqual(['Flair', 'Oracle'])

    // a third takes the place of the one chosen longest ago, and the other stays where it is
    set('Trinity')
    expect(inPlay()).toEqual(['Trinity', 'Oracle'])
    expect(document.querySelectorAll('.hand .card')).toHaveLength(3)
    set('Sterling')
    expect(inPlay()).toEqual(['Trinity', 'Sterling'])
    first.unmount()

    // another game, another day: no draft
    const second = start('fancy', 5, true)
    expect($('.fancy-draft')).toBeNull()
    expect(new Set(inPlay())).toEqual(new Set(['Trinity', 'Sterling']))
    set('New games use these: draft again')
    second.unmount()
    start('fancy', 6, true)
    expect($('.fancy-list')).not.toBeNull()
  })

  it('the next card can be made to score, on a board where none does, and a Starburst scores it', () => {
    start('fancy', 4, true)
    set('Starburst')
    set('Flair')
    set('Hold it still')
    for (let i = 0; i < 80 && !$('.coin-purse:enabled'); i++) wait()
    if (!$('.coin-purse:enabled')) set('Held: let it play')
    for (let i = 0; i < 80 && !$('.coin-purse:enabled'); i++) wait()
    set('Make the next card score')
    expect(within($('.game-debug')!).getByRole('button', { name: 'The next card scores ✓' })).toBeDefined()
    fireEvent.click($('.coin-purse')!)
    fireEvent.click(within($('.spend-prompt')!).getByRole('button', { name: 'Starburst' }))
    expect(screen.getByLabelText('You').textContent).toMatch(/[23] reputation/)
    expect(document.querySelectorAll('.hand .card')).toHaveLength(3)
  })

  it('are not offered in the other modes, nor kept for a player without the panel', () => {
    localStorage.setItem('dcv:debug-fancies', '["flair","oracle"]')
    const { unmount } = start('fountain', 4, true)
    expect(within($('.game-debug')!).queryByText('Fancies')).toBeNull()
    unmount()
    start('fancy', 4)
    expect($('.fancy-list')).not.toBeNull()
  })
})

describe('Fountain', () => {
  const medal = () => $('.fountain-medal')!

  it('opens with the fountain beside the board, as the medallion of its cards, and the centre free', () => {
    start('fountain', 3)
    expect(medal().getAttribute('aria-label')).toBe('Fountain cards: 6 left. The fountain is not on the board yet')
    expect($('.fountain-piece')).toBeNull()
    expect(screen.getByLabelText('0,0: empty')).toBeDefined()
  })

  it('a tap on it slides in the cards left to claim, each saying it wants four in a line, and a tap anywhere puts them away', () => {
    start('fountain', 3)
    expect($('.fountain-drawer')).toBeNull()
    fireEvent.click(medal())
    const drawer = screen.getByRole('region', { name: 'Fountain cards to claim' })
    expect([...drawer.querySelectorAll('.card-name')].map((name) => name.textContent)).toEqual(
      ['Bread', 'Crystal', 'Meat', 'Iron', 'Potion', 'Plant'].map((type) => `Fountain card: four ${type} in a line`),
    )
    expect(drawer.querySelectorAll('.card:first-child .pattern-hex')).toHaveLength(4)
    fireEvent.pointerUp(screen.getByLabelText('0,0: empty'))
    expect($('.fountain-drawer')).toBeNull()
    fireEvent.click(medal())
    fireEvent.click(screen.getByRole('button', { name: 'Close the fountain cards' }))
    expect($('.fountain-drawer')).toBeNull()
  })

  it('plays to the end', () => {
    start('fountain', 3)
    expect(playToTheEnd()).toBeGreaterThan(40)
  }, 60_000)
})

describe('Fancy Fountain', () => {
  it('has both: the draft, the medallions of the two fancies and the fountain’s', () => {
    start('fancy-fountain', 4)
    draft('Oracle', 'Flair')
    expect(document.querySelectorAll('.fancy-medal')).toHaveLength(2)
    expect($('.fountain-medal')).not.toBeNull()
    // what Oracle shows lies between the bag and the count of the deck
    const corner = [...$('.bag-corner')!.children].map((child) => child.className)
    if ($('.oracle-cards')) expect(corner).toEqual(['bag', 'oracle-cards', 'deck-count'])
    fireEvent.click(screen.getByRole('button', { name: 'How to play' }))
    const rules = screen.getByRole('dialog', { name: 'How to play' }).textContent
    expect(rules).toContain('Both players use both fancies')
    expect(rules).toContain('Four of the same token in a straight line')
  })

  it('plays to the end, on several pairs of fancies', () => {
    for (const [seed, name] of [[41, 'Oracle'], [42, 'Taylor'], [43, 'Buddy']] as const) {
      const { unmount } = start('fancy-fountain', seed)
      draft(name)
      expect(playToTheEnd()).toBeGreaterThan(40)
      unmount()
    }
  }, 90_000)
})

describe('Solo', () => {
  it('has no opponent on screen, and says what ending the turn costs', () => {
    start('solo', 5)
    expect($('.plate[data-side="opponent"], .held-slot[data-side="opponent"]')).toBeNull()
    expect(screen.getByLabelText('Fountain: 0 of 6 claimed')).toBeDefined()
    fireEvent.click(screen.getByLabelText('2,-2: empty'))
    fireEvent.click(screen.getByLabelText('2,-2: empty'))
    // the fire-up is answered on its own: ending the turn here would cost a coin in the same tap
    expect($('.end-turn')?.getAttribute('data-state')).toBe('locked')
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }))
    expect(screen.getByText('Score a card, or pay a coin to go on')).toBeDefined()
    fireEvent.click(screen.getByRole('button', { name: 'Pay 1' }))
    expect(document.querySelectorAll('.coin-purse .coin').length).toBe(2)
    expect(screen.getByText('Choose where to place the token')).toBeDefined()
  })

  it('plays to the end, says why it was lost, and can be played again', () => {
    for (const seed of [6, 7, 8]) {
      const { unmount } = start('solo', seed)
      playToTheEnd()
      const result = screen.getByRole('dialog', { name: 'Final score' })
      expect(within(result).getByText('You lose')).toBeDefined()
      expect(result.querySelector('.game-over-reason')?.textContent).toMatch(/ran out|no coins left/)
      expect(result.querySelectorAll('.final-score')).toHaveLength(2)
      // the whole table of ranks, lost or not
      expect(result.querySelectorAll('.final-ranks tr')).toHaveLength(7)
      fireEvent.click(within(result).getByRole('button', { name: 'Play again' }))
      expect(screen.queryByRole('dialog')).toBeNull()
      expect(screen.getByLabelText('Fountain: 0 of 6 claimed')).toBeDefined()
      unmount()
    }
  }, 60_000)
})
