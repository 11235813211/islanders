import { type ResourceBag, TILE_RESOURCES } from '../../types';
import { resourceWeights } from '../analysis';
import type { Economy } from './economy';
import { paceFrom, pointRate } from './goals';
import { paceWithTrades } from './pace';
import { horizon, type Plan, planScore } from './plans';
import { harborRates } from './value';

/**
 * Plan sequences: what a person means by "settle once or twice for brick and wood, then launch the
 * road to the ore land, then build cities there". The planner ranks single plans by payoff per round
 * of waiting, which can't see that one plan's income pays for the next. Here a few short orders of
 * the best plans are played forward on expected income (surplus traded in as it comes, `pace.ts`):
 * each step finishes when its cost is covered, then adds its production for the rest of the
 * horizon and speeds up the steps after it. An order is worth the points its steps score, plus the
 * production they add over the rounds left after each finishes, minus the cards spent (cards held
 * or made but not spent are worth the same in every order, so they cancel). The bot takes the next
 * step of the best order and re-plans every decision.
 *
 * Cheap: about a dozen candidates, orders of up to `sequencePlan` steps, one pace estimate per step,
 * sharing prefixes depth-first.
 */

/** One order of plans and its worth in points at the horizon. */
export interface Sequence {
  plans: Plan[];
  value: number;
}

interface SimState {
  hand: ResourceBag;
  /** Cards of any kind (gold) collected and not yet spent. */
  flex: number;
  production: ResourceBag;
  choice: number;
  t: number;
  value: number;
  settlements: number;
  cities: number;
  used: Plan[];
}

/** The best orders of plans, best first (`count` of them). */
export function bestSequences(econ: Economy, count = 1): Sequence[] {
  const depth = Math.round(econ.knobs.sequencePlan);
  const candidates = sequenceCandidates(econ);
  if (!candidates.length || depth < 1) return [];
  const { rounds } = horizon(econ);
  const weights = resourceWeights(econ.board, econ.view.selfId);
  const rates = econ.view.tradeRates;
  const rolls = econ.view.players.length;
  const found: Sequence[] = [];
  const start: SimState = {
    hand: { ...econ.view.hand },
    flex: 0,
    production: { ...econ.production },
    choice: econ.choicePips,
    t: 0,
    value: 0,
    settlements: econ.self.settlementsLeft,
    cities: econ.self.citiesLeft,
    used: [],
  };

  const tail = econ.knobs.sequenceTail >= 0.5;
  const ownRates = harborRates(econ, econ.view.selfId);
  // With the economy tail, an order is its steps' own points plus what the economy it leaves
  // earns over the rounds after it (doing nothing is the current economy for every round).
  // Spots we already reach and an order leaves unsettled still count, as if settled right after
  // it at the odds of arriving that late: an order that defers them pays for the delay and the race.
  const reached = candidates.filter(p => p.kind === 'settlement');
  const leftover = (state: SimState) => {
    if (econ.knobs.sequenceLeftover < 0.5 || state.settlements <= 0) return 0;
    let best = 0;
    for (const plan of reached) {
      if (!fits(econ, state, plan)) continue;
      const wait = paceWithTrades(state.hand, state.production, state.choice, plan.cost, rates, rolls, state.flex);
      if (state.t + wait >= rounds) continue;
      best = Math.max(best, step(econ, state, plan, wait, rounds, weights).value - state.value);
    }
    return best;
  };
  const worth = (state: SimState) =>
    leftover(state) +
    (tail
      ? state.value + pointRate(econ, paceFrom(econ, state.production, state.choice, ownRates)) * (rounds - state.t)
      : state.value);
  const extend = (state: SimState) => {
    if (state.used.length) found.push({ plans: state.used, value: worth(state) });
    if (state.used.length >= depth) return;
    for (const plan of candidates) {
      if (!fits(econ, state, plan)) continue;
      const wait = paceWithTrades(state.hand, state.production, state.choice, plan.cost, rates, rolls, state.flex);
      if (state.t + wait >= rounds) continue;
      extend(step(econ, state, plan, wait, rounds, weights));
    }
  };
  extend(start);
  found.sort((a, b) => b.value - a.value);
  return found.slice(0, count);
}

/**
 * The plans worth ordering: the best few cities, reached spots, routes (by score and by payoff,
 * so a far rich spot is in even when it ranks low per round), and a development card.
 */
function sequenceCandidates(econ: Economy): Plan[] {
  const scored = [...econ.plans, ...econ.laterPlans].map(plan => ({ plan, score: planScore(econ, plan) }));
  const top = (kind: Plan['kind'], n: number, by: 'score' | 'payoff') =>
    scored
      .filter(r => r.plan.kind === kind)
      .sort((a, b) => (by === 'score' ? b.score - a.score : b.plan.payoff - a.plan.payoff))
      .slice(0, n)
      .map(r => r.plan);
  return [
    ...new Set([
      ...top('city', 2, 'score'),
      ...top('settlement', 3, 'payoff'),
      ...top('route', 3, 'score'),
      ...top('route', 2, 'payoff'),
      ...top('development', 1, 'score'),
    ]),
  ];
}

