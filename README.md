# Dragoncraft Versus

A hex board game for two, played on a phone. Draw a token from the bag, place
it, optionally fire up its ability, and try to match the patterns on the shop
cards in your hand before the bag or the deck runs out.

**[Play it](https://brunoborta.github.io/dragoncraft-versus/)**

## The game in a minute

Nineteen hexagonal spaces. Each turn you pull a token at random and put
it anywhere with room — stacks go up to three, and only the top one counts.
Then you may fire up what you just placed:

| Token | What firing it up does |
|---|---|
| Bread | Draw another token and place it |
| Crystal | Draw 3, keep 1, place it without firing up |
| Meat | Move one neighbour anywhere |
| Iron | Move up to two neighbours one space each |
| Potion | Swap any two tokens |
| Plant | Use a neighbour's ability |

The last two are where it gets interesting: a plant can fire another plant,
and a bread can place another bread, so one turn can run a long way.

Then you score. A shop card shows three icons in a shape, and it scores when
that shape is on the board in any rotation. Dual-coloured tokens count as
either of their two types. Most reputation when the bag or the deck empties
wins.

## Modes

- **Standard** — the game above.
- **Fancy** — before the game each player picks one of eight fancy dragons,
  the first player first; both then use both. Four cost a coin and four are
  always on: wild token, three-card hands, two cards of the deck face up, and
  so on.
- **Fountain** — six extra cards lie open to both players, each asking for four
  of one token in a line. Claiming the first brings the fountain onto the board, where it blocks its
  space; claiming another moves it.
- **Fancy Fountain** — the two of them in one game.
- **Solo** — no opponent. Every turn has to complete a card or cost a coin;
  claim the six fountain cards before the coins, the deck or the bag run out.

With `#debug` in the address the panel at the side sets the two fancies: at
once, in the game going on, and for every game after it until it is told to
draft again. "Make the next card score" is there for Starburst: it brings a
card the board completes to the head of the deck, or puts down the tokens the
next one still wants.

Fancy, Fountain and the two together are played against the machine for now; online is Standard.
What every mode, fancy and solo rank is called and says on screen is in one
file, [`apps/web/src/game/modes.ts`](apps/web/src/game/modes.ts). Their
pictures are stand-ins (`MODE_ART` in `ModeSetup.tsx`, `FANCY_ART` in
`modes.ts`).

## Running it

```bash
npm install
npm run dev     # serves on your network, so a phone on the same wifi can play
npm test
npm run build
```

## How it is built

Five workspace packages, and the boundaries between them are the point.

**`packages/engine`** holds the rules. It has no runtime dependencies, imports
no React and no DOM, and never calls `Math.random`, `Date.now` or `crypto` —
every random draw threads an explicit seed through the call. State is
immutable: `applyAction(state, action)` returns a new state and never touches
the one it was given. That is what makes the same seed and the same moves
replay to a byte-identical game, which is what the machine opponent needs to
simulate and what a server would need to stay in step with a client.

A turn is not one action. Placing, firing up, choosing a target, chaining into
another ability — each is a separate decision. The engine models that as a
stack of pending decisions: `legalActions` reads only the top of the stack, and
`applyAction` pops one and may push more. The recursive abilities fall out of
that with no special cases.

The mode is part of the game's config: `createGame(seed, { mode: 'fancy' })`.
A mode is a choice of parts — the fancies, the fountain, a lone player — each
with its own optional slice of the state (`rules.ts`, `fancies.ts`,
`fountain.ts`), and the rules ask whether a part is there, never which mode it
is. Fancy Fountain, which joins two of them, is a line in `MODE_PARTS`. A
standard game has none of the slices: its state is byte for byte what it was
before there were modes, which thirty-five games recorded from that engine
hold it to.

**`packages/ai`** holds the opponents. The important part is a type signature:
a strategy is handed a `PlayerView`, never a `GameState`. It reaches a full
state only through `determinize`, which *guesses* the hidden information. The
machine cannot see your hand because the compiler will not let it.

The three levels are one brain at three depths. **Medium** is greedy over a
single guess, one decision at a time. **Easy** is Medium with a shaky hand: the
same judgement, thrown away on about 45% of decisions, which compounds over the
five decisions of a turn into recognisable intentions rarely carried through.
**Hard** searches the whole turn before committing to its first move, prices an
unspent coin at the one reputation the rules actually pay for it, and subtracts
what the board is handing you — estimated from every card it has not seen
rather than from one guessed pair. Over forty games apiece the three average
roughly 9, 16 and 29 reputation.

Pattern matching is where all the time goes, so it does not run the readable
way. Asking whether a board serves a card means walking six orientations over
nineteen anchors, and the engine does that by adding hexes into fresh objects,
formatting `"q,r"` keys and hashing them — three allocations per cell check,
thirteen thousand checks to judge one board. None of that depends on the
position: which spaces a card can occupy is fixed when the deck is. So
`patterns.ts` computes it once into flat arrays of board indices and reduces a
position to nineteen integers, turning each check into an array read and a
bitwise and. That is about sixty times faster and took Hard from 54ms a
decision to 2.7ms, with the headroom spent on searching wider instead.

**`apps/web`** holds the interface. Portrait first, SVG board, everything
committed in two taps so a mis-tap never costs a move. It only ever offers what
`legalActions` returned, so an illegal move is not something you can tap and be
told off for — it is not there.

Between the view and the screen sits a presentation layer. It compares the
log of the previous view with the new one, turns the difference into a queue
of moments — a draw, a placement, a fire-up, a move, a score — and plays each
as a short animation. What is tappable and what a screen reader announces is
always the current view; the animation is only how the screen gets there, so
it works the same against the machine and online, and a tap skips ahead.

The art is painted (background, bag, avatars, stone and parchment), and the
icons — on the tokens and in the HUD — are generated sheets traced into SVG
paths by `scripts/icons.mjs`, so they stay sharp at every size and take any
colour. Before a game you choose the table's options: whether the card a
space would complete lights up, whether the opponent's reputation shows during play (your own always does), whether
tapping the bag lists what is left in it, and, against the machine, whether
it pauses to think before its moves.

## Tests

The suite leans where the bugs are, which is the engine.

- **Whole games.** Forty games played end to end by choosing at random among
  the legal moves, asserting on every single step that no stack exceeds three,
  that all 42 tokens and all 42 cards are still accounted for, that a legal
  move always exists, and that the game terminates.
- **Self-play.** A hundred games of Easy against Medium, plus forty apiece of
  Easy and Hard against Medium, with no illegal action and no hang. One test
  asserts the ladder is in order on both win rate and scoreline, so a tuning
  change that flattens two levels into one fails.
- **Mirror matches.** Every level also plays itself. That is not symmetry for
  its own sake: a game that could not be finished — two plants handing the turn
  to each other forever — sat in the engine for months, reachable about once in
  a hundred and fifty games, and the step cap in self-play would have caught it
  immediately. It never did, because nothing had a level play itself, and the
  board shape only turned up with the same judgement building both ends.
- **The fast path against the slow one.** `evaluate.ts` keeps the readable
  statement of "is this card one placement away", built from the engine's own
  primitives, purely so the integer version has something to be checked
  against. One test holds them to the same answer for all 42 cards across
  several hundred boards taken from real games. A fast path with nothing to
  compare itself to is a fast path nobody can trust.
- **The modes.** Every fancy, the fountain and solo have their rules tested one
  by one; every pair of fancies, the fountain, solo, and the fountain with the
  fancies are then played at random with the same checks at every step, and
  replayed from their seed and moves to the same bytes. `npm test` has each
  level play a few games of each mode; `npm run selfplay` plays each mode on
  every core — 400 games by Easy, 400 by Medium, 200 by Hard (`-- --games 50`
  for a quick look, `-- --against hard,medium` for one level against another) —
  prints how each level scored and, solo, how far it got, and fails on an
  illegal move, a game that does not end, or a replay that differs.
- **A game through the real DOM.** One test drives a complete game through the
  interface, clicking what a player would click.
- **The server being killed.** One test bundles the server as it is deployed and
  kills it three times in the middle of a game two players are at; a few matches
  of the chaos harness (under Online, below) run with the rest.

## Online

Two friends, a six-digit PIN, no accounts: one picks Against a player → Create
and reads out the PIN, the other picks Join and types it. The game runs on a small Node server
(`apps/server`) that imports the engine unchanged: it holds the real state of
each room, checks every incoming action against `legalActions`, applies it,
and sends each seat its own `toPlayerView` — plus the legal actions for that
seat, so the phone never needs the full state and never gets the seed, the
deck or the other hand. The messages are in `packages/protocol`.

Each seat gets a token the browser keeps in `localStorage`, so a phone that
sleeps through a few turns comes back as the same player and is handed the
whole view again. A room nobody is connected to for half an hour is closed.

**A match outlives the server.** Every room is a file in `DATA_DIR` (`data/`
when it is not set), one line for each thing that happened: the seed and the
mode, who sat down, every move, takeback and turn run out. A line is in the
file before it takes effect and before anyone is told, and nothing in the file
is ever changed. On starting, the server plays every open room's file again
(the engine gives the same game for the same seed and moves) and the players
come back with their tokens. The turn's clock does not run while the server is
down. Once a room is over its file goes to `closed/`, where each game can be
replayed to the byte. `closed/` is not cleaned up by itself.

**A message is done once.** The client numbers what it sends. One that comes
twice is acknowledged and left at that, one that overtook another waits for
it, and whatever was on its way when the line dropped is sent again if the
server never had it. A move also says which position it was made on, and is
refused on any other. The client's half of this is `RemoteTable`
(`packages/protocol/src/remote.ts`), which the site and the bots below share.
An older site or an older server still gets on with a newer one.

```bash
npm run dev:online                     # both: the server on :8080 and the site with the online option
```

or each on its own:

```bash
npm run dev -w @dcv/server             # ws://localhost:8080, any origin
npx cross-env VITE_SERVER_URL=http://localhost:8080 npm run dev   # the site, with the online option (any OS)
```

To see the end of an online game from both sides, open the two players at
different addresses (`localhost:5173` and `127.0.0.1:5173`): a seat's token
is kept per address, so two tabs at the same one are the same player. Holding
"Hold to give up" in Settings ends the game at once.

A plain `npm run dev` leaves the online option out. To play from two phones,
open the site at the computer's LAN address (the `Network:` line Vite
prints); a `localhost` server is then looked for at that same address, since
the phone's own localhost has nothing on it. Both phones need to be on the same
Wi-Fi as the computer.

