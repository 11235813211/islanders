import { Economy } from '../shared/bots/advanced/economy';
import { type Knobs, TRAINED } from '../shared/bots/advanced/params';
import { orderedPlans } from '../shared/bots/advanced/plan-turn';
import { type Plan, planScore } from '../shared/bots/advanced/plans';
import { Board, roadPaths } from '../shared/bots/analysis';
import { applyAction, getView, normalizeGame } from '../shared/engine';
import type { GameAction, GameState } from '../shared/types';
import type { Position } from './record-disagree';

/**
 * person-rank: would the bot even have considered a person's builds? For each build a person made
 * (settlement, city, road or ship, development card), where the move sits in the Advanced planner's
 * own ranked plans from the person's seat, with the plan's score against the bot's top plan. No
 * rollouts, so it covers every saved game in seconds. A winner's move ranked far down points at a
 * rule that hides it; the summary's top-3 share is a "plays like people" measure beside win rate.
 * People make mistakes too: moves within two points of the target are reported apart (the owner's
 * note: near the end people built gold settlements for fun rather than taking the quickest points).
 */

const BUILDS = new Set<GameAction['type']>([
  'build-settlement',
  'build-city',
  'build-road',
  'build-ship',
  'buy-development',
]);

/** One person build and where the planner ranked it (rank 0: no plan the move serves). */
export interface RankedMove {
  game: number;
  turn: number;
  move: string;
  kind: string;
  rank: number;
  plans: number;
  score: number;
  best: number;
  bestPlan: string;
  wait: number;
  payoff: number;
  /** Within two points of the target: the person said they built for fun here, not to win fast. */
  endgame: boolean;
  /** The corners of the bot's best three settlement and route plans (where it wants to expand). */
  targets: string[];
}

/** The person's builds in `positions`, ranked by the planner with `knobs`. */
export function personRanks(positions: Position[], knobs: Partial<Knobs> = {}): RankedMove[] {
  const out: RankedMove[] = [];
  for (const { game, actor, person, state: saved } of positions) {
    if (!BUILDS.has(person.type)) continue;
    const state = normalizeGame(saved, saved.updatedAt, () => 0.5);
    if (state.phase !== 'build') continue;
    const view = getView(state, actor);
    const econ = new Economy(view, { ...TRAINED.knobs, ...knobs });
    const ranked = orderedPlans(econ);
    const served = servedBy(state, actor, person, econ);
    const at = ranked.findIndex(p => served(p));
    const plan = ranked[at];
    const top = ranked[0];
    out.push({
      game,
      turn: state.turn,
      move: moveName(person),
      kind: person.type.replace('build-', '').replace('buy-', ''),
      rank: at + 1,
      plans: ranked.length,
      score: plan ? planScore(econ, plan) : 0,
      best: top ? planScore(econ, top) : 0,
      bestPlan: top
        ? `${top.kind}${top.vertexId ? ` ${top.vertexId}` : ''}${top.path ? ` d${top.path.distance}` : ''}`
        : '',
      wait: plan ? econ.turnsToAfford(view.hand, plan.cost) : 0,
      payoff: plan?.payoff ?? 0,
      endgame: econ.self.points >= view.settings.victoryPoints - 2,
      targets: ranked
        .filter(p => p.kind === 'settlement' || p.kind === 'route')
        .slice(0, 3)
        .map(p => p.vertexId!),
    });
  }
  return out;
}

/** Which plans a move is a step of: the same corner, or a route it brings one piece closer. */
function servedBy(state: GameState, actor: string, move: GameAction, econ: Economy): (plan: Plan) => boolean {
  switch (move.type) {
    case 'build-settlement':
      return p => p.kind === 'settlement' && p.vertexId === move.vertexId;
    case 'build-city':
      return p => p.kind === 'city' && p.vertexId === move.vertexId;
    case 'buy-development':
      return p => p.kind === 'development';
    case 'build-road':
    case 'build-ship': {
      const closer = closerCorners(state, actor, move, econ);
      return p =>
        (p.kind === 'road' && (!p.edge || p.edge === move.edgeId)) ||
        ((p.kind === 'route' || p.kind === 'explore') &&
          (p.path?.firstEdge === move.edgeId || closer.has(p.vertexId!)));
    }
    default:
      return () => false;
  }
}

