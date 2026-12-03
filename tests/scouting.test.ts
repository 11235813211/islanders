import { describe, expect, it } from 'vitest';
import { checkAdminAction } from '../server/admin-actions';
import { chooseBotAction } from '../shared/bots';
import { drawChart, scoutRules, stationShares } from '../shared/cartographers';
import { edgeOwners } from '../shared/crossings';
import { applyAction, getActivePlayerId, getView, normalizeGame } from '../shared/engine';
import { candyPicks } from '../shared/engine/candy';
import { pieceCounts } from '../shared/engine/core';
import { produce } from '../shared/engine/production';
import { BUILTIN_BOARDS } from '../shared/maps';
import { networkPoints } from '../shared/networks';
import { longestRoad, victoryPoints } from '../shared/rules';
import { boardIndex, isProducing } from '../shared/seafaring';
import type { GameState, Hex } from '../shared/types';
import { playBotGame } from './bot-harness';
import { act, cartographersGame, conserved, grant, hexOf, seaLobby, seeded, TEST_NOW } from './fixtures';

// Cartographers Variant 1: lookouts, watchtowers, paths, one-time charts, and who may choose it.

function scoutGame(): GameState {
  const g = cartographersGame();
  g.settings.cartographersVariant = 1;
  g.buildings = {};
  g.roads = {};
  return g;
}

/** An edge between two tiles that satisfy `fits`, with p0's lookout on it. */
function lookoutOn(g: GameState, fits: (sides: Hex[]) => boolean) {
  const index = boardIndex(g.board);
  const edge = g.board.edges.find(e => {
    const sides = index.edgeHexes.get(e.id)!;
    return sides.some(h => isProducing(h.terrain)) && fits(sides);
  })!;
  g.roads[edge.id] = 'p0';
  g.relays = [edge.id];
  return { edge, sides: index.edgeHexes.get(edge.id)! };
}

/** p0's town at one end of a road whose other end is open, and the edges on from there. */
function townAndRoad(g: GameState) {
  const index = boardIndex(g.board);
  const inland = (v: string) => index.vertex.get(v)!.hexIds.every(id => isProducing(index.hex.get(id)!.terrain));
  const road = g.board.edges.find(e => inland(e.a) && inland(e.b))!;
  g.buildings[road.a] = { playerId: 'p0', kind: 'settlement' };
  g.roads[road.id] = 'p0';
  return { road, index };
}

const inland = (sides: Hex[]) => sides.length === 2 && sides.every(h => isProducing(h.terrain));
const barrenSide = (sides: Hex[]) => sides.filter(h => isProducing(h.terrain)).length === 1;

describe('lookouts and watchtowers', () => {
  it('a lookout earns 1 from each side, or 2 from its only paying side', () => {
    const g = scoutGame();
    expect(stationShares(g, lookoutOn(g, inland).edge.id).map(([, n]) => n)).toEqual([1, 1]);
    expect(stationShares(g, lookoutOn(g, barrenSide).edge.id).map(([, n]) => n)).toEqual([2]);
  });

  it('a watchtower earns 1 from each side (2 from an only side) and 1 from each paying end', () => {
    const g = scoutGame();
    for (const [fits, each] of [
      [inland, 1],
      [barrenSide, 2],
    ] as const) {
      const { edge, sides } = lookoutOn(g, fits);
      g.watchtowers = [edge.id];
      const shares = stationShares(g, edge.id);
      for (const [hex, n] of shares) expect(n).toBe(sides.includes(hex) ? each : 1);
      const index = boardIndex(g.board);
      const ends = new Set([edge.a, edge.b].flatMap(v => index.vertex.get(v)!.hexIds));
      const paying = [...ends].filter(id => isProducing(index.hex.get(id)!.terrain));
      expect(shares.map(([hex]) => hex.id).sort()).toEqual(paying.sort());
    }
  });

  it('upgrading costs 2 lodestone, 1 grain, 1 wool and gives a point; the robber stops it', () => {
    const g = scoutGame();
    const { edge, sides } = lookoutOn(g, inland);
    grant(g, 'p0', { lodestone: 2, wheat: 1, sheep: 1 });
    const before = victoryPoints(g, 'p0');
    const next = act(g, 'p0', { type: 'build-watchtower', edgeId: edge.id });
    expect(victoryPoints(next, 'p0')).toBe(before + 1);
    expect(getView(next, 'p0').legal.watchtowers).toEqual([]);
    expect(conserved(next)).toBe(true);
    const hex = sides[0]!;
    next.robber = '';
    const paid = Object.values(produce(structuredClone(next), hex.number!).p0!).reduce((a, b) => a + b, 0);
    next.robber = hex.id;
    const robbed = Object.values(produce(next, hex.number!).p0 ?? {}).reduce((a, b) => a + b, 0);
    expect(paid - robbed).toBeGreaterThanOrEqual(1);
  });
});

