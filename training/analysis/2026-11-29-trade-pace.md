# Trade-aware waits, plan sequences, and trading toward the next road

**Question.** FJORD64 ([diagnosis](2026-11-29-fjord64-diagnosis.md)) traced the bots' slow expansion
to how they cost time: the wait for a plan was its slowest missing resource ÷ that resource's
income (floored at 0.08 a round), so a seat that made no sheep waited 12.5 rounds for every plan
that needed a settlement, 4 cards or 26. Does an honest wait make the bot stronger, and does
ordering plans (settle near, then launch the far route) add to it?

**Sources.** `select --field shipped --baseline shipped`, paired and rotated; commits `32150fe`,
`0e4aae5` (branch `bot-bentobox`). Logs in `training/data/sel/bento/` (not committed). The person's
moves: `person-rank` on records 45, 46, 49, 50 (192 builds; 45–49 exported on their own engines
with `positions-at.ts`).

## Changes (behind knobs)

- `tradePace`: rounds to afford = the first round at which hand + income covers the cost with the
  surplus traded in at our rates as it arrives (`paceWithTrades` in `pace.ts`, on the forecast's
  `roundsToAfford`, one solver for both). Cards in hand still trade only in whole lots.
- `sequencePlan` n (`sequence.ts`): orders of up to n of the best plans played forward on expected
  income, each step's production speeding the next; take the first step of the best order.
  `sequenceTail` 1 values what an order leaves by its economy's `pointRate` instead of card counts.
- `tradeStep`: bank trades work toward a route's next piece, not its whole cost.

## Results (checked)

| Candidate                                          | The Expedition (pp)                  | Elsewhere                                |
| -------------------------------------------------- | ------------------------------------ | ---------------------------------------- |
| `tradePace=1`                                      | +5.83 ±1.77, +5.79 ±1.76 (11600000)  | full mix **+4.41 ±0.94** (600, 11800000) |
| `tradePace=1`, fresh seeds                         | **+4.75 ±1.87** (200, 11700000)      |                                          |
| + sequences, first version (settle-first rule off) | depth 2 −9.04 ±1.73, depth 3 −4.00   |                                          |
| sequences without tradePace                        | depth 3 −13.42 ±1.70                 |                                          |
| + sequences, settle-first rule back                | depth 2 −0.08 ±2.00; 3 + tail 0.00   |                                          |
| + sequences only from plans the ranking allows     | depth 2 +2.21 ±1.93; 3 + tail +0.75  |                                          |
| + `tradeStep`                                      | +2.04 ±1.81 (vs +5.79 for tradePace) |                                          |
| + `tradeStep` + sequences depth 2                  | +1.00 ±1.78                          |                                          |

Protected games, `tradePace=1` vs shipped, 200 seeds from 12000000: base 2p +8.25 ±2.12, 3p +4.33
±1.74, 4p +4.00 ±1.48, 5p +4.40 ±1.22, 6p +5.50 ±1.12, The Channel +6.43 ±1.45 (rest: see the end).

