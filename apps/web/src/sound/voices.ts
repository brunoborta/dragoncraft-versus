import type { DragonType } from '@dcv/engine'

/**
 * Stand-in sounds, made on the spot with Web Audio: no file to load, nothing
 * licensed. Each is a few oscillators and a little noise, enough to hear what
 * happened and when. They are to be replaced one by one by recorded ones; the
 * names stay, so whatever plays them does not change.
 */
export type SoundName =
  | 'draw'
  | 'place'
  | 'stack'
  | `fire-${DragonType}`
  | 'move'
  | 'swap'
  | 'pick'
  | 'score'
  | 'scoreTheirs'
  | 'coin'
  | 'turn'
  | 'undo'
  | 'burst'
  | 'win'
  | 'lose'
  // recorded only: before its takes are in, nothing is heard
  | 'select'
  | 'card'
  | 'fire'
  | 'click'
  | 'play'
  | 'menu-cards'

/** Played over and over while something lasts, recorded only (src/sound/audio.ts's loopSound). */
export type LoopName = 'fire-burn' | 'fuse-burn' | 'fuse'

/** Plays at `at` (the context's clock, in seconds) into `out`. */
type Voice = (ctx: AudioContext, out: AudioNode, at: number) => void

/** A tone with a quick attack and an exponential fall: the building block. */
function tone(
  ctx: AudioContext,
  out: AudioNode,
  at: number,
  { freq, to, type = 'sine', gain = 0.3, length = 0.2, attack = 0.005 }: {
    freq: number
    to?: number
    type?: OscillatorType
    gain?: number
    length?: number
    attack?: number
  },
): void {
  const osc = ctx.createOscillator()
  const amp = ctx.createGain()
  osc.type = type
  osc.frequency.setValueAtTime(freq, at)
  if (to) osc.frequency.exponentialRampToValueAtTime(to, at + length)
  amp.gain.setValueAtTime(0.0001, at)
  amp.gain.exponentialRampToValueAtTime(gain, at + attack)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + length)
  osc.connect(amp).connect(out)
  osc.start(at)
  osc.stop(at + length + 0.02)
}

/** A burst of filtered noise: rustles, thuds, whooshes. */
function noise(
  ctx: AudioContext,
  out: AudioNode,
  at: number,
  { length = 0.15, gain = 0.3, filter = 'bandpass', freq = 1200, to, q = 1 }: {
    length?: number
    gain?: number
    filter?: BiquadFilterType
    freq?: number
    to?: number
    q?: number
  },
): void {
  const frames = Math.ceil(ctx.sampleRate * length)
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate)
  const data = buffer.getChannelData(0)
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1
  const source = ctx.createBufferSource()
  source.buffer = buffer
  const shape = ctx.createBiquadFilter()
  shape.type = filter
  shape.Q.value = q
  shape.frequency.setValueAtTime(freq, at)
  if (to) shape.frequency.exponentialRampToValueAtTime(to, at + length)
  const amp = ctx.createGain()
  amp.gain.setValueAtTime(gain, at)
  amp.gain.exponentialRampToValueAtTime(0.0001, at + length)
  source.connect(shape).connect(amp).connect(out)
  source.start(at)
}

const fire = (freq: number, type: OscillatorType, rustle: number): Voice => (ctx, out, at) => {
  noise(ctx, out, at, { length: 0.45, gain: 0.25, freq: rustle, to: rustle * 3, q: 0.7 })
  tone(ctx, out, at, { freq, to: freq * 2, type, gain: 0.12, length: 0.35, attack: 0.04 })
}

