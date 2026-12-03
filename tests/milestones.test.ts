import { describe, expect, it } from 'vitest';
import { advanceTime, applyAction, botDueAt, getView } from '../shared/engine';
import { pieceCounts, pieceLimits } from '../shared/engine/core';
import { knightsLeft } from '../shared/engine/knights-legal';
import { type BoardDesign, designFor, type Milestone, milestonesInOrder, parseDesign } from '../shared/maps';
import { moveMilestone, setRewards } from '../shared/maps/special-edit';
import { victoryPoints } from '../shared/rules';
import { boardIndex } from '../shared/seafaring';
import type { GameState } from '../shared/types';
import { addVersion, editVersion, removeVersion } from '../src/components/editor/versions';
import { playBotGame } from './bot-harness';
import { act, grant, knightsTable, seeded, settled, TEST_NOW, testDesign } from './fixtures';

// Extra pieces and catastrophes at some points (shared/maps/milestones.ts, engine/catastrophe.ts).

/** p0 to build with two settlements (2 points) and the cards for a city, on a board with these milestones. */
function table(...rewards: Milestone[]): GameState {
  const g = settled(3);
  g.phase = 'build';
  g.rollDeadline = null;
  g.board = { ...structuredClone(g.board), rules: { rewards: milestonesInOrder(rewards) } };
  for (const p of g.players) g.peakPoints[p.id] = victoryPoints(g, p.id, false);
  grant(g, 'p0', { wheat: 2, ore: 3 });
  return g;
}
const own = (g: GameState, id = 'p0') => Object.keys(g.buildings).filter(v => g.buildings[v]!.playerId === id);
/** p0 makes their first settlement a city, reaching 3 points. */
const reach3 = (g: GameState) => act(g, 'p0', { type: 'build-city', vertexId: own(g)[0]! });
const pieces = (extra: Partial<Milestone> = {}) =>
  ({ points: 3, settlements: 1, cities: 1, roads: 2, ships: 0, ...extra }) as Milestone;

