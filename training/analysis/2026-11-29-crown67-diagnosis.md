# CROWN67: why the bots lost The Expedition to a person

**Question.** In CROWN67 (2026-11-28 23:00, The Expedition, 3 players, 21 points; the person won
21–13–10, the far-land bot already live), blue built roads early instead of saving for
settlements, white reached the rich land late, and neither cut the person's long road. Which
rules in the bot produced each habit?

**Sources.** Record 81 in `training/data/records.json` (fetched 2026-11-28; started 23:00,
after the 22:52 deploy of the far-land knobs). `seat-study --game 81`, `plan-trace --game 81
--seat s1|s2` (new: the planner's top plans before each build), `records-awards` on a dump. The
Expedition was redesigned before this game (131 tiles, 21 points, a 2-point reward of 15 more
roads); the training snapshot still had the 103-tile, 18-point version until tonight.

## What the record shows (checked)

| Seat         | First new settlement | Builds before it | Far land reached | Final |
| ------------ | -------------------- | ---------------- | ---------------- | ----- |
| s0 person    | turn 15              | 1 road           | turn ~57         | 21    |
| s1 blue bot  | turn 31              | 9 roads          | turn 76          | 10    |
| s2 white bot | turn 38 (city at 17) | 6 roads          | turn 92          | 13    |
- **Longest Road changed hands five times between the two bots from turn 11 to 44** (lengths
  5 → 9). The person built one road in that time, took the award at turn 49, lost it, and took it
  back at turn 106 with 27 roads to 21 and 26. The person said afterward they let the bots spend
  on it because only the holder at the end scores.
- Blue's builds on turns 10, 25 and 43 were the **flat Longest Road goal** (`fixedRoadGoal` in
  `plans.ts`): "two points if 1–3 roads take it", payoff 1.4 at no wait. It outranked a
  settlement blue could nearly pay for (turn 25: settlement score 1.26 after one 4:1 trade;
  road goal 1.40), and the roads spent the brick the settlement needed.
- Blue's other early roads followed routes to the ore land 9–13 pieces away, each scored about
  1.0 with a 12–17 round wait. The first piece went one way (`e46`, turn 1) and the next another
  (`e54`, turn 7) as the best far corner changed.
- White's start was more than 14 pieces from the ore and grain land, so until turn 53 **no plan
  went there at all** (`routeReach` 14 is a cutoff on which spots become plans). Its first plans
  there appear the turn its roads came within 14.

## Why (inferred, then tested)

1. The flat road goal values _holding the award now_. Holding it mid-game scores nothing: only
   the holder when someone wins gets the points. The road race (`road-race.ts`) already values
   the change in the chance of holding it at the end and holds back until about 15 rounds are
   left; the flat goal bypasses that and fires all game.
2. The distance cutoff hides far land from a seat that starts far away. The path search
   (`roadPaths`, a 0-1 BFS over own pieces at no cost and new pieces at one) already covers every
   reachable corner; the cutoff is applied after it.
3. Far spots are valued with production over all ~25 rounds the bot expects to remain, even
   when they take 12 rounds to reach. A spot built late pays for fewer rounds. The bot also expects
   25 rounds when this game had 37 left.

## On "more information should never make it worse"

For a decision-maker whose estimates are right on average, more options can't hurt in
expectation. The planner ranks plans by an estimate (payoff ÷ (1 + wait)) with known biases. Adding
options to an arg-max over biased estimates lets the most overrated option win more often
(the optimizer's curse). So a cutoff can hide a bias, and a change that makes the bot worse
by showing it more options points to a costing error to fix, not a reason to keep the cutoff.
Tonight's test agrees: removing the cutoff (`routeReach` 40) changed about 1% of decisions on The
Expedition (in 19 of 60 games) and none elsewhere, and tied (−0.25 ±0.35 pp). See [the night's results](2026-11-29-night-results.md)
for the rest.

**Reproduce.**

    node training/run.mjs seat-study --game 81
    node training/run.mjs plan-trace --game 81 --seat s1
    node training/run.mjs replays --file training/data/records.json --dump /tmp/d
    node training/run.mjs records-awards --dir /tmp/d --only 81
