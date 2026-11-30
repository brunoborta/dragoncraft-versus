import { FUSE_MS, TURN_MS } from '@dcv/protocol'
import { render } from '@testing-library/react'
import { useRef } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fuseBurnt, TurnFuse } from './TurnFuse.js'

describe('fuseBurnt', () => {
  it('is unlit until the last stretch of the turn, then burns through it to the end', () => {
    expect(fuseBurnt(TURN_MS)).toBe(0)
    expect(fuseBurnt(FUSE_MS)).toBe(0)
    expect(fuseBurnt(FUSE_MS / 2)).toBeCloseTo(0.5)
    expect(fuseBurnt(0)).toBe(1)
    expect(fuseBurnt(-500)).toBe(1)
  })

  it('goes all the way round a turn shorter than that: someone away again has 15s', () => {
    expect(fuseBurnt(15_000, 15_000)).toBe(0)
    expect(fuseBurnt(7_500, 15_000)).toBeCloseTo(0.5)
    expect(fuseBurnt(0, 15_000)).toBe(1)
    // given its whole time back by a touch, it is out
    expect(fuseBurnt(TURN_MS - 5_000, TURN_MS)).toBe(0)
  })
})

describe('TurnFuse', () => {
  afterEach(() => vi.restoreAllMocks())

  // online the first view already has a clock, so the fuse comes in with the board, in one commit
  // (outside StrictMode, as built: its second run of the effects hid this in development)
  it('finds the board when it comes in with it', () => {
    Object.defineProperty(SVGElement.prototype, 'getScreenCTM', {
      configurable: true,
      value: () => ({ a: 4, b: 0, c: 0, d: 4, e: 200, f: 250 }),
    })
    function Table() {
      const area = useRef<HTMLDivElement>(null)
      return (
        <div className="board-area" ref={area}>
          <svg className="board" />
          <TurnFuse clock={{ seat: 0, deadline: performance.now() + TURN_MS, totalMs: TURN_MS }} area={area} />
        </div>
      )
    }
    const { container } = render(<Table />)
    expect(container.querySelector('.turn-fuse')).not.toBeNull()
  })
})
