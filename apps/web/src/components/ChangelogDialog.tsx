import { RELEASES } from '../game/changelog.js'
import type { Release } from '../game/changelog.js'
import { CrossIcon } from './icons.js'

/** "2026-12-04" as "4 Dec 2026", read as a date and not shifted by the device's time zone. */
function formatDate(isoDate: string): string {
  const [year, month, day] = isoDate.split('-').map(Number)
  if (!year || !month || !day) return isoDate
  const date = new Date(Date.UTC(year, month - 1, day))
  return date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })
}

function ReleaseNotes({ release }: { release: Release }) {
  return (
    <article className="changelog-release" aria-labelledby={`release-${release.version}`}>
      <h3 id={`release-${release.version}`} className="changelog-version">
        <span>v{release.version}</span>
        <time dateTime={release.date}>{formatDate(release.date)}</time>
      </h3>
      {release.sections.map((section) => (
        <section key={section.title} className="changelog-section">
          <h4>{section.title}</h4>
          <ul>
            {section.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
    </article>
  )
}

/**
 * What changed in each version, newest first: the scroll on the front door.
 * Unrolled on parchment, like the game's other written things.
 */
export function ChangelogDialog({ onClose }: { onClose: () => void }) {
  return (
    <div className="modal-backdrop menu-backdrop" onClick={onClose}>
      <section
        className="modal changelog"
        role="dialog"
        aria-modal="true"
        aria-label="What’s new"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <h2>What’s new</h2>
          <button type="button" className="modal-close" onClick={onClose} aria-label="Close what’s new">
            <CrossIcon />
          </button>
        </div>
        <div className="changelog-list">
          {RELEASES.map((release) => (
            <ReleaseNotes key={release.version} release={release} />
          ))}
        </div>
      </section>
    </div>
  )
}
