import { horizon } from '../shared/bots/advanced/plans';
import { Economy } from '../shared/bots/advanced/economy';
import { makeAdvanced } from '../shared/bots/advanced';
import { makeParams, type StoredParams } from '../shared/bots/advanced/params';
import { getActivePlayerId, getView } from '../shared/engine';
import { loadCheckpoint, paramsOf } from './checkpoints';
import { runJobs } from './pool';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * How well does the bot know how long the game has left? Every plan's production is counted over
 * `horizon(econ).rounds`, so a wrong horizon misprices every slow plan (far land most). In shipped
 * self-play, at each seat's first build decision of a turn, this records the estimate beside the
 * rounds the game really had left and the public facts a better estimate could use, then scores
 * some estimators on them.
 */

export interface HorizonJob {
  horizon: { seed: number; filter?: ScenarioFilter };
}

export interface HorizonRow {
  seed: number;
  map: string;
  players: number;
  target: number;
  /** Rounds played so far. */
  round: number;
  /** Public points: the deciding seat's best rival or itself, and every seat's. */
  leader: number;
  points: number[];
  model: number;
  actual: number;
  finished: boolean;
}

/** One shipped self-play game's rows (worker job). */
export function horizonGame(job: HorizonJob['horizon']): HorizonRow[] {
  const stored = paramsOf(loadCheckpoint('shipped')) as StoredParams;
  const params = makeParams(stored);
  const brain = makeAdvanced(params);
  const scenario = drawScenario(job.seed, job.filter);
  const n = scenario.players;
  const rows: Omit<HorizonRow, 'actual' | 'finished'>[] = [];
  let last = -1;
  const out: HorizonRow[] = [];
  playGame(
    scenario,
    Array.from({ length: n }, () => brain),
    job.seed,
    {
      beforeMove(g) {
        const id = getActivePlayerId(g);
        if (g.phase !== 'build' || !id || g.turn === last) return;
        last = g.turn;
        const view = getView(g, id);
        const econ = new Economy(view, params.knobs);
        const points = view.players.map(p => (p.id === view.selfId ? p.points : p.publicPoints));
        rows.push({
          seed: job.seed,
          map: scenario.name,
          players: n,
          target: view.settings.victoryPoints,
          round: g.turn / n,
          leader: Math.max(...points),
          points,
          model: horizon(econ).rounds,
        });
      },
      end(g) {
        for (const r of rows)
          out.push({ ...r, actual: g.turn / n - r.round, finished: g.winnerId !== null && g.winnerId !== undefined });
      },
    },
  );
  return out;
}

type Estimator = (r: HorizonRow) => number;

/** Rounds left from points still needed at a pace: observed pace blended with a prior. */
function paced(priorRate: number, priorRounds: number, cap = Infinity): Estimator {
  return r => {
    // Every seat starts on two points; the leader's gain so far is the pace to beat.
    const gained = Math.max(0, r.leader - 2);
    const rate = (gained + priorRate * priorRounds) / (r.round + priorRounds);
    return Math.min(cap, (r.target - r.leader) / rate);
  };
}

const ESTIMATORS: Record<string, Estimator> = {
  shipped: r => r.model,
  'uncapped 2.2/pt': r => Math.max(2, 2.2 * (r.target - r.leader)),
  'pace prior 0.45x10': paced(0.45, 10),
};

/** Least squares of rounds left on points the leader still needs, one line per table size. */
function fitBySize(rows: HorizonRow[]): Estimator {
  const lines = new Map<number, { slope: number; intercept: number }>();
  for (const n of new Set(rows.map(r => r.players))) {
    const some = rows.filter(r => r.players === n);
    const xs = some.map(r => r.target - r.leader);
    const ys = some.map(r => r.actual);
    const mx = mean(xs);
    const my = mean(ys);
    const sxy = xs.reduce((t, x, i) => t + (x - mx) * (ys[i]! - my), 0);
    const sxx = xs.reduce((t, x) => t + (x - mx) ** 2, 0);
    const slope = sxx ? sxy / sxx : 0;
    lines.set(n, { slope, intercept: my - slope * mx });
    console.log(
      `  fit ${n} players: rounds left = ${slope.toFixed(2)} × points needed + ${(my - slope * mx).toFixed(2)}`,
    );
  }
  return r => {
    const line = lines.get(r.players) ?? { slope: 2.2, intercept: 0 };
    return Math.max(1, line.slope * (r.target - r.leader) + line.intercept);
  };
}

function mean(xs: number[]): number {
  return xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0;
}

/** Bias (estimate − actual) and mean absolute error, in rounds, per estimator. */
function score(rows: HorizonRow[], estimate: Estimator): string {
  const errs = rows.map(r => estimate(r) - r.actual);
  return `bias ${mean(errs).toFixed(1).padStart(5)}  abs ${mean(errs.map(Math.abs)).toFixed(1).padStart(5)}`;
}

/** horizon-check: run the games and print each estimator's error, overall and by map and stage. */
export async function horizonCheck(games: number, firstSeed: number, filter?: ScenarioFilter): Promise<void> {
  const jobs: HorizonJob[] = Array.from({ length: games }, (_, i) => ({ horizon: { seed: firstSeed + i, filter } }));
  const rows = (await runJobs<HorizonJob, HorizonRow[]>(jobs)).flat().filter(r => r.finished);
  const stage = (r: HorizonRow) => {
    const share = r.leader / r.target;
    return share < 0.35 ? 'early' : share < 0.65 ? 'mid' : 'late';
  };
  const groups = new Map<string, HorizonRow[]>([['all', rows]]);
  for (const r of rows) {
    for (const key of [`stage ${stage(r)}`, `${r.target} points`, r.map])
      groups.set(key, [...(groups.get(key) ?? []), r]);
  }
  // Rounds per point needed (and a constant), by table size: fit on even seeds, scored on odd ones.
  ESTIMATORS['by size, fit'] = fitBySize(rows.filter(r => r.seed % 2 === 0));
  const held = rows.filter(r => r.seed % 2 === 1);
  console.log(`${rows.length} decisions in finished games; 'by size, fit' is scored on odd seeds only`);
  console.log(
    `  held-out: shipped ${score(held, ESTIMATORS.shipped!)}; by size ${score(held, ESTIMATORS['by size, fit']!)}`,
  );
  for (const [name, some] of groups) {
    if (some.length < 200) continue;
    console.log(`\n${name} (${some.length}; actual mean ${mean(some.map(r => r.actual)).toFixed(1)} rounds left)`);
    for (const [e, f] of Object.entries(ESTIMATORS)) console.log(`  ${e.padEnd(22)} ${score(some, f)}`);
  }
}
