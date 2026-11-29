import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parentPort } from 'node:worker_threads';
import { type GameJob, runJob, setRefBots } from './jobs';
import { type OverrideJob, overrideGame } from './override-study';
import { type RecordDecision, scoreDecision } from './record-disagree';
import { type BenchJob, benchPosition, type PositionsJob, positionsOf } from './scorer-bench';
import { type AwardKeepJob, awardKeepGame } from './award-keep';
import { type HorizonJob, horizonGame } from './horizon-check';
import { type RoadAuditJob, roadAuditGame } from './road-audit';
import { type TriggerJob, triggerGame } from './trigger-rate';
import { type TurnEndJob, turnEndGame } from './turn-end-audit';

/** Worker thread: runs each batch of jobs it is sent and posts the results back. */
const refFile = join(dirname(fileURLToPath(import.meta.url)), 'ref.mjs');
// Bots from another git ref (run.mjs --ref), for seats named ref:<level>.
const ready = existsSync(refFile) ? import(refFile).then(m => setRefBots(m.BOTS)) : Promise.resolve();

type Job =
  | GameJob
  | RecordDecision
  | BenchJob
  | PositionsJob
  | OverrideJob
  | TurnEndJob
  | TriggerJob
  | HorizonJob
  | RoadAuditJob
  | AwardKeepJob;

/** Decisions from saved games (records-disagree) carry the person's move; bench jobs say so; the rest are games. */
function run(job: Job) {
  if ('person' in job) return scoreDecision(job);
  if ('bench' in job) return benchPosition(job.bench);
  if ('override' in job) return overrideGame(job.override);
  if ('turnEnd' in job) return turnEndGame(job.turnEnd);
  if ('trigger' in job) return triggerGame(job.trigger);
  if ('horizon' in job) return horizonGame(job.horizon);
  if ('roadAudit' in job) return roadAuditGame(job.roadAudit);
  if ('awardKeep' in job) return awardKeepGame(job.awardKeep);
  if ('positionsOf' in job) return positionsOf(job.positionsOf);
  return runJob(job);
}

parentPort!.on('message', async (jobs: Job[]) => {
  await ready;
  parentPort!.postMessage(jobs.map(run));
});
