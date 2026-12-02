# Echo Heist

*Every rewind leaves a ghost. You are your own crew.*

A turn-based stealth puzzle for [RUN.world](https://run.world). You start as a street
urchin lifting purses in the market. Then you steal a strange pocket watch. When you
**rewind** time, your previous attempt doesn't vanish: it becomes an **Echo**, a ghost
that repeats every step you took. You work your way up from Street Urchin to Master
Thief by running heists with a crew made of past versions of yourself.

## The twist, mechanically

- **Echoes hold things for you.** Pressure plates keep doors open only while someone
  (you or an echo) stands on them.
- **Echoes are bait.** Guards chase any echo they see. If a guard catches one, the echo
  dissolves.
- **Getting spotted isn't game over.** Your run is "blown": keep moving to lead the
  guards on a chase, then REWIND. That run becomes the bait echo for your next attempt.
- **Echoes can't carry loot.** Only the live you can lift a purse or grab the gold.

## Progression

| Act | Setting | New idea |
|---|---|---|
| 1 | The Market | Pickpocketing marks (never from the front), dodging a watchman, finding the watch |
| 2 | The Docks | Bait echoes, two-echo plate puzzles |
| 3 | The Manor | Patrols plus plates, crossing guards |
| 4 | The Clockmaker's Vault | Three doors, three plates, every echo you have |

Cash from each heist raises your rank: Street Urchin → Cutpurse → Burglar → Cat Burglar →
Master Thief. You earn stars by using as few echoes as possible. Progress saves through
the RUN SDK (`appStorage`).

## Controls

Swipe, the on-screen D-pad, or arrow keys/WASD to move. Space waits a turn.
**R** rewinds, **Z** undoes a step (including undoing a rewind). Esc returns to the menu.

## Develop

```bash
npm install
npm run dev            # http://localhost:5173
npm run build          # production build into ./dist
npm run verify-levels  # solver that proves every level is beatable (and with how few echoes)
```

Code map:

- `src/game/sim.ts`: deterministic turn simulation. The game state is a pure function of
  (level, echo move lists, your move list). That's what makes echoes replay exactly and
  makes undo trivial.
- `src/game/levels.ts`: ASCII level maps, guard/mark routes, ranks.
- `src/scenes/GameScene.ts`: board rendering, input, rewind/undo, win flow.
- `src/scenes/TitleScene.ts`: rank card and level select.
- `scripts/verify-levels.ts`: brute-force solver used to check level designs.

## Deploy to RUN.world

The first sign-in needs a browser on your own machine:

```bash
curl -fsSL https://github.com/series-ai/rundot-cli-releases/releases/latest/download/install.sh | bash
rundot login
npm install
rundot init --name "Echo Heist" --description "Every rewind leaves a ghost. You are your own crew." --build-path ./dist --orientation Portrait
npm run build
rundot deploy
```

Commit the generated `game.config*.json`. For later updates, run `npm run build && rundot deploy`.
