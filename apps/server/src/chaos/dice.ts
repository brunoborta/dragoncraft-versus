import { nextInt, seedFrom } from '@dcv/engine'

/** Chance, all of it out of one number: thrown the same, it falls the same. */
export class Dice {
  private rng: number

  constructor(private readonly seed: string) {
    this.rng = seedFrom(seed)
  }

  /** Dice of their own, that fall the same however often these are thrown. */
  of(what: string): Dice {
    return new Dice(`${this.seed}/${what}`)
  }

  /** A whole number, 0 up to `count`, without it. */
  below(count: number): number {
    const drawn = nextInt(this.rng, count)
    this.rng = drawn.rng
    return drawn.value
  }

  between(from: number, to: number): number {
    return from + this.below(to - from + 1)
  }

  chance(share: number): boolean {
    return this.below(1_000_000) < share * 1_000_000
  }

  pick<T>(from: readonly T[]): T {
    return from[this.below(from.length)]
  }

  /** A wait that is short far more often than long, `mean` on the whole. */
  wait(mean: number): number {
    return Math.round(-Math.log(1 - this.below(1_000_000) / 1_000_000) * mean)
  }
}
