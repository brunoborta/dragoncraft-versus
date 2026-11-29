/**
 * A playground for choosing the game's sounds (temporary: to be deleted once
 * they are chosen). Serves a page that lists every file in designs/sound,
 * each one played at the level scripts/sound.mjs would bring it to. On the
 * page, each of the game's sounds gets its takes, a cut of each, and a trim.
 * The choices are saved in designs/sound/sounds.json, which sound.mjs reads.
 *
 *   npm run sounds   (then http://localhost:5199)
 */
import { spawnSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, relative, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const root = join(here, '../../..')
const SOURCE = join(root, 'designs/sound')
const MUSIC = join(root, 'apps/web/src/assets/music')
const CHOICES = join(SOURCE, 'sounds.json')
const PORT = 5199

// what the game has today (sound.mjs's TAKES), the start before anything is saved
const k = (name) => ({ file: `kenney-casino/${name}.ogg`, start: 0, end: null })
const DEFAULT = {
  slots: {
    draw: { trim: 0, takes: [k('dice-grab-1'), k('dice-grab-2')] },
    place: { trim: 0, takes: [k('chip-lay-1'), k('chip-lay-2'), k('chip-lay-3')] },
    stack: { trim: 0, takes: [k('chips-stack-1'), k('chips-stack-2'), k('chips-stack-3')] },
    move: { trim: 0, takes: [k('chips-handle-1'), k('chips-handle-2')] },
    swap: { trim: 0, takes: [k('chips-handle-3'), k('chips-handle-4')] },
    pick: { trim: 0, takes: [k('chips-collide-2')] },
    coin: { trim: 0, takes: [k('chips-collide-1'), k('chips-collide-3')] },
    turn: { trim: 0, takes: [k('card-place-1'), k('card-place-2')] },
    undo: { trim: 0, takes: [k('card-slide-1'), k('card-slide-2')] },
  },
  // as sound.mjs has them
  music: {
    menu: { file: 'psychronic-celtic-winds-439101.mp3', start: 0, end: 194.74, fade: 0, trim: 0 },
    game: { file: 'vjgalaxy-ancient-celtic-epic-soundtrack-03-532270.mp3', start: 0, end: null, fade: 4, trim: 0 },
  },
}
// a file this big is a track: listed with the music, not with the sounds
const TRACK_SIZE = 2_000_000

// what sound.mjs measures a track by: its loudness (LUFS) once cut and faded, the silence before it gone
const loudnessCache = new Map()
function loudness(source, { start = 0, end = null, fade = 0 }) {
  const key = JSON.stringify([source, start, end, fade])
  if (loudnessCache.has(key)) return loudnessCache.get(key)
  const probe = spawnSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', source], { encoding: 'utf8' })
  const length = (end ?? Number(probe.stdout.trim())) - start
  const filters = [`atrim=start=${start}${end == null ? '' : `:end=${end}`}`, 'asetpts=PTS-STARTPTS']
  if (fade > 0) filters.push(`afade=t=out:st=${Math.max(0, length - fade).toFixed(3)}:d=${fade}`)
  filters.push('silenceremove=start_periods=1:start_threshold=-50dB', 'ebur128')
  const run = spawnSync('ffmpeg', ['-hide_banner', '-i', source, '-af', filters.join(','), '-f', 'null', '-'], { encoding: 'utf8' })
  const value = Number([...run.stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].at(-1)?.[1])
  const result = { lufs: value, length: Number(probe.stdout.trim()) }
  loudnessCache.set(key, result)
  return result
}

const AUDIO = new Set(['.mp3', '.ogg', '.wav', '.m4a', '.flac', '.aac'])
const TYPES = { '.html': 'text/html; charset=utf-8', '.mp3': 'audio/mpeg', '.ogg': 'audio/ogg', '.wav': 'audio/wav', '.m4a': 'audio/mp4', '.flac': 'audio/flac', '.aac': 'audio/aac' }

function list(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return list(path)
    return AUDIO.has(extname(entry.name).toLowerCase()) ? [relative(SOURCE, path).split(sep).join('/')] : []
  })
}

function inside(base, path) {
  const full = resolve(base, path)
  return full.startsWith(resolve(base) + sep) ? full : null
}