The site is built without an online option unless `VITE_SERVER_URL` is set;
the Pages workflow reads it from the repository variable `SERVER_URL`. The
server deploys to Fly from `apps/server/fly.toml` when `FLY_API_TOKEN` is set
as a secret, with `ALLOWED_ORIGINS` naming the site. The rooms are kept on a
volume, which has to be there before the first deploy that wants it:
`fly volumes create data --region gru --count 1`.

### Chaos

```bash
npm run chaos                               # 100 matches of each mode, some six minutes on four cores
npm run chaos -- --matches 1000 --seed 1    # the bar: 1,000 of each, just under an hour
npm run chaos -- --modes fountain --seed 102 --matches 25
```

Bots (the machine's three levels) play whole matches on the real server, over
real WebSockets, twenty-five at a time on each server process, while everything
goes wrong: connections cut with both ends knowing or only one, pages reloaded,
messages late, doubled and out of order, and the server killed with SIGKILL,
between messages or half way through writing a line. It goes for the bad
moments: between drawing three and picking one, in the middle of a chain, on
the millisecond the turn's clock runs out.

After every message each bot's view is held against `toPlayerView` of the
server's real state for that seat. A match also has to end with a result, the
log has to agree with everything the server answered, and it has to replay to
the same bytes as the state the server ended in.

Time in there is a number that jumps to whatever happens next, so a
three-minute turn costs nothing and every fault comes out of the seed. A
failure prints its seed and the command that has it happen again, to the byte,
and leaves its trace in `chaos-failures/`.

## Scope

Standard two-player mode, against the machine or against a friend over the
internet with a PIN; Fancy, Fountain and the two together against the machine; Solo.
The server plays the other two-player modes too, and the site does not offer
them online yet. Spectators are not built yet; the protocol has
room for them. There is no sound yet.

The design documents in [`docs/`](docs/) are in Portuguese — the spec argues
the decisions, the plan is the task-by-task build.
