# How well the bot knows how many rounds are left

**Question.** Every plan's production is counted over `horizon(econ).rounds`
(`min(25, 2.2 × points the leader still needs)`), the road race starts by it (`roadFrom`), and so
does the scarce-piece charge. How far off is it, and where?

**Sources.** `horizon-check` (new, `training/horizon-check.ts`): shipped self-play, each seat's
first build decision of a turn, estimate beside the rounds the game really had left; finished
games only. Run 1: 300 games from seed 9400000 (23,643 decisions). Run 2: 400 games from
9600000 (30,346 decisions); the per-size line was fit on even seeds and scored on odd seeds.

## Results (checked)

Error in rounds (estimate − actual), run 2:

| Table             | Actual mean left | Shipped bias / abs | Per-size line bias / abs |
| ----------------- | ---------------- | ------------------ | ------------------------ |
| All (held-out)    | 13.0             | +1.1 / 5.3         | +0.6 / 4.5               |
| Base 2p           | 16.0             | −4.9 / 6.5         | +1.7 / 6.7               |
| Base 3p           | 11.0             | −0.2 / 2.9         | +0.6 / 3.0               |
| Base 4p           | 8.6              | +1.9 / 2.6         | −0.6 / 2.2               |
| Base 5p           | 5.4              | +4.6 / 4.6         | +0.1 / 1.4               |
| Base 6p           | 4.9              | +5.1 / 5.1         | −0.2 / 1.3               |
| The Expedition 2p | 24.7             | −2.6 / 9.7         | +10.2 / 10.9             |
| The Expedition 3p | 18.8             | +3.8 / 8.3         | +11.9 / 11.9             |

Fit (rounds left = slope × points needed + constant): 2p 2.14, +6.9; 3p 2.29, +0.3;
4p 1.76, −0.4; 5p 1.14, +0.4; 6p 1.07, −0.2.
- Table size is the missing input: every seat collects on every roll, so a round brings about
  n times a seat's own-roll income, and big tables end in far fewer rounds. Shipped overrates the
  game left by about 5 rounds at 5–6 players and underrates it at 2.
- A straight line in "points needed" fails on The Expedition (21 points): points come faster
  as an economy grows, so the line runs 10–12 rounds long there. The 25-round cap hides this.
- Estimating from the leader's pace so far (points gained per round, blended with a prior) was
  worse everywhere (+4 to +22 bias): early pace is slow and says little about the end.
- CROWN67 (with a person) lasted 37 rounds at 3 players for 21 points, longer than self-play
  (18.8 mean left from about 13 points needed): people may play slower games than bots.

**Inferred, not tested here:** a better horizon changes plan values everywhere. The live
knob `horizonModel` (per-size line, still capped at 25) changed no wins (full mix −0.39 ±0.65; 5–6p no better), see [results](2026-11-29-night-results.md); removed.

**Conclusion.** Use table size; keep a cap until a model of compounding points exists. Would change
with a model that predicts the end from income rather than points (each seat's pips and pieces).

**Reproduce.**

    node training/run.mjs horizon-check --games 400 --seed 9600000
