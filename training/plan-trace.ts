import { Economy } from '../shared/bots/advanced/economy';
import { type Knobs, TRAINED } from '../shared/bots/advanced/params';
import { orderedPlans } from '../shared/bots/advanced/plan-turn';
import { type Plan, planScore } from '../shared/bots/advanced/plans';
import { bestSequences } from '../shared/bots/advanced/sequence';
import { pips } from '../shared/bots/analysis';
import { getActivePlayerId, getView } from '../shared/engine';
import type { GameRecord } from '../shared/replay';
import { type GameState, TILE_RESOURCES } from '../shared/types';
import { replayGame } from './replays';

/**
 * plan-trace --game i --seat s1: at each build a bot seat made in a saved game, the Advanced
 * planner's top plans in the position before it (kind, corner, pieces, cost, payoff, score) beside
 * what was built. Answers "why did that bot build a road there?" with the planner's own numbers.
 */
export function planTrace(record: GameRecord, seat: string, top = 4, knobs: Partial<Knobs> = {}): string {
  const out: string[] = [];
  let lastTurn = -1;
  replayGame(record, ({ before, after }) => {
    if (before.phase !== 'build' || getActivePlayerId(before) !== seat) return;
    const seen = before.log.at(-1)?.id ?? -1;
    const built = after.log.find(e => e.id > seen && e.event?.kind === 'build' && e.event.playerId === seat)?.event;
    if (built?.kind !== 'build') return;
    if (before.turn !== lastTurn) {
      lastTurn = before.turn;
      const view = getView(before, seat);
      const econ = new Economy(view, { ...TRAINED.knobs, ...knobs });
      const hand = TILE_RESOURCES.filter(r => view.hand[r])
        .map(r => `${r.slice(0, 2)}${view.hand[r]}`)
        .join(' ');
      out.push(`turn ${before.turn}  points ${econ.self.points}  hand ${hand}  spots in reach ${econ.spots}`);
      for (const plan of orderedPlans(econ).slice(0, top)) out.push(`    ${describePlan(before, econ, plan)}`);
      for (const seq of bestSequences(econ, 3))
        out.push(
          `    order ${seq.value.toFixed(2).padStart(6)}: ${seq.plans.map(p => shortPlan(before, p)).join(' -> ')}`,
        );
    }
    out.push(`  built ${built.piece} ${newPiece(before, after)}`);
  });
  return out.join('\n');
}

/** Where the new piece went: a corner (with its pips) or an edge. */
export function newPiece(before: GameState, after: GameState): string {
  const vertex = Object.keys(after.buildings).find(id => after.buildings[id]!.kind !== before.buildings[id]?.kind);
  if (vertex) return `${vertex} ${corner(after, vertex)}`;
  const edge = [...Object.keys(after.roads), ...Object.keys(after.ships ?? {})].find(
    id => !(id in before.roads) && !(id in (before.ships ?? {})),
  );
  return edge ?? '';
}

/** One plan on a line: kind, corner, route, cost, wait, payoff, score. */
export function describePlan(g: GameState, econ: Economy, plan: Plan): string {
  const cards = TILE_RESOURCES.reduce((n, r) => n + plan.cost[r], 0);
  const where = plan.vertexId ? `${plan.vertexId} ${corner(g, plan.vertexId)}` : '';
  const route = plan.path ? ` d${plan.path.distance} via ${plan.path.firstEdge}` : '';
  const wait = econ.turnsToAfford(econ.view.hand, plan.cost);
  return `${plan.kind.padEnd(11)} ${where.padEnd(36)}${route.padEnd(16)} cards ${String(cards).padStart(2)}  wait ${wait.toFixed(1).padStart(4)}  payoff ${plan.payoff.toFixed(2)}  score ${planScore(econ, plan).toFixed(3)}`;
}

/** A plan in a few words: "route v137 14p (d12)". */
export function shortPlan(g: GameState, plan: Plan): string {
  const where = plan.vertexId ? ` ${plan.vertexId} ${corner(g, plan.vertexId).split(' ')[0]}` : '';
  return `${plan.kind}${where}${plan.path ? ` d${plan.path.distance}` : ''}`;
}

/** A corner's pips and resources, e.g. "11p ore4/wheat5". */
function corner(g: GameState, vertexId: string): string {
  const vertex = g.board.vertices.find(v => v.id === vertexId)!;
  const land = vertex.hexIds.map(id => g.board.hexes.find(h => h.id === id)!).filter(h => h.number);
  const total = land.reduce((sum, h) => sum + pips(h.number), 0);
  return `${total}p ${land.map(h => `${h.terrain}${h.number}`).join('/')}`;
}
