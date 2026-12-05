import { describe, expect, it } from 'vitest'
import { APP_VERSION, RELEASES, parseChangelog } from './changelog.js'

describe('parseChangelog', () => {
  it('reads each version with its sections and items, skipping the intro', () => {
    const text = [
      '# Changelog',
      '',
      'Some words about the file.',
      '',
      '## [0.2.0] - 2026-11-05',
      '',
      '### Added',
      '- A Hard opponent.',
      '',
      '### Fixed',
      '- A plant chain.',
      '- Another fix.',
      '',
      '## [0.1.0] - 2026-09-27',
      '### Added',
      '- The first game.',
    ].join('\n')

    expect(parseChangelog(text)).toEqual([
      {
        version: '0.2.0',
        date: '2026-11-05',
        sections: [
          { title: 'Added', items: ['A Hard opponent.'] },
          { title: 'Fixed', items: ['A plant chain.', 'Another fix.'] },
        ],
      },
      { version: '0.1.0', date: '2026-09-27', sections: [{ title: 'Added', items: ['The first game.'] }] },
    ])
  })

  it('reads Windows line endings, and leaves out empty sections and headings that are not versions', () => {
    const text = '## Unreleased\r\n- nothing\r\n## [1.0.0] - 2027-01-01\r\n### Added\r\n### Fixed\r\n- One.\r\n'
    expect(parseChangelog(text)).toEqual([
      { version: '1.0.0', date: '2027-01-01', sections: [{ title: 'Fixed', items: ['One.'] }] },
    ])
  })
})

describe('the shipped changelog', () => {
  it('has the version in package.json at its top, so a bump is never left out of it', () => {
    expect(RELEASES[0].version).toBe(APP_VERSION)
  })

  it('lists every version once, newest first', () => {
    const versions = RELEASES.map((release) => release.version)
    expect(new Set(versions).size).toBe(versions.length)

    const asNumbers = (version: string) => version.split('.').map(Number)
    for (let i = 1; i < versions.length; i++) {
      const [newer, older] = [asNumbers(versions[i - 1]), asNumbers(versions[i])]
      // compare major, then minor, then patch
      const firstDifferent = newer.findIndex((part, at) => part !== older[at])
      expect(newer[firstDifferent]).toBeGreaterThan(older[firstDifferent])
    }
  })
})
