# Changelog

Every version of Dragoncraft Versus, newest first. The game reads this file
too: the scroll on the front door shows it.

Versions follow [Semantic Versioning](https://semver.org): while the game is
in beta it stays at 0.x, a minor version for something new to play and a
patch for fixes and small things. Each version has a git tag (`v0.9.0`, ...).

The format: a `## [version] - date` heading, then `### Added`, `### Changed`
or `### Fixed`, each with a list of `- ` lines.

## [0.9.1] - 2026-12-05

### Added
- A scroll on the front door opens this changelog.
- The game's version is written under the scroll.

## [0.9.0] - 2026-12-04

### Added
- New modes: Fancy (eight fancy dragons drafted before the game), Fountain (a fountain on the board with its cards laid open) and Fancy Fountain, both at once.
- Solo: play alone for a score, with its own ranks.
- The computer plays every mode, at every level.

### Changed
- Play's windows reworked: Solo first, then Vs. Computer and Vs. Player. Against the computer you pick the difficulty, then turn Fancy and Fountain on or off.
- New pictures on the menu cards.

### Fixed
- An online game survives the server restarting: both players come back to it, and the turn's clock waits.
- A message sent twice over a bad connection is only acted on once.

## [0.8.0] - 2026-12-02

### Added
- Sound and music: draws, placements, coins, fire-ups, scores and the fuse are all heard, over a quiet music bed.
- Each card scored in a turn sounds a step higher than the one before.
- A painted end screen: each dragon in its ring, its name on a ribbon, the totals counted up.
- Join and Create open through a portal.

### Changed
- The end of a game goes back to the main menu.
- Back in the menu goes one window back, onto the card you picked.

### Fixed
- Sound comes back with a tap on phones that held it back.
- The other side's fire-up burns on while its ability waits.
- The turn's fuse shows online.

## [0.7.0] - 2026-11-28

### Added
- The front door comes alive: the painting moves, the logo drops in and Play catches fire.
- Play's choices are dealt as cards.
- A token firing up bursts into flames in its ability's colour; the plant's vine grows across the board.
- Every online turn has a 3 minute clock. In its last 30 seconds a fuse burns round the board, and when it runs out the turn is played for you.
- A debug panel against the computer.

### Fixed
- A fire-up through a plant is shown before the draws it caused.

## [0.6.0] - 2026-11-24

### Added
- The tutorial: Professor Maple teaches the game in chapters, with Back and Next.
- A warm-up game against Professor Maple.
- The computer is named by its level: Easy AI, Medium AI or Hard AI.

### Changed
- Buttons that act are pills; choices are tiles.

## [0.5.0] - 2026-11-20

### Added
- Undo online, one play at a time, shown as the move playing backwards.
- Play again: at once against the computer, by asking each other online.
- The final totals count the cards first, then the coins.
- The crystal's choice is an arch of tokens over the tray.
- A card you can score rises and pulses gold.

### Changed
- A scored card is final: undo stops at it.
- End turn opens as soon as your token is placed.

### Fixed
- A drawn token lands exactly where it rests in the tray.
- An undo only redraws the tokens it changed.

## [0.4.0] - 2026-11-11

### Added
- A whole new look: a stone board, illustrated tokens, a new layout and dialogs.
- Turn banners, token flights, a held-token tray and fire-ups on the board.
- Crests on the end screen for a win, a loss or a draw.
- Table options chosen before the game; online, the host's.

## [0.3.0] - 2026-11-07

### Added
- Play a friend online, from a link or with a six-digit PIN.
- Choose a mode before the game.

### Fixed
- The PIN field fits on a phone's screen.

## [0.2.0] - 2026-11-05

### Added
- A Hard computer opponent.

### Changed
- Easy is worth beating, and the computer thinks faster.

### Fixed
- A plant chain cannot come back to a plant it already used.

## [0.1.1] - 2026-09-28

### Added
- The move log grouped into rounds.
- Every game has a seed, shown on screen.

### Fixed
- Undo takes back your own moves, one at a time.
- Banked reputation is shown during play, not reputation plus coins.
- Gold buttons have a readable label; the focus ring only shows for the keyboard.

## [0.1.0] - 2026-09-27

### Added
- The first playable game: the 19-space board, six tokens and their abilities, 42 shop cards, coins and scoring.
- An Easy and a Medium computer opponent, undo and a final score.
- Playable in the browser, on GitHub Pages.
