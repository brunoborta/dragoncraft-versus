import { readFileSync } from 'node:fs'
import { defineConfig } from 'vitest/config'

const { version } = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'))

export default defineConfig({
  // the same as apps/web/vite.config.ts gives the game
  define: { __APP_VERSION__: JSON.stringify(version) },
  test: {
    include: ['packages/*/src/**/*.test.ts', 'apps/*/src/**/*.test.{ts,tsx}'],
    // only the browser app wants a DOM; the server's tests run as Node
    environmentMatchGlobs: [['apps/web/**', 'jsdom']],
    // Needed for @testing-library/react's automatic afterEach(cleanup): it only
    // registers itself when it finds a global `afterEach`. Safe for the engine
    // and AI suites too, since every test file there already imports its
    // vitest helpers explicitly rather than relying on the globals.
    globals: true,
  },
})
