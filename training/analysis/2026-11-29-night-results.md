# Night of 2026-11-29: road rules, far land, rounds left

**Question.** Which structural rules behind the habits seen in CROWN67
([diagnosis](2026-11-29-crown67-diagnosis.md)) make the Advanced bot stronger: on The
Expedition first (the owner's request), then on every map (no board-specific rules)?

**Sources.** `select --field shipped --baseline shipped`, paired and rotated. The Expedition: 200
seeds from 11100000 (one saved baseline for every candidate). Full mix: 600 seeds from 11200000.
Protected games: the new `protected` command, 200 seeds from 10300000 (400 more from 10300200 where
a first screen fell below −1 pp). How often each candidate changes a decision: `trigger-rate`
(shipped self-play, 60 Expedition games and 150 full-mix games from 9200000). Logs in
`training/data/sel/` (not committed).

Every result is given with how often the change fires, because a tie from a change that rarely
fires says little about the idea (the owner's point).

## Results (checked)

| Candidate (knob)                                        | Fires: Expedition / mix | The Expedition  | Full mix    |
| ------------------------------------------------------- | ----------------------- | --------------- | ----------- |
| No flat Longest Road goal (`roadAtEnd=1`)               | 2.8% / 1.8%             | **+9.79 ±1.49** | +0.64 ±0.68 |
| Flat goal worth 2 × chance it sticks (`roadAtEnd=2`)    | –                       | **+7.63 ±1.43** | +0.33 ±0.40 |
| Flat goal for spare cards early (`roadGoalSpare=1`)     | 1.1% / 0.1%             | +5.46 ±1.41     | –           |
| Settle to cut a rival's road (`roadBlock=1`)            | 0.7% / 1.0%             | +0.87 ±0.58     | –           |
| No distance cap (`routeReach=40`)                       | 0.9% / 0.0%             | −0.25 ±0.35     | –           |
| … bounded by pieces left (`routePieces=1`)              | same                    | −0.25 ±0.35     | –           |
| Production only after arrival (`arrivalDiscount=1`)     | 5.9% / 2.4%             | −4.83 ±1.71     | –           |
| Rounds left by table size (`horizonModel=1`)            | 1.5% / 1.6%             | +0.08 ±0.88     | −0.39 ±0.65 |
| Side builds from spare cards only (`sideSurplus=2`)     | 1.3% / 1.5%             | +0.75 ±0.99     | −0.22 ±0.59 |
| Two-plan order: near settlement vs route (`schedule=1`) | 10.6% / 1.8%            | −4.08 ±1.58     | –           |

Follow-ups (400 more seeds from 10300200) for `roadAtEnd=1`: base 2p +0.38 ±0.99, base 5p −0.60 ±0.53.

`roadAtEnd=2` on 200 fresh Expedition seeds (11400000, used for nothing else): **+7.42 ±1.54** (edge ×1.215).
Standard eval after shipping it: Advanced 57.1% ±1.1% against a fair 30.0% vs Intermediate (×1.91; the
last release had ×1.88), 0.4% unfinished, all on Roadrace.

Raising `routeMargin` (settling a reached spot before a route more often), The Expedition: 3 −0.29 ±1.42,
4 −3.33 ±1.63. With the two-plan rule's −4.08 the other way, 2 is near the best in bot games.

`roadAtEnd=1` beyond the shipped field: with every rival playing it, +11.96 ±1.46 (a shipped seat
among them wins ×0.655 of its fair share); against `--field zoo` (nine personalities), +6.71 ±1.63.

Protected games, first screens:

| Game        | `roadAtEnd=1` | `roadAtEnd=2`                        |
| ----------- | ------------- | ------------------------------------ |
| Base 2p     | −2.75 ±1.55   | +1.25 ±0.55; +0.25 ±0.50 on 400 more |
| Base 3p     | −0.67 ±1.40   | +1.17 ±0.83                          |
| Base 4p     | −0.13 ±1.04   | +0.13 ±0.67                          |
| Base 5p     | −1.20 ±0.77   | +0.40 ±0.63; −0.45 ±0.40 on 400 more |
| Base 6p     | −1.92 ±0.70   | 0.00 ±0.55                           |
| The Channel | +1.73 ±0.89   | +1.02 ±0.50                          |
| Middle Fog  | −1.00 ±1.16   | −1.10 ±0.70; +0.57 ±0.55 on 400 more |
| Magnetic N. | −1.55 ±1.02   | +0.28 ±0.73                          |
| Jumbotan 2p | −0.75 ±1.68   | 0.00 ±1.00                           |

## What each result says

- **Longest Road should be valued by the chance of holding it at the end.** Dropping the flat goal
  wins big where boards are long (The Expedition, The Channel) and loses on the base island, where
  an early take often sticks. Measured keep rates ([award keep](2026-11-29-award-keep.md)) explain
  both, and valuing a take at 2 points × that chance keeps most of the gain while turning base 2p
  from −2.75 to +1.25.
- **The distance cap was harmless to remove but nearly never mattered** (it fires in a third of
  Expedition games, almost never elsewhere). So the tie is no evidence either way.
- **Arrival discount double-counts time.** Ranking by payoff ÷ (1 + wait) already orders plans by
  Smith's rule; taking the wait off the payoff as well charges for it twice. Scrapped as built.
- **Rounds left by table size was more accurate but changed nothing** ([rounds left](2026-11-29-rounds-left.md)),
  even at 5–6 players. Inferred: `pointPerCard` was tuned with the old horizon, so fixing one
  without the other only reprices production against points. Worth redoing as a joint fit.
- **Side builds from spare cards only: no effect.** The compounding 0.75-turn test is real, but
  holding those cards neither helps nor hurts in bot games.
- **The two-plan order rule lost 4 pp** by sending the bot to far routes even more. Read with
  CROWN67: its own values rate a far ore spot about 8× a near settlement, and that ratio is what
  to question next, not the ordering. Raising `routeMargin` (settle first more often) is the test.

## Verdict

- **Shipped `roadAtEnd=2`:** +7.42 ±1.54 pp on fresh Expedition seeds (+7.63 ±1.43 on the pilot seeds),
  +0.33 ±0.40 on the full mix (no measurable change there), every protected game passing (lowest
  pooled: base 5p about −0.2 over 600 seeds, Middle Fog about 0.0 over 600). It is a structural rule,
  not a per-map setting: the award is worth what it is worth at the end.
- **Not shipped, kept off as knobs:** `roadAtEnd=1` (base island and Magnetic North lean negative),
  `roadGoalSpare`, `roadBlock`, `routePieces` (ties; the cap almost never binds, worth folding in with a
  CPU check later).
- **Removed:** `arrivalDiscount`, `horizonModel`, `sideSurplus`, `schedule` (see above; their tools stay).
- **Next:** the 8× value gap between a far ore spot and a near settlement (CROWN67 turn 31) is the
  open question for far-land play; a rounds-left model from income, fit jointly with `pointPerCard`;
  the keep chance from the position (rivals' road lengths and spare pieces) instead of table size.

**Reproduce.**

    node training/run.mjs trigger-rate --games 60 --maps new-base-board-6kj9 --variants 'end:roadAtEnd=2'
    node training/run.mjs select --field shipped --baseline shipped --maps new-base-board-6kj9 \
      --games 200 --seed 11100000 --candidates 'knobs:roadAtEnd=2'
    node training/run.mjs protected --candidates 'knobs:roadAtEnd=2'
