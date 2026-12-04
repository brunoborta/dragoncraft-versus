/**
 * Whole matches on the real server, over real sockets, with everything going
 * wrong that can: connections cut, messages late, twice and out of order, and
 * the server killed under them. On as many cores as there are.
 *
 *   npm run chaos                               100 matches of every mode
 *   npm run chaos -- --matches 1000 --seed 1    the bar: 1,000 of each
 *   npm run chaos -- --modes fancy,fountain --at-once 50
 *   npm run chaos -- --hard 0.2                 more of them played by Hard (2 players in a hundred, otherwise)
 *
 * `--matches` is for each mode, and `--seed` is where the seeds begin: the
 * matches are played `--at-once` (25) to a server, and each of those batches
 * has the next seed. One fails if a player is ever shown anything but what
 * `toPlayerView` says of the server's state for their seat, if the server goes
 * down without being killed, if it never ends, or if its log does not replay
 * to the same bytes. A failure names its seed and the command that has it
 * happen again, and leaves its trace in `chaos-failures/`.
 */
import { build } from 'esbuild'
import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { Worker } from 'node:worker_threads'

const MODES = ['standard', 'fancy', 'fountain', 'fancy-fountain']
const HARD = 0.02

const here = dirname(fileURLToPath(import.meta.url))
const option = (name, fallback) => {
  const at = process.argv.indexOf(`--${name}`)
  return at > 0 ? process.argv[at + 1] : fallback
}
const count = (name, fallback) => {
  const value = Number(option(name, fallback))
  if (Number.isInteger(value) && value >= (name === 'seed' ? 0 : 1)) return value
  console.error(`--${name} has to be a whole number`)
  process.exit(2)
}
const matches = count('matches', 100)
const base = count('seed', 1)
const atOnce = count('at-once', 25)
const jobs = count('jobs', availableParallelism())
const hard = Number(option('hard', HARD))
const modes = option('modes', MODES.join()).split(',')
const unknown = modes.filter((mode) => !MODES.includes(mode))
if (unknown.length > 0) {
  console.error(`${unknown.join()}: not a mode two people play. There is ${MODES.join(', ')}`)
  process.exit(2)
}

const work = mkdtempSync(join(tmpdir(), 'dcv-chaos-'))
const bundle = async (entry, name) => {
  const outfile = join(work, `${name}.cjs`)
  await build({ entryPoints: [join(here, entry)], bundle: true, platform: 'node', format: 'cjs', outfile, logLevel: 'warning' })
  return outfile
}
const host = await bundle('../src/chaos/host.ts', 'host')
const worker = await bundle('chaos-worker.ts', 'worker')
const { FAULTS, MOMENTS } = await import(await bundle('../src/chaos/faults.ts', 'faults'))

const queue = []
for (let from = 0, i = 0; from < matches; from += atOnce, i += 1) {
  for (const mode of modes) queue.push({ mode, seed: base + i, matches: Math.min(atOnce, matches - from), hard, host, dir: join(work, `${mode}-${base + i}`) })
}

const rows = new Map(modes.map((mode) => [mode, { mode, results: [] }]))
const failures = []
const total = matches * modes.length
const started = Date.now()
let done = 0

/** What there is to look at: the trace, what the server logged, and the rooms' logs. */
function keep(result) {
  const { mode, seed } = result.spec
  const folder = resolve('chaos-failures', `${mode}-${seed}`)
  rmSync(folder, { recursive: true, force: true })
  mkdirSync(folder, { recursive: true })
  writeFileSync(join(folder, 'trace.txt'), `${result.trace.join('\n')}\n`)
  writeFileSync(join(folder, 'server.txt'), `${result.serverLog.join('\n')}\n`)
  writeFileSync(join(folder, 'failures.json'), `${JSON.stringify(result.failures, null, 2)}\n`)
  cpSync(result.spec.dir, join(folder, 'rooms'), { recursive: true })
  return folder
}