function send(res, status, type, body) {
  res.writeHead(status, { 'content-type': type, 'cache-control': 'no-store' })
  res.end(body)
}

function file(res, path) {
  if (!path || !existsSync(path) || !statSync(path).isFile()) return send(res, 404, 'text/plain', 'not found')
  send(res, 200, TYPES[extname(path).toLowerCase()] ?? 'application/octet-stream', readFileSync(path))
}

createServer((req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`)
  const path = decodeURIComponent(url.pathname)
  if (req.method === 'GET' && path === '/') return file(res, join(here, 'sound-lab.html'))
  if (req.method === 'GET' && path === '/files') {
    // music is chosen elsewhere: the long tracks are left out of the library
    const files = list(SOURCE).filter((name) => statSync(join(SOURCE, name)).size < TRACK_SIZE)
    return send(res, 200, 'application/json', JSON.stringify(files))
  }
  if (req.method === 'GET' && path.startsWith('/src/')) return file(res, inside(SOURCE, path.slice(5)))
  // a take as sound.mjs will cut it and speed it up (the pitch kept), as a WAV
  if (req.method === 'GET' && path === '/render') {
    const source = inside(SOURCE, url.searchParams.get('file') ?? '')
    if (!source || !existsSync(source)) return send(res, 404, 'text/plain', 'not found')
    const start = Number(url.searchParams.get('start') ?? 0)
    const end = url.searchParams.get('end')
    const tempo = Number(url.searchParams.get('tempo') ?? 1)
    const filters = [
      `atrim=start=${start}${end ? `:end=${Number(end)}` : ''}`,
      'asetpts=PTS-STARTPTS',
      `atempo=${Math.min(4, Math.max(0.5, tempo))}`,
    ].join(',')
    const run = spawnSync('ffmpeg', ['-v', 'error', '-i', source, '-af', filters, '-ac', '1', '-f', 'wav', '-'], { maxBuffer: 64 * 1024 * 1024 })
    if (run.status !== 0) return send(res, 500, 'text/plain', String(run.stderr))
    return send(res, 200, 'audio/wav', run.stdout)
  }
  if (req.method === 'GET' && path.startsWith('/music/')) return file(res, inside(MUSIC, path.slice(7)))
  if (req.method === 'GET' && path === '/tracks') {
    const files = list(SOURCE).filter((name) => statSync(join(SOURCE, name)).size >= TRACK_SIZE)
    return send(res, 200, 'application/json', JSON.stringify(files))
  }
  if (req.method === 'GET' && path === '/loudness') {
    const source = inside(SOURCE, url.searchParams.get('file') ?? '')
    if (!source || !existsSync(source)) return send(res, 404, 'text/plain', 'not found')
    const end = url.searchParams.get('end')
    const result = loudness(source, {
      start: Number(url.searchParams.get('start') ?? 0),
      end: end ? Number(end) : null,
      fade: Number(url.searchParams.get('fade') ?? 0),
    })
    return send(res, 200, 'application/json', JSON.stringify(result))
  }
  if (req.method === 'GET' && path === '/sounds.json') {
    const chosen = existsSync(CHOICES) ? JSON.parse(readFileSync(CHOICES, 'utf8')) : DEFAULT
    // a choice saved before the music had its place takes the music as it is
    return send(res, 200, 'application/json', JSON.stringify({ ...chosen, music: { ...DEFAULT.music, ...chosen.music } }))
  }
  if (req.method === 'POST' && path === '/sounds.json') {
    let body = ''
    req.on('data', (chunk) => (body += chunk))
    req.on('end', () => {
      try {
        writeFileSync(CHOICES, JSON.stringify(JSON.parse(body), null, 2) + '\n')
        send(res, 200, 'text/plain', 'saved')
      } catch (error) {
        send(res, 400, 'text/plain', String(error))
      }
    })
    return
  }
  if (req.method === 'POST' && path === '/build') {
    const run = spawnSync(process.execPath, [join(here, 'sound.mjs')], { encoding: 'utf8' })
    return send(res, run.status === 0 ? 200 : 500, 'text/plain', run.stdout + run.stderr)
  }
  send(res, 404, 'text/plain', 'not found')
}).listen(PORT, () => console.log(`sound lab: http://localhost:${PORT}`))
