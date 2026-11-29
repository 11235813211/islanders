# Roadrace: bots don't finish the required route

**Question.** The release eval of 2026-11-28 left 8 Roadrace (`new-base-board-331r`, 4 players,
13 points, a finished route required to win) games unfinished after 1,500–2,300 turns. Is that
from the far-land change, and how do bots play this map?

**Sources.** `eval --games 100 --maps new-base-board-331r --players 4` on main (5929bca) and on
branch bot-expedition; `route-goal --maps new-base-board-331r --games 12` (new, in
`training/regions.ts`). Roadrace entered training with the board snapshot refreshed on
2026-11-28, so earlier evals never played it.

| Bot             | Advanced won (fair 25%) | Intermediate won | Unfinished |
| --------------- | ----------------------- | ---------------- | ---------- |
| main            | 1.0% ±1.0%              | 74.0%            | 25%        |
| far-land change | 1.0% ±1.0%              | 75.0%            | 24%        |

`route-goal`, 12 games (shipped vs Intermediate): routes finished by 17% of Advanced seats and 19%
of Intermediate seats; points at the end 12.7 and 13.7 of 13; roads left 1.3 and 1.8. Three of
the 12 games never ended.

**Checked vs inferred.** Checked: the far-land change does not cause the stalls or the losses
(same on main); both bots reach the points but rarely finish the route, and run out of roads.
Inferred, from the code: Advanced's plan-based planner (`plans.ts`, `plan-turn.ts`) never reads
`routeGoal`; only the older target code (`economy.ts` `routeUnfinished`) heads for the finish
area, and the planner uses that target only when no spot is reached. Why Intermediate wins the
races Advanced loses is not yet measured.

**History.** On 2026-11-16 Roadrace (then `new-base-board-11`) deadlocked 88% of games; the fix
was `keepRoutePiece` for every level plus Advanced heading for the finish first (`economy.ts`
target), +67 pp vs the bot before. The plan-based planner shipped the next day (r1) and uses that
target only when no spot is reached, which may have undone it; not yet checked by replaying r0.

**Conclusion.** A general rule is missing: when a map requires a route to win, finishing it is a
goal the planner must weigh (and save roads for) as points near the target. Would change if a
planner trace shows Advanced already pursuing the finish and losing for another reason.

**Verdict.** Rework (not started). The stalls are also a map problem: once every seat is out of
roads short of the finish, nobody can win.

**Reproduce.**

    node training/run.mjs eval --games 100 --maps new-base-board-331r --players 4
    node training/run.mjs route-goal --maps new-base-board-331r --games 12
