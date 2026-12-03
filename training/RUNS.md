# Training runs

One entry per batch of bot games: why it runs, what it will tell us, and when it should finish.
Newest first. Finished runs keep their one-line result; the full write-up goes in the
[README results log](README.md#results-log). Times are CST.

## Running

_Nothing running._

## Finished

### 2026-11-29 afternoon: trade-aware waits (`tradePace`), then plan sequences

- **Why:** FJORD64 ([diagnosis](analysis/2026-11-29-fjord64-diagnosis.md)): blue made no sheep, so
  every plan needing a settlement waited the same 12.5 rounds and the biggest (a 13-road route) won;
  it settled nothing for 55 turns. `tradePace` counts surplus traded in as it arrives.
- **Pilot (12:35, 200 seeds from 11600000, The Expedition, field and baseline shipped):** `tradePace=1`
  +5.83 ±1.77 pp. Sequences (`sequencePlan`, first version): with tradePace depth 2 −9.04 ±1.73, depth 3
  −4.00 ±1.67; without tradePace depth 3 −13.42 ±1.70 (they overbuild roads: 31 vs 25 a seat, more dead routes).
- **Validation (13:00–14:01):** `tradePace=1` fresh Expedition (200 from 11700000) +4.75 ±1.87; full mix (600 from
  11800000) +4.41 ±0.94; protected (200 from 12000000, baselines in `training/data/protected-cff452d`): base 2–6p
  +8.25/+4.33/+4.00/+4.40/+5.50, Channel +6.43, Middle Fog +1.00, Magnetic +2.59, Jumbotan 2p +2.50.
- **On top of tradePace (pilots):** `tradeStep` −3.7; sequences constrained +2.21/+0.75, with leftover spots −6.04/+0.67;
  `pieceScarcity=0` −5.71 (Expedition), −1.96 ±0.96 (mix, 300 from 11900000); `routeMargin` 1.5 +8.21 vs +5.8
  (Expedition), +0.97 ±0.53 vs tradePace (mix); 3 −2.04.
- **Release check (14:10–14:30, `--ref cff452d`, field and baseline the morning's bot):** shipped (tradePace + counters
  by seat parity) +4.74 ±0.93 full mix (600 from 12100000), +6.58 ±2.00 The Expedition (200 from 12200000). Shipped.
- **Route margin (14:40–16:30):** on 12300000 / 12400000: 1.5 +0.54 / +4.67, 1.2 +1.60 / +5.58, 1.0 +0.62 / −6.25,
  0.8 −0.45 / −2.58. 1.2 fresh: full mix +0.95 ±0.50 (12500000), The Expedition +2.50 ±1.62 (12600000), protected
  (12700000) −0.78 to +2.50. Shipped.
- **Finished (16:10–16:50):** `override-study` of sequences (`sequencePlan=2`) on The Expedition, 60 games from 12800000,
  with `--follow 1` (the variant keeps its seat) and without. Tells whether the planner's preferred orders win when
  played out, i.e. whether its values or its execution are at fault. Result: ties overall (−0.3 ±0.8 following,
  +0.1 ±0.7 shipped afterward); early game −9.1 ±2.6 following, −3.5 ±3.1 not (second run's baseline had route
  margin 1.2). [Write-up](analysis/2026-11-29-trade-pace.md).

### Night of 2026-11-29: road rules, rounds left, side builds (The Expedition first, then the full mix)

- **Why:** CROWN67 (owner's game, 3 players on the redesigned 21-point Expedition) showed bots
  trading Longest Road back and forth early, building roads while a settlement waited, and one
  bot blind to far land beyond 14 pieces ([diagnosis](analysis/2026-11-29-crown67-diagnosis.md)).
  Candidates are structural rules behind knobs, all off in shipped.
- **Tells us:** whether each rule wins, how often it changes a decision (`trigger-rate`), and
  whether it holds on the protected games.
- **Setup:** `select --field shipped --baseline shipped`; The Expedition 200 seeds from 11100000
  (baseline saved, `training/data/sel/exp-11100000.json`); full mix 600 seeds from 11200000; protected
  games via the new `protected` command, 200 seeds from 10300000.
- **ETA (measured):** an Expedition candidate about 2.5 minutes; a full-mix candidate about 7 minutes
  (baseline about 8); the protected screen about 30 minutes per candidate.
- **Result (2026-11-29, 23:50–05:10):** shipped `roadAtEnd=2` (Longest Road worth 2 × its chance to stick):
  +7.42 ±1.54 pp on fresh Expedition seeds (11400000), +0.33 ±0.40 on the full mix, every protected game
  above −2 pp (lowest pooled base 5p ≈ −0.2, Middle Fog ≈ 0.0 over 600 seeds); eval vs Intermediate ×1.91.
  `roadAtEnd=1` +9.79 on The Expedition but negative on the base island and Magnetic North; ties: `routeReach` 40,
  `sideSurplus`, `horizonModel`, `routeMargin` 3; losses: `arrivalDiscount` −4.83, `schedule` −4.08, `routeMargin` 4 −3.33.
  [Write-up](analysis/2026-11-29-night-results.md).

### Grain and ore lean for high targets (setup)

- **Why:** in two Jumbotan games with a person, bots started without ore and finished at 6–10 of 18. Knob `cityTarget` leaned setup toward grain and ore as the target rises above 10.
- **Result (2026-11-29, 600 seeds from 10400000, full mix, about 75 minutes on a shared machine):** 0.5 +0.20 ±0.59 pp, 1 +0.14 ±0.69, 2 −1.15 ±0.72 vs shipped. No gain; removed. [Write-up](analysis/2026-11-28-jumbotan-weak-seats.md).

### Release check: eval after the far-land knobs (and with the refreshed board snapshot)

- **Why:** standard `eval --games 2000` before merging; the snapshot refreshed today adds boards, Roadrace among them.
- **Result (2026-11-28):** Advanced won **56.4% ±1.1%** against a fair 30.0% (×1.88), 0.4% unfinished (all Roadrace at 4 players), 1,330 ms per game on a busy machine. Main's bot on the same snapshot and seeds: 57.6% ±1.1% (×1.92), 0.3% unfinished; the gap is within noise. The fall from 58.9% (11-26) comes with the new boards: on Roadrace Advanced wins 1% against Intermediate on main too ([write-up](analysis/2026-11-28-roadrace-route-goal.md)).

### Far-land routes (The Expedition, then the full mix)

- **Why:** bots ignored The Expedition's far ore and grain island (route plans stopped at 5 pieces, and any open nearby spot came first). General candidate: `routeReach=14;routeMargin=2;pieceScarcity=1`.
- **Setup:** `select --field shipped --baseline shipped`: The Expedition grid (200 seeds from 10100000), full mix held out (600 from 10200000), protected games (200 from 10300000, then 400 more from 10300200 for base 3–5p).
- **Result (2026-11-28, about 3 hours in all):** The Expedition **+23.42 ±2.10 pp**; full mix **+1.87 ±0.65 pp**; no protected game below −2 pp (worst first screen base 4p −1.13, which came back +1.06 ±0.56 on 400 more seeds). Shipped. [Write-up](analysis/2026-11-28-far-land-routes.md).

### Candy train stops counted as gold (Christmas Candy)

- **Why:** Advanced ignored candy trains when placing and building. Train stops now count as gold-like pips (`trainSpot` share, less toward the end of the line; `bots/advanced/geometry.ts`). Measure the gain in candy games and pick the share.
- **Setup:** `select` of trainSpot 0.6 / 0.85 / 1.1 vs 0 (trains ignored), 600 rotated seeds, `--settings '{"christmasCandy":true,"candyTrains":true}'`, field Intermediate. A 60-seed smoke run gave +35 ±4.7 pp for 0.85.
- **Result (2026-11-27, 600 seeds × 4 arms, about 15 minutes):** 0.85 won **76.9%** vs 48.6% ignoring trains (**+26.78 ±1.43 pp** paired); 1.1 +27.42, 0.6 +21.89. Shipped at 0.85. [Write-up](analysis/2026-11-27-candy-train-stops.md). Standard `eval --games 2000` (no candy) after the change: 58.9% ±1.1% (×1.98), same as before.

### Check after widening undo

- **Why:** undo history now covers discards, the robber, gold, candy, and played cards, for bots' moves too; confirm bot play and speed are unchanged.
- **Result (2026-12-02, `eval --games 2000`):** Advanced won **62.8% ±1.1%** (×2.10), the same as the check below, 1021 ms per game (816 then; the machine's load differed, so this doesn't measure a slowdown).

### Check after candy trains stop at lookouts and watchtowers

- **Why:** bots now count a train's dots for lookouts and watchtowers on its track; confirm nothing else moved.
- **Result (2026-12-03, `eval --games 2000`, about 2 minutes):** Advanced won **62.8% ±1.1%** (×2.10), the same as the check below, 816 ms per game. The eval's rooms rarely put Cartographers and trains together, so this does not measure the new income.

### Check after making the lookout rules the Cartographers standard

- **Why:** Cartographers maps now play lookouts, watchtowers, paths, one-time charts, and the two-network points rule by default (the variants swapped numbers: "Variant 2" in the entry below is now Variant 1); confirm Advanced still beats Intermediate.
- **Result (2026-12-03, `eval --games 2000`, a few minutes on a busy machine):** Advanced won **62.8% ±1.1%** against a fair 30.0% (×2.10), 1051 ms per game. 62.3% before, over the full map mix, so this says nothing about Cartographers maps alone. The same 0.4% unfinished, on `new-base-board-331r`.
  Bots don't plan around the two-network rule, beyond not pathing to a third network.

### Check after adding Cartographers Variant 2 and bot personalities

- **Why:** Variant 2 (lookouts, watchtowers, paths) and the admin-only "Lodestone" personality touch income, robber, and Cartographers code every bot shares; confirm the default rules and the standard bot play as before.
- **Result (2026-12-02, `eval --games 2000`, 2 minutes):** same numbers as main on the same seeds: Advanced won **62.3% ±1.1%** against a fair 30.0% (×2.08). 0.4% unfinished on both, all on `new-base-board-331r` with four players.
  Eval plays Variant 1 only. Neither Variant 2 play nor the personality's strength was measured; the personality ended setup with 15 lodestone dots against 5 over 6 Compass Sea setups.

### Check after making counter-offers rarer

- **Why:** Advanced countered about 1.3 times per round in all-bot games, which crowds the table. Counters now need 0.4 more gain than a plain trade, only one counter goes to each offer, and a bot waits three rounds before countering anyone again (`bots/advanced/trade.ts`). Confirm Advanced still beats Intermediate.
- **Result (2026-11-26, `eval --games 2000`, a few minutes):** Advanced won **58.9% ±1.1%** against a fair 29.7% (×1.98), no unfinished games, 735 ms per game. Not weaker than before (57.0%). Counters in the six-game check of `tests/advanced-bot.test.ts` fell from 1.28 to 0.23 per round (six games; the test keeps three: 1.25 to 0.20).

### Check after replacing finished charts with megacities

- **Why:** Cartographers swapped the finished-chart point for megacities, and every bot level got a simple megacity move (build one when legal, chart toward one beside its city); confirm Advanced still beats Intermediate.
- **Result (2026-11-24, `eval --games 2000`, about 20 minutes):** Advanced won **57.0% ±1.1%** against a fair 29.7% (×1.92), no unfinished games, 571 ms per game. Same as before (56.8%).
  Megacities were rare across the full map mix: 0.04 per Advanced seat per game, 0.05 per Intermediate seat. Not a test of whether the move helps.

### Check after adding Cities & Knights

- **Why:** commodities joined `RESOURCES`, so the bots now reason over `TILE_RESOURCES`; confirm the base-game bots play as before.
- **Result (2026-11-21, `eval --games 2000`, about 23 minutes on a busy machine):** Advanced won **56.8% ±1.1%** against a fair 29.7% (×1.91), no unfinished games, 687 ms per game. Same as the last check (56.4%).
  Cities & Knights itself is played by one hand-written layer for every level (`shared/bots/knights.ts`); `tests/knights-bots.test.ts` plays full games. Not tuned or measured for strength.

### Robber blocks one number (Cartographers)

- **Why:** the robber now blocks only a charted tile's most likely number; check that Advanced counting just that number is no weaker.
- **Result (2026-11-19, about 12 minutes):** Cartographers maps (1,200 seeds) **+1.12 ±0.52 pp** vs main's bot; ×1.92 vs Intermediate (2,000 games).
  Shipped. [Write-up](analysis/2026-11-19-robber-top-number.md).

### Check after replacing survey ships with finished charts

- **Why:** Cartographers lost survey ships and every bot level got a simple finished-chart move, so confirm Advanced still beats Intermediate.
- **Result (2026-11-18, `eval --games 2000`, a few minutes):** Advanced won **56.4% ±1.1%** against a fair 29.7% (×1.90), no unfinished games.
  Finished charts scored little: 0.07 points per Advanced seat per game, 0.15 per Intermediate seat, averaged over all maps. Not a test of whether the move helps.

### Shipping test for the combined bot

- **Why:** confirm last night's +2.32 pp on seeds that didn't pick the candidate, on the owner's nine protected games.
- **Result (2026-11-18 11:37–12:20, about 43 minutes):** all maps (1,200) **+1.26 ±0.60 pp**; placement forecast alone +0.60 ±0.37.
  Every protected game is above −2 pp; lowest are base 2 players −1.59 ±1.04 and Jumbotan 2 players −1.00 ±1.09 (600 seeds each after follow-up).
  No unfinished games. Shipped. Found and fixed a crash: discards above 19 of one resource were refused.
  [Write-up](analysis/2026-11-18-shipping-combined-bot.md).

### Faster placement forecast

- **Result (2026-11-18 03:00–03:04):** `setupForecast` 0.25, looking three road pieces ahead at setup: **+0.87 ±0.54 pp** (600 seeds 9100000).
  CPU did not improve: placement at 6 players median 9.4 ms, worst 27.5 (shipped 1.2 and 10.8). Write-up:
  [analysis](analysis/2026-11-18-forecast-roads-placement.md).

### Shipping checks without the placement forecast

- **Result (2026-11-18 02:45–02:58, `roadRace` 1, `overLimitTrade` 1, road race on build turns only, new seeds):** all maps (600) +0.73 ±0.77 pp
  (`roadRace` alone +0.71 ±0.55, `overLimitTrade` alone +0.14 ±0.69). Base island 4 players (200) −1.75 ±1.11, The Channel (150) −0.79 ±1.16,
  Middle Fog (150) 0.00 ±1.50, 5–6 players (150) +0.29 ±1.00, 2-player Jumbotan (150) +1.33 ±1.89. Road held 0.36 vs 0.26; discards 1.37 vs 1.84.
  CPU at 6 players: median 0.86 ms, worst 10.9 (shipped 0.36, 10.8). Not a clear gain; don't ship as is.

### Shipping checks for the candidate

- **Result (2026-11-18 02:25–02:38, `setupForecast` 0.25, `roadRace` 1, `overLimitTrade` 1 vs the shipped bot, fresh seeds):** all maps
  (600) **+2.32 ±0.86 pp**; placement alone on those seeds +0.08 ±0.63. Base island 4 players (200) +2.75 ±1.32, The Channel (150)
  +3.17 ±1.56, Middle Fog (150) −1.37 ±1.61, 5–6 players (150) +1.91 ±1.18. No unfinished games. Road held 0.36 vs 0.27. CPU at 6 players:
  median 1.48 ms vs 0.36, worst 28.0 vs 10.8 (placement); too slow for the free plan.

### Over-limit trades, realistic placement forecast, forecasting opponents

- **Result (2026-11-18 02:10–02:21):** field `shipped`, reused baseline (600 seeds 8600000, not independent of earlier runs on those
  seeds): `overLimitTrade` +0.43 ±0.68 pp (discards 1.49 vs 1.92 a game), `setupForecast` 0.25 +0.73 ±0.61, 0.4 +0.27 ±0.70.
  Every opponent forecasting placements at 0.25 (300 seeds 8800000), against a seat without it: 0.25 **+2.69 ±0.81**, 0.5 +2.82 ±1.17.
  The forecast's edge holds against opponents who forecast too; weights 0.25 to 0.5 can't be told apart.

### End-of-turn audit

- **Result (2026-11-18, 100 games, 16 paired rollouts, option minus ending the turn):** bank trade +0.1 ±0.7 pp (296), road for length
  −0.9 ±1.3 (123), any road −2.8 ±2.7 (22): no general leak. Over the discard limit: bank trade +2.5 ±1.3 (102), road +1.6 ±1.4
  (28). Near the limit: trade −2.4 ±1.4. Rollouts that hit an impossible gold payout are dropped. `training/data/turn-end-1.json`.

### Confirmation pilot: placement forecast and spare roads

- **Result (2026-11-18 01:50–02:00, A − shared baseline):** 600 seeds 8600000, all maps: `setupForecast` 0.25 **+1.57 ±0.63 pp**,
  `roadRace` 1 (spare roads plus the close-race goal) +0.79 ±0.62, both +1.78 ±0.81. Road held at the end 0.34 vs 0.27.
  2-player Jumbotan (150 seeds 8700000): road race −0.67 ±0.94, road held 0.55 vs 0.50. Not shipped; shipping checks not run.

### Fresh-seed check of the narrowed ideas

- **Result (2026-11-18 01:40–01:48, 400 seeds 8400000, vs one baseline):** `setupForecast` 0.25 +0.93 ±0.84, 0.5 −0.55 ±0.98,
  `roadRace` 1 +0.54 ±0.90, `forecastPlan` 1 −0.11 ±0.75, all three +0.17 ±1.10 pp. 2-player Jumbotan (150 seeds): road
  race −2.00 ±1.88 vs `shipped`, −1.67 ±1.86 vs `style:roadracer`. Spare-only roads held the award less (0.22 vs 0.26;
  Jumbotan 0.42 vs 0.50) because that version had dropped the old close-race goal, since restored.

### Override study 2: after the first fixes

- **Result (2026-11-18 01:27–01:39, 120 games, largely the same seeds as study 1, so not independent):** forecast −0.1 ±0.8 pp
  over 343 decisions (route choice mid +2.9 ±1.4, early −1.7 ±1.8; city choice −1.8 ±1.6). Road race +0.5 ±0.7 over 336
  (spare-card road +3.0 ±1.1; changing the road being built −3.0 ±1.5). Placement forecast +1.0 ±1.7 over 191
  decisions. Many cuts were read, so single cells are leads only. Rows: `training/data/override-2.json`.

### Override study 1: which disagreements with the shipped bot are good

- **Result (2026-11-18, 150 games, 16 paired rollouts per decision, variant's move minus shipped's):** forecast
  −1.0 ±0.7 pp over 442 decisions (different city, mid game −10.0 ±3.1; skipping an affordable settlement −2.2 ±1.8);
  road race −0.1 ±0.7 over 438 (spare-card road mid +2.8 ±2.0, late +2.3 ±1.5, early −3.1 ±1.5; replacing a road
  −2.5 ±1.3). A 1/20-card change moves the forecast 0.17 pp against 4.41 pp between its top plans, so its errors
  are systematic rather than chaotic. Rows: `training/data/override-1.json`.

### Forecast and road pilots with shared baselines

- **Result (2026-11-18, `select`, 100 seeds per pilot, A − baseline):** all maps, field `shipped`, spread 5:
  `forecastPlan` +0.30 ±1.83, with margin 0.03 −0.27 ±1.98, `setupForecast` 0.25 +1.32 ±1.33, 0.5 +0.73 ±1.72 pp.
  2-player Jumbotan vs `shipped`: `roadRace` 0.5 −2.00 ±2.24, 1 −1.50 ±2.51 pp; road held 0.58 and 0.61 (from
  0.50), road length 8.5 (from 7.0), but 0.3 fewer cities and settlements each. Vs `style:roadracer`: −1.00 ±2.35
  and +1.50 ±2.70 pp. A wider forecast spread removed the earlier harm; nothing is shown better yet.

### Road race v2 and first forecast pilots

- **Result (2026-11-18 00:37–01:06, A − B vs the shipped bot, 300 seeds):** road race v2 (only what committing
  adds): `roadRace` 1 −0.36 ±1.15 pp vs `shipped`, +0.21 ±1.20 vs `style:roadracer`; 0.5 −0.01 ±1.11. Road ranked
  first on 2–3% of turns (was 9%). `forecastPlan` 1: −2.43 ±1.13; with `roadRace` 0.5: −3.43 ±1.25; `setupForecast`
  0.5: −1.96 ±1.19; 1: −2.21 ±1.24 (all at spread 2.5). Prediction (`forecast-check`, 120 games, spread 5), Brier
  forecast / even / network: after setup 0.1874 / 0.1925 / 0.2135, early 0.2077 / 0.2118 / 0.2582, mid 0.1874 /
  0.2220 / 0.2721, late 0.1829 / 0.2268 / 0.2522. Nothing shipped; all knobs stay off.

### Longest Road race weights (road-race.ts): holds the road more, no win gain

- **Why:** the first version (`roadRace` 1) held the road more but won less on 2-player Jumbotan.
- **Result (2026-11-18 00:10–00:25, 300 seeds; A − B vs the shipped bot):** against `shipped` (seeds
  8100000): 0.25 −0.44 ±1.06, 0.5 −1.05 ±1.09, 1 −2.31 ±1.15 pp. Against `style:roadracer` (8200000):
  0.25 +0.93 ±1.19, 0.5 +0.47 ±1.25, 1 −1.13 ±1.26 pp. Road held at the end vs `shipped`: 0.28, 0.31 and
  0.34, from 0.26. Not shipped: a separate road goal ignores what its cards could buy instead.

### Scorer benchmark 1 (PLAN Phase 3 step 2)

- **Why:** before training a new value network, measure how well a stopped rollout scored by a
  network (or by points) picks the same strategy as full rollouts, on positions where the answer
  is known. It is the target any new scorer must hit.
- **What:** 400 positions from r1 self-play (100 games, seeds 7100000, 3 players, every 3rd own turn
  plus setup, 4 per game: `training/data/bench-positions.json`); 48 rollouts per strategy played to
  the end, snapshotted at 2, 4, 6, 10 rounds and scored by w1, w1td, w1lin and points.
  `scorer-bench --positions training/data/bench-positions.json --rollouts 48 --scorers w1,w1td,w1lin --out training/data/bench-1.json`.
- **ETA:** started 13:20, pilot pace ~1.6 CPU-s per rollout set → about 40 min (14:00).
- **Result (13:20–13:48, 27.6 min, 50 CPU-s per position):** per-choice gain of the pick, judged by full
  rollouts on the other half: full +0.9 ±0.4, w1@4 +0.9, w1@6 +1.0 ±0.5, w1@10 +1.0, points@4–6 +0.2 pp.
  Full rollouts agree with themselves 38%; true advantage spread ~3.5 pp vs ~8.5 pp noise at 24
  rollouts. w1 picks cards 31–34% (full 21%). Pair correlation w1 0.10/0.21/0.33/0.52 at 2/4/6/10
  rounds. Write-up in ANALYSIS.md.

### Award counts (Longest Road / Largest Army diagnosis)

- **Why:** owner reports people keep both awards from the bot, especially at 2 players and on
  Jumbotan. Measure how bots hold awards before changing how they're valued (ANALYSIS.md).
- **Result (2026-11-17 13:30–14:00, r1 hero, `eval --rotate`, THREADS=4, alongside the scorer benchmark):**
  - All maps, 2 players, 300 seeds 7500000 (road at end hero/field; army at end; win):
    vs r1 0.45/0.45, 0.42/0.42; vs Intermediate 0.59/0.30, 0.51/0.37, 75.0%; vs style:builder
    0.41/0.49, 0.43/0.41, 49.2%; vs style:cards 0.65/0.17, 0.45/0.39, 61.3%. Self-play winner held
    the road in 72% of games, the army in 56%.
  - Jumbotan (`new-base-board-16`), 150 seeds 7600000, road at end hero/field:
    vs r1 2p 0.50, 3p 0.33, 4p 0.25 (even); vs strategy:expand 2p 0.49/0.51, 3p 0.33/0.34, 4p 0.22/0.26
    (r1 wins 55.3%, 42.0%, 31.3%); vs Intermediate 2p 0.70/0.30, 3p 0.66/0.17, 4p 0.63/0.12. Road lengths
    7.0–8.6. No bot field takes the road from r1 the way the person did (4 of 4 games, kept every time).

### Goal valuation v2 (goalModel 1) vs r1: no gain

- **Result (2026-11-17 afternoon, 400 seeds 7400000, field r1):** need-based income and measured enabling
  (goals.ts): enableValue 0 +0.05 ±1.11, 3 −0.98 ±1.06, 6 −0.78 ±1.08 pp; with enabling over the best
  three next goals: 3 −1.15 ±1.11, 6 −0.43 ±1.08 pp. With enabling it plays almost like r1 (settlements
  2.9 vs 3.1, cities 2.2 vs 2.1, cards 4.4 vs 4.3). One seat's CPU per game roughly doubles (profile: 569
  vs 257 ms). Not shipped.

### Tuning the plan-based planner's knobs (from r1): no gain

- **Result (2026-11-17 06:08–06:50):** 12 generations × 2,400 games (field r1, r1, trader, hoarder). Moves:
  pointPerCard 0.22→0.27, roundsPerPoint 2.2→2.6, cityOption 0.4→0.17, longestRoadReach 3.0→3.5,
  partnerGain up. `select` vs r1 (600 fresh seeds 7300000, field r1): t3 +0.9 ±0.8, t3-g8 +0.2 ±0.8,
  t3-g4 −0.6 ±0.8 pp. Not shipped: like every earlier tune, inside the noise.

### Stopped-rollout probe (cheaper teacher check): fails

- **Result (2026-11-17 05:41–06:07):** rollouts stopped after 6 rounds and scored by w1: −1.1 ±3.3 pp vs r1
  (same 60 seeds as v3's +6.7). 2.5× cheaper (101 vs 251 s per game) but the gain is gone; it picks
  cards 36% and current only 24%. w1 can't judge positions six rounds out well enough.

### Strategy probe v3 (dice leak fixed)

- **Result (2026-11-17 04:32–05:40):** +6.7 ±3.2 pp vs r1 (40.0% vs 33.3%, 60 seeds 7100000 × 3 seats, 3 players,
  24 rollouts, every 3rd own turn). Choices: current 31%, cards 30%, cities 22%, expand 11%, explore 4%,
  chart 1%; at setup current 66%. 251 s per game. Choices in `strategy-probe-3.json`.
- Selector `sel2` fit on its 1,747 choices: again no network beat the average (label sd 8–10 pp,
  mean advantages −3.4 to +1.8 pp).

### Strategy probe v2 (dice leak: result invalid)

- **Result (2026-11-17 03:11–04:31):** +13.3 ±2.9 pp vs r1 (46.7% vs 33.3%, 60 seeds × 3 seats, 3 players).
  **Not valid:** rooms default to balanced dice, whose upcoming order is in `state.diceDeck`, and
  `determinize` (search.ts) didn't reshuffle it, so rollouts knew the next rolls until the deck's
  reshuffle (up to 24 rolls). Same flaw in the pilot (+8.5) and in the 2026-11-12 build-move probe.
  Fixed 2026-11-17 04:30 (tests/search.test.ts covers it). Choices saved in strategy-probe-2.json.
- Selector fit on its 1,744 choices (`sel1`): no network beat predicting the average; the label
  spread (sd 10–11 pp) is no larger than paired rollout noise. Too noisy to learn from.

### Goal-lean strategies, fixed for the whole game, vs r1

- **Result (2026-11-17 02:55–03:05, 300 seeds 6000000):** expand −3.2 ±1.2, cities +0.9 ±1.3, cards
  +1.5 ±1.3, explore −1.4 ±1.2, chart −2.3 ±0.7 pp. They follow through: cities 2.6 cities vs 2.1, expand
  3.4 settlements vs 3.1, cards 6.4 development cards vs 4.0. Much less harmful than the presets.

### Strategy probe pilot (PLAN Phase 1)

- **Result (2026-11-17, 00:55–02:51, against s2):** the strategy seat won 33.5% ±3.3% (fair 25%); the
  same seats with s2: 25.0%. Paired +8.5 ±3.0 pp (50 seeds, 200 games, 4 players, all maps). 1,608
  choices: current 43%, cities 18%, cards 16%, expand 13%, explore 8%, chart 2%; at setup current 69%.
  411 s per game (about 7 CPU-min). Choices in `training/data/strategy-probe-1.json`.

### Plan-based planner with races and goal options → shipped as `r1`

- **Why:** test the plan-based planner (`planner` 1) with the rival model's odds and what a
  settlement makes possible next; ship it if it passes the shipping lane.
- **Results (2026-11-17, 01:15–02:15), all vs `s2` in the same seats, shipped field:**
  - Selection (400 seeds 6100000): planner alone −0.2 ±1.1; + races +0.7 ±1.2; + `cityOption` 0.4
    +2.0 ±1.2; + `frontierOption` 0.4 +3.4 ±1.2; both +3.5 ±1.1; frontier 0.8 +2.5, both at 0.4/0.8 +3.0.
  - Fresh seeds: +3.8 ±0.9 (600 seeds 6300000, fog exploring on); +2.4 ±0.9 (600 seeds 6500000,
    fog exploring off). Every table size positive on the first set.
  - Protected: base island 4p +2.5 ±1.5 (200 seeds); The Channel +1.5 ±1.4 (150); Middle Fog −1.1 ±1.6
    with fog exploring (ships 3.1 vs 1.2, dead routes 2.9 vs 2.0), +3.9 ±1.6 with it off; Cartographers
    maps (after adding a survey goal) +2.6 ±1.4 (300 seeds), survey ships 0.22 vs 0.16.
  - Advanced vs Intermediate (`eval --games 2000`): 56.6% vs 29.7% fair (×1.91), was 49.7% (×1.65).
  - `npm test` passes (bot CPU per move included).

### Race model in the old planner

- **Result (2026-11-17, 01:00–01:07):** `raceModel` 1 vs 0, `planner` 0: +1.1 ±0.9 pp (400 seeds 6100000).

### Fixed-strategy pass (PLAN Phase 1)

- **Result (2026-11-17):** each strategy as one seat vs shipped bots, 300 seeds, 1,114 games, paired vs
  shipped in the same seats: expand −6.3 ±1.3, cities −1.8 ±1.3, cards −6.7 ±1.2, explore −0.1 ±1.3,
  chart −1.0 ±0.8 pp. No strategy wins everywhere (expected). expand builds 6.9 roads vs 5.0 but only
  3.3 settlements vs 2.9 (dead routes 3.0 vs 2.0): roads to spots it then loses. cities ends with no more
  cities (2.4 vs 2.3) because it settles less. Write-up in ANALYSIS.md.

### Roadrace route fix vs the old bot

- **Why:** bots almost never finished Roadrace (`new-base-board-11`, finish area required to win).
- **Result (2026-11-16 17:56–17:59):** fixed Advanced won 68.5% vs the old bot's 3.2% in the same seats
  (+67 pp ±3.6, 100 seeds, 251 games each; 2p +77, 3p +58). Its games left unfinished: 29.5% vs 92%,
  mostly the old-bot opponents still stalling. All-Advanced tables: 10% unfinished (was 88%); the rest
  are the `routeLinks: settlement` variation with every ship spent.

### The Channel check (`new-board-4`)

- **Result (2026-11-16 17:53–17:55):** exactly 0.00% over 150 seeds, 673 games each: identical games.

### Standard bot-strength check after the income fix

- **Result (2026-11-16, 17:45–17:47):** Advanced vs Intermediate 49.7% vs 30.1% fair (×1.65), 2,000 games,
  live boards only (not comparable to the old ×1.72, which included deleted built-ins). 1.9% unfinished,
  all on Roadrace (`new-base-board-11`): bots never finish there (88% unfinished, same on HEAD).

### C1/C2 safety check at 5–6 players (Cartographers)

- **Why:** the pilot leaned negative at 5–6 players on tiny samples; make sure the income fix doesn't
  hurt big Cartographers tables.
- **Result (2026-11-16, 17:35–17:40):** +1.4 pp ±0.7 (19.5% vs 18.2%, 300 seeds, 1,649 games each;
  5p +1.7, 6p +1.0). 95% range about −0.1 to +2.8 pp: passes the −2 pp floor. More survey ships
  (0.29 vs 0.22) and charts (1.79 vs 1.56).

### C1/C2 check off Cartographers (base island, 4 players)

- **Result (2026-11-16 17:35):** exactly 0.00% over 100 seeds, 400 games each: identical games, as
  expected (charts, splits, relays, and surveys exist only in Cartographers).

### C1/C2 pilot on Cartographers maps

- **Why:** check whether counting charted numbers, splits, relays, and lodestone in the Advanced
  bot's income estimate (C1/C2 in [ADVANCED.md](ADVANCED.md)) changes how often it wins.
- **Result (2026-11-16, 17:29–17:34):** +0.5 pp ±1.0 (28.7% vs 28.1%, 300 seeds, 1,067 games each,
  live Cartographers boards, seeds 3300000). No measurable win change. It charts a little more
  (3.19 vs 3.03 per game) and builds slightly more survey ships (0.20 vs 0.17). The fixed side's games
  were timed at 2,430 vs 677 ms, but single-threaded on the same 12 games it is 283 vs 267 ms:
  a timing quirk of the first side in `compare`, not a CPU cost.

### Gate zero: baseline check

- **Why:** before testing a change, make sure the comparison tool measures exactly zero when
  nothing has changed.
- **Result (2026-11-16):** 0.00% ±0.00% over 100 seeds, 382 games each side. The frozen baseline is
  isolated.
- Ran on the old map mix (built-ins included).

### First C1/C2 pilot (stopped)

- Stopped at 2026-11-16 17:25: training was mixing in built-in maps no longer on the live site
  (including a 5–6 player "magnetic-north"). Restarted above on live boards only.