describe('paths', () => {
  it('extend the network without counting for Longest Road, and vanish with the next building', () => {
    const g = scoutGame();
    const { road, index } = townAndRoad(g);
    grant(g, 'p0', { lodestone: 1, wood: 1, brick: 1, sheep: 1, wheat: 1 });
    const path = getView(g, 'p0').legal.paths.find(id => index.vertex.get(road.b)!.edgeIds.includes(id))!;
    const built = act(g, 'p0', { type: 'build-path', edgeId: path });
    expect(longestRoad(built, 'p0')).toBe(1);
    expect(pieceCounts(built, 'p0').roads).toBe(1);
    const far = [index.edge.get(path)!.a, index.edge.get(path)!.b].find(v => v !== road.b)!;
    expect(getView(built, 'p0').legal.settlements).toContain(far);
    const settled = act(built, 'p0', { type: 'build-settlement', vertexId: far });
    expect(settled.paths).toEqual({});
    expect(settled.roads).toEqual({ [road.id]: 'p0' });
    expect(settled.buildings[far]).toEqual({ playerId: 'p0', kind: 'settlement' });
    expect(conserved(settled)).toBe(true);
  });

  it('clear only their owner’s, and also on a city', () => {
    const g = scoutGame();
    const { road, index } = townAndRoad(g);
    const [mine, theirs] = index.vertex.get(road.b)!.edgeIds.filter(id => id !== road.id);
    Object.assign(g.roads, { [mine!]: 'p0', [theirs!]: 'p1' });
    g.paths = { [mine!]: ['p0'], [theirs!]: ['p1'] };
    grant(g, 'p0', { wheat: 2, ore: 3 });
    const next = act(g, 'p0', { type: 'build-city', vertexId: road.a });
    expect(next.paths).toEqual({ [theirs!]: ['p1'] });
    expect(next.roads[mine!]).toBeUndefined();
  });
});

describe('shared paths', () => {
  it('two players may path one edge, each keeping their own; a third and roads may not', () => {
    const g = scoutGame();
    const { road, index } = townAndRoad(g);
    const [edge, rival] = index.vertex.get(road.b)!.edgeIds.filter(id => id !== road.id);
    const far = (id: string) => [index.edge.get(id)!.a, index.edge.get(id)!.b].find(v => v !== road.b)!;
    const beyond = index.vertex.get(far(edge!))!.edgeIds.filter(id => id !== edge);
    g.roads[rival!] = 'p1';
    g.roads[beyond[0]!] = 'p1';
    g.roads[edge!] = 'p0';
    g.paths = { [edge!]: ['p0'] };
    grant(g, 'p1', { lodestone: 1, wood: 1, brick: 1 });
    g.turnIndex = 1;
    expect(getView(g, 'p1').legal.roads).not.toContain(edge);
    const shared = act(g, 'p1', { type: 'build-path', edgeId: edge! });
    expect(shared.paths[edge!]).toEqual(['p0', 'p1']);
    expect(longestRoad(shared, 'p1')).toBe(longestRoad(g, 'p1'));
    grant(shared, 'p1', { lodestone: 1 });
    expect(getView(shared, 'p1').legal.paths).not.toContain(edge);
    // p0's next building clears only p0's.
    shared.turnIndex = 0;
    grant(shared, 'p0', { wheat: 2, ore: 3 });
    const cleared = act(shared, 'p0', { type: 'build-city', vertexId: road.a });
    expect(cleared.paths).toEqual({ [edge!]: ['p1'] });
    expect(edgeOwners(cleared, edge!)).toEqual(['p1']);
  });
});

