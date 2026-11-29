# Why bots finished at 6–10 points in two Jumbotan games with a person

**Question.** In a Jumbotan game the owner played (room HARBOR80; saved records drop room codes,
so it is one of the two below, most likely the 6-player one), some Advanced seats ended far
behind, where every seat should reach 10–12+ of 18. What held them back?

**Sources.** `training/data/records.json` (fetched 2026-11-28 22:16 CST), records 79 (7 players,
ended 20:31 CST) and 80 (6 players, ended 22:15 CST), both Jumbotan at 18 points, the person won
both. `seat-study` and `setup-why` (new, `training/seat-study.ts`) replay them on the current
engine (both replay as recorded). The bots in them are the shipped bot of that day.

**6 players (record 80).** Final: person 18; bots 14, 13, 11, 8, 6.
- The 6-point seat (last to pick) started with no ore and one lumber number (lumber 5): income
  over the game 59 cards, ore 1, lumber 6. It built no road from turn 6 to turn 42 and reached no
  open corner (0 at turns 15 and 30), so it sat at 3 points from turn 15 to 45.
- The 8-point seat started brick 9 / brick 11 / sheep 8 and lumber 6 / lumber 9 / grain 4: no ore,
  little grain (ore 9, grain 14 all game), 0–1 reachable corners from turn 15, robbed 6 times.
- Its first pick passed over ore 10 / lumber 9 / grain 6 (12 pips, the best corner then open);
  the person took it one pick later. The bot's draft never ranked it among its top 4: its quick
  pre-rank weighs each resource by how scarce it is on the board (brick 1.39, ore 1.45, lumber
  0.71 here), so brick-brick-sheep (≈13.0) beats ore-lumber-grain (≈11.6) before the setup
  network sees it. Another seat did see that corner among its four and still took brick 10 /
  grain 5 / sheep 8 (draft 38.6 vs 34.1).

**7 players (record 79).** Final: person 18; bots 12, 12, 10, 10, 9, 9.
- Second picks of 6–7 pips while 11-pip corners with ore were open (e.g. brick 3 / lumber 11 /
  sheep 4 over ore 11 / lumber 9 / grain 6). Every bot had 0 reachable corners at turns 30–60:
  the map was full, so points had to come from cities and cards, which the person (ore 40, the
  most at the table) built and the bots could not.
- Training plays at most 6 players (`mapTables` in `training/scenarios.ts`), so 7–8 player games
  are outside everything the setup network and knobs were tuned on (its `players` input reads
  7/6).

**Checked vs inferred.** Checked: each seat's income, blocked income, reachable corners and
picks, and that the current setup code makes the same picks in replay. Inferred: that the start
(no ore on an 18-point map) is the main cause; two games are an anecdote, not a rate.

**Conclusion.** Starting picks undervalue ore and grain when the target is high. With 5
settlements, most of 18 points must come from cities and cards; the quick pre-rank and the
network both prefer brick-heavy corners. A general fix to test: weight grain and ore more in the
pre-rank (and let the network's choice set include the best city corner) in proportion to how
many points must come from cities, i.e. by the target; plus add 7–8 player tables to training.
Judge on the full mix with 18-point maps checked, not on Jumbotan alone.

**Verdict.** Rework setup; the first fix tried did not help (note below).

**Reproduce.**

    node training/run.mjs seat-study --file training/data/harbor80/records.json --game 1
    node training/run.mjs setup-why --file training/data/harbor80/records.json --game 1

**Note 2026-11-29: the grain and ore lean, tested.** Knob `cityTarget` (setup only: extra weight on
grain and ore pips in the pre-rank and on top of the network's score, scaled from none at 10 points
to full at 18). `select --field shipped --baseline shipped`, 600 seeds from 10400000, full mix:
0.5 +0.20 ±0.59 pp, 1 +0.14 ±0.69, 2 −1.15 ±0.72. No gain bot-vs-bot; removed. What could explain
it: Advanced bots trade among themselves for ore readily, so a start without ore costs a bot less
against bots than against a person; or the setup network's choice already balances the draft and
the lean only moves picks among near-equal corners. Untested: the lean on 18-point maps alone, and
7–8 player tables in training.
