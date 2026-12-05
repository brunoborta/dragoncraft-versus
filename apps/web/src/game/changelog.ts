/**
 * The changelog, read from CHANGELOG.md at the repo's root: one file for
 * GitHub and for the scroll on the front door. Its format is kept simple:
 *
 *   ## [0.9.0] - 2026-12-04
 *   ### Added
 *   - Fancy, Fountain and Solo modes
 *
 * Anything else (the intro above the first version, blank lines) is skipped.
 */
import raw from '../../../../CHANGELOG.md?raw'

export type ChangeSection = { title: string; items: string[] }
export type Release = { version: string; date: string; sections: ChangeSection[] }

const RELEASE_HEADING = /^\[(.+?)\]\s+-\s+(\S+)/

/** One version's block, without its `## `: the heading line, then its sections. */
function parseRelease(block: string): Release | null {
  const [heading, ...lines] = block.split('\n')
  const match = heading.match(RELEASE_HEADING)
  if (!match) return null
  const [, version, date] = match

  // walk the lines: a `### ` starts a section, a `- ` adds to the one open
  const sections: ChangeSection[] = []
  for (const line of lines.map((text) => text.trim())) {
    if (line.startsWith('### ')) {
      sections.push({ title: line.slice(4), items: [] })
    } else if (line.startsWith('- ') && sections.length > 0) {
      sections[sections.length - 1].items.push(line.slice(2))
    }
  }
  return { version, date, sections: sections.filter((section) => section.items.length > 0) }
}

/** Every release in the text, newest first, as the file lists them. */
export function parseChangelog(text: string): Release[] {
  return text
    .replace(/\r\n/g, '\n')
    .split(/^## /m)
    .slice(1) // what comes before the first version is the file's intro
    .map(parseRelease)
    .filter((release): release is Release => release !== null)
}

export const RELEASES: Release[] = parseChangelog(raw)

/** The version this build was made from, out of package.json (vite.config's `define`). */
export const APP_VERSION: string = __APP_VERSION__
