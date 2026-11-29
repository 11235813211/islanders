# Planning long routes to far rich land

**Question.** On The Expedition (18 points; the start land is lumber and brick, the ore and grain
island lies 11–13 pieces east and can't be started on), Advanced bots never went east, while the
person who won the saved game of 2026-11-28 built four cities there. Why, and does a general fix
(not one for this map) make the bot stronger across the whole map mix?

**Why it ignored the far land (checked with `goal-report` and `regions`).**
- Route plans reached at most 5 pieces on land (7 at sea), so the island was never a plan.
- `rankedPlans` dropped every route plan while any reached spot was open, and `planStep` settled
  any affordable spot before the first piece of a route. A bot spent its five settlements on
  nearby poor spots, then had no ore to build cities.

**Change (general, every map).** Three knobs, off before:
- `routeReach` 14: the longest route planned (ships get two more).
- `routeMargin` 2: a route beats settling a spot already reached when it scores twice as much;
  the settle-first rule steps aside in the same case (`outweighs` in `plan-turn.ts`).
- `pieceScarcity` 1: with few settlements left (a city soon counts as one more), a settlement or
  route plan is charged a share of its shortfall from the best spot affordable in time
  (`chargeScarcePieces` in `plans.ts`), so the last pieces go to the best land.

`roadBlock` (settling to cut a rival's road, no longer tied to `roadRoute`) is in the code at 0;
it was not tested.

**Sources.** `select`, field and baseline shipped, paired and rotated.

| Run                            | Seeds             | Result (pp, candidate − shipped)        |
| ------------------------------ | ----------------- | --------------------------------------- |
| The Expedition only, grid of 7 | 200 from 10100000 | best +23.42 ±2.10                       |
| Full map mix, held out         | 600 from 10200000 | +1.87 ±0.65 (edge ×1.058)               |
| Protected: base 2p / 6p        | 200 from 10300000 | +0.75 ±0.97 / −0.17 ±0.63               |
| Protected: base 3p / 4p / 5p   | 200 from 10300000 | −1.00 / −1.13 / −1.00 (±0.7–0.8)        |
| Same, 400 more seeds           | 400 from 10300200 | +0.67 ±0.69 / +1.06 ±0.56 / +1.05 ±0.54 |
| Protected: The Channel 5–6p    | 200 from 10300000 | +0.15 ±1.02                             |
| Protected: Middle Fog 5–6p     | 200 from 10300000 | +1.43 ±0.92                             |
| Protected: Magnetic North 2–4p | 200 from 10300000 | +1.42 ±1.07                             |
| Protected: Jumbotan 2p         | 200 from 10300000 | +2.00 ±1.50                             |

The Expedition grid: margin 2 + scarcity 1 +23.42; margin 1.5 +21.58; margin 1.2 +20.54; the
margins without scarcity +11 to +15; scarcity alone −17.46 (charging nearby spots without letting
routes win just stalls the bot).

**Checked vs inferred.** Checked: bot-vs-bot gains on the full mix and every protected game
(none below −2 pp; the three base-island screens below −1 pp came back positive on 400 more
seeds, pooled +0.11, +0.33, +0.37). Inferred: the gain against people, who can race for the far
land too.

**Conclusion.** Ship `routeReach=14;routeMargin=2;pieceScarcity=1`. Would change if saved games
show bots leaving good near spots empty for routes they don't finish.

**Verdict.** Shipped 2026-11-28.

**Reproduce.**

    node training/run.mjs select --field shipped --baseline shipped \
      --candidates 'knobs:routeReach=14;routeMargin=2;pieceScarcity=1' --games 600 --seed 10200000
    node training/run.mjs regions --hero 'knobs:routeReach=14;routeMargin=2;pieceScarcity=1' \
      --field shipped --maps new-base-board-6kj9