/** Whether `plan` can follow the steps already in `state` (pieces left, one building per corner). */
function fits(econ: Economy, state: SimState, plan: Plan): boolean {
  if (state.used.includes(plan)) return false;
  if (plan.kind === 'city')
    return state.cities > 0 && !state.used.some(p => p.kind === 'city' && p.vertexId === plan.vertexId);
  if (plan.kind !== 'settlement' && plan.kind !== 'route') return true;
  if (state.settlements <= 0) return false;
  const { geo } = econ;
  const c = geo.indexOf.get(plan.vertexId!)!;
  return !state.used.some(p => {
    if (p.kind !== 'settlement' && p.kind !== 'route') return false;
    // The distance rule: no two settlements on neighboring corners.
    return geo.distance[c * geo.n + geo.indexOf.get(p.vertexId!)!]! < 2;
  });
}

/** `state` after waiting `wait` rounds for `plan` and building it. */
function step(
  econ: Economy,
  state: SimState,
  plan: Plan,
  wait: number,
  rounds: number,
  weights: ResourceBag,
): SimState {
  const rolls = econ.view.players.length;
  const rates = econ.view.tradeRates;
  const { card } = horizon(econ);
  const hand = { ...state.hand };
  for (const r of TILE_RESOURCES) hand[r] += (state.production[r] / 36) * rolls * wait - plan.cost[r];
  let flex = state.flex + (state.choice / 36) * rolls * wait;
  // Cards given up: the cost, plus what trades lose (four wood for one sheep costs four cards).
  let spent = TILE_RESOURCES.reduce((n, r) => n + plan.cost[r] * weights[r], 0);
  let short = 0;
  for (const r of TILE_RESOURCES)
    if (hand[r] < 0) {
      short += -hand[r];
      hand[r] = 0;
    }
  const fromFlex = Math.min(flex, short);
  flex -= fromFlex;
  short -= fromFlex;
  for (const r of TILE_RESOURCES) {
    if (short <= 0) break;
    const lots = Math.min(short, hand[r] / rates[r]);
    hand[r] -= lots * rates[r];
    short -= lots;
    // The traded-in card replaces one the cost already counted, so only the extra is lost.
    spent += lots * (rates[r] - 1) * weights[r];
  }
  const t = state.t + wait;
  const odds = arrivalOdds(econ, plan, t);
  const production = plan.production ?? 0;
  // Points the plan scores other than its production (its own point, options, bonuses), as weighed now.
  const was = Math.max(0.01, plan.odds ?? 1);
  const fixed = plan.payoff - was * production;
  const share = Math.max(0, rounds - t) / rounds;
  // With the economy tail (`sequenceTail`), production pays off through the final economy instead.
  const value =
    econ.knobs.sequenceTail >= 0.5
      ? state.value + fixed * (odds / was)
      : state.value + fixed * (odds / was) + odds * production * share - spent * card;
  const next: SimState = {
    hand,
    flex,
    production: { ...state.production },
    choice: state.choice,
    t,
    value,
    settlements: state.settlements - (plan.kind === 'settlement' || plan.kind === 'route' ? 1 : 0),
    // A city frees its settlement piece.
    cities: state.cities - (plan.kind === 'city' ? 1 : 0),
    used: [...state.used, plan],
  };
  if (plan.kind === 'city') next.settlements++;
  if (plan.gain) {
    for (const r of TILE_RESOURCES) next.production[r] += odds * plan.gain.production[r];
    next.choice += odds * plan.gain.choice;
  }
  return next;
}

/** Chance we get the plan's corner first if we build there `t` rounds from now. */
function arrivalOdds(econ: Economy, plan: Plan, t: number): number {
  if (plan.odds === undefined || !plan.vertexId) return 1;
  if (econ.knobs.raceModel < 0.5) return plan.odds;
  return econ.races.oursBy(econ.geo.indexOf.get(plan.vertexId)!, t);
}

/**
 * The ranked plans with the best sequence's first step in front (`sequencePlan` on). Longest Road
 * and fog plans that already lead keep their place: sequences only order building and cards.
 */
export function sequenceFirst(econ: Economy, ranked: Plan[]): Plan[] {
  const lead = ranked[0];
  if (!lead || lead.kind === 'road' || lead.kind === 'explore') return ranked;
  // Every plan a top order starts with, best order first, then the rest by score. (Also putting the
  // best order's second step in front built its roads with spare cards: more dead routes.)
  // Orders only start with a plan the ranking allows: a route doesn't start while a reached spot is
  // open unless it is worth `routeMargin` times more. Unconstrained, every order put one more route
  // before the reached spot, so the spot waited for a "later" that never came.
  const orders = bestSequences(econ, 12)
    .filter(s => ranked.includes(s.plans[0]!))
    .slice(0, 3);
  if (!orders.length) return ranked;
  const front = [...new Set(orders.map(s => s.plans[0]!))];
  return [...front, ...ranked.filter(p => !front.includes(p))];
}
