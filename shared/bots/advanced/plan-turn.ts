import { BUILD_COSTS } from '../../engine/core';
import { shownDiscardLimit } from '../../settings';
import { type GameAction, type ResourceBag, TILE_RESOURCES } from '../../types';
import { COSTS, linkAction } from '../analysis';
import type { TurnOptions } from '../types';
import type { Economy } from './economy';
import { forecastRank } from './plan-forecast';
import { type Plan, planScore } from './plans';
import { sequenceFirst } from './sequence';
import { nextOffer } from './trade';
import { bankTrade, developmentPlay, longestRoadMove } from './turn';

/**
 * The build phase with weighed plans (plans.ts): take the next step of the best plan when we can
 * pay for it, else trade toward it (bank, then players), then spend on another plan only if that
 * doesn't delay the best one, and buy a development card with what's left. Routes are built piece
 * by piece toward the plan's corner, so a road is only ever part of a plan.
 */
export function planStep(econ: Economy, { builds = 0, allowOffers = true }: TurnOptions): GameAction {
  if (builds >= 2 && !allowOffers) return { type: 'end-turn' };
  const play = developmentPlay(econ);
  if (play) return play;
  // With a spot already in reach, settle it before starting a route anywhere else (roads
  // toward a second spot leave the first one open, and then both may go to someone else).
  const ranked = orderedPlans(econ);
  const best = ranked[0];
  if (!best) return { type: 'end-turn' };
  // A settlement we can build now beats the first piece of a route to a better one (the rollout
  // comparisons: settling now wins); the cards would be gone and the far spot may be taken.
  if (best.kind === 'route' || best.kind === 'explore') {
    const settle = ranked.find(p => p.kind === 'settlement' && nextStep(econ, p));
    if (settle && !outweighs(econ, best, settle)) return nextStep(econ, settle)!.action;
  }
  const now = nextStep(econ, best);
  if (now) return now.action;
  const trade = bankTrade(econ, tradeTarget(econ, best));
  if (trade) return trade;
  if (allowOffers) {
    const offer = nextOffer(econ);
    if (offer) return offer;
  }
  for (const plan of ranked.slice(1)) {
    const step = nextStep(econ, plan);
    if (step && !delays(econ, best, step.cost)) return step.action;
  }
  // Cards left over: the next piece toward our route when no spot is in reach yet, else a
  // development card (the rollout comparisons: both beat stopping).
  const route = econ.target && !econ.spots ? linkAction(econ.view, econ.target.firstEdge, econ.target.firstKind) : null;
  if (route) return route;
  if (econ.view.legal.development) return { type: 'buy-development' };
  return (econ.knobs.overLimitTrade >= 0.5 ? overLimitTrade(econ) : null) ?? { type: 'end-turn' };
}

/**
 * With more cards than the discard limit, a 7 before our next turn costs half the hand. A bank
 * trade shrinks it: measured, stopping over the limit was worse than trading (not so below it).
 */
export function overLimitTrade(econ: Economy): GameAction | null {
  const { view } = econ;
  const cards = TILE_RESOURCES.reduce((n, r) => n + view.hand[r], 0);
  if (cards <= shownDiscardLimit(view)) return null;
  let best: GameAction | null = null;
  let top = -Infinity;
  for (const give of TILE_RESOURCES) {
    if (view.hand[give] < view.tradeRates[give]) continue;
    for (const receive of TILE_RESOURCES) {
      if (receive === give || !econ.bankHas(receive)) continue;
      const hand = { ...view.hand };
      hand[give] -= view.tradeRates[give];
      hand[receive]++;
      const value = econ.handValue(hand);
      if (value > top) [best, top] = [{ type: 'trade', give, receive }, value];
    }
  }
  return best;
}

/** The plans in the order the build phase weighs them: by score, then reordered by a sequence or forecast. */
export function orderedPlans(econ: Economy): Plan[] {
  const byScore = rankedPlans(econ);
  if (econ.knobs.sequencePlan >= 1) return sequenceFirst(econ, byScore);
  if (econ.knobs.forecastPlan >= 0.5) return forecastRank(econ, byScore, p => canStart(econ, p));
  return byScore;
}

