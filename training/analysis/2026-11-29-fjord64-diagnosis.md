# FJORD64: why the bots couldn't keep up with a person's expansion

**Question.** In FJORD64 (2026-11-29 ~12:00, The Expedition, 3 players, 21 points, after the
`roadAtEnd=2` deploy) the person won 21–14–9. Blue (s1) never kept pace with the person's expansion.
Which rules in the bot stopped it from making the person's moves, and which of those would a
general (not per-map) change fix?

**Sources.** Record 50 in `training/data/records.json` (fetched 2026-11-29 12:14 CST, one minute after
the game ended; records keep no invite code, so "FJORD64 = record 50" is inferred from the time).
`seat-study --game 50`, `plan-trace --game 50 --seat s0|s1 --top 40` on commit `cff452d`. Records
45, 46 and 49 (49 is CROWN67) are Expedition games the person also won; they don't replay on the
current engine and were not re-studied here.

## What the record shows (checked)

| Seat         | Start (both settlements)                 | Income (93 turns)                 | First new settlement | Discarded | Final |
| ------------ | ---------------------------------------- | --------------------------------- | -------------------- | --------- | ----- |
| s0 person    | wood3/brick5/wood6, wood9/brick6/sheep11 | 166 (wo47 br47 sh22 wh25 or25)    | turn 12, then 21     | 23        | 21    |
| s1 blue bot  | wood3/wheat5/brick8, brick5/wood3/wood8  | 84 (wo26 br28 wh19 or11, sheep 0) | turn 55              | 17        | 9     |
| s2 white bot | brick11/wheat5/wood9, brick5/ore4/wood9  | 135 (wo66 br35 sh2 wh18 or14)     | turn 47 (city 17)    | 17        | 14    |
- Blue built 13 roads before its first settlement. Its spots in reach grew from 1 (turn 4) to 11
  (turn 49) and it settled none of them; it made 3 bank trades all game.
- The person settled two near spots (turns 12, 21), then pushed roads (four in one turn at 36) and
  reached the far ore land at turn 48, seven turns before blue, on twice blue's income.

## Would the bot have made the person's moves? (checked, `plan-trace --seat s0`)

- Turn 12 settlement (v31, 11 pips brick/wood): the bot's first choice too.
- Turn 21 settlement (v32, 9 pips brick3/brick11/wood8): **34th** of the bot's plans, payoff 0.27
  points, less than the 1 point the settlement itself scores. The top four were all 11–13 piece routes.
- Blue at turn 13 (5 open spots in reach): **no settlement in its top 40**.

## Why (checked in code; effect on wins not yet measured)

1. **The wait ignores trading future surplus and the size of a plan** (`turnsWith`, economy.ts).
   Wait = the slowest missing resource's gap ÷ its income, income floored at 0.08 per round. Blue
   made no sheep, so a 4-card settlement and a 26-card route both waited 12.5 rounds (`cards 4
   wait 12.5` vs `cards 26 wait 14.7`), and the route's bigger payoff won. Surplus wood and brick
   that could be traded in each round count only when already in hand.
2. **Piece scarcity charges near spots against an overrated far one** (`chargeScarcePieces`,
   plans.ts). With 3 settlements left, each settlement is charged a third of its gap to the best
   "in time" payoff (a far route at ~15). A 9-pip near spot falls to a tenth of its value. The
   charge ignores that a near settlement pays for ~40 rounds and comes back as a piece when it becomes a city.
3. **A spot is valued by what it produces, not by what it speeds up.** The near spots were wood
   and brick, the exact cost of the route. The person settled them to fund the expedition; the
   bot's spot value has no term for "my best plan gets cheaper".
4. **Setup leaves a seat unable to settle.** Blue's starts make no sheep at all, so every
   settlement needs a trade. The setup network has no input for "can this seat build a settlement
   without trading".

## Checked vs inferred

Checked: the numbers above, the formulas in the code. Inferred: that 1–3 caused blue's 13 early
roads (consistent with every traced turn) and that fixing them gives more wins. Not yet measured.

## Conclusion

The bot's habits on The Expedition come from how it costs time, not from how it values far land
alone: equal waits hide plan size, and the scarcity charge then picks the biggest payoff. The open
"far spot rated ~8× a near one" ([night](2026-11-29-night-results.md)) is mostly these two effects.
Would change if a corrected wait still never settles near spots, or if fixing it loses on
the base island.

**Verdict.** Rework: pace model with trade-ins, spot value from plans it speeds up, rethink piece
scarcity, setup buildability. Proposal in the conversation of 2026-11-29; not built yet.

**Reproduce.**

    node training/run.mjs seat-study --game 50
    node training/run.mjs plan-trace --game 50 --seat s1 --top 40
    node training/run.mjs plan-trace --game 50 --seat s0 --top 40