Plays like the person (top-3 share of the person's 192 builds, `person-rank`): shipped 55%,
tradePace 56%, + sequences depth 2 68% (moves no plan explains 25% → 10%).

## What each result says

- **The honest wait is a large, general gain.** It fires on nearly every decision of a seat short
  of a resource. Biggest at 2 players (+8.25), where a seat's income is narrow and trades matter most.
- **Sequences agree with the person more but lose games.** Traced (`sim-trace --seed 11600003`):
  re-planning a two-step order every decision always found "one more route, then another" better
  than settling a spot already reached, so reached spots waited for a "later" that never came
  (31 roads a seat vs 25, fewer settlements and cities). Restoring the settle-first rule and only
  starting orders with plans the ranking allows brought it to about +2, still below tradePace alone.
  Inferred: an order that ends after 2–3 steps values unsettled reached spots at nothing, so the
  receding horizon keeps deferring them. A version that counts reached-but-unbuilt spots in what an
  order leaves (and commits to an order until its first step is done) is the next design; kept off.
- **Trading for the next road loses ~3.7 pp.** Inferred: it spends sheep and wheat the route's
  settlement needs. A version that keeps the settlement's cards while trading for roads is untested.

## Verdict

Ship `tradePace=1` (after the remaining protected games). Keep `sequencePlan`, `sequenceTail`,
`tradeStep` in the code, off: sequences are the owner's "plan from the start" idea and should pay
once the order's ending values reached spots (tandem with tradePace).

**Reproduce.**

    node training/run.mjs select --field shipped --baseline shipped --maps new-base-board-6kj9 \
      --games 200 --seed 11700000 --candidates 'knobs:tradePace=1'
    node training/run.mjs select --field shipped --baseline shipped --games 600 --seed 11800000 \
      --by-map --candidates 'knobs:tradePace=1'
    node training/run.mjs protected --dir training/data/protected-cff452d --seed 12000000 --candidates 'knobs:tradePace=1'
    node training/run.mjs sim-trace --seed 11600003 --maps new-base-board-6kj9 --hero 'knobs:tradePace=1;sequencePlan=2'
    node training/run.mjs person-rank --positions pos-45.json,pos-46.json,pos-49.json,pos-50.json --knobs '{"tradePace":1}'

## Later the same day: route margin, and land agreement

Route margin on top of tradePace (selection seeds 12300000 full mix, 12400000 The Expedition): 1.5 +0.54 ±0.34 /
+4.67 ±1.44; **1.2 +1.60 ±0.53 / +5.58 ±1.68**; 1.0 +0.62 ±0.63 / −6.25 ±1.65; 0.8 −0.45 ±0.67 / −2.58 ±1.74.
1.2 on fresh seeds vs the tradePace bot: full mix +0.95 ±0.50 (600 from 12500000), The Expedition +2.50 ±1.62
(200 from 12600000); protected (200 from 12700000, baselines in `training/data/protected-e276269`): base 2–6p
−0.50 / −0.17 / +1.25 / −0.60 / −0.42, The Channel +2.46, Middle Fog −0.78, Magnetic −0.09, Jumbotan 2p +2.50.
Shipped. Reading: the 2× margin protected against routes overrated by the old waits; with honest waits it held
the bot back.

Where the bot wants to expand vs the person (`person-rank` land lines, 35 settlements in records 45–50):

| Bot                          | First target a corner the person later settles | Person's settlements in the bot's top 3 beforehand |
| ---------------------------- | ---------------------------------------------- | -------------------------------------------------- |
| Before today                 | 28% of 155 turns                               | 17 (49%), 33 turns ahead                           |
| tradePace                    | 51%                                            | 20 (57%), 26 turns ahead                           |
| tradePace + route margin 1.2 | 61%                                            | 23 (66%), 24 turns ahead                           |

## Play-outs: where do sequences go wrong? (16:10–16:50)

`override-study --variants 'seq:sequencePlan=2' --maps new-base-board-6kj9 --games 60 --seed 12800000 --per-game 3
--rollouts 16`, 180 disagreements each, variant's move minus shipped's (win share, pp):

| Who plays the variant's seat afterward | All       | Early (leader < 5) | Mid       | Late      |
| -------------------------------------- | --------- | ------------------ | --------- | --------- |
| The variant (`--follow 1`, new)        | −0.3 ±0.8 | **−9.1 ±2.6** (13) | +0.3 ±2.5 | +0.5 ±0.6 |
| Shipped bots                           | +0.1 ±0.7 | −3.5 ±3.1 (16)     | +1.3 ±1.9 | +0.2 ±0.7 |

With `--follow`, cities over roads +3.6 ±1.5 and over settlements +3.9 ±2.1 (late); without, settling over a road
+8.6 ±4.0 (8). **Caveat:** the second run rebuilt after route margin 1.2 shipped (16:30), so its shipped side differs
from the first's; the rows are not a clean pair.

Reading (inferred): sequences are right as often as not later in the game and choose cities well; they go wrong in
the opening, where they set the expansion path, and more so when they keep playing their own plan afterward. That
points at execution and follow-through (re-planning flips between close orders; trades and side builds follow other
targets) more than at single-move values. Next: hold the chosen order until its first step is built, and let the
order drive trades; re-run both play-outs on one baseline.

## CPU (17:00)

With `tradePace` the median bot move rose from 1.10 to 1.55 ms locally (`tests/bots.test.ts`); CI's runner measured
3.11 ms against its 3 ms budget. The cost was `roundsToAfford`'s cap pre-check and step-by-step snapping, which
the planner calls thousands of times a decision. The planner now follows the margin's pieces and rounds up to
whole steps in one go (`followPieces` in goals.ts; the forecast path is unchanged): median 1.28 ms, and the same
games as before on 300 seeds (0.00 ±0.00 vs the deployed bot, `--ref d34a713`, seeds from 12900000).
