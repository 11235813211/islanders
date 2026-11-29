# How often a seat that takes Longest Road keeps it to the end

**Question.** Only the holder of Longest Road when someone wins scores it (the owner's point after
CROWN67: they let the bots fight over it and took it late). The flat road goal (`fixedRoadGoal`)
values taking it at 1.4 points whenever 1–3 roads would do; removing it (`roadAtEnd=1`) won big on
The Expedition but lost on base 2 players (−2.75 ±1.55, first screen). What is a take worth?

**Sources.** `award-keep` (new, `training/award-keep.ts`): 300 shipped self-play games, full mix, seed
9700000. Every time an award changes hands, the leader's progress to the target then, and whether
the taker held it when the game was won. Log: `training/data/sel/awardkeep1.log`.

## Results (checked; takes in brackets)

Longest Road, share still held at the end, by the leader's progress:

| Players | under 40% | 40–60%    | 60–80%   | over 80% |
| ------- | --------- | --------- | -------- | -------- |
| 2       | 50% (6)   | 81% (21)  | 56% (18) | 100% (8) |
| 3       | 24% (45)  | 58% (113) | 61% (94) | 91% (23) |
| 4       | 41% (29)  | 62% (65)  | 56% (45) | 60% (20) |
| 5       | 25% (8)   | 46% (13)  | 48% (33) | 68% (19) |
| 6       | 20% (5)   | 38% (13)  | 35% (23) | 68% (25) |

Largest Army is kept 75–100% in every cell.
- An early Longest Road at 3 or more players is mostly lost: the flat goal's 1.4 points for 2 points
  of award assumed a 70% keep rate, about three times too high early on.
- At 2 players a take from midway on sticks about 80% of the time, so valuing it at zero until the
  late race (`roadAtEnd=1`) throws that away. This fits the base 2-player loss.
- These rates are under shipped play, where bots fight for the road early. Against people who wait
  (as in CROWN67), early takes should stick even less.

## Change (tested as `roadAtEnd=2`)

The flat goal stays, worth 2 points × `keepChance`: (0.25 + 0.6 × progress) × √(3 / players),
clamped to 10–95%. That's 37% early and 61% midway at 3 players, 75% midway at 2, and 43% midway at 6.
Fit by eye to the table, not tuned on wins.

**Verdict.** Shipped 2026-11-29 ([results](2026-11-29-night-results.md)): +7.42 ±1.54 pp on fresh Expedition seeds, every protected game passing. A better version would predict the keep
chance from the position (each rival's road length, pieces and spare wood and brick) rather
than from table size and progress. The road race (`road-race.ts`) does that, but only late.

**Reproduce.**

    node training/run.mjs award-keep --games 300
