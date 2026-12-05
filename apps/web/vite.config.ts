import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { defineConfig } from 'vite'

/** The game's version is the repo's: the root package.json, bumped with each release. */
const { version } = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'))

/**
 * The built site is served from a subpath on GitHub Pages, but the dev server
 * stays at the root — the URL you open on a phone over the LAN is just the
 * host, with nothing to remember after it.
 */
export default defineConfig(({ command }) => ({
  base: command === 'build' ? '/dragoncraft-versus/' : '/',
  plugins: [react()],
  define: { __APP_VERSION__: JSON.stringify(version) },
}))
