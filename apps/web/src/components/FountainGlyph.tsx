import { HEX_SIZE, hexPoints } from '../geometry.js'

/** A little smaller than its space, so the stone shows round it. */
const POINTS = hexPoints({ q: 0, r: 0 }, 0.8)

/**
 * The fountain from above: a stone basin, its water and the spout in the
 * middle — a stand-in until it has art. Centred on (0, 0) at the board's own
 * scale, where a token is about as wide, so it is the same piece on its space,
 * on a cushion and on its way between them.
 */
export function FountainGlyph() {
  return (
    <g className="fountain-glyph">
      <polygon className="fountain-foot" points={POINTS} transform="translate(0 1)" />
      <polygon className="fountain-rim" points={POINTS} />
      <circle className="fountain-water" r={HEX_SIZE * 0.52} />
      <circle className="fountain-ripple" r={HEX_SIZE * 0.4} />
      {[0, 60, 120, 180, 240, 300].map((angle) => (
        <path key={angle} className="fountain-drop" d="M0 -3.9 C 0.9 -3.1 0.7 -2.3 0 -2.3 C -0.7 -2.3 -0.9 -3.1 0 -3.9 Z" transform={`rotate(${angle})`} />
      ))}
      <circle className="fountain-spout" r={HEX_SIZE * 0.17} />
      <circle className="fountain-spout-top" r={HEX_SIZE * 0.08} />
    </g>
  )
}
