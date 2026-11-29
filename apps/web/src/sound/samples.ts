import type { SoundName } from './voices.js'

/**
 * The recorded takes of each sound (scripts/sound.mjs makes them): files
 * named `<sound>-<n>.mp3`, gathered here by sound. A sound with none keeps
 * its stand-in.
 */
const files = import.meta.glob<string>('../assets/sound/*.mp3', { eager: true, query: '?url', import: 'default' })

export const TAKES: Partial<Record<SoundName, string[]>> = {}
for (const [path, url] of Object.entries(files)) {
  const name = path.match(/\/([a-z-]+?)-\d+\.mp3$/)?.[1] as SoundName | undefined
  if (name) (TAKES[name] ??= []).push(url)
}
