/**
 * The game's recorded sounds, from the originals kept in designs/sound (not
 * in git, like the art's) to small mono MP3s in apps/web/src/assets/sound.
 * Each of the game's sounds (src/sound/voices.ts names them) may have a few
 * takes, `place-1.mp3`, `place-2.mp3`…: one is picked at random each time,
 * so a sound heard often never repeats exactly. A sound with no file here
 * keeps its stand-in, made on the spot.
 *
 * Every take is brought to the same loudness on the way (see LEVEL), then
 * moved up or down on purpose by its sound's TRIM: the originals, wherever
 * they come from and however loud they were recorded, are never touched, and
 * a new one comes in level with the rest. It prints what it measured and
 * what it did.
 *
 *   node apps/web/scripts/sound.mjs
 *
 * Needs ffmpeg on the PATH.
 */
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = join(dirname(fileURLToPath(import.meta.url)), '../../..')
const SOURCE = join(root, 'designs/sound')
const OUT = join(root, 'apps/web/src/assets/sound')

/** Each sound of the game, and its takes: Kenney's Casino Audio (CC0). */
let TAKES = {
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

/*
 * The level every take is brought to. A sound is measured by its loudest
 * 50ms, in RMS (its power, near enough to what is heard as loud): the usual
 * measure, LUFS, needs 400ms of sound at least, and a token set down is over
 * in a tenth of that. Brought up, a sharp click may then peak over full
 * scale; a limiter takes those peaks down, and only those. Taking them down
 * takes a little of its loudness too, so each take is measured once made and
 * made again with the difference made up. The ceiling leaves room for the
 * MP3, whose peaks come out a little over what went in.
 */
const LEVEL = -26 // dBFS, the loudest 50ms: low enough for a sharp click to reach it without its peaks crushed
const CEILING = -1.5 // dBFS, no peak above it before the MP3

/*
 * Each sound moved off the level on purpose, in dB: what matters most is
 * heard over the rest, what comes often or by the way sits under it. Set by
 * ear, playing; a sound not here stays on the level.
 */
let TRIM = {}

/*
 * What was chosen in the playground (scripts/sound-lab.mjs), where there is
 * one: for each sound, its takes, each cut to a part of its file (start and
 * end, in seconds), and its trim. It stands in for TAKES and TRIM above.
 */
const CHOICES = join(SOURCE, 'sounds.json')
const CUTS = {}
// each sound played faster (its pitch kept), where it was asked: 1.5 is half as fast again
const TEMPO = {}
// how far a sound moves in pitch at each step, in semitones: the game reads it (src/sound/samples.ts)
const STEPS = {}
if (existsSync(CHOICES)) {
  const { slots } = JSON.parse(readFileSync(CHOICES, 'utf8'))
  TAKES = {}
  TRIM = {}
  for (const [name, { trim = 0, tempo = 1, step = 0, takes = [] }] of Object.entries(slots)) {
    if (!takes.length) continue
    TAKES[name] = takes.map((take) => take.file)
    takes.forEach((take, i) => (CUTS[`${name}-${i + 1}`] = take))
    if (trim) TRIM[name] = trim
    if (tempo !== 1) TEMPO[name] = tempo
    if (step) STEPS[name] = step
  }
}

/** The part of a take kept (all of it, or the cut chosen for it), at its speed. */
function cut(name, i) {
  const take = CUTS[`${name}-${i + 1}`]
  const filters = []
  if (take && (take.start || take.end != null)) {
    filters.push(`atrim=start=${take.start ?? 0}${take.end == null ? '' : `:end=${take.end}`}`, 'asetpts=PTS-STARTPTS')
  }
  if (TEMPO[name]) filters.push(`atempo=${TEMPO[name]}`)
  return filters.join(',') || 'anull'
}

/** What ffmpeg's astats says of a file: its loudest 50ms (RMS) and its peak, in dBFS. */
function measure(file, filters) {
  const run = spawnSync('ffmpeg', [
    '-hide_banner', '-i', file,
    '-af', `${filters},astats=metadata=0:length=0.05:measure_perchannel=none:measure_overall=RMS_peak+Peak_level`,
    '-f', 'null', '-',
  ], { encoding: 'utf8' })
  const read = (label) => Number(run.stderr.match(new RegExp(`${label} dB: (-?[\\d.]+|-inf)`))?.[1])
  return { loud: read('RMS peak'), peak: read('Peak level') }
}

function ffmpeg(args) {
  const run = spawnSync('ffmpeg', ['-v', 'error', '-y', ...args], { encoding: 'utf8' })
  if (run.status !== 0) throw new Error(run.stderr)
}

const round = (db) => (db >= 0 ? '+' : '') + db.toFixed(1)

// the silence before the sound is cut: it is heard the moment it is asked for
const TRIM_START = 'silenceremove=start_periods=1:start_threshold=-50dB'

rmSync(OUT, { recursive: true, force: true })
mkdirSync(OUT, { recursive: true })
const report = []
for (const [name, takes] of Object.entries(TAKES)) {
  takes.forEach((take, i) => {
    const source = join(SOURCE, take)
    const kept = `${cut(name, i)},${TRIM_START}`
    const { loud } = measure(source, kept)
    if (!Number.isFinite(loud)) throw new Error(`${take}: nothing heard in it`)
    const wanted = LEVEL + (TRIM[name] ?? 0)
    const file = `${name}-${i + 1}.mp3`
    const make = (gain) =>
      ffmpeg([
        '-i', source,
        '-af', `${kept},volume=${gain.toFixed(2)}dB,alimiter=limit=${10 ** (CEILING / 20)}:attack=1:release=50:level=disabled`,
        '-ac', '1', '-ar', '44100', '-b:a', '96k', join(OUT, file),
      ])
    let gain = wanted - loud
    make(gain)
    // what the limiter took, made up (once more is enough: what it takes then is a fraction of a dB)
    gain += wanted - measure(join(OUT, file), 'anull').loud
    make(gain)
    const made = measure(join(OUT, file), 'anull')
    report.push({ file, from: take, was: round(loud), gain: round(gain), now: round(made.loud), peak: round(made.peak) })
  })
}
console.table(report)
writeFileSync(join(OUT, 'steps.json'), JSON.stringify(STEPS, null, 2) + '\n')

/*
 * The music, both from Pixabay (Pixabay Content License), each brought to the
 * same loudness, here measured as music is (LUFS, over the whole track); how
 * loud each plays under the table's sounds is src/sound/music.ts's to say.
 *  - menu: "Celtic Winds" by Psychronic. It ends in its own fade; only the
 *    silence after it is cut, so it loops straight back in.
 *  - game (a game, the tutorial): "Ancient Celtic Epic Soundtrack 03" by
 *    vjgalaxy. It opens softly but ends loud, so its last 4s are faded: looped,
 *    it goes back into its own soft opening.
 */
const MUSIC_LEVEL = -16 // LUFS
// a gentle compressor, slow to act: the music's swells come down, its quiet stays as it was
const MUSIC_EVEN = 'acompressor=threshold=-26dB:ratio=3:attack=80:release=1200:knee=6'
const MUSIC_OUT = join(root, 'apps/web/src/assets/music')
/*
 * Each track: its file, the part kept (start and end, in seconds of the
 * file), a fade over its last seconds, and its trim (dB off MUSIC_LEVEL).
 * What was chosen in the playground stands in for these, where there is one.
 */
let MUSIC = {
  menu: { file: 'psychronic-celtic-winds-439101.mp3', start: 0, end: 194.74, fade: 0, trim: 0 },
  game: { file: 'vjgalaxy-ancient-celtic-epic-soundtrack-03-532270.mp3', start: 0, end: null, fade: 4, trim: 0 },
}
if (existsSync(CHOICES)) {
  const { music: chosen } = JSON.parse(readFileSync(CHOICES, 'utf8'))
  if (chosen) MUSIC = { ...MUSIC, ...chosen }
}

/** A track's length in its file, in seconds. */
function duration(file) {
  const run = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file], { encoding: 'utf8' })
  return Number(run.stdout.trim())
}