describe('networks', () => {
  /** p0 with a city and two lone settlements, far apart. */
  function spread() {
    const g = scoutGame();
    const index = boardIndex(g.board);
    const corners = g.board.vertices.filter(v =>
      v.hexIds.some(id => isProducing(index.hex.get(id)!.terrain) && v.edgeIds.length > 1),
    );
    const apart = (v: { x: number; y: number }, w: { x: number; y: number }) => Math.hypot(v.x - w.x, v.y - w.y) > 100;
    const picked: typeof corners = [];
    for (const v of corners) if (picked.length < 3 && picked.every(w => apart(v, w))) picked.push(v);
    picked.forEach((v, i) => {
      g.buildings[v.id] = { playerId: 'p0', kind: i ? 'settlement' : 'city' };
    });
    return { g, picked: picked.map(v => v.id), index };
  }

  it('only the best two count; the rest show apart', () => {
    const { g } = spread();
    expect(networkPoints(g, 'p0')).toEqual([2, 1, 1]);
    expect(victoryPoints(g, 'p0')).toBe(3);
    expect(getView(g, 'p1').players[0]).toMatchObject({ publicPoints: 3, strandedPoints: 1 });
    g.settings.cartographersVariant = 2;
    expect(victoryPoints(g, 'p0')).toBe(4);
  });

  it('roads join them, paths do not, and another player’s building cuts them', () => {
    const { g, picked, index } = spread();
    // The shortest way between two of p0's buildings.
    const from = new Map<string, string | null>([[picked[0]!, null]]);
    const queue = [picked[0]!];
    while (queue.length && !from.has(picked[1]!)) {
      const v = queue.shift()!;
      for (const id of index.vertex.get(v)!.edgeIds) {
        const edge = index.edge.get(id)!;
        const to = edge.a === v ? edge.b : edge.a;
        if (from.has(to)) continue;
        from.set(to, id);
        queue.push(to);
      }
    }
    const way: string[] = [];
    const corners: string[] = [];
    for (let v = picked[1]!; from.get(v); ) {
      const edge = index.edge.get(from.get(v)!)!;
      way.push(edge.id);
      v = edge.a === v ? edge.b : edge.a;
      corners.push(v);
    }
    for (const id of way) g.roads[id] = 'p0';
    expect(networkPoints(g, 'p0')).toEqual([3, 1]);
    expect(victoryPoints(g, 'p0')).toBe(4);
    g.buildings[corners[0]!] = { playerId: 'p1', kind: 'settlement' };
    expect(networkPoints(g, 'p0')).toEqual([2, 1, 1]);
    delete g.buildings[corners[0]!];
    g.paths = { [way[0]!]: ['p0'] };
    expect(networkPoints(g, 'p0')).toEqual([2, 1, 1]);
  });
});

describe('candy trains', () => {
  it('stop at lookouts on their edge, and at watchtowers they only pass a corner of', () => {
    const g = scoutGame();
    const { road, index } = townAndRoad(g);
    const next = index.vertex.get(road.b)!.edgeIds.filter(id => id !== road.id);
    const end = (id: string) => [index.edge.get(id)!.a, index.edge.get(id)!.b].find(v => v !== road.b)!;
    const [along, beside] = next;
    g.board = { ...g.board, trains: [{ vertexIds: [road.a, road.b, end(along!)], number: 5, side: 1 }] };
    const picks = () => candyPicks(g, 0).map(p => `${p.playerId}@${p.vertexId}`);
    g.roads[along!] = 'p1';
    g.relays = [along!];
    // The town first, then the lookout on the edge after it.
    expect(picks()).toEqual([`p0@${road.a}`, `p1@${road.b}`]);
    g.watchtowers = [along!];
    expect(picks()).toEqual([`p0@${road.a}`, `p1@${road.b}`]);
    // Beside the track, touching it at one corner: only a watchtower takes a card.
    g.roads[beside!] = 'p1';
    g.relays = [beside!];
    g.watchtowers = [];
    expect(picks()).toEqual([`p0@${road.a}`]);
    g.watchtowers = [beside!];
    expect(picks()).toEqual([`p0@${road.a}`, `p1@${road.b}`]);
    // Relay stations (Variant 2) never do.
    g.settings.cartographersVariant = 2;
    expect(picks()).toEqual([`p0@${road.a}`]);
  });
});