/** Corners the new road or ship brings one piece closer (another shortest way to the same spot). */
function closerCorners(state: GameState, actor: string, move: GameAction, econ: Economy): Set<string> {
  const before = roadPaths(econ.board);
  let after: GameState;
  try {
    after = applyAction(state, actor, move, () => 0.5, state.updatedAt);
  } catch {
    return new Set();
  }
  const paths = roadPaths(new Board(getView(after, actor)));
  const out = new Set<string>();
  for (const [id, path] of before) if ((paths.get(id)?.distance ?? Infinity) < path.distance) out.add(id);
  return out;
}

function moveName(move: GameAction): string {
  if ('vertexId' in move) return `${move.type.replace('build-', '')} ${move.vertexId}`;
  if ('edgeId' in move) return `${move.type.replace('build-', '')} ${move.edgeId}`;
  return move.type.replace('buy-', '');
}

/** The per-move table (when `verbose`) and a summary by kind of move: rank 1 and top-3 shares. */
export function personRankReport(moves: RankedMove[], verbose: boolean): string {
  const out: string[] = [];
  if (verbose)
    for (const m of moves)
      out.push(
        `g${m.game} t${String(m.turn).padStart(3)} ${m.move.padEnd(20)} rank ${m.rank ? `${m.rank}/${m.plans}` : `none/${m.plans}`}`.padEnd(
          46,
        ) +
          `score ${m.score.toFixed(2)} vs ${m.best.toFixed(2)} (${m.bestPlan})  wait ${m.wait.toFixed(1)}  payoff ${m.payoff.toFixed(2)}`,
      );
  // Endgame moves are shown apart and left out of the rest: near the win, people play for fun or
  // for the fastest points, and neither is what the bot should learn from them.
  out.push('kind          moves  rank1   top3   none   median score/best');
  const kinds = [...new Set(moves.map(m => m.kind)), 'all', 'endgame'];
  for (const kind of kinds) {
    const group = moves.filter(m =>
      kind === 'endgame' ? m.endgame : !m.endgame && (kind === 'all' || m.kind === kind),
    );
    if (!group.length) continue;
    const share = (f: (m: RankedMove) => boolean) =>
      `${((100 * group.filter(f).length) / group.length).toFixed(0)}%`.padStart(6);
    const ratios = group.map(m => (m.best > 0 ? m.score / m.best : 0)).sort((a, b) => a - b);
    const median = ratios[Math.floor(ratios.length / 2)] ?? 0;
    out.push(
      `${kind.padEnd(12)} ${String(group.length).padStart(6)} ${share(m => m.rank === 1)} ${share(m => m.rank >= 1 && m.rank <= 3)} ${share(m => m.rank === 0)}   ${median.toFixed(2)}`,
    );
  }
  out.push(landReport(moves));
  return out.join('\n');
}

/**
 * Does the bot want the land the person took, whatever the timing? Per game, the corners the person
 * settled during play; how often the bot's first expansion target was one of them (before it was
 * built), and how many of them the bot ever had among its top three targets before the person built
 * there (and how many turns ahead).
 */
function landReport(moves: RankedMove[]): string {
  let turns = 0;
  let wanted = 0;
  let settled = 0;
  let foreseen = 0;
  let lead = 0;
  for (const game of new Set(moves.map(m => m.game))) {
    const own = moves.filter(m => m.game === game);
    const built = new Map(own.filter(m => m.kind === 'settlement').map(m => [m.move.split(' ')[1]!, m.turn]));
    for (const m of own) {
      if (m.endgame || !m.targets.length) continue;
      turns++;
      const first = m.targets[0]!;
      if ((built.get(first) ?? -1) > m.turn) wanted++;
    }
    for (const [corner, at] of built) {
      settled++;
      const seen = own.find(m => m.turn < at && m.targets.includes(corner));
      if (seen) {
        foreseen++;
        lead += at - seen.turn;
      }
    }
  }
  const pct = (a: number, b: number) => `${b ? ((100 * a) / b).toFixed(0) : 0}%`;
  return [
    `land: bot's first target is a corner the person later settles on ${pct(wanted, turns)} of ${turns} build turns`,
    `land: ${foreseen} of ${settled} person settlements (${pct(foreseen, settled)}) were in the bot's top 3 targets beforehand, on average ${(foreseen ? lead / foreseen : 0).toFixed(0)} turns ahead`,
  ].join('\n');
}
