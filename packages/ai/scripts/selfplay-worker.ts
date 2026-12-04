import { parentPort } from 'node:worker_threads'
import { playMode } from '../src/playMode.js'

parentPort!.on('message', ({ mode, levels, seed }) => {
  const started = performance.now()
  try {
    const { state: _, ...game } = playMode(mode, levels, seed)
    parentPort!.postMessage({ mode, levels, game, ms: performance.now() - started })
  } catch (error) {
    parentPort!.postMessage({ mode, levels, seed, error: error instanceof Error ? error.message : String(error) })
  }
})
