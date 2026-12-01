/**
 * The art the game ships, as processed by `apps/web/scripts/art.mjs` from the
 * sources in `designs/art/`. Chosen on 2026-11-10 from an A/B of each asset;
 * the foliage for the board corners was dropped altogether.
 */
import avatarOpponent from '../assets/art/avatar-opponent.webp'
import avatarYou from '../assets/art/avatar-you.webp'
import bag from '../assets/art/bag.webp'
import bg from '../assets/art/bg-game.webp'
import bgOverlay from '../assets/art/bg-overlay.webp'
import coin from '../assets/art/coin.webp'
import puff from '../assets/art/dust-puff.webp'
import gameOverBadge from '../assets/art/gameover-badge.webp'
import gameOverGold from '../assets/art/gameover-button-gold.webp'
import gameOverParchment from '../assets/art/gameover-button-parchment.webp'
import gameOverCard from '../assets/art/gameover-card.webp'
import gameOverFill from '../assets/art/gameover-frame-fill.webp'
import gameOverFrame from '../assets/art/gameover-frame.webp'
import gameOverCloth from '../assets/art/gameover-ring-cloth.webp'
import gameOverRing from '../assets/art/gameover-ring.webp'
import gameOverStar from '../assets/art/gameover-star.webp'
import gameOverWorth2 from '../assets/art/gameover-worth-2.webp'
import gameOverWorth3 from '../assets/art/gameover-worth-3.webp'
import parchment from '../assets/art/tex-parchment.webp'
import stone from '../assets/art/tex-stone.webp'
import type { ArtSet } from './ArtContext.js'
import { MAPLE_POSES } from './poses.js'
import type { MaplePose } from './poses.js'

/**
 * Art that may not exist yet. A glob matches nothing rather than failing the
 * build, so the game runs without it and picks it up once it is processed.
 */
const optional = import.meta.glob(['../assets/art/crest-*.webp', '../assets/art/plate-*.webp'], {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>
const maybe = (name: string) => optional[`../assets/art/${name}.webp`] ?? null

/** Professor Maple: every pose `art.mjs` made, by name. */
const mapleArt = import.meta.glob('../assets/art/maple-*.webp', {
  eager: true,
  query: '?url',
  import: 'default',
}) as Record<string, string>
const maplePose = (name: string) => mapleArt[`../assets/art/maple-${name}.webp`]
const maple = Object.fromEntries(MAPLE_POSES.map((pose) => [pose, maplePose(pose)])) as Record<MaplePose, string>

export const CHOSEN_ART: ArtSet = {
  bg,
  bgOverlay,
  bag,
  crest: { win: maybe('crest-win'), lose: maybe('crest-lose'), draw: maybe('crest-draw') },
  plate: { you: maybe('plate-you'), opponent: maybe('plate-opponent') },
  avatarYou,
  avatarOpponent,
  maple,
  mapleAvatar: maplePose('avatar'),
  stone,
  parchment,
  coin,
  puff,
  gameOver: {
    frame: gameOverFrame,
    fill: gameOverFill,
    ring: gameOverRing,
    cloth: gameOverCloth,
    badge: gameOverBadge,
    button: { gold: gameOverGold, parchment: gameOverParchment },
    card: gameOverCard,
    star: gameOverStar,
    worth: { 2: gameOverWorth2, 3: gameOverWorth3 },
  },
}
