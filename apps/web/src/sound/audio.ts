import { useEffect } from 'react'
import { soundPrefs } from './prefs.js'
import { TAKES } from './samples.js'
import { VOICES } from './voices.js'
import type { LoopName, SoundName } from './voices.js'

/*
 * The game's one audio context. A browser lets nothing sound before the
 * player has touched the page, so it is made, or woken, on the first touch or
 * key (`listenForUnlock`); until then a sound asked for is simply not heard.
 * Hidden (another tab, the phone locked), it is put to sleep, and woken when
 * the game is back. Where there is no Web Audio (a test), nothing sounds.
 */
let ctx: AudioContext | null = null
let master: GainNode | null = null
// the recorded takes' way in: scripts/sound.mjs levels them all a little low (for its sharpest clicks'
// sake), and here they are brought back up together, the stand-ins left as they were
let recorded: GainNode | null = null
const RECORDED_GAIN = 1.4 // +3dB
// the recorded takes, decoded once the context is there; until one is, its stand-in plays
const decoded = new Map<SoundName | LoopName, AudioBuffer[]>()

function context(): AudioContext | null {
  if (ctx) return ctx
  const Ctor = globalThis.AudioContext ?? (globalThis as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext
  if (!Ctor) return null
  try {
    ctx = new Ctor()
    master = ctx.createGain()
    master.gain.value = 0.7
    master.connect(ctx.destination)
    recorded = ctx.createGain()
    recorded.gain.value = RECORDED_GAIN
    recorded.connect(master)
    load(ctx)
  } catch {
    ctx = null
  }
  return ctx
}

function load(audio: AudioContext): void {
  for (const [name, urls] of Object.entries(TAKES) as [SoundName | LoopName, string[]][]) {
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
  // not running: suspended, or Safari's "interrupted" (a call, another app's sound)
  if (audio && audio.state !== 'running' && audio.state !== 'closed' && document.visibilityState === 'visible') {
    void audio.resume().then(() => running(audio), () => {
      // refused: the next touch tries again
    })
  } else if (audio?.state === 'running') {
    running(audio)
  }
}

let listening = false
// told of every touch or key: what a browser lets start only then (an <audio>'s play) can try again
const touched = new Set<() => void>()

/** `listener` is told of every touch or key on the page. */
export function onTouch(listener: () => void): () => void {
  touched.add(listener)
  return () => touched.delete(listener)
}

/**
 * Once, as the app starts: the first touch or key lets the game sound; hidden,
 * it sleeps. Every touch after it is listened to as well: a phone can refuse to
 * wake the sound when the game comes back (from another app, the screen
 * unlocked: Safari leaves it "interrupted"), and only a touch can then; until
 * it does, a touch is told it can sound (the music, refused before, tries again).
 */
export function listenForUnlock(): void {
  if (listening || typeof window === 'undefined') return
  listening = true
  const unlock = () => {
    if (ctx?.state !== 'running') wake()
    for (const listener of touched) listener()
  }
  window.addEventListener('pointerdown', unlock, true)
  window.addEventListener('keydown', unlock, true)
  document.addEventListener('visibilitychange', () => {
    if (!ctx) return
    const audio = ctx
    if (document.visibilityState === 'hidden') void audio.suspend()
    else void audio.resume().then(() => running(audio), () => {
      // refused (a phone, back without a touch): the next touch wakes it
    })
  })
}

/** A sound's takes, once decoded: a dragon's fire-up with none of its own takes the one fire-up every dragon shares. */
function takesOf(name: SoundName | LoopName): AudioBuffer[] | undefined {
  const own = decoded.get(name)
  if (own?.length) return own
  if (name.startsWith('fire-') && name !== 'fire-burn') return decoded.get('fire')
  return undefined
}

/**
 * A sound, `delay` ms from now (to land with the animation it goes with),
 * `pitch` semitones up (or down). Silent while the effects are off, before
 * the first touch, or hidden.
 */
export function playSound(name: SoundName, delay = 0, pitch = 0): void {
  if (!soundPrefs().effects) return
  const audio = ctx
  if (!audio || !master || audio.state !== 'running') return
  const at = audio.currentTime + Math.max(0, delay) / 1000
  const takes = takesOf(name)
  if (!takes?.length) {
    VOICES[name]?.(audio, master, at)
    return
  }
  const source = audio.createBufferSource()
  source.buffer = takes[Math.floor(Math.random() * takes.length)]
  // up a semitone is a twelfth of an octave faster: raised, it is a little shorter too
  source.playbackRate.value = 2 ** (pitch / 12)
  source.connect(recorded ?? master)
  source.start(at)
}

const LOOP_IN = 0.3
const LOOP_OUT = 0.4

/**
 * A sound played over and over until the function returned is called; it
 * comes in and goes out softly. If it cannot be heard yet (no touch yet, its
 * takes not in, the effects off), it keeps trying, and starts as soon as it can.
 */
export function loopSound(name: LoopName): () => void {
  let stopped = false
  let stop: (() => void) | null = null
  const start = (): boolean => {
    const audio = ctx
    const takes = decoded.get(name)
    if (!soundPrefs().effects || !audio || audio.state !== 'running' || !takes?.length) return false
    const fade = audio.createGain()
    fade.gain.setValueAtTime(0, audio.currentTime)
    fade.gain.linearRampToValueAtTime(1, audio.currentTime + LOOP_IN)
    const source = audio.createBufferSource()
    source.buffer = takes[Math.floor(Math.random() * takes.length)]
    source.loop = true
    source.connect(fade).connect(recorded ?? master!)
    source.start()
    stop = () => {
      const now = audio.currentTime
      fade.gain.cancelScheduledValues(now)
      fade.gain.setValueAtTime(fade.gain.value, now)
      fade.gain.linearRampToValueAtTime(0, now + LOOP_OUT)
      source.stop(now + LOOP_OUT + 0.05)
    }
    return true
  }
  const retry = start() ? 0 : window.setInterval(() => {
    if (stopped || start()) window.clearInterval(retry)
  }, 500)
  return () => {
    stopped = true
    window.clearInterval(retry)
    stop?.()
  }
}

/** `name` loops for as long as `on` holds (and the component is there). */
export function useLoopSound(name: LoopName, on: boolean): void {
  useEffect(() => {
    if (!on) return
    return loopSound(name)
  }, [name, on])
}