describe('catastrophes', () => {
  it('burn a city to a settlement, which comes back to the supply', () => {
    const g = reach3(table({ points: 3, burn: 'downgrade' }));
    const city = own(g)[0]!;
    expect(g.phase).toBe('catastrophe');
    expect(getView(g, 'p0').legal.burns).toEqual([city]);
    expect(getView(g, 'p1').legal.burns).toEqual([]);
    expect(() => act(g, 'p0', { type: 'end-turn' })).toThrow();
    const next = act(g, 'p0', { type: 'burn', vertexId: city });
    expect(next.phase).toBe('build');
    expect(next.buildings[city]!.kind).toBe('settlement');
    expect(pieceCounts(next, 'p0').cities).toBe(0);
    expect(pieceLimits(next, 'p0').cities).toBe(4);
    // It happens once: a city again doesn't bring another.
    grant(next, 'p0', { wheat: 2, ore: 3 });
    expect(act(next, 'p0', { type: 'build-city', vertexId: city }).phase).toBe('build');
  });

  it('burn a whole city with the roads touching it', () => {
    const g = reach3(table({ points: 3, burn: 'city', roads: true }));
    const city = own(g)[0]!;
    const touching = boardIndex(g.board)
      .vertex.get(city)!
      .edgeIds.filter(id => g.roads[id] === 'p0');
    expect(touching.length).toBeGreaterThan(0);
    const next = act(g, 'p0', { type: 'burn', vertexId: city });
    expect(next.buildings[city]).toBeUndefined();
    for (const id of touching) expect(next.roads[id]).toBeUndefined();
    const kept = reach3(table({ points: 3, burn: 'city' }));
    expect(act(kept, 'p0', { type: 'burn', vertexId: city }).roads).toEqual(kept.roads);
  });

  it('offer the settlements, or the cities too with the player’s choice', () => {
    const only = reach3(table({ points: 3, burn: 'settlement' }));
    const [city, settlement] = own(only);
    expect(getView(only, 'p0').legal.burns).toEqual([settlement]);
    const either = reach3(table({ points: 3, burn: 'either' }));
    expect(getView(either, 'p0').legal.burns.sort()).toEqual([city, settlement].sort());
    expect(act(either, 'p0', { type: 'burn', vertexId: city! }).buildings[city!]!.kind).toBe('settlement');
    expect(act(either, 'p0', { type: 'burn', vertexId: settlement! }).buildings[settlement!]).toBeUndefined();
  });

  it('never take the last building, and pass when nothing can burn', () => {
    const g = table({ points: 3, burn: 'settlement' });
    g.bonusPoints.p0 = 1;
    delete g.buildings[own(g)[1]!];
    const next = reach3(g);
    expect(next.phase).toBe('build');
    expect(next.pendingBurns).toEqual([]);
  });

  it('wait on another player’s turn for whoever reached the points, and then that turn goes on', () => {
    const g = table({ points: 3, burn: 'settlement' });
    g.bonusPoints.p1 = 1;
    const next = act(g, 'p0', { type: 'build-city', vertexId: own(g)[0]! });
    // Both reached 3; each burns in turn.
    expect(next.pendingBurns.map(b => b.playerId).sort()).toEqual(['p0', 'p1']);
    let now = next;
    for (const { playerId } of next.pendingBurns)
      now = act(now, playerId, { type: 'burn', vertexId: getView(now, playerId).legal.burns[0]! });
    expect(now.phase).toBe('build');
    expect(getView(now, 'p0').activePlayerId).toBe('p0');
  });

  it('come before a win', () => {
    const g = table({ points: 3, burn: 'downgrade' });
    g.settings.victoryPoints = 3;
    const next = reach3(g);
    expect(next.phase).toBe('catastrophe');
    expect(act(next, 'p0', { type: 'burn', vertexId: own(next)[0]! }).phase).toBe('build');
  });

  it('may leave more settlements than the supply, without a negative count', () => {
    const g = table({ points: 3, burn: 'downgrade' });
    g.board.rules!.supply = { settlements: 1 };
    const next = reach3(g);
    const done = act(next, 'p0', { type: 'burn', vertexId: own(next)[0]! });
    expect(pieceCounts(done, 'p0').settlements).toBe(2);
    expect(getView(done, 'p0').players[0]!.settlementsLeft).toBe(0);
  });

  it('are picked by a bot when the clock runs out, and by bots themselves', () => {
    const late = reach3(table({ points: 3, burn: 'either' }));
    expect(late.discardDeadline).not.toBeNull();
    const done = advanceTime(late, late.discardDeadline!, seeded());
    expect(done.phase).toBe('build');
    expect(done.log.some(e => e.text.startsWith('A bot picked what burned'))).toBe(true);
    const bot = reach3(table({ points: 3, burn: 'either' }));
    bot.players[0]!.bot = 'advanced';
    expect(advanceTime(bot, botDueAt(bot)!, seeded()).pendingBurns).toEqual([]);
  });

  it('let whole bot games finish', { timeout: 20_000 }, () => {
    const design = testDesign(
      ['~ ~ ~ ~ ~ ~ ~', ' ~ w6 s5 h4 o3 ~ ~', '~ b8 w9 s10 h11 o2 ~', ' ~ b6 w5 s4 h3 ~ ~', '~ ~ ~ ~ ~ ~ ~'],
      {
        pieceRewards: [
          { points: 4, burn: 'either', roads: true },
          pieces({ points: 4 }),
          { points: 5, burn: 'city', roads: true },
        ],
      },
    );
    let burned = 0;
    const g = playBotGame(
      ['intermediate', 'intermediate'],
      3,
      9000,
      design,
      s => {
        if (s.log.at(-1)?.event?.kind === 'burn') burned++;
      },
      { victoryPoints: 7 },
    );
    expect(g.phase).toBe('finished');
    expect(burned).toBeGreaterThan(0);
  });
});