export const VOICES: Partial<Record<SoundName, Voice>> = {
  // out of the bag: a cloth rustle rising
  draw: (ctx, out, at) => noise(ctx, out, at, { length: 0.22, gain: 0.2, freq: 900, to: 2600, q: 0.8 }),
  // a wooden token set down
  place: (ctx, out, at) => {
    tone(ctx, out, at, { freq: 180, to: 90, type: 'triangle', gain: 0.45, length: 0.12 })
    noise(ctx, out, at, { length: 0.05, gain: 0.2, filter: 'lowpass', freq: 1800 })
  },
  // set on another: a higher clack
  stack: (ctx, out, at) => {
    tone(ctx, out, at, { freq: 420, to: 260, type: 'triangle', gain: 0.4, length: 0.09 })
    tone(ctx, out, at + 0.04, { freq: 360, to: 220, type: 'triangle', gain: 0.25, length: 0.08 })
  },
  'fire-bread': fire(220, 'triangle', 700),
  'fire-crystal': (ctx, out, at) => {
    noise(ctx, out, at, { length: 0.35, gain: 0.15, freq: 3000, to: 6000 })
    for (const [i, freq] of [1320, 1760, 2640].entries()) tone(ctx, out, at + i * 0.06, { freq, gain: 0.1, length: 0.4 })
  },
  'fire-iron': (ctx, out, at) => {
    noise(ctx, out, at, { length: 0.4, gain: 0.25, filter: 'highpass', freq: 3500 })
    tone(ctx, out, at, { freq: 620, type: 'square', gain: 0.06, length: 0.3 })
  },
  'fire-meat': fire(140, 'sawtooth', 500),
  'fire-plant': fire(330, 'sine', 1100),
  'fire-potion': (ctx, out, at) => {
    for (let i = 0; i < 5; i++) tone(ctx, out, at + i * 0.07, { freq: 300 + i * 90, to: 600 + i * 120, gain: 0.12, length: 0.08 })
  },
  // slid across the board
  move: (ctx, out, at) => noise(ctx, out, at, { length: 0.3, gain: 0.18, freq: 500, to: 1400, q: 1.5 }),
  swap: (ctx, out, at) => {
    noise(ctx, out, at, { length: 0.25, gain: 0.15, freq: 1400, to: 500, q: 1.5 })
    noise(ctx, out, at + 0.12, { length: 0.25, gain: 0.15, freq: 500, to: 1400, q: 1.5 })
  },
  pick: (ctx, out, at) => tone(ctx, out, at, { freq: 880, to: 1320, gain: 0.15, length: 0.15 }),
  // a card claimed: a bright rising chord
  score: (ctx, out, at) => {
    for (const [i, freq] of [523, 659, 784, 1047].entries()) tone(ctx, out, at + i * 0.07, { freq, type: 'triangle', gain: 0.18, length: 0.5 })
  },
  // the opponent's: the same, lower and quieter
  scoreTheirs: (ctx, out, at) => {
    for (const [i, freq] of [392, 494, 587].entries()) tone(ctx, out, at + i * 0.07, { freq, type: 'triangle', gain: 0.1, length: 0.4 })
  },
  coin: (ctx, out, at) => {
    tone(ctx, out, at, { freq: 1568, type: 'square', gain: 0.07, length: 0.08 })
    tone(ctx, out, at + 0.07, { freq: 2093, type: 'square', gain: 0.07, length: 0.25 })
  },
  turn: (ctx, out, at) => tone(ctx, out, at, { freq: 660, to: 440, gain: 0.12, length: 0.25 }),
  undo: (ctx, out, at) => noise(ctx, out, at, { length: 0.25, gain: 0.15, freq: 2200, to: 600, q: 1.2 }),
  // the fuse's end: a pop and a boom
  burst: (ctx, out, at) => {
    noise(ctx, out, at, { length: 0.6, gain: 0.5, filter: 'lowpass', freq: 2500, to: 120 })
    tone(ctx, out, at, { freq: 110, to: 40, gain: 0.5, length: 0.5 })
  },
  win: (ctx, out, at) => {
    for (const [i, freq] of [523, 659, 784, 1047, 1319].entries()) tone(ctx, out, at + i * 0.12, { freq, type: 'triangle', gain: 0.2, length: 0.7 })
  },
  lose: (ctx, out, at) => {
    for (const [i, freq] of [392, 349, 311, 262].entries()) tone(ctx, out, at + i * 0.18, { freq, type: 'triangle', gain: 0.16, length: 0.6 })
  },
}