/** The plans in play, best payoff for the wait first; roads for spare cards come last. */
export function rankedPlans(econ: Economy): Plan[] {
  const scored = econ.plans.map(plan => ({ plan, score: planScore(econ, plan) }));
  const settle = Math.max(0, ...scored.filter(r => r.plan.kind === 'settlement').map(r => r.score));
  const margin = econ.knobs.routeMargin;
  const sorted = scored
    .filter(r => !econ.spots || !isRoute(r.plan) || (margin > 0 && r.score > margin * settle))
    .sort((a, b) => b.score - a.score)
    .map(r => r.plan);
  return [...sorted.filter(p => !p.spare), ...sorted.filter(p => p.spare)];
}

const isRoute = (plan: Plan) => plan.kind === 'route' || plan.kind === 'explore';

/**
 * A route worth so much more than settling a spot we already reach (`routeMargin` times its score)
 * that it goes first: a far rich region (The Expedition) against a poor corner next door.
 */
function outweighs(econ: Economy, route: Plan, settle: Plan): boolean {
  const margin = econ.knobs.routeMargin;
  return margin > 0 && planScore(econ, route) > margin * planScore(econ, settle);
}

/**
 * What a bank trade works toward: the whole plan, or with `tradeStep` the next piece of a route.
 * A route costs 20 cards or more, which a hand never covers at once, so a bot heading for far land
 * never traded; a person trades for the next road, and the wait (`tradePace`) assumes it.
 */
function tradeTarget(econ: Economy, best: Plan): ResourceBag | undefined {
  if (econ.knobs.tradeStep < 0.5) return undefined;
  if (best.kind !== 'route' && best.kind !== 'explore') return best.cost;
  return best.path?.firstKind === 'ship' ? BUILD_COSTS.ship : COSTS.road;
}

/** Whether the plan's next move can be made right now. */
export function canStart(econ: Economy, plan: Plan): boolean {
  return nextStep(econ, plan) !== null;
}

/** The plan's next move and its cost, if we can make it now. */
function nextStep(econ: Economy, plan: Plan): { action: GameAction; cost: ResourceBag } | null {
  const { view } = econ;
  switch (plan.kind) {
    case 'city':
      return view.legal.cities.includes(plan.vertexId!)
        ? { action: { type: 'build-city', vertexId: plan.vertexId! }, cost: COSTS.city }
        : null;
    case 'settlement':
      return view.legal.settlements.includes(plan.vertexId!)
        ? { action: { type: 'build-settlement', vertexId: plan.vertexId! }, cost: COSTS.settlement }
        : null;
    case 'route':
    case 'explore': {
      const path = plan.path!;
      const action = linkAction(view, path.firstEdge, path.firstKind);
      return action ? { action, cost: action.type === 'build-ship' ? BUILD_COSTS.ship : COSTS.road } : null;
    }
    case 'development':
      return view.legal.development ? { action: { type: 'buy-development' }, cost: COSTS.development } : null;
    case 'road': {
      if (plan.edge) {
        const action = linkAction(view, plan.edge);
        return action ? { action, cost: action.type === 'build-ship' ? BUILD_COSTS.ship : COSTS.road } : null;
      }
      const move = longestRoadMove(econ);
      return move
        ? { action: move.action, cost: move.action.type === 'build-ship' ? BUILD_COSTS.ship : COSTS.road }
        : null;
    }
  }
}

/** Whether spending `cost` now pushes the best plan back. */
function delays(econ: Economy, best: Plan, cost: ResourceBag): boolean {
  const hand = { ...econ.view.hand };
  for (const r of TILE_RESOURCES) hand[r] -= cost[r];
  if (TILE_RESOURCES.some(r => hand[r] < 0)) return true;
  return econ.turnsToAfford(hand, best.cost) > econ.turnsToAfford(econ.view.hand, best.cost) + 0.75;
}
