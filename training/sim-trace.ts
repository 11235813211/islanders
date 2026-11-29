import { Economy } from '../shared/bots/advanced/economy';
import { type Knobs, TRAINED } from '../shared/bots/advanced/params';
import { orderedPlans } from '../shared/bots/advanced/plan-turn';
import { bestSequences } from '../shared/bots/advanced/sequence';
import { getActivePlayerId, getView } from '../shared/engine';
import { type GameState, TILE_RESOURCES } from '../shared/types';
import { brainFor, type SeatSpec } from './jobs';
import { describePlan, newPiece, shortPlan } from './plan-trace';
import { drawScenario, type ScenarioFilter } from './scenarios';
import { playGame } from './sim';

/**
 * sim-trace: plan-trace for a bot game instead of a saved one. Plays seed `seed` with `hero` in seat
 * p0 and `field` elsewhere, and before each of p0's builds prints its top plans and best orders
 * (sequence.ts) beside what it built. For "why does this candidate build so many roads?".
 */
export function simTrace(seed: number, hero: SeatSpec, field: SeatSpec, filter: ScenarioFilter, top = 4): string {
  const scenario = drawScenario(seed, filter);
  const knobs = { ...TRAINED.knobs, ...('advanced' in hero ? hero.advanced?.knobs : {}) } as Knobs;
  const brains = Array.from({ length: scenario.players }, (_, i) => brainFor(i ? field : hero));
  const out: string[] = [`${scenario.name}, ${scenario.players} players, seed ${seed}`];
  let pending: { before: GameState } | null = null;
  let lastTurn = -1;
  const flush = (after: GameState) => {
    if (!pending) return;
    const piece = newPiece(pending.before, after);
    if (piece) out.push(`  built ${piece}`);
    pending = null;
  };
  const result = playGame(scenario, brains, seed, {
    beforeMove(state) {
      flush(state);
      if (state.phase !== 'build' || getActivePlayerId(state) !== 'p0') return;
      pending = { before: state };
      if (state.turn === lastTurn) return;
      lastTurn = state.turn;
      const view = getView(state, 'p0');
      const econ = new Economy(view, knobs);
      const hand = TILE_RESOURCES.filter(r => view.hand[r])
        .map(r => `${r.slice(0, 2)}${view.hand[r]}`)
        .join(' ');
      out.push(`turn ${state.turn}  points ${econ.self.points}  hand ${hand}  spots in reach ${econ.spots}`);
      for (const plan of orderedPlans(econ).slice(0, top)) out.push(`    ${describePlan(state, econ, plan)}`);
      for (const seq of bestSequences(econ, 3))
        out.push(
          `    order ${seq.value.toFixed(2).padStart(6)}: ${seq.plans.map(p => shortPlan(state, p)).join(' -> ')}`,
        );
    },
  });
  out.push(`winner p${result.winner}, points ${result.points.join(' / ')}, turns ${result.turns}`);
  return out.join('\n');
}
