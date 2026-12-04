import { Rooms } from './rooms.js'
import { startServer } from './server.js'
import { FileStore } from './store.js'

const log = (line: string) => console.log(line)
const port = Number(process.env.PORT ?? 8080)
const allowedOrigins = (process.env.ALLOWED_ORIGINS ?? '')
  .split(',')
  .map((origin) => origin.trim())
  .filter((origin) => origin.length > 0)
/** Where the games are kept. To outlive a deploy it has to be on a disk that does. */
const dataDir = process.env.DATA_DIR ?? 'data'

const store = new FileStore(dataDir, { log })
const rooms = new Rooms({ store, log })
// before anyone can knock: a player back first would be told there is no such room
log(`${rooms.restore()} room(s) back from ${dataDir}`)

startServer({ port, allowedOrigins, rooms, log }).then((server) => {
  if (allowedOrigins.length === 0) console.log('ALLOWED_ORIGINS is empty: accepting any origin')

  for (const signal of ['SIGINT', 'SIGTERM'] as const) {
    process.once(signal, () => {
      console.log(`${signal}: shutting down, ${server.rooms.size} room(s) kept`)
      server.close().then(() => {
        store.close()
        process.exit(0)
      })
    })
  }
})
