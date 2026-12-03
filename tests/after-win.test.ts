import { describe, expect, it } from 'vitest';
import { advanceTime, botDueAt, getView, nextDueAt } from '../shared/engine';
import type { GameState } from '../shared/types';
import { act, conserved, grant, knightsTable, seeded, settled } from './fixtures';

// The winner may keep spending their hand after the game (engine/after-win.ts).

const site = (g: GameState) => Object.keys(g.buildings).find(v => g.buildings[v]!.playerId === 'p0')!;

/** p0 has just won by building a city, with cards left over. */
function won(): GameState {
  const g = settled(3);
  g.phase = 'build';
  g.rollDeadline = null;
  g.settings.victoryPoints = 3;
  grant(g, 'p0', { wheat: 2, ore: 3 });
  const next = act(g, 'p0', { type: 'build-city', vertexId: site(g) });
  expect(next.phase).toBe('finished');
  grant(next, 'p0', { wheat: 2, ore: 4, wood: 5, brick: 1, sheep: 1 });
  return next;
}

describe('after the win', () => {
  it('the winner builds, buys, and trades with the bank, and the game stays won', () => {
    let g = won();
    const legal = getView(g, 'p0').legal;
    expect(legal.roads.length).toBeGreaterThan(0);
    g = act(g, 'p0', { type: 'build-road', edgeId: legal.roads[0]! });
    const second = getView(g, 'p0').legal.cities[0]!;
    g = act(g, 'p0', { type: 'build-city', vertexId: second });
    grant(g, 'p0', { wood: 4, sheep: 1, wheat: 1, ore: 1 });
    g = act(g, 'p0', { type: 'trade', give: 'wood', receive: 'brick' });
    g = act(g, 'p0', { type: 'buy-development' });
    expect(g).toMatchObject({ phase: 'finished', winnerId: 'p0', turnDeadline: null });
    expect(g.players[0]!.development).toHaveLength(1);
    expect(getView(g, 'p1').players[0]!.publicPoints).toBe(4);
    expect(conserved(g)).toBe(true);
  });

  it('nobody else moves, and the winner can’t end a turn, offer trades, or undo the result', () => {
    const g = won();
    grant(g, 'p1', { wood: 1, brick: 1 });
    expect(getView(g, 'p1').legal.roads).toEqual([]);
    expect(() => act(g, 'p1', { type: 'build-road', edgeId: getView(g, 'p0').legal.roads[0]! })).toThrow('finished');
    for (const action of [
      { type: 'end-turn' },
      { type: 'roll' },
      { type: 'offer-trade', give: { ...g.bank, wood: 1 }, want: g.bank },
    ] as const)
      expect(() => act(g, 'p0', action)).toThrow();
    const built = act(g, 'p0', { type: 'build-road', edgeId: getView(g, 'p0').legal.roads[0]! });
    expect(built.undo).toBeNull();
    expect([botDueAt(built), nextDueAt(built)]).toEqual([null, null]);
    expect(advanceTime(built, Date.now() + 1e9, seeded())).toBe(built);
  });

  it('works for whoever won, even off their turn, and with Cities & Knights', () => {
    const g = won();
    g.turnIndex = 1;
    const built = act(g, 'p0', { type: 'build-road', edgeId: getView(g, 'p0').legal.roads[0]! });
    expect(built.turnIndex).toBe(1);
    const ck = knightsTable();
    Object.assign(ck, { phase: 'finished', winnerId: 'p0' });
    grant(ck, 'p0', { sheep: 1, ore: 1 });
    const spot = getView(ck, 'p0').ck!.legal.build[0]!;
    expect(act(ck, 'p0', { type: 'build-knight', vertexId: spot }).ck!.knights[spot]).toBeDefined();
  });
});
