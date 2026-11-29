import type { LoopName, SoundName } from './voices.js'

/**
 * The recorded takes of each sound (scripts/sound.mjs makes them): files
 * named `<sound>-<n>.mp3`, gathered here by sound. A sound with none keeps
 * its stand-in.
 */
const files = import.meta.glob<string>('../assets/sound/*.mp3', { eager: true, query: '?url', import: 'default' })

export const TAKES: Partial<Record<SoundName | LoopName, string[]>> = {}
for (const [path, url] of Object.entries(files)) {
  const name = path.match(/\/([A-Za-z-]+?)-\d+\.mp3$/)?.[1] as SoundName | LoopName | undefined
  if (name) (TAKES[name] ??= []).push(url)
}

/*
 * How far some sounds are moved in pitch, in semitones, each step (scripts/sound.mjs
 * writes it from the playground's choices): the menu's cards a step higher
 * for each menu deeper. Not there, nothing moves.
 */
const steps = import.meta.glob<Partial<Record<SoundName, number>>>('../assets/sound/steps.json', { eager: true, import: 'default' })
export const STEPS: Partial<Record<SoundName, number>> = Object.values(steps)[0] ?? {}
