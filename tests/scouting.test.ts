import { describe, expect, it } from 'vitest';
import { checkAdminAction } from '../server/admin-actions';
import { chooseBotAction } from '../shared/bots';
import { CARTOGRAPHERS_VARIANTS, drawChart, stationShares } from '../shared/cartographers';
import { applyAction, getActivePlayerId, getView, normalizeGame } from '../shared/engine';
import { pieceCounts } from '../shared/engine/core';
import { produce } from '../shared/engine/production';
import { BUILTIN_BOARDS } from '../shared/maps';
import { longestRoad, victoryPoints } from '../shared/rules';
import { boardIndex, isProducing } from '../shared/seafaring';
import type { GameState, Hex } from '../shared/types';
import { playBotGame } from './bot-harness';
import { act, cartographersGame, conserved, grant, hexOf, seaLobby, seeded, TEST_NOW } from './fixtures';

// Cartographers Variant 2: lookouts, watchtowers, paths, one-time charts, and who may choose it.

function scoutGame(): GameState {
  const g = cartographersGame();
  g.settings.cartographersVariant = 2;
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

  it('a watchtower earns 2 from each side (3 from an only side) and 1 from each paying end', () => {
    const g = scoutGame();
    for (const [fits, each] of [
      [inland, 2],
      [barrenSide, 3],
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

  it('upgrading costs 2 lodestone, 2 grain, 1 wool and gives a point; the robber stops it', () => {
    const g = scoutGame();
    const { edge, sides } = lookoutOn(g, inland);
    grant(g, 'p0', { lodestone: 2, wheat: 2, sheep: 1 });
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
    expect(paid - robbed).toBeGreaterThanOrEqual(2);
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
    expect(settled.paths).toEqual([]);
    expect(settled.roads).toEqual({ [road.id]: 'p0' });
    expect(settled.buildings[far]).toEqual({ playerId: 'p0', kind: 'settlement' });
    expect(conserved(settled)).toBe(true);
  });

  it('clear only their owner’s, and also on a city', () => {
    const g = scoutGame();
    const { road, index } = townAndRoad(g);
    const [mine, theirs] = index.vertex.get(road.b)!.edgeIds.filter(id => id !== road.id);
    Object.assign(g.roads, { [mine!]: 'p0', [theirs!]: 'p1' });
    g.paths = [mine!, theirs!];
    grant(g, 'p0', { wheat: 2, ore: 3 });
    const next = act(g, 'p0', { type: 'build-city', vertexId: road.a });
    expect(next.paths).toEqual([theirs]);
    expect(next.roads[mine!]).toBeUndefined();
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

  it('cost 2 lodestone, once per tile, and the robber then blocks every number', () => {
    const g = scoutGame();
    const hex = hexOf(g, 'wheat');
    grant(g, 'p0', { lodestone: 1 });
    expect(getView(g, 'p0').legal.chartHexes).toEqual([]);
    grant(g, 'p0', { lodestone: 3 });
    const next = act(g, 'p0', { type: 'chart-hex', hexId: hex.id });
    expect(next.players[0]!.resources.lodestone).toBe(g.players[0]!.resources.lodestone - 2);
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
    for (const action of [configure(2), personality]) {
      expect(() => checkAdminAction(false, lobby, action)).toThrow('Only an admin');
      expect(() => checkAdminAction(true, lobby, action)).not.toThrow();
    }
    // Other settings are sent along with the variant the room already has.
    expect(() => checkAdminAction(false, lobby, configure(1))).not.toThrow();
  });

  it('rooms saved before variants play Variant 1', () => {
    const old = structuredClone(lobby) as unknown as Record<string, unknown> & GameState;
    old.schemaVersion = 43;
    delete (old as Partial<GameState>).paths;
    delete (old as Partial<GameState>).watchtowers;
    delete (old.settings as Partial<GameState['settings']>).cartographersVariant;
    const up = normalizeGame(old, TEST_NOW);
    expect(up.settings.cartographersVariant).toBe(1);
    expect([up.paths, up.watchtowers]).toEqual([[], []]);
    expect(CARTOGRAPHERS_VARIANTS[1].label).toBe('Variant 1');
  });
});

describe('bots', () => {
  it('finish a Variant 2 game and use the new pieces', { timeout: 20_000 }, () => {
    const design = BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!;
    const built: Record<string, number> = {};
    const g = playBotGame(['advanced', 'intermediate', 'advanced'], 1, 9000, design, undefined, {
      cartographersVariant: 2,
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
