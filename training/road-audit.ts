import { Economy } from '../shared/bots/advanced/economy';
import { makeParams } from '../shared/bots/advanced/params';
import { rankedPlans } from '../shared/bots/advanced/plan-turn';
import type { Plan } from '../shared/bots/advanced/plans';
import { longestRoadMove } from '../shared/bots/advanced/turn';
import { getActivePlayerId, getView } from '../shared/engine';
import type { GameState } from '../shared/types';
import { seatFor } from './checkpoints';
import { liveRoutes } from './diagnostics';
import { brainFor } from './jobs';
import { runJobs } from './pool';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * Why does the bot build each road, and was it worth it? In self-play of one bot, every road or
 * ship built in the build phase gets the reason the planner had (which plan's next piece it was)
 * and, at the end of the game, its fate: still leading somewhere or a dead end, whether the corner
 * it headed for became ours, and how long until our next settlement when a spot was already in
 * reach but unaffordable (the cards could have gone to that settlement instead).
 */

export interface RoadAuditJob {
  roadAudit: { seed: number; seat: string; filter?: ScenarioFilter };
}

export interface RoadRow {
  reason: string;
  stage: string;
  dead: boolean;
  /** Route roads: the corner headed for ended up ours / someone else's / open. */
  target: 'ours' | 'taken' | 'open' | null;
  /** A spot was in reach but no settlement could be built this turn. */
  spotWaiting: boolean;
  /** Rounds from this road to our next settlement (null: none followed). */
  toSettle: number | null;
}

/** Which ranked plan the built edge was the next piece of. */
function reasonFor(plans: Plan[], edge: string, lrEdge: string | null): { reason: string; target: string | null } {
  for (const [i, plan] of plans.entries()) {
    const rank = i === 0 ? 'best' : 'other';
    if ((plan.kind === 'route' || plan.kind === 'explore') && plan.path?.firstEdge === edge)
      return { reason: `${rank} ${plan.kind}`, target: plan.vertexId ?? null };
    if (plan.kind === 'road' && plan.edge === edge) return { reason: `${rank} road race`, target: null };
    if (plan.kind === 'road' && !plan.edge && lrEdge === edge)
      return { reason: `${rank} flat road goal`, target: null };
  }
  return { reason: 'leftover cards', target: null };
}

/** One self-play game of `seat` in every chair (worker job). */
export function roadAuditGame(job: RoadAuditJob['roadAudit']): RoadRow[] {
  const spec = seatFor(job.seat);
  const knobs = makeParams('advanced' in spec ? spec.advanced : {}).knobs;
  const brain = brainFor(spec);
  const scenario = drawScenario(job.seed, job.filter);
  const n = scenario.players;
  const open: (Omit<RoadRow, 'dead' | 'target' | 'toSettle'> & {
    id: string;
    edge: string;
    corner: string | null;
    round: number;
  })[] = [];
  const settled: { id: string; round: number }[] = [];
  const rows: RoadRow[] = [];
  let pending: { id: string; g: GameState } | null = null;
  const record = (before: GameState, after: GameState, id: string) => {
    const added = Object.keys({ ...after.roads, ...after.ships }).find(e => !before.roads[e] && !before.ships[e]);
    const placed = Object.keys(after.buildings).find(v => !before.buildings[v]);
    if (placed && after.buildings[placed]!.kind === 'settlement') settled.push({ id, round: after.turn / n });
    if (!added || (after.roads[added] ?? after.ships[added]) !== id) return;
    const view = getView(before, id);
    const econ = new Economy(view, knobs);
    const lr = longestRoadMove(econ)?.action;
    const lrEdge = lr && 'edgeId' in lr ? (lr.edgeId ?? null) : null;
    const { reason, target } = reasonFor(rankedPlans(econ), added, lrEdge);
    const leader = Math.max(...view.players.map(p => p.points));
    const share = leader / view.settings.victoryPoints;
    open.push({
      id,
      edge: added,
      corner: target,
      round: before.turn / n,
      reason,
      stage: share < 0.35 ? 'early' : share < 0.65 ? 'mid' : 'late',
      spotWaiting: econ.spots > 0 && !view.legal.settlements.length,
    });
  };
  playGame(
    scenario,
    Array.from({ length: n }, () => brain),
    job.seed,
    {
      beforeMove(g) {
        // The move made from the previous state is visible now: compare the two.
        if (pending) record(pending.g, g, pending.id);
        const id = getActivePlayerId(g);
        pending = g.phase === 'build' && id ? { id, g } : null;
      },
      end(g) {
        if (pending) record(pending.g, g, pending.id);
        const live = new Map(g.players.map(p => [p.id, new Set(liveRoutes(g, p.id).live.map(e => e.id))]));
        for (const r of open) {
          const b = r.corner ? g.buildings[r.corner] : undefined;
          const next = settled.find(s => s.id === r.id && s.round >= r.round);
          rows.push({
            reason: r.reason,
            stage: r.stage,
            spotWaiting: r.spotWaiting,
            dead: !live.get(r.id)!.has(r.edge),
            target: r.corner ? (!b ? 'open' : b.playerId === r.id ? 'ours' : 'taken') : null,
            toSettle: next ? next.round - r.round : null,
          });
        }
      },
    },
  );
  return rows;
}

const pct = (x: number) => `${(x * 100).toFixed(0)}%`.padStart(4);
const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);

/** road-audit: roads per game by reason, and the share dead, reaching their corner, or delaying a waiting spot. */
export async function roadAudit(
  seat: string,
  games: number,
  firstSeed: number,
  filter?: ScenarioFilter,
): Promise<void> {
  const jobs: RoadAuditJob[] = Array.from({ length: games }, (_, i) => ({
    roadAudit: { seed: firstSeed + i, seat, filter },
  }));
  const rows = (await runJobs<RoadAuditJob, RoadRow[]>(jobs)).flat();
  console.log(`${seat}: ${rows.length} roads in ${games} games, ${pct(mean(rows.map(r => +r.dead)))} dead at the end`);
  const groups = new Map<string, RoadRow[]>();
  for (const r of rows)
    for (const key of [r.reason, `${r.reason}, ${r.stage}`]) groups.set(key, [...(groups.get(key) ?? []), r]);
  console.log('  reason                         roads/game  dead  ours  taken  spot waiting  rounds to settle');
  for (const [name, some] of [...groups].sort((a, b) => a[0].localeCompare(b[0]))) {
    if (some.length < 20) continue;
    const routed = some.filter(r => r.target);
    const waiting = some.filter(r => r.spotWaiting);
    const settle = waiting.map(r => r.toSettle).filter((x): x is number => x !== null);
    console.log(
      `  ${name.padEnd(30)} ${(some.length / games).toFixed(2).padStart(10)}  ${pct(mean(some.map(r => +r.dead)))}  ${
        routed.length ? pct(mean(routed.map(r => +(r.target === 'ours')))) : '   -'
      }  ${routed.length ? pct(mean(routed.map(r => +(r.target === 'taken')))) : '   -'}   ${pct(
        waiting.length / some.length,
      )}          ${settle.length ? mean(settle).toFixed(1) : '-'}`,
    );
  }
}
