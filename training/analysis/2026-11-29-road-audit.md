# Why the bot builds each road, and which roads are wasted

**Question.** The owner often sees bots build roads to poor places when they could have built
better ones, or saved and traded for a settlement sooner. Which planner rules build those roads?

**Sources.** `road-audit` (new, `training/road-audit.ts`): self-play of one bot in every seat. Each
road or ship built in the build phase gets the reason (which ranked plan's next piece it was) and,
at the game's end, its fate. 80 games on The Expedition and 200 on the full mix, seed 9500000;
shipped and `roadAtEnd=1`. Log: `training/data/sel/audit1.log`.

Columns: roads per game (all seats together); dead = on a dead-end branch with no building of
ours at the end; ours/taken = the corner a route headed for became ours or a rival's; spot waiting =
built while a corner we already reach was open but the settlement unaffordable.

## Shipped (checked)

| Reason (The Expedition) | Roads/game | Dead   | Ours | Taken | Spot waiting |
| ----------------------- | ---------- | ------ | ---- | ----- | ------------ |
| Best plan: route        | 63.4       | 7%     | 45%  | 14%   | 57%          |
| Flat Longest Road goal  | 7.7        | 30–50% | –    | –     | 88–98%       |
| Road race (spare cards) | 3.3        | 53%    | –    | –     | 97%          |
| Side plan: route        | 1.7        | 5%     | 41%  | 8%    | 61%          |

| Reason (full mix)      | Roads/game | Dead   | Ours | Taken | Spot waiting |
| ---------------------- | ---------- | ------ | ---- | ----- | ------------ |
| Best plan: route       | 15.6       | 13%    | 74%  | 4%    | 7%           |
| Flat Longest Road goal | 3.3        | 56–59% | –    | –     | 47–77%       |
| Road race              | 3.3        | 55–80% | –    | –     | 22–72%       |
| Side plan: route       | 2.6        | 26%    | 55%  | 7%    | 3%           |
- The flat Longest Road goal (`fixedRoadGoal`) builds most of the wasted roads: over half dead
  on the mix, and on The Expedition almost all built while a settlement spot waited (8 rounds,
  on average, to the next settlement after one).
- Route roads are mostly sound (74% reach their corner on the mix). On The Expedition only 45% do,
  14% lose the corner to a rival, and 57% are built while a nearer spot waits: the bot is
  paying into a far route instead of a near settlement first.

## With `roadAtEnd=1` (checked)

The flat goal's roads disappear; route roads are unchanged (66.3 per game on The Expedition, 16.0 on
the mix); dead roads fall from 11% to 8% (Expedition) and 26% to 22% (mix). Win effects: [results](2026-11-29-night-results.md).

## A rule that compounds (from reading `plan-turn.ts`; tested as `sideSurplus`)

While saving for the best plan, another plan's piece may be built if it delays the best plan by
under 0.75 turns, judged against the hand at that moment. Several such builds in a turn or over
a few turns each pass the test while together pushing the saved-for settlement back by turns.
`sideSurplus` let a side build use only cards the best plan doesn't need, which can't add up. It
changed 1.3–1.8% of decisions and no wins (Expedition +0.75 ±0.99, mix −0.22 ±0.59); removed.

**Reproduce.**

    node training/run.mjs road-audit --seat shipped --games 80 --maps new-base-board-6kj9
    node training/run.mjs road-audit --seat 'knobs:roadAtEnd=1' --games 200
