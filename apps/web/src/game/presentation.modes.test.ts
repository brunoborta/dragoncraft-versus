import { DECK, applyAction, createGame, legalActions, nextInt, single, toPlayerView } from '@dcv/engine'
import type { GameConfig, GameState } from '@dcv/engine'
import { describe, expect, it } from 'vitest'
import { describeLogEntry, groupRounds } from './log.js'
import { MODES, SOLO_RANKS, soloRank } from './modes.js'
import { CARD_FLIGHT, LIGHTS_UP, asideFromView, eventDuration, heldFromView, memoryFromView, presentBoard, sameBoard, script, toBoard, withReveals } from './presentation.js'

/** The modes' own games, move by move: the script has to land on the board and the hand the view has. */
function follow(config: GameConfig, seed: number) {
  let state: GameState = createGame(seed, config)
  if (state.fountain) {
    // one type of token: four in a line, and the fountain moves
    const bag = state.bag.map(() => single('meat'))
    state = { ...state, bag, pending: [{ kind: 'place', token: single('meat'), fireUpAllowed: true }], log: [] }
  }
  let rng = seed
  let ids = 0
  const nextId = () => `t${++ids}`
  let board = presentBoard(state.board, nextId)
  let memory = memoryFromView(toPlayerView(state, 0))
  const kinds = new Set<string>()
  let snapped = 0
  while (state.phase !== 'ended') {
    const actions = legalActions(state)
    const choice = nextInt(rng, actions.length)
    rng = choice.rng
    const next = applyAction(state, actions[choice.value])
    const view = toPlayerView(next, 0)
    const added = next.log.slice(state.log.length)
    for (const entry of added) expect(describeLogEntry(entry, 0)).not.toMatch(/undefined|\[object/)
    try {
      const played = script(board, added, memory, nextId, state.log.length)
      expect(sameBoard(toBoard(played.board), view.board), JSON.stringify(added)).toBe(true)
      for (const event of played.events) kinds.add(event.kind)
      board = played.board
      memory = { ...played.memory, held: heldFromView(view)?.token ?? played.memory.held }
    } catch (error) {
      if (!(error instanceof Error) || !error.message.startsWith('presentation:')) throw error
      // what the log alone cannot explain snaps to the view: allowed, but it has to be rare
      snapped += 1
      board = presentBoard(view.board, nextId)
      memory = memoryFromView(view)
    }
    state = next
  }
  return { kinds, snapped, steps: state.log.length }
}

describe('the script, over whole games of the modes', () => {
  it.each<GameConfig>([
    { mode: 'fancy', fancies: ['flair', 'taylor'] },
    { mode: 'fancy', fancies: ['precious', 'sterling'] },
    { mode: 'fancy', fancies: ['oracle', 'starburst'] },
    { mode: 'fancy', fancies: ['buddy', 'trinity'] },
    { mode: 'fancy' },
    { mode: 'fountain' },
    { mode: 'fancy-fountain', fancies: ['taylor', 'flair'] },
    { mode: 'solo' },
  ])('$mode $fancies', (config) => {
    const kinds = new Set<string>()
    let snapped = 0
    let steps = 0
    for (let seed = 0; seed < 12; seed++) {
      const game = follow(config, seed)
      for (const kind of game.kinds) kinds.add(kind)
      snapped += game.snapped
      steps += game.steps
    }
    expect(snapped / steps).toBeLessThan(0.01)
    if (config.fancies?.includes('sterling')) expect(kinds).toContain('flip')
    if (config.mode === 'fountain') expect(kinds).toContain('fountain')
  })
})

it('a solo log is a round a turn, though every turn is the same player’s', () => {
  let state = createGame(3, { mode: 'solo' })
  let rng = 1
  while (state.phase !== 'ended') {
    const actions = legalActions(state)
    const choice = nextInt(rng, actions.length)
    rng = choice.rng
    state = applyAction(state, actions[choice.value])
  }
  const turns = state.log.filter((entry) => entry.action.type === 'endTurn').length
  // the last end of turn is followed by the game being over, on a line of its own
  expect(groupRounds(state.log, 0, 1)).toHaveLength(turns + 1)
})

it('a solo score has the best rank it reaches, and none below the first', () => {
  expect(soloRank(39)).toBeNull()
  expect(soloRank(40)).toBe(SOLO_RANKS[0].name)
  expect(soloRank(79)).toBe(SOLO_RANKS[3].name)
  expect(soloRank(117)).toBe(SOLO_RANKS[6].name)
  expect(Object.keys(MODES)).toEqual(['standard', 'fancy', 'fountain', 'fancy-fountain', 'solo'])
})

describe('a Starburst, told a card at a time', () => {
  const meat = single('meat')
  const card = (id: string) => DECK.find((each) => each.id === id)!
  /** The steps the screen takes for one used with this board and this deck, as seat 0 sees them. */
  function steps(board: GameState['board'], first: string, fancies: GameConfig['fancies'] = ['starburst', 'taylor'], seat: 0 | 1 = 0) {
    const start = createGame(4, { mode: 'fancy', fancies })
    const state: GameState = { ...start, current: seat, board, deck: [card(first), ...start.deck.filter((each) => each.id !== first)] }
    const before = toPlayerView(state, 0)
    const next = applyAction(state, { type: 'useFancy', fancy: 'starburst' })
    const view = toPlayerView(next, 0)
    let id = 0
    const nextId = () => `t${++id}`
    const played = script(presentBoard(board, nextId), next.log.slice(state.log.length), memoryFromView(before), nextId, state.log.length)
    const theirs = Array.from({ length: view.opponent.handCount - before.opponent.handCount }, () => null)
    return withReveals(played.events, seat === 0 ? view.you.hand.filter((each) => !before.you.hand.includes(each)) : theirs)
  }
  const line = { '0,0': [meat], '1,0': [meat], '2,0': [meat] }
  const told = (events: ReturnType<typeof steps>) =>
    events.filter((event) => event.kind !== 'coin').map((event) => (event.kind === 'reveal' ? `${event.outcome} ${event.card?.id ?? 'hidden'}` : event.kind))

  it('the card drawn and what completes it, its score, and the one drawn after it', () => {
    const events = steps(line, 'line-meat')
    expect(told(events)).toEqual(['scores line-meat', 'score', expect.stringMatching(/^again (?!hidden)/)])
    const first = events.find((event) => event.kind === 'reveal')
    expect(first?.kind === 'reveal' && first.hexes).toHaveLength(3)
    const score = events.find((event) => event.kind === 'score')
    expect(score?.kind === 'score' && score.revealed).toBe(true)
    // in the order of the log, and each one of its own, for a screen that keys and queues by it
    const order = events.map((event) => event.seq)
    expect([...new Set(order)].sort((a, b) => a - b)).toEqual(order)
  })

  it('a card the board does not complete, to the hand', () => {
    expect(told(steps(line, 'tri-iron'))).toEqual(['kept tri-iron'])
  })

  it('after Sterling’s flip, when there is one', () => {
    expect(steps(line, 'line-meat', ['starburst', 'sterling']).map((event) => event.kind)).toEqual(['coin', 'flip', 'reveal', 'score', 'reveal'])
  })

  it('the opponent’s: the card that scores is shown, the ones for their hand are not', () => {
    expect(told(steps(line, 'line-meat', undefined, 1))).toEqual(['scores line-meat', 'score', 'again hidden'])
    expect(told(steps(line, 'tri-iron', undefined, 1))).toEqual(['kept hidden'])
  })

  it('takes long enough to be read, with less motion as much as with more: longest for the card that lights up in your hand', () => {
    for (const reduced of [false, true]) {
      const [scores, again] = steps(line, 'line-meat').filter((event) => event.kind === 'reveal').map((event) => eventDuration(event, 0, reduced))
      // there, read, lit, and a good second after that
      expect(scores).toBeGreaterThanOrEqual(LIGHTS_UP + 1000)
      expect(again).toBeGreaterThan(CARD_FLIGHT + 500)
    }
  })
})

it('a token in hand when a Taylor is bought waits aside until the other is dealt with', () => {
  const plant = single('plant')
  const start = createGame(4, { mode: 'fancy', fancies: ['taylor', 'flair'] })
  let state: GameState = { ...start, pending: [{ kind: 'place', token: plant, fireUpAllowed: true }] }
  const hand = () => {
    const view = toPlayerView(state, state.current)
    return { held: heldFromView(view)?.token ?? null, aside: asideFromView(view) }
  }
  expect(hand()).toEqual({ held: plant, aside: [] })
  state = applyAction(state, { type: 'useFancy', fancy: 'taylor' })
  // two to choose from, and the first beside the cushion, not on it
  expect(hand()).toEqual({ held: null, aside: [plant] })
  const top = state.pending.at(-1)
  const chosen = top?.kind === 'taylorPick' ? top.tokens[0] : null
  state = applyAction(state, { type: 'taylorPick', index: 0 })
  expect(hand()).toEqual({ held: chosen, aside: [plant] })
  state = applyAction(state, legalActions(state)[0])
  if (state.pending.at(-1)?.kind === 'mayFireUp') {
    expect(hand()).toEqual({ held: null, aside: [plant] })
    state = applyAction(state, { type: 'skipFireUp' })
  }
  expect(hand()).toEqual({ held: plant, aside: [] })
})
