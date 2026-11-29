import { makeAdvanced } from '../shared/bots/advanced';
import { makeParams, type StoredParams } from '../shared/bots/advanced/params';
import { getActivePlayerId, getView } from '../shared/engine';
import type { GameAction } from '../shared/types';
import { loadCheckpoint, paramsOf } from './checkpoints';
import { runJobs } from './pool';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * How often does a variant play differently from the shipped bot? In shipped self-play, every
 * build-phase decision is shown to both; a whole-game tie from a variant that changes 1 decision in
 * 500 says little about the idea, while a tie from one that changes 1 in 10 says a lot. Cheap: no
 * rollouts, so run it beside every `select` to read its result.
 */

export interface TriggerJob {
  trigger: { seed: number; filter?: ScenarioFilter; variants: Record<string, Record<string, number>> };
}

export interface TriggerResult {
  decisions: number;
  /** Per variant: decisions it played differently, by "shipped move → variant move". */
  differ: Record<string, Record<string, number>>;
}

const OPTIONS = { builds: 0, allowOffers: false };
const label = (a: GameAction) => a.type.replace('build-', '').replace('buy-', '');

/** One shipped self-play game, counting each variant's disagreements (worker job). */
export function triggerGame(job: TriggerJob['trigger']): TriggerResult {
  const stored = paramsOf(loadCheckpoint('shipped')) as StoredParams;
  const shipped = makeAdvanced(makeParams(stored));
  const scenario = drawScenario(job.seed, job.filter);
  const variants = Object.entries(job.variants).map(([name, knobs]) => ({
    name,
    brain: makeAdvanced(makeParams({ ...stored, knobs: { ...stored.knobs, ...knobs } })),
  }));
  const result: TriggerResult = { decisions: 0, differ: {} };
  playGame(
    scenario,
    Array.from({ length: scenario.players }, () => shipped),
    job.seed,
    {
      beforeMove(g, seat) {
        const id = `p${seat}`;
        if (g.phase !== 'build' || g.tradeOffers.length || getActivePlayerId(g) !== id) return;
        const view = getView(g, id);
        const a = shipped.turn(view, OPTIONS);
        result.decisions++;
        for (const v of variants) {
          const b = v.brain.turn(view, OPTIONS);
          if (JSON.stringify(a) === JSON.stringify(b)) continue;
          result.differ[v.name] ??= {};
          const kinds = result.differ[v.name]!;
          const key = `${label(a)} → ${label(b)}`;
          kinds[key] = (kinds[key] ?? 0) + 1;
        }
      },
    },
  );
  return result;
}

/** trigger-rate: share of build decisions each variant changes, and the commonest changes. */
export async function triggerRate(
  games: number,
  firstSeed: number,
  variants: Record<string, Record<string, number>>,
  filter?: ScenarioFilter,
): Promise<void> {
  const jobs: TriggerJob[] = Array.from({ length: games }, (_, i) => ({
    trigger: { seed: firstSeed + i, filter, variants },
  }));
  const results = await runJobs<TriggerJob, TriggerResult>(jobs);
  const decisions = results.reduce((n, r) => n + r.decisions, 0);
  console.log(`${decisions} build decisions in ${games} shipped self-play games`);
  for (const name of Object.keys(variants)) {
    const kinds: Record<string, number> = {};
    let changed = 0;
    let games = 0;
    for (const r of results) {
      const some = r.differ[name] ?? {};
      if (Object.keys(some).length) games++;
      for (const [k, n] of Object.entries(some)) {
        kinds[k] = (kinds[k] ?? 0) + n;
        changed += n;
      }
    }
    const top = Object.entries(kinds)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, n]) => `${k} ${n}`)
      .join(', ');
    console.log(
      `${name}: ${((changed / Math.max(1, decisions)) * 100).toFixed(1)}% of decisions, in ${games} of ${results.length} games; ${top}`,
    );
  }
}
