import { createContext, useContext } from 'react'
import type { ReactNode } from 'react'
import { CHOSEN_ART } from './chosen.js'
import type { MaplePose } from './poses.js'

export type GameResult = 'win' | 'lose' | 'draw'

/** Everything raster the game draws, as URLs. */
export type ArtSet = {
  bg: string
  /** The same painting, small and blurred, behind dialogs. */
  bgOverlay: string
  bag: string
  /** The emblem over the end screen, one per result. Null until that art exists: then a drawn one. */
  crest: Record<GameResult, string | null>
  /** The cushion a drawn token waits on, per side. Null until that art exists: then a drawn dish. */
  plate: { you: string | null; opponent: string | null }
  avatarYou: string
  avatarOpponent: string
  /** The tutorial's teacher: a bust per pose, and his round seat at the top of the table. */
  maple: Record<MaplePose, string>
  mapleAvatar: string
  stone: string
  parchment: string
  coin: string
  /** Gold dust kicked up where a token lands. */
  puff: string
  /** The end screen's pieces (designs/art/win-lose/). */
  gameOver: GameOverArt
}

export type GameOverArt = {
  /** The frame, its title ribbon and close button painted on, its window clear. */
  frame: string
  /** Opaque where the frame's window is, for the result's colour to be painted through. */
  fill: string
  /** The ring a dragon is shown in, with the ribbon its name is written on. */
  ring: string
  /** Opaque where that ribbon's cloth is, for the side's colour. */
  cloth: string
  /** The capsule the total sits in. */
  badge: string
  button: { gold: string; parchment: string }
  /** A blank card, fanned to show how many were scored. */
  card: string
  /** The star the total is counted in. */
  star: string
  /** What a card was worth, as a tile of that many stars. */
  worth: Record<2 | 3, string>
}

const ArtContext = createContext<ArtSet>(CHOSEN_ART)

/**
 * The game reads its art from here and never imports an image itself, so a
 * test or a preview can hand it a different set. The game itself never sets a
 * provider and gets the chosen set.
 */
export function ArtProvider({ art, children }: { art: ArtSet; children: ReactNode }) {
  return <ArtContext.Provider value={art}>{children}</ArtContext.Provider>
}

export function useArt(): ArtSet {
  return useContext(ArtContext)
}

/**
 * The CSS custom properties a screen sets on its root, so the stylesheet can
 * paint backgrounds and surfaces with the art without importing it.
 */
export function artStyle(art: ArtSet): Record<string, string> {
  return {
    '--art-bg': `url("${art.bg}")`,
    '--art-overlay': `url("${art.bgOverlay}")`,
    '--art-parchment': `url("${art.parchment}")`,
  }
}

/**
 * Puts the art's CSS variables on everything inside it. `display: contents`
 * keeps it out of the layout; custom properties still inherit through it.
 */
export function ArtScope({ children }: { children: ReactNode }) {
  const art = useArt()
  return (
    <div className="art-scope" style={artStyle(art)}>
      {children}
    </div>
  )
}
