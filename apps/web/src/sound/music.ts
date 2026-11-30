import { useEffect } from 'react'
import gameTrack from '../assets/music/game.mp3'
import menuTrack from '../assets/music/menu.mp3'
import { onAudioReady, onTouch } from './audio.js'
import { soundPrefs, subscribeSoundPrefs } from './prefs.js'

/*
 * The game's music, both from Pixabay (Pixabay Content License), cut in
 * scripts/sound.mjs:
 *  - the menu's: "Celtic Winds" by Psychronic;
 *  - the table's, in a game and in the tutorial: "Ancient Celtic Epic
 *    Soundtrack 03" by vjgalaxy, its end faded so it loops back into its own
 *    soft opening.
 *
 * Each streams from an <audio> element (three minutes decoded whole would be
 * tens of MB) routed through the game's audio context, so it starts with the
 * first touch like every sound, and its volume can be faded, which an
 * <audio>'s own volume cannot do on an iPhone. Only one plays at a time: the
 * one asked for last by a screen still on. Two can be on at once (a game
 * waits, paused, under the menu that opens it): the menu's plays, and as it
 * goes the game's takes over.
 */
export type Track = 'menu' | 'game'

/** How loud the music plays, the same for both tracks: low and steady, under the sounds of the table. */
export const MUSIC_VOLUME = 0.18

const TRACKS: Record<Track, { url: string; volume: number }> = {
  // both come out of scripts/sound.mjs at one loudness, evened out: here a bed under the table's sounds
  menu: { url: menuTrack, volume: MUSIC_VOLUME },
  game: { url: gameTrack, volume: MUSIC_VOLUME },
}
const FADE_IN = 1.5
const FADE_OUT = 0.8

type Player = { element: HTMLAudioElement; gain: GainNode; stopTimer: ReturnType<typeof setTimeout> | null }

const players = new Map<Track, Player>()
// the screens on that asked for music, the last asked last: the last one's plays
const claims: { track: Track }[] = []
let wanted: Track | null = null
let current: AudioContext | null = null

function player(audio: AudioContext, track: Track): Player {
  const made = players.get(track)
  if (made) return made
  const element = new Audio(TRACKS[track].url)
  element.loop = true
  element.preload = 'auto'
  const gain = audio.createGain()
  gain.gain.value = 0
  audio.createMediaElementSource(element).connect(gain).connect(audio.destination)
  const next = { element, gain, stopTimer: null }
  players.set(track, next)
  return next
}

function fade(audio: AudioContext, node: GainNode, to: number, seconds: number): void {
  const now = audio.currentTime
  node.gain.cancelScheduledValues(now)
  node.gain.setValueAtTime(node.gain.value, now)
  node.gain.linearRampToValueAtTime(to, now + seconds)
}

function play(audio: AudioContext): void {
  if (!wanted || !soundPrefs().music || document.visibilityState !== 'visible') return
  const track = player(audio, wanted)
  if (track.stopTimer) clearTimeout(track.stopTimer)
  track.stopTimer = null
  void track.element.play().catch(() => {
    // refused (no touch yet after all): the next one will try again
  })
  fade(audio, track.gain, TRACKS[wanted].volume, FADE_IN)
}

function stop(track: Track): void {
  const playing = players.get(track)
  if (!playing) return
  fade(playing.gain.context as AudioContext, playing.gain, 0, FADE_OUT)
  if (playing.stopTimer) clearTimeout(playing.stopTimer)
  playing.stopTimer = setTimeout(() => playing.element.pause(), FADE_OUT * 1000 + 50)
}

if (typeof window !== 'undefined') {
  onAudioReady((audio) => {
    current = audio
    play(audio)
  })
  // hidden, it stops where it is; back, it goes on from there
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') for (const { element } of players.values()) element.pause()
    else if (current) play(current)
  })
  // a phone that refused it (back from another app with no touch yet): a touch starts it again
  onTouch(() => {
    if (current && wanted && players.get(wanted)?.element.paused) play(current)
  })
  subscribeSoundPrefs(() => {
    if (!soundPrefs().music) for (const track of players.keys()) stop(track)
    else if (current) play(current)
  })
}

/** While the component that calls it is on screen, `track` plays (once the game may sound). */
export function useMusic(track: Track): void {
  useEffect(() => {
    const claim = { track }
    claims.push(claim)
    settle()
    return () => {
      claims.splice(claims.indexOf(claim), 1)
      settle()
    }
  }, [track])
}

/** The last claim's track plays; whatever played before it, if other, fades out. */
function settle(): void {
  const next = claims.at(-1)?.track ?? null
  if (next === wanted) return
  if (wanted) stop(wanted)
  wanted = next
  if (current) play(current)
}