describe('extra pieces', () => {
  it('after a catastrophe at the same points wait for it; before one they come at once', () => {
    const burn: Milestone = { points: 3, burn: 'downgrade' };
    const after = reach3(table(burn, pieces()));
    expect(pieceLimits(after, 'p0').cities).toBe(4);
    const done = act(after, 'p0', { type: 'burn', vertexId: own(after)[0]! });
    expect(pieceLimits(done, 'p0')).toMatchObject({ settlements: 6, cities: 5, roads: 17 });
    expect(pieceLimits(reach3(table(pieces(), burn)), 'p0').cities).toBe(5);
  });

  it('belong to one version of the board each', () => {
    const base = testDesign(['~ ~ ~ ~', ' ~ w6 s5 ~', '~ b8 w9 o4 ~', ' ~ ~ ~ ~'], { players: { min: 3, max: 4 } });
    const points = (d: BoardDesign, players: number) => designFor(d, players).pieceRewards?.map(m => m.points) ?? [];
    let design = addVersion({ ...base, pieceRewards: [pieces()] }, { ...base, pieceRewards: [pieces()] });
    design = editVersion(design, 0, d => setRewards(d, []));
    design = editVersion(design, null, d => setRewards(d, [pieces({ points: 7 })]));
    const saved = parseDesign(JSON.parse(JSON.stringify(design)), [base.categoryId]);
    expect(points(saved, 4)).toEqual([7]);
    expect(points(saved, 5)).toEqual([]);

    // Saved when versions shared the main layout's: each keeps them when the main's change.
    const { pieceRewards: _own, ...old } = design.versions![0]!;
    const shared = { ...design, versions: [old] };
    expect(points(shared, 5)).toEqual([7]);
    const changed = editVersion(shared, null, d => setRewards(d, []));
    expect(points(changed, 4)).toEqual([]);
    expect(points(changed, 5)).toEqual([7]);
  });

  it('can be relays, walls, and knights', () => {
    const g = table(pieces({ relays: 2 }));
    expect(pieceLimits(reach3(g), 'p0').relays).toBe(6);
    const ck = knightsTable();
    const before = knightsLeft(ck, 'p0', 1);
    ck.board = { ...structuredClone(ck.board), rules: { rewards: [pieces({ points: 1, knights: 1, walls: 2 })] } };
    ck.peakPoints.p0 = 1;
    expect(knightsLeft(ck, 'p0', 1)).toBe(before + 1);
    expect(getView(ck, 'p0').players[0]).toMatchObject({ wallLimit: 5, knightLimit: 3 });
  });
});

describe('in the editor', () => {
  it('ones at the same points can swap places', () => {
    const list = [pieces(), pieces({ points: 5 }), { points: 3, burn: 'city' } as Milestone];
    expect(moveMilestone(list, 2, -1)?.map(m => 'burn' in m)).toEqual([true, false, false]);
    expect(moveMilestone(list, 1, -1)).toBeNull();
    expect(moveMilestone(list, 2, 1)).toBeNull();
  });

  it('only valid ones are saved, and the game plays them', () => {
    const design = testDesign(['~ ~ ~ ~', ' ~ w6 s5 ~', '~ b8 w9 o4 ~', ' ~ ~ ~ ~']);
    const list: Milestone[] = [pieces(), { points: 4, burn: 'city', roads: true }];
    const parsed = parseDesign({ ...design, pieceRewards: list }, [design.categoryId]);
    expect(parsed.pieceRewards).toEqual(list);
    for (const bad of [
      { points: 4, burn: 'everything' },
      { points: 0, burn: 'city' },
      { points: 4, settlements: 1, cities: 1, roads: 1, relays: 99 },
    ])
      expect(() => parseDesign({ ...design, pieceRewards: [bad] }, [design.categoryId])).toThrow();
  });

  it('any layout can be deleted but the last; a version takes the main one’s place, keeping what it shared', () => {
    const base = testDesign(['~ ~ ~ ~', ' ~ w6 s5 ~', '~ b8 w9 o4 ~', ' ~ ~ ~ ~'], { players: { min: 3, max: 4 } });
    let design: BoardDesign = { ...base, pieceRewards: [pieces()], noStart: ['0,0,1'] };
    design = addVersion(design, design);
    design = addVersion(design, design);
    design = editVersion(design, 0, d => ({ ...setRewards(d, [pieces({ points: 9 })]), victoryPoints: 14 }));
    delete design.versions![1]!.noStart;
    const promoted = removeVersion(design, null);
    expect(promoted).toMatchObject({ id: base.id, players: { min: 5, max: 6 }, victoryPoints: 14 });
    expect(promoted.pieceRewards?.[0]?.points).toBe(9);
    expect(promoted.versions?.map(v => [v.players.min, v.noStart, v.pieceRewards?.[0]?.points])).toEqual([
      [7, ['0,0,1'], 3],
    ]);
    expect(() => parseDesign(promoted, [base.categoryId])).not.toThrow();
    const last = removeVersion(promoted, null);
    expect(last.players).toEqual({ min: 7, max: 8 });
    expect(last.versions).toBeUndefined();
    expect(removeVersion(last, null)).toBe(last);
  });

  it('undoing the move that reached the points takes the catastrophe back', () => {
    const g = reach3(table({ points: 3, burn: 'downgrade' }));
    expect(g.undo?.snapshot.pendingBurns).toEqual([]);
    expect(applyAction(g, 'p0', { type: 'burn', vertexId: own(g)[0]! }, seeded(), TEST_NOW).undo?.snapshot.phase).toBe(
      'catastrophe',
    );
  });
});
