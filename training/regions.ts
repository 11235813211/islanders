import { getView } from '../shared/engine';
import type { Board, GameState } from '../shared/types';
import { brainFor, heroSeats, type SeatSpec } from './jobs';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * Where seats build, by distance from the land a game may start on (corners a map marks
 * no-start, like The Expedition's far island, count from the nearest allowed one). Answers "do
 * the bots go to the far land?" without reading game logs.
 */

/** Pieces (edges) from the nearest corner settling is allowed on at the start, per corner. */
function distanceFromStart(board: Board): Map<string, number> {
  const next = new Map<string, string[]>();
  for (const e of board.edges) {
    next.set(e.a, [...(next.get(e.a) ?? []), e.b]);
    next.set(e.b, [...(next.get(e.b) ?? []), e.a]);
  }
  const hex = new Map(board.hexes.map(h => [h.id, h]));
  const land = (id: string) => board.vertices.find(v => v.id === id)!.hexIds.some(h => hex.get(h)!.terrain !== 'sea');
  const dist = new Map<string, number>();
  const queue = board.vertices.filter(v => !v.noSetup && land(v.id)).map(v => v.id);
  for (const id of queue) dist.set(id, 0);
  for (let i = 0; i < queue.length; i++) {
    const at = queue[i]!;
    for (const to of next.get(at) ?? [])
      if (!dist.has(to)) {
        dist.set(to, dist.get(at)! + 1);
        queue.push(to);
      }
  }
  return dist;
}

const BUCKETS = [
  { name: 'start', max: 0 },
  { name: '1-5', max: 5 },
  { name: '6-9', max: 9 },
  { name: '10+', max: Infinity },
];

/** Buildings (cities count 2) per distance bucket for each seat at the end of a game. */
function tally(g: GameState): number[][] {
  const dist = distanceFromStart(g.board);
  const rows = g.players.map(() => BUCKETS.map(() => 0));
  for (const [id, b] of Object.entries(g.buildings)) {
    const seat = Number(b.playerId.slice(1));
    const d = dist.get(id) ?? 0;
    rows[seat]![BUCKETS.findIndex(k => d <= k.max)]! += b.kind === 'city' ? 2 : 1;
  }
  return rows;
}

/** regions --hero h --field f [--games 20 --seed n --maps id]: hero vs field, buildings by distance. */
export function regionReport(
  hero: SeatSpec,
  field: SeatSpec[],
  games: number,
  firstSeed: number,
  filter: ScenarioFilter,
) {
  const sums = { hero: BUCKETS.map(() => 0), field: BUCKETS.map(() => 0) };
  let heroSeatsTotal = 0;
  let fieldSeatsTotal = 0;
  let wins = 0;
  for (let i = 0; i < games; i++) {
    const seed = firstSeed + i;
    const scenario = drawScenario(seed, filter);
    const heroes = heroSeats({ seed, hero, field }, scenario.players);
    let f = 0;
    const seats = Array.from({ length: scenario.players }, (_, s) =>
      heroes.includes(s) ? hero : field[f++ % field.length]!,
    );
    let rows: number[][] = [];
    const result = playGame(scenario, seats.map(brainFor), seed, { end: g => (rows = tally(g)) });
    if (result.winner !== null && heroes.includes(result.winner)) wins++;
    rows.forEach((row, s) => {
      const into = heroes.includes(s) ? sums.hero : sums.field;
      row.forEach((n, k) => {
        into[k]! += n;
      });
      if (heroes.includes(s)) heroSeatsTotal++;
      else fieldSeatsTotal++;
    });
  }
  const line = (sum: number[], n: number) => BUCKETS.map((k, i) => `${k.name} ${(sum[i]! / n).toFixed(2)}`).join('  ');
  console.log(`hero wins ${wins}/${games}`);
  console.log(`hero  per seat: ${line(sums.hero, heroSeatsTotal)}`);
  console.log(`field per seat: ${line(sums.field, fieldSeatsTotal)}`);
}

/** route-goal --hero h --field f [--games 20 --seed n --maps id]: on maps that require a finished route, who finished it and how far they got. */
export function routeGoalReport(
  hero: SeatSpec,
  field: SeatSpec[],
  games: number,
  firstSeed: number,
  filter: ScenarioFilter,
) {
  const rows = {
    hero: { seats: 0, done: 0, points: 0, roadsLeft: 0 },
    field: { seats: 0, done: 0, points: 0, roadsLeft: 0 },
  };
  let unfinished = 0;
  for (let i = 0; i < games; i++) {
    const seed = firstSeed + i;
    const scenario = drawScenario(seed, filter);
    const heroes = heroSeats({ seed, hero, field }, scenario.players);
    let f = 0;
    const seats = Array.from({ length: scenario.players }, (_, s) =>
      heroes.includes(s) ? hero : field[f++ % field.length]!,
    );
    let end: GameState | null = null;
    const result = playGame(scenario, seats.map(brainFor), seed, { end: g => (end = g) });
    if (result.winner === null) unfinished++;
    const g = end as GameState | null;
    if (!g) continue;
    g.players.forEach((p, s) => {
      const row = heroes.includes(s) ? rows.hero : rows.field;
      const view = getView(g, p.id).players.find(q => q.id === p.id)!;
      row.seats++;
      if (view.routeDone) row.done++;
      row.points += view.points;
      row.roadsLeft += view.roadsLeft;
    });
  }
  const line = (r: typeof rows.hero) =>
    `route finished ${((100 * r.done) / Math.max(1, r.seats)).toFixed(0)}%  points ${(r.points / Math.max(1, r.seats)).toFixed(1)}  roads left ${(r.roadsLeft / Math.max(1, r.seats)).toFixed(1)}`;
  console.log(`unfinished games ${unfinished}/${games}`);
  console.log(`hero:  ${line(rows.hero)}`);
  console.log(`field: ${line(rows.field)}`);
}
