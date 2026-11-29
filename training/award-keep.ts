import { makeAdvanced } from '../shared/bots/advanced';
import { makeParams, type StoredParams } from '../shared/bots/advanced/params';
import { victoryPoints } from '../shared/rules';
import { loadCheckpoint, paramsOf } from './checkpoints';
import { runJobs } from './pool';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * Only the holder of Longest Road (or Largest Army) when someone wins scores it. How often does a
 * seat that takes an award still hold it at the end, by table size and how far the game is along?
 * That chance is what taking the award mid-game is worth (training/analysis/2026-11-29-award-keep.md).
 */

export interface AwardKeepJob {
  awardKeep: { seed: number; filter?: ScenarioFilter };
}

export interface AwardTake {
  award: 'road' | 'army';
  players: number;
  /** The leader's points over the target when the award was taken. */
  progress: number;
  kept: boolean;
}

/** One shipped self-play game: every time an award changes hands, and whether the taker kept it. */
export function awardKeepGame(job: AwardKeepJob['awardKeep']): AwardTake[] {
  const brain = makeAdvanced(makeParams(paramsOf(loadCheckpoint('shipped')) as StoredParams));
  const scenario = drawScenario(job.seed, job.filter);
  const n = scenario.players;
  const takes: (Omit<AwardTake, 'kept'> & { id: string })[] = [];
  let road: string | null = null;
  let army: string | null = null;
  const out: AwardTake[] = [];
  playGame(
    scenario,
    Array.from({ length: n }, () => brain),
    job.seed,
    {
      beforeMove(g) {
        const leader = Math.max(...g.players.map(p => victoryPoints(g, p.id, false)));
        const progress = leader / g.settings.victoryPoints;
        if (g.longestRoadId && g.longestRoadId !== road)
          takes.push({ award: 'road', players: n, progress, id: g.longestRoadId });
        if (g.largestArmyId && g.largestArmyId !== army)
          takes.push({ award: 'army', players: n, progress, id: g.largestArmyId });
        road = g.longestRoadId;
        army = g.largestArmyId;
      },
      end(g) {
        if (!g.winnerId) return;
        for (const t of takes)
          out.push({
            award: t.award,
            players: t.players,
            progress: t.progress,
            kept: (t.award === 'road' ? g.longestRoadId : g.largestArmyId) === t.id,
          });
      },
    },
  );
  return out;
}

/** award-keep: the share of takes still held at the end, by award, table size and stage. */
export async function awardKeep(games: number, firstSeed: number, filter?: ScenarioFilter): Promise<void> {
  const jobs: AwardKeepJob[] = Array.from({ length: games }, (_, i) => ({
    awardKeep: { seed: firstSeed + i, filter },
  }));
  const takes = (await runJobs<AwardKeepJob, AwardTake[]>(jobs)).flat();
  const stages: [string, number, number][] = [
    ['under 40%', 0, 0.4],
    ['40-60%', 0.4, 0.6],
    ['60-80%', 0.6, 0.8],
    ['over 80%', 0.8, 2],
  ];
  for (const award of ['road', 'army'] as const) {
    console.log(`\n${award}: share of takes held at the end (takes), by the leader's progress to the target`);
    console.log(`  players  ${stages.map(s => s[0].padStart(14)).join('')}`);
    for (const n of [2, 3, 4, 5, 6]) {
      const cells = stages.map(([, lo, hi]) => {
        const some = takes.filter(t => t.award === award && t.players === n && t.progress >= lo && t.progress < hi);
        if (!some.length) return '-'.padStart(14);
        const kept = some.filter(t => t.kept).length / some.length;
        return `${(kept * 100).toFixed(0)}% (${some.length})`.padStart(14);
      });
      console.log(`  ${String(n).padEnd(7)}  ${cells.join('')}`);
    }
  }
}
