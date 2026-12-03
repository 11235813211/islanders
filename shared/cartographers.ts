import { boardIndex, isProducing } from './seafaring';
import type { Board, GameSettings, Hex } from './types';

/**
 * Variants of the Cartographers rules, for trying out changes side by side. Only admins see or
 * change the choice (server/room.ts); every other room plays Variant 1, the standard rules. To add one: list it here
 * and branch on it where the rule lives.
 */
export const CARTOGRAPHERS_VARIANTS = {
  1: {
    label: 'Variant 1',
    description:
      'Lookouts, watchtowers, and temporary paths. A chart adds 5 random dots, once per tile. Your best 2 networks count. The robber blocks the whole tile.',
  },
  2: {
    label: 'Variant 2',
    description: 'Relay stations, charts that step toward 7, splits, peeks, and megacities.',
  },
} as const;
export type CartographersVariant = keyof typeof CARTOGRAPHERS_VARIANTS;

/** Variant 1: lookouts (its relay stations), watchtowers, paths, and one-time charts. */
export const scoutRules = (state: { settings: Pick<GameSettings, 'cartographersVariant'> }): boolean =>
  state.settings.cartographersVariant === 1;

/** What a route piece that collects stands on. */
interface StationState {
  board: Board;
  settings: Pick<GameSettings, 'cartographersVariant'>;
  watchtowers: string[];
}

/** Terrain a lookout gets nothing from, so its other side pays more (unexplored fog is not yet barren). */
const barren = (hex: Hex) => !isProducing(hex.terrain) && hex.terrain !== 'fog';

/**
 * Cards a relay station, lookout, or watchtower earns from each tile when its number rolls.
 * Variant 2: 1 from each side. Variant 1: 1 from each side (2 from its only paying side, beside a
 * desert or water), and for a watchtower also 1 from the tile at each end.
 */
export function stationShares(state: StationState, edgeId: string): [Hex, number][] {
  const index = boardIndex(state.board);
  const sides = index.edgeHexes.get(edgeId)!;
  if (!scoutRules(state)) return sides.map(hex => [hex, 1]);
  const tower = state.watchtowers.includes(edgeId);
  const paying = sides.filter(hex => !barren(hex));
  // A side off the board's edge is water too, so one paying side is alone either way.
  const each = paying.length === 1 ? 2 : 1;
  const shares: [Hex, number][] = paying.map(hex => [hex, each]);
  if (!tower) return shares;
  const edge = index.edge.get(edgeId)!;
  for (const v of [edge.a, edge.b])
    for (const id of index.vertex.get(v)!.hexIds) {
      const hex = index.hex.get(id)!;
      if (!sides.includes(hex) && !barren(hex)) shares.push([hex, 1]);
    }
  return shares;
}

/** Dots a Variant 1 chart adds. */
export const SCOUT_CHART_DOTS = 5;
const CHART_SINGLES = [[6], [8]];
const CHART_PAIRS = [
  ...[5, 9].flatMap(a => [2, 12].map(b => [a, b])),
  ...[4, 10].flatMap(a => [3, 11].map(b => [a, b])),
];

/** The numbers a Variant 1 chart adds: one or two of them (even odds), five dots in all, none the tile has. */
export function drawChart(numbers: readonly number[], random: () => number): number[] {
  const from = random() < 0.5 ? CHART_SINGLES : CHART_PAIRS;
  const open = from.filter(set => set.every(n => !numbers.includes(n)));
  return open[Math.floor(random() * open.length)]!;
}

/** Players whose paths may share one edge. */
export const PATHS_PER_EDGE = 2;

/** Whether this player's piece on an edge is a temporary path. */
export const isPath = (state: { paths?: Record<string, string[]> }, playerId: string, edgeId: string): boolean =>
  !!state.paths?.[edgeId]?.includes(playerId);

/** Tiles that relay stations, lookouts, or watchtowers (one player's, or anyone's) collect from. */
export function stationHexes(
  state: StationState & { relays: string[]; roads: Record<string, string> },
  playerId?: string,
): Set<string> {
  const found = new Set<string>();
  for (const edgeId of state.relays)
    if (!playerId || state.roads[edgeId] === playerId)
      for (const [hex] of stationShares(state, edgeId)) found.add(hex.id);
  return found;
}