/** The part of a track kept, faded at its end, evened out, the silence before it cut. */
function musicFilters(file, { start = 0, end = null, fade = 0 }) {
  const length = (end ?? duration(file)) - start
  const filters = [`atrim=start=${start}${end == null ? '' : `:end=${end}`}`, 'asetpts=PTS-STARTPTS']
  if (fade > 0) filters.push(`afade=t=out:st=${Math.max(0, length - fade).toFixed(3)}:d=${fade}`)
  // evened out: its loud swells brought down towards the rest, so it lies under the table's sounds as a steady bed
  filters.push(MUSIC_EVEN)
  filters.push(TRIM_START)
  return filters.join(',')
}

/** A track's loudness over its whole length, in LUFS. */
function loudness(file, filters) {
  const run = spawnSync('ffmpeg', ['-hide_banner', '-i', file, '-af', `${filters},ebur128`, '-f', 'null', '-'], { encoding: 'utf8' })
  const all = [...run.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)]
  return Number(all.at(-1)?.[1])
}

rmSync(MUSIC_OUT, { recursive: true, force: true })
mkdirSync(MUSIC_OUT, { recursive: true })
const music = []
for (const [name, track] of Object.entries(MUSIC)) {
  const source = join(SOURCE, track.file)
  const filters = musicFilters(source, track)
  const was = loudness(source, filters)
  const gain = MUSIC_LEVEL + (track.trim ?? 0) - was
  const out = join(MUSIC_OUT, `${name}.mp3`)
  ffmpeg([
    '-i', source,
    '-af', `${filters},volume=${gain.toFixed(2)}dB,alimiter=limit=${10 ** (CEILING / 20)}:level=disabled`,
    '-ac', '2', '-ar', '44100', '-b:a', '128k', out,
  ])
  music.push({ file: `music/${name}.mp3`, from: track.file, was: round(was), gain: round(gain), now: round(loudness(out, 'anull')) })
}
console.table(music)
console.log(readdirSync(OUT).filter((name) => name.endsWith('.mp3')).length, 'sound files,', music.length, 'tracks')
