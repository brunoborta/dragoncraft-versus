/**
 * The game's recorded sounds, from the originals kept in designs/sound (not
 * in git, like the art's) to small mono MP3s in apps/web/src/assets/sound.
 * Each of the game's sounds (src/sound/voices.ts names them) may have a few
 * takes, `place-1.mp3`, `place-2.mp3`…: one is picked at random each time,
 * so a sound heard often never repeats exactly. A sound with no file here
 * keeps its stand-in, made on the spot.
 *
 *   node apps/web/scripts/sound.mjs
 *
 * Needs ffmpeg on the PATH.
 */
import { execFileSync } from 'node:child_process'
import { mkdirSync, readdirSync, rmSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const SOURCE = join(root, 'designs/sound')
const OUT = join(root, 'apps/web/src/assets/sound')

/** Each sound of the game, and its takes: Kenney's Casino Audio (CC0). */
const TAKES = {
  // a hand in the bag
  draw: ['kenney-casino/dice-grab-1.ogg', 'kenney-casino/dice-grab-2.ogg'],
  // a token set down on the board, and on another
  place: ['kenney-casino/chip-lay-1.ogg', 'kenney-casino/chip-lay-2.ogg', 'kenney-casino/chip-lay-3.ogg'],
  stack: ['kenney-casino/chips-stack-1.ogg', 'kenney-casino/chips-stack-2.ogg', 'kenney-casino/chips-stack-3.ogg'],
  // tokens pushed about
  move: ['kenney-casino/chips-handle-1.ogg', 'kenney-casino/chips-handle-2.ogg'],
  swap: ['kenney-casino/chips-handle-3.ogg', 'kenney-casino/chips-handle-4.ogg'],
  // the crystal's pick: the kept token onto the cushion
  pick: ['kenney-casino/chips-collide-2.ogg'],
  coin: ['kenney-casino/chips-collide-1.ogg', 'kenney-casino/chips-collide-3.ogg'],
  // the turn handed over
  turn: ['kenney-casino/card-place-1.ogg', 'kenney-casino/card-place-2.ogg'],
  undo: ['kenney-casino/card-slide-1.ogg', 'kenney-casino/card-slide-2.ogg'],
}

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
for (const [name, takes] of Object.entries(TAKES)) {
  takes.forEach((take, i) => {
    const out = join(OUT, `${name}-${i + 1}.mp3`)
    execFileSync('ffmpeg', [
      '-v', 'error', '-y', '-i', join(SOURCE, take),
      // the silence before the sound is cut: it is heard the moment it is asked for
      '-af', 'silenceremove=start_periods=1:start_threshold=-50dB',
      '-ac', '1', '-ar', '44100', '-b:a', '96k', out,
    ])
  })
}
console.log(readdirSync(OUT).join('\n'))

/*
 * The music, both from Pixabay (Pixabay Content License).
 *  - menu: "Celtic Winds" by Psychronic. It ends in its own fade; only the
 *    silence after it is cut, so it loops straight back in.
 *  - game (a game, the tutorial): "Ancient Celtic Epic Soundtrack 03" by
 *    vjgalaxy. It opens softly but ends loud, so its last 4s are faded: looped,
 *    it goes back into its own soft opening.
 */
const MUSIC_OUT = join(root, 'apps/web/src/assets/music')
const MUSIC = {
  menu: ['psychronic-celtic-winds-439101.mp3', 'silenceremove=start_periods=1:start_threshold=-50dB,atrim=end=194.1'],
  game: ['vjgalaxy-ancient-celtic-epic-soundtrack-03-532270.mp3', 'silenceremove=start_periods=1:start_threshold=-50dB,afade=t=out:st=194.3:d=4'],
}
rmSync(MUSIC_OUT, { recursive: true, force: true })
mkdirSync(MUSIC_OUT, { recursive: true })
for (const [name, [file, filters]] of Object.entries(MUSIC)) {
  execFileSync('ffmpeg', [
    '-v', 'error', '-y', '-i', join(SOURCE, file),
    '-af', filters,
    '-ac', '2', '-ar', '44100', '-b:a', '128k', join(MUSIC_OUT, `${name}.mp3`),
  ])
  console.log(`music/${name}.mp3`)
}
