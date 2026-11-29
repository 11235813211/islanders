import { type Resource, type ResourceBag, TILE_RESOURCES } from '../../types';
import { roundsToAfford } from './goals';

/**
 * Rounds until `hand` plus income pays `cost`, with surplus traded in as it arrives (`tradePace`):
 * the forecast's estimate (`roundsToAfford`), with the planner's conventions for now: cards in hand
 * trade only in whole lots, and a trade we can make this turn counts half a round. A player with
 * lots of wood and no sheep trades 4:1 every few rounds, so a plan's size matters even when one
 * resource is missing. `flex`: cards of any kind already owed (gold collected in a plan sequence).
 */
export function paceWithTrades(
  hand: ResourceBag,
  production: ResourceBag,
  choicePips: number,
  cost: ResourceBag,
  rates: Record<Resource, number>,
  rolls: number,
  flex = 0,
): number {
  let short = 0;
  let spare = flex;
  for (const r of TILE_RESOURCES) {
    const gap = cost[r] - hand[r];
    if (gap > 0) short += gap;
    else spare += Math.floor(-gap / rates[r]);
  }
  if (short <= 0) return 0;
  if (spare >= short) return 0.5;
  const perRound = rolls / 36;
  const income = { ...production };
  for (const r of TILE_RESOURCES) income[r] = production[r] * perRound;
  return Math.max(0.5, roundsToAfford(hand, { income, wild: choicePips * perRound, rates, held: flex }, cost, false));
}