function report(result) {
  const { mode, seed, matches: size } = result.spec
  if (result.failures.length === 0) return
  const folder = keep(result)
  for (const { kind, match, at, what } of result.failures) {
    failures.push({ mode, seed, kind })
    console.error(`FAILED ${mode}, seed ${seed}, ${match === null ? 'the whole batch' : `match ${match}`}, ${(at / 1000).toFixed(3)} s in: ${kind}: ${what}`)
  }
  console.error(`  again: npm run chaos -- --modes ${mode} --seed ${seed} --matches ${size} --at-once ${size}${hard === HARD ? '' : ` --hard ${hard}`}`)
  console.error(`  trace: ${relative(process.cwd(), folder)}`)
}

await Promise.all(
  Array.from({ length: Math.min(jobs, queue.length) }, async () => {
    const thread = new Worker(worker)
    for (let spec = queue.shift(); spec; spec = queue.shift()) {
      const result = await new Promise((resolve, reject) => {
        thread.removeAllListeners()
        thread.once('message', resolve)
        thread.once('error', reject)
        thread.postMessage(spec)
      })
      report(result)
      rmSync(spec.dir, { recursive: true, force: true })
      const { trace, serverLog, ...rest } = result
      rows.get(spec.mode).results.push(rest)
      done += spec.matches
      console.log(`${done}/${total} matches, ${Math.round((Date.now() - started) / 1000)} s, ${failures.length} failure(s)`)
    }
    await thread.terminate()
  }),
)
rmSync(work, { recursive: true, force: true })

const sum = (values) => values.reduce((all, value) => all + value, 0)
const of = (results, what) => sum(results.map((result) => result[what]))
const named = (results, what, name) => sum(results.map((result) => result[what][name] ?? 0))
const failed = (mode, kind) => failures.filter((each) => each.mode === mode && each.kind === kind).length

/** Counts by name down the side, modes across. */
function table(title, what, names) {
  console.log(`\n${title}`)
  const lines = names.map((name) => {
    const counts = modes.map((mode) => named(rows.get(mode).results, what, name))
    return [name, { ...Object.fromEntries(modes.map((mode, i) => [mode, counts[i]])), ...(modes.length > 1 ? { total: sum(counts) } : {}) }]
  })
  console.table(Object.fromEntries(lines))
  return lines.filter(([, counts]) => sum(Object.values(counts)) === 0).map(([name]) => name)
}

const all = [...rows.values()].map(({ mode, results }) => [
  mode,
  {
    matches: sum(results.map((result) => result.spec.matches)),
    'ended with a result': of(results, 'finished'),
    desyncs: failed(mode, 'desync'),
    crashes: failed(mode, 'crash'),
    'no result': failed(mode, 'no result'),
    'replays that differ': failed(mode, 'replay'),
    'wrong answers': failed(mode, 'wrong answer'),
    'games played, rematches too': of(results, 'games'),
    'replayed from the log to the same bytes': of(results, 'replayed'),
    'moves, takebacks and turns run out': of(results, 'moves'),
    'messages carried': of(results, 'messages'),
    'views held against the server’s': of(results, 'held'),
    'full checks of a player who has had it all': of(results, 'agreed'),
    'hours on their clock': Math.round(of(results, 'hours')),
  },
])
// turned on its side: a line to each count, a column to each mode
console.log()
console.table(Object.fromEntries(Object.keys(all[0][1]).map((name) => [name, Object.fromEntries(all.map(([mode, counts]) => [mode, counts[name]]))])))
table('How they ended', 'results', ['played to the end', 'given up', 'lost by being away'])
table('Who played', 'levels', ['easy', 'medium', 'hard'])
const never = table('Done to them', 'faults', FAULTS)
never.push(...table('What was going on when a player came back with their token', 'cameBack', MOMENTS))
never.push(...table('What each match was in the middle of when the server was killed', 'killedIn', MOMENTS))
if (never.length > 0) console.log(`\nNever happened in this run: ${never.join('; ')}`)

const finished = sum([...rows.values()].map(({ results }) => of(results, 'finished')))
console.log(
  failures.length > 0 || finished !== total
    ? `\n${failures.length} FAILURE(S), ${finished} of ${total} matches ended with a result. Seeds: ${[...new Set(failures.map(({ mode, seed }) => `${mode} ${seed}`))].join(', ')}`
    : `\n${total} matches from seed ${base}: no desync, no crash, every one ended with a result and every log replays to the same bytes`,
)
process.exit(failures.length > 0 || finished !== total ? 1 : 0)
