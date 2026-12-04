import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { Batch } from './batch.js'
import type { BatchResult } from './batch.js'

/*
 * A few matches of the harness itself, so that it cannot rot unseen. The bar
 * is `npm run chaos -- --matches 1000`, and takes the better part of an hour.
 */

let dir: string
beforeAll(async () => {
  dir = mkdtempSync(join(tmpdir(), 'dcv-chaos-test-'))
  const host = fileURLToPath(new URL('host.ts', import.meta.url))
  await build({ entryPoints: [host], bundle: true, platform: 'node', format: 'cjs', outfile: join(dir, 'host.cjs'), logLevel: 'warning' })
}, 30_000)
afterAll(() => rmSync(dir, { recursive: true, force: true }))

const run = (seed: number, name: string): Promise<BatchResult> =>
  new Batch({ mode: 'fancy-fountain', seed, matches: 3, hard: 0, host: join(dir, 'host.cjs'), dir: join(dir, name) }).run()

describe('the chaos harness', () => {
  it('plays matches to their end through everything that goes wrong, and the same again from the same seed', async () => {
    const [first, second, other] = await Promise.all([run(3, 'a'), run(3, 'b'), run(4, 'c')])
    for (const { failures, finished, games, replayed, faults } of [first, other]) {
      expect(failures).toEqual([])
      expect(finished).toBe(3)
      expect(replayed).toBe(games)
      const killed = Object.entries(faults).filter(([fault]) => fault.startsWith('server killed'))
      expect(killed.reduce((sum, [, count]) => sum + count, 0)).toBeGreaterThan(0)
    }
    expect(second.trace).toEqual(first.trace)
    expect(second.digest).toBe(first.digest)
    expect(other.digest).not.toBe(first.digest)
  }, 180_000)
})
