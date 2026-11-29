import { soundPrefs } from './prefs.js'
import { TAKES } from './samples.js'
import { VOICES } from './voices.js'
import type { SoundName } from './voices.js'

/*
 * The game's one audio context. A browser lets nothing sound before the
 * player has touched the page, so it is made, or woken, on the first touch or
 * key (`listenForUnlock`); until then a sound asked for is simply not heard.
 * Hidden (another tab, the phone locked), it is put to sleep, and woken when
 * the game is back. Where there is no Web Audio (a test), nothing sounds.
 */
let ctx: AudioContext | null = null
let master: GainNode | null = null
// the recorded takes, decoded once the context is there; until one is, its stand-in plays
const decoded = new Map<SoundName, AudioBuffer[]>()

function context(): AudioContext | null {
  if (ctx) return ctx
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = 0.7
    master.connect(ctx.destination)
    load(ctx)
  } catch {
    ctx = null
  }
  return ctx
}

function load(audio: AudioContext): void {
  for (const [name, urls] of Object.entries(TAKES) as [SoundName, string[]][]) {
    void Promise.all(
      urls.map((url) =>
        fetch(url)
          .then((response) => response.arrayBuffer())
          .then((bytes) => audio.decodeAudioData(bytes)),
      ),
    )
      .then((buffers) => decoded.set(name, buffers))
      .catch(() => {
        // not loaded (offline, a codec missing): the stand-in it is
      })
  }
}

// told whenever the game can sound: unlocked by a first touch, or back from hidden
const ready = new Set<(audio: AudioContext) => void>()

/** `listener` is told each time the game can sound, and at once if it already can. */
export function onAudioReady(listener: (audio: AudioContext) => void): () => void {
  ready.add(listener)
  if (ctx?.state === 'running') listener(ctx)
  return () => ready.delete(listener)
}

function running(audio: AudioContext): void {
  for (const listener of ready) listener(audio)
}

function wake(): void {
  const audio = context()
  if (audio && audio.state === 'suspended' && document.visibilityState === 'visible') {
    void audio.resume().then(() => running(audio))
  } else if (audio?.state === 'running') {
    running(audio)
  }
}

let listening = false

/** Once, as the app starts: the first touch or key lets the game sound; hidden, it sleeps. */
export function listenForUnlock(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const unlock = () => {
    wake()
    if (ctx?.state === 'running') {
      window.removeEventListener('pointerdown', unlock, true)
      window.removeEventListener('keydown', unlock, true)
    }
  }
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('keydown', unlock, true)
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    const audio = ctx
    if (document.visibilityState === 'hidden') void audio.suspend()
    else void audio.resume().then(() => running(audio))
  })
}

/**
 * A sound, `delay` ms from now (to land with the animation it goes with).
 * Silent while the effects are off, before the first touch, or hidden.
 */
export function playSound(name: SoundName, delay = 0): void {
  if (!soundPrefs().effects) return
  const audio = ctx
  if (!audio || !master || audio.state !== 'running') return
  const at = audio.currentTime + Math.max(0, delay) / 1000
  const takes = decoded.get(name)
  if (!takes?.length) {
    VOICES[name](audio, master, at)
    return
  }
  const source = audio.createBufferSource()
  source.buffer = takes[Math.floor(Math.random() * takes.length)]
  source.connect(master)
  source.start(at)
}
