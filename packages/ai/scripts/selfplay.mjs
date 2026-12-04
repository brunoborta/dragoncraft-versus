/**
 * Whole games of every mode by every level, on as many cores as there are.
 *
 *   npm run selfplay                          each mode: 400 games by Easy, 400 by Medium, 200 by Hard
 *   npm run selfplay -- --games 50            as many by every level: fewer, for a quick look
 *   npm run selfplay -- --modes solo --levels easy,medium
 *   npm run selfplay -- --against hard,medium one level against another, seats alternating
 *
 * A game fails if a level picks a move that was not offered, if it never ends,
 * or if the same seed and moves do not replay to the same bytes. Any failure
 * names its seed and makes the command fail.
 */
import { build } from 'esbuild'
import { rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const here = dirname(fileURLToPath(import.meta.url))
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : fallback
}
/** Hard takes some seventy times as long over a game as the others do. */
const GAMES = { easy: 400, medium: 400, hard: 200 }
const asked = option('games', null)
const gamesOf = (pair) => (asked ? Number(asked) : Math.min(...pair.map((level) => GAMES[level])))
const from = Number(option('from', '0'))
const modes = option('modes', 'fancy,fountain,fancy-fountain,solo').split(',')
const levels = option('levels', 'easy,medium,hard').split(',')
const against = option('against', null)?.split(',')

const bundle = join(tmpdir(), `dcv-selfplay-${process.pid}.mjs`)
await build({ entryPoints: [join(here, 'selfplay-worker.ts')], bundle: true, platform: 'node', format: 'esm', outfile: bundle, logLevel: 'warning' })

const pairings = against ? [against] : levels.map((level) => [level, level])
const queue = modes.flatMap((mode) =>
  pairings.flatMap((pair) =>
    // against another level, each goes first in half of them
    Array.from({ length: gamesOf(pair) }, (_, i) => ({ mode, levels: against && i % 2 ? [pair[1], pair[0]] : pair, seed: from + i, pair })),
  ),
)
// the slow ones first, so that no core is left finishing alone
queue.sort((a, b) => Number(b.pair.includes('hard')) - Number(a.pair.includes('hard')))

const rows = new Map()
const failures = []
const total = queue.length
let done = 0
const started = Date.now()

await Promise.all(
  Array.from({ length: Math.min(availableParallelism(), total) }, async () => {
    const worker = new Worker(bundle)
    for (let job = queue.shift(); job; job = queue.shift()) {
      const result = await new Promise((resolve, reject) => {
        worker.removeAllListeners()
        worker.once('message', resolve)
        worker.once('error', reject)
        worker.postMessage(job)
      })
      done += 1
      const name = `${job.mode} ${job.pair.join('-')}`
      const row = rows.get(name) ?? { mode: job.mode, pair: job.pair, games: 0, steps: 0, ms: 0, scores: [], wins: [0, 0, 0], fountains: [], turns: 0, ends: {}, coins: {} }
      rows.set(name, row)
      if (result.error) {
        failures.push(result.error)
        console.error(`FAILED ${result.error}`)
      } else {
        const { game } = result
        row.games += 1
        row.steps += game.steps
        row.ms += result.ms
        row.fountains.push(game.fountains)
        row.turns += game.turns
        if (game.end) row.ends[game.end] = (row.ends[game.end] ?? 0) + 1
        row.scores.push(...game.scores)
        // the first of the pair's wins, the second's, draws
        const swapped = job.levels[0] !== job.pair[0]
        row.wins[game.result === 'draw' ? 2 : Number(game.result) ^ Number(swapped)] += 1
        for (const [what, count] of Object.entries(game.coins)) row.coins[what] = (row.coins[what] ?? 0) + count
      }
      if (process.stdout.isTTY || done % 50 === 0 || done === total) {
        console.log(`${done}/${total} games, ${Math.round((Date.now() - started) / 1000)}s, ${failures.length} failed`)
      }
    }
    await worker.terminate()
  }),
)
rmSync(bundle, { force: true })

/** The score a share of the games stayed at or under: 0.5 is the middle one. */
const quantile = (values, share) => [...values].sort((a, b) => a - b)[Math.min(values.length - 1, Math.floor(values.length * share))]
const mean = (values) => values.reduce((sum, value) => sum + value, 0) / Math.max(1, values.length)
console.log()
console.table(
  [...rows.values()]
    .sort((a, b) => modes.indexOf(a.mode) - modes.indexOf(b.mode))
    .map((row) => ({
      mode: row.mode,
      players: row.mode === 'solo' ? row.pair[0] : row.pair.join(' v '),
      games: row.games,
      'won-lost-drawn': `${row.wins[0]}-${row.wins[1]}-${row.wins[2]}`,
      'average score': mean(row.scores).toFixed(1),
      middle: quantile(row.scores, 0.5),
      'top tenth from': quantile(row.scores, 0.9),
      best: Math.max(...row.scores),
      moves: Math.round(row.steps / row.games),
      'fountain/game': mean(row.fountains).toFixed(1),
      'coins spent on, a game': Object.entries(row.coins)
        .map(([what, count]) => `${what} ${(count / row.games).toFixed(1)}`)
        .join(', '),
      's/game': (row.ms / row.games / 1000).toFixed(2),
    })),
)
const solo = [...rows.values()].filter((row) => row.mode === 'solo' && row.games > 0)
if (solo.length > 0) {
  // a solo game is won by claiming all six, whatever the score: so how far each level gets is worth its own look
  console.log('\nSolo, game by game:')
  console.table(
    solo.map((row) => ({
      player: row.pair[0],
      'turns a game': (row.turns / row.games).toFixed(1),
      ...Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((n) => [`${n} claimed`, row.fountains.filter((count) => count === n).length])),
      '40 points or more': row.scores.filter((score) => score >= 40).length,
      'ended by': Object.entries(row.ends)
        .map(([end, count]) => `${end} ${count}`)
        .join(', '),
    })),
  )
}
console.log(failures.length ? `${failures.length} of ${total} games FAILED` : `${total} games, no illegal move, none endless, every replay identical`)
process.exit(failures.length ? 1 : 0)
