import { emptyBag } from '../../engine/core';
import { type Resource, type ResourceBag, TILE_RESOURCES } from '../../types';
import { COSTS } from '../analysis';
import type { Economy } from './economy';
import { horizon } from './plans';
import { harborRates } from './value';

/**
 * Trade-aware affordability and "pace" (points per round) for a seat's economy. Not used by the
 * shipped planner: a planner built on them (goalModel, 2026-11-17) played like r1 at twice the CPU
 * (training/ANALYSIS.md). Kept as candidate inputs for a value network (training/PLAN.md Phase 3)
 * and for reading positions (`goal-report`).
 *
 * - Affordability counts the trades we'd really make: surplus converts at our harbor rates and
 *   gold pays for anything, so a missing resource costs what trading for it costs.
 * - Pace is points per round for a typical mix of builds we still have pieces for (a city, a
 *   settlement with two roads, half a development card), so income is worth what it adds to it.
 */

/** A steady economy: cards per round by resource, gold (any card) per round, and trade rates. */
export interface Pace {
  income: ResourceBag;
  wild: number;
  rates: Record<Resource, number>;
  /** Cards of any kind already owed (gold collected in a plan sequence). */
  held?: number;
}

/** Points a development card is worth in the build mix (victory points, knights, progress). */
const DEVELOPMENT_POINTS = 0.5;
/** Rounds we never look past. */
const CAP = 30;

/** A pace from pips (every seat rolls once a round; a pip is a 36th of a roll). */
export function paceFrom(
  econ: Economy,
  production: ResourceBag,
  choice: number,
  rates: Record<Resource, number>,
): Pace {
  const perRound = econ.view.players.length / 36;
  const income = emptyBag();
  for (const r of TILE_RESOURCES) income[r] = production[r] * perRound;
  return { income, wild: choice * perRound, rates };
}

const paceCache = new WeakMap<Economy, { pace: Pace; rate: number }>();

/** Our pace now and its points per round (once per decision). */
export function basePace(econ: Economy): { pace: Pace; rate: number } {
  let base = paceCache.get(econ);
  if (!base) {
    const pace = paceFrom(econ, econ.production, econ.choicePips, harborRates(econ, econ.view.selfId));
    base = { pace, rate: pointRate(econ, pace) };
    paceCache.set(econ, base);
  }
  return base;
}

/** Answers are whole multiples of this many rounds. */
const AFFORD_STEP = CAP / 65536;

/** How fast the last `affordMargin` was growing at its time. */
let marginSlope = 0;

/** Spare value at time `t` after paying `cost` (negative: still short), with surplus traded at our rates. */
function affordMargin(hand: ResourceBag, pace: Pace, cost: ResourceBag, t: number): number {
  let margin = (pace.held ?? 0) + pace.wild * t;
  let slope = pace.wild;
  for (const r of TILE_RESOURCES) {
    const income = pace.income[r];
    const left = hand[r] + income * t - cost[r];
    if (left >= 0) {
      margin += left / pace.rates[r];
      slope += income / pace.rates[r];
    } else {
      margin += left;
      slope += income;
    }
  }
  marginSlope = slope;
  return margin;
}

/**
 * Rounds until `hand` plus income pays `cost`, trading surplus at our rates and spending gold
 * on any shortfall (a continuous estimate: dice luck and whole-card trades are averaged out).
 * The margin is made of straight pieces that only flatten, so following each piece reaches the
 * answer in a few steps; this runs thousands of times per forecast.
 */
export function roundsToAfford(hand: ResourceBag, pace: Pace, cost: ResourceBag, snap = true): number {
  let short = affordMargin(hand, pace, cost, 0);
  if (short >= 0) return 0;
  if (!snap) return followPieces(hand, pace, cost, short);
  if (affordMargin(hand, pace, cost, CAP) < 0) return CAP;
  let t = 0;
  short = affordMargin(hand, pace, cost, 0);
  for (let piece = 0; piece <= TILE_RESOURCES.length && short < 0 && marginSlope > 0; piece++) {
    t = Math.min(CAP, t - short / marginSlope);
    short = affordMargin(hand, pace, cost, t);
  }
  let steps = Math.max(1, Math.ceil(t / AFFORD_STEP));
  while (affordMargin(hand, pace, cost, steps * AFFORD_STEP) < 0) steps++;
  while (steps > 1 && affordMargin(hand, pace, cost, (steps - 1) * AFFORD_STEP) >= 0) steps--;
  return steps * AFFORD_STEP;
}

/**
 * The same answer with fewer margin checks (`short`: the margin now): the planner asks thousands
 * of times a decision, so it skips the cap check and the step-by-step snapping.
 */
function followPieces(hand: ResourceBag, pace: Pace, cost: ResourceBag, short: number): number {
  let t = 0;
  // Rounding can leave the margin a hair below zero at the answer.
  for (let piece = 0; piece <= TILE_RESOURCES.length && short < -1e-9; piece++) {
    if (marginSlope <= 0) return CAP;
    t = t - short / marginSlope;
    if (t >= CAP) return CAP;
    short = affordMargin(hand, pace, cost, t);
  }
  // Whole steps as the forecast reports them, without its extra checks (same answers but at float edges).
  return short < -1e-9 ? CAP : Math.max(1, Math.ceil(t / AFFORD_STEP - 1e-9)) * AFFORD_STEP;
}

/** Points per round this pace earns on a typical mix of builds we still have pieces for. */
export function pointRate(econ: Economy, pace: Pace): number {
  const { self, view } = econ;
  const cost = emptyBag();
  let points = 0;
  const add = (bag: ResourceBag, times: number) => {
    for (const r of TILE_RESOURCES) cost[r] += bag[r] * times;
  };
  if (self.citiesLeft) {
    add(COSTS.city, 1);
    points += 1;
  }
  if (self.settlementsLeft) {
    add(COSTS.settlement, 1);
    add(COSTS.road, 2);
    points += 1;
  }
  if (view.developmentRemaining) {
    add(COSTS.development, 0.5);
    points += 0.5 * DEVELOPMENT_POINTS;
  }
  if (!points) return 0;
  return points / Math.max(0.5, roundsToAfford(emptyBag(), pace, cost));
}

/**
 * What new income (and a harbor) is worth in points: the gain in points per round, over the rounds
 * left once it starts (`after` rounds from now).
 */
export function incomeValue(
  econ: Economy,
  gain: { production: ResourceBag; choice: number },
  harbor: string | null | undefined,
  after: number,
): number {
  const { pace, rate } = basePace(econ);
  const perRound = econ.view.players.length / 36;
  const income = { ...pace.income };
  for (const r of TILE_RESOURCES) income[r] += gain.production[r] * perRound;
  const rates = { ...pace.rates };
  if (harbor === 'any') for (const r of TILE_RESOURCES) rates[r] = Math.min(rates[r], 3);
  else if (harbor && harbor in rates) rates[harbor as Resource] = 2;
  const next = { income, wild: pace.wild + gain.choice * perRound, rates };
  return (pointRate(econ, next) - rate) * Math.max(0, horizon(econ).rounds - after);
}
