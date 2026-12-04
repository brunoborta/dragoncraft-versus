import type { Action } from '@dcv/engine'
import { DEFAULT_TABLE_OPTIONS, ONLINE_MODES } from './messages.js'
import type { ClientMessage, Numbered, OnlineMode, Placed, TableOptions } from './messages.js'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * The options record, or null if it is not one. Every known option must be a
 * boolean when present; a missing one takes its default (an older client),
 * an unknown one is dropped (a newer one).
 */
export function parseTableOptions(value: unknown): TableOptions | null {
  if (!isRecord(value)) return null
  const options = { ...DEFAULT_TABLE_OPTIONS }
  for (const name of Object.keys(DEFAULT_TABLE_OPTIONS) as (keyof TableOptions)[]) {
    const given = value[name]
    if (given === undefined) continue
    if (typeof given !== 'boolean') return null
    options[name] = given
  }
  return options
}

/** A count: a whole number from `least` up, and one JSON can hold exactly. */
const isCount = (value: unknown, least: number): value is number => Number.isSafeInteger(value) && (value as number) >= least

/** The numbers of a message, only those it has; null when one of them is no number. */
function numbersOf(data: Record<string, unknown>): Placed | null {
  const numbers: Placed = {}
  if (data.id !== undefined) {
    if (!isCount(data.id, 1)) return null
    numbers.id = data.id
  }
  if (data.on !== undefined) {
    if (!isCount(data.on, 0)) return null
    numbers.on = data.on
  }
  return numbers
}

/**
 * Shape only. An `action` is checked to be an object with a `type`, no more:
 * whether it is a legal move is the engine's call, made against the real
 * state, and repeating half of that here would be a second rulebook.
 */
export function parseClientMessage(text: string): ClientMessage | null {
  let data: unknown
  try {
    data = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(data)) return null
  const numbers = numbersOf(data)
  if (!numbers) return null
  const id: Numbered = numbers.id === undefined ? {} : { id: numbers.id }

  switch (data.type) {
    case 'create': {
      const message: ClientMessage = { type: 'create' }
      if (data.options !== undefined) {
        const options = parseTableOptions(data.options)
        if (!options) return null
        message.options = options
      }
      if (data.mode !== undefined) {
        if (!ONLINE_MODES.includes(data.mode as OnlineMode)) return null
        message.mode = data.mode as OnlineMode
      }
      return message
    }
    case 'join': {
      if (typeof data.room !== 'string' || data.room.length === 0) return null
      if (data.token !== undefined && typeof data.token !== 'string') return null
      return data.token === undefined
        ? { type: 'join', room: data.room }
        : { type: 'join', room: data.room, token: data.token }
    }
    case 'action': {
      if (!isRecord(data.action) || typeof data.action.type !== 'string') return null
      // the cast is the whole point of the comment above: shape here, legality in the engine
      return { type: 'action', action: data.action as unknown as Action, ...numbers }
    }
    case 'undo':
      return { type: 'undo', ...numbers }
    case 'rematch':
      return { type: 'rematch', ...id }
    case 'forfeit':
      return { type: 'forfeit', ...id }
    case 'leave':
      return { type: 'leave', ...id }
    case 'awake':
      return { type: 'awake', ...id }
    default:
      return null
  }
}
