import { useSyncExternalStore } from 'react'

/**
 * Whether the game makes sound, on this device. Not a table option: it is
 * the player's own, the same in every game, online too, and changeable any
 * time from the settings. On unless turned off.
 */
export type SoundPrefs = {
  /** The sounds of the table: draws, placements, fire-ups, scores, the fuse. */
  effects: boolean
  /** The music of the menu, and of the table. */
  music: boolean
}

export const DEFAULT_SOUND_PREFS: SoundPrefs = { effects: true, music: true }

const KEY = 'dcv:sound'

function storage(): Storage | null {
  try {
    return globalThis.localStorage ?? null
  } catch {
    return null
  }
}

function load(): SoundPrefs {
  try {
    const raw = storage()?.getItem(KEY)
    return { ...DEFAULT_SOUND_PREFS, ...(raw ? (JSON.parse(raw) as Partial<SoundPrefs>) : {}) }
  } catch {
    return { ...DEFAULT_SOUND_PREFS }
  }
}

let current: SoundPrefs = load()
const listeners = new Set<() => void>()

export function soundPrefs(): SoundPrefs {
  return current
}

export function setSoundPrefs(next: SoundPrefs): void {
  current = next
  try {
    storage()?.setItem(KEY, JSON.stringify(next))
  } catch {
    // no storage (private mode): it holds for this visit only
  }
  for (const listener of listeners) listener()
}

/** Read again from storage: for tests, which start each case from a clean one. */
export function reloadSoundPrefs(): void {
  current = load()
  for (const listener of listeners) listener()
}

export function subscribeSoundPrefs(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useSoundPrefs(): SoundPrefs {
  return useSyncExternalStore(subscribeSoundPrefs, soundPrefs, soundPrefs)
}
