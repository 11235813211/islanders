import { describe, expect, it } from 'vitest';
import { getView, normalizeGame } from '../shared/engine';
import { discardLimit } from '../shared/engine/knights';
import { shownDiscardLimit } from '../shared/settings';
import type { GameState } from '../shared/types';
import { settled, TEST_NOW } from './fixtures';

/** A game to `goal` points whose leader (p1) has `points` visible points. */
function table(goal: number, points: number, rises = true): GameState {
  const g = settled(3);
  Object.assign(g.settings, { victoryPoints: goal, discardLimit: 10, discardRises: rises });
  g.bonusPoints.p1 = points - 2;
  return g;
}

describe('the discard limit', () => {
  it('rises with the leader in games to 15 or more points, for everyone', () => {
    expect(discardLimit(table(15, 10), 'p0')).toBe(10);
    expect(discardLimit(table(15, 11), 'p0')).toBe(11);
    expect(discardLimit(table(20, 14), 'p2')).toBe(14);
    expect(shownDiscardLimit(getView(table(20, 14), 'p0'))).toBe(14);
  });

  it('stays put in shorter games, or with the setting off', () => {
    expect(discardLimit(table(14, 13), 'p0')).toBe(10);
    expect(discardLimit(table(20, 14, false), 'p0')).toBe(10);
  });

  it('ignores hidden victory point cards', () => {
    const g = table(15, 10);
    g.players[1]!.development.push({ id: 'vp', kind: 'victory-point', boughtTurn: 0 });
    expect(discardLimit(g, 'p0')).toBe(10);
  });

  it('keeps its old rule in older rooms', () => {
    const old = structuredClone(table(20, 14));
    delete (old.settings as Partial<GameState['settings']>).discardRises;
    old.schemaVersion = 47;
    expect(normalizeGame(old, TEST_NOW).settings.discardRises).toBe(false);
  });
});