describe('charts', () => {
  it('draw 5 dots in one or two new numbers', () => {
    const random = seeded(7);
    const sizes = new Set<number>();
    for (const own of [2, 3, 4, 5, 6, 8, 9, 10, 11, 12])
      for (let i = 0; i < 100; i++) {
        const added = drawChart([own], random);
        sizes.add(added.length);
        expect(added.reduce((n, x) => n + 6 - Math.abs(7 - x), 0)).toBe(5);
        expect(new Set([own, ...added]).size).toBe(added.length + 1);
      }
    expect([...sizes].sort()).toEqual([1, 2]);
  });

  it('cost 3 lodestone, once per tile, and the robber then blocks every number', () => {
    const g = scoutGame();
    const hex = hexOf(g, 'wheat');
    grant(g, 'p0', { lodestone: 2 });
    expect(getView(g, 'p0').legal.chartHexes).toEqual([]);
    grant(g, 'p0', { lodestone: 3 });
    const next = act(g, 'p0', { type: 'chart-hex', hexId: hex.id });
    expect(next.players[0]!.resources.lodestone).toBe(g.players[0]!.resources.lodestone - 3);
    expect(getView(next, 'p0').legal.chartHexes).not.toContain(hex.id);
    const charted = boardIndex(next.board).hex.get(hex.id)!;
    next.buildings[hex.vertexIds[0]!] = { playerId: 'p0', kind: 'city' };
    const cards = (robber: string, n: number) => {
      const at = { ...structuredClone(next), robber };
      return produce(at, n).p0?.wheat ?? 0;
    };
    for (const n of [charted.number!, ...charted.extra!]) expect(cards('', n) - cards(hex.id, n)).toBe(2);
  });

  it('leaves out splits, peeks, and megacities', () => {
    const g = scoutGame();
    grant(g, 'p0', { lodestone: 6, wheat: 3, brick: 3 });
    expect(getView(g, 'p0').legal).toMatchObject({ splitHexes: [], peekHexes: [], megacities: [] });
  });
});

describe('choosing a variant', () => {
  const lobby = seaLobby(BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!, 3);
  const configure = (cartographersVariant: 1 | 2) =>
    ({ type: 'configure', settings: { ...lobby.settings, cartographersVariant } }) as const;

  it('only admins may change the variant or a personality', () => {
    const personality = { type: 'set-bot-personality', playerId: 'p1', personality: 'lodestone' } as const;
    for (const action of [configure(1), personality]) {
      expect(() => checkAdminAction(false, lobby, action)).toThrow('Only an admin');
      expect(() => checkAdminAction(true, lobby, action)).not.toThrow();
    }
    // Other settings are sent along with the variant the room already has.
    expect(() => checkAdminAction(false, lobby, configure(2))).not.toThrow();
  });

  it('older rooms keep their rules: the numbers swapped, and paths moved', () => {
    const old = (variant: 1 | 2 | undefined) => {
      const g = structuredClone(lobby) as unknown as Record<string, unknown> & GameState;
      g.schemaVersion = 45;
      g.settings.cartographersVariant = variant as 1 | 2;
      g.roads = { e1: 'p0' };
      (g as Record<string, unknown>).paths = ['e1'];
      return normalizeGame(g, TEST_NOW);
    };
    expect(old(undefined).settings.cartographersVariant).toBe(2);
    expect(old(1).settings.cartographersVariant).toBe(2);
    expect(old(2).settings.cartographersVariant).toBe(1);
    expect(old(2).paths).toEqual({ e1: ['p0'] });
    expect(scoutRules({ settings: { cartographersVariant: 1 } })).toBe(true);
  });
});

describe('bots', () => {
  it('finish a Variant 1 game and use the new pieces', { timeout: 20_000 }, () => {
    const design = BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!;
    const built: Record<string, number> = {};
    const g = playBotGame(['advanced', 'intermediate', 'advanced'], 1, 9000, design, undefined, {
      cartographersVariant: 1,
    });
    expect(g.phase).toBe('finished');
    for (const s of Object.values(g.stats))
      for (const [piece, n] of Object.entries(s.built)) built[piece] = (built[piece] ?? 0) + n;
    expect(built.relay).toBeGreaterThan(0);
    expect(built.watchtower).toBeGreaterThan(0);
    expect(built.megacity).toBeUndefined();
  });

  it('a bot that loves lodestone ends setup on more of it', () => {
    const design = BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!;
    const pips = { standard: 0, lodestone: 0 };
    for (let seed = 1; seed <= 3; seed++)
      for (const personality of ['standard', 'lodestone'] as const) {
        let g = applyAction(seaLobby(design, 3, seed), 'p0', { type: 'start' }, seeded(seed), TEST_NOW);
        while (g.phase.startsWith('setup')) {
          const id = getActivePlayerId(g)!;
          const lean = id === 'p0' ? personality : 'standard';
          const move = chooseBotAction(getView(g, id), { level: 'advanced', personality: lean });
          g = applyAction(g, id, move, seeded(seed), TEST_NOW);
        }
        const index = boardIndex(g.board);
        for (const [v, b] of Object.entries(g.buildings))
          for (const hexId of b.playerId === 'p0' ? index.vertex.get(v)!.hexIds : []) {
            const hex = index.hex.get(hexId)!;
            if (hex.terrain === 'lodestone') pips[personality] += 6 - Math.abs(7 - hex.number!);
          }
      }
    expect(pips.lodestone).toBeGreaterThan(pips.standard);
  });
});
