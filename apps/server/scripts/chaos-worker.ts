import { parentPort } from 'node:worker_threads'
import { Batch } from '../src/chaos/batch.js'
import type { BatchSpec } from '../src/chaos/batch.js'

parentPort!.on('message', async (spec: BatchSpec) => parentPort!.postMessage(await new Batch(spec).run()))
