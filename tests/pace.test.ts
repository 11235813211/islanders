import { describe, expect, it } from 'vitest';
import { paceWithTrades } from '../shared/bots/advanced/pace';
import { emptyBag } from '../shared/engine/core';
import { type Resource, type ResourceBag, TILE_RESOURCES } from '../shared/types';

const bag = (cards: Partial<ResourceBag>): ResourceBag => ({ ...emptyBag(), ...cards });
const fourToOne = Object.fromEntries(TILE_RESOURCES.map(r => [r, 4])) as Record<Resource, number>;
const settlement = bag({ wood: 1, brick: 1, sheep: 1, wheat: 1 });

/** The first round (in 0.001 steps) at which smooth income plus 4:1 trades covers the cost. */
function bruteForce(hand: ResourceBag, production: ResourceBag, cost: ResourceBag, rolls: number): number {
  for (let t = 0.001; t < 30; t += 0.001) {
    let short = 0;
    let spare = 0;
    for (const r of TILE_RESOURCES) {
      const have = hand[r] + (production[r] / 36) * rolls * t;
      if (have < cost[r]) short += cost[r] - have;
      else spare += (have - cost[r]) / 4;
    }
    if (spare >= short) return t;
  }
  return 30;
}

describe('rounds to afford with trades (tradePace)', () => {
  it('counts surplus traded in for a resource we never make', () => {
    // Wood and brick only: sheep comes 4:1, so a settlement takes a few rounds, not the 30 cap.
    const production = bag({ wood: 8, brick: 8, wheat: 4 });
    const wait = paceWithTrades(emptyBag(), production, 0, settlement, fourToOne, 3);
    expect(wait).toBeGreaterThan(2);
    expect(wait).toBeLessThan(12);
    expect(wait).toBeCloseTo(bruteForce(emptyBag(), production, settlement, 3), 2);
  });

  it('makes a bigger plan wait longer when the same resource is missing', () => {
    const production = bag({ wood: 8, brick: 8, wheat: 4 });
    const route = bag({ wood: 13, brick: 13, sheep: 1, wheat: 1 });
    const small = paceWithTrades(emptyBag(), production, 0, settlement, fourToOne, 3);
    const large = paceWithTrades(emptyBag(), production, 0, route, fourToOne, 3);
    expect(large).toBeGreaterThan(small * 2);
  });

  it('matches a brute-force search on mixed hands', () => {
    const hand = bag({ wood: 2, ore: 5 });
    const production = bag({ wood: 3, brick: 5, sheep: 2, ore: 9 });
    const city = bag({ wheat: 2, ore: 3 });
    for (const cost of [settlement, city, bag({ wood: 4, brick: 4, sheep: 1, wheat: 1 })])
      expect(paceWithTrades(hand, production, 0, cost, fourToOne, 4)).toBeCloseTo(
        Math.max(0.5, bruteForce(hand, production, cost, 4)),
        2,
      );
  });

  it('is 0 when the hand pays and 0.5 when a trade in hand completes it', () => {
    expect(
      paceWithTrades(bag({ wood: 1, brick: 1, sheep: 1, wheat: 1 }), emptyBag(), 0, settlement, fourToOne, 3),
    ).toBe(0);
    expect(paceWithTrades(bag({ wood: 5, brick: 1, wheat: 1 }), emptyBag(), 0, settlement, fourToOne, 3)).toBe(0.5);
  });
});
