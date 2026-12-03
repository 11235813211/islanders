import { isPath, scoutRules } from './cartographers';
import { crosses, ownEdges } from './crossings';
import { boardExpansions } from './maps/types';
import { boardIndex } from './seafaring';
import type { GameState } from './types';

/**
 * Cartographers Variant 1 counts the points of a player's best two networks: settlements, cities,
 * and watchtowers joined by their roads and ships. Temporary paths join nothing, and another
 * player's building cuts a network, as it cuts Longest Road.
 */

/** Networks whose points count. */
export const COUNTED_NETWORKS = 2;

type NetworkState = Pick<
  GameState,
  'board' | 'buildings' | 'roads' | 'ships' | 'crossings' | 'paths' | 'watchtowers' | 'routeOf'
>;

/** The points (settlements, cities, watchtowers) standing on each of a player's networks, most first. */
export function networkPoints(state: NetworkState, playerId: string): number[] {
  const index = boardIndex(state.board);
  const edges = new Set(ownEdges(state, playerId).filter(id => !isPath(state, playerId, id)));
  const towers = new Set(state.watchtowers);
  const seenEdges = new Set<string>();
  const seenCorners = new Set<string>();
  const points: number[] = [];
  const own = Object.keys(state.buildings).filter(v => state.buildings[v]!.playerId === playerId);
  // Nothing is ever built at a watchtower's ends, so either one starts its network.
  const starts = [
    ...own,
    ...[...edges].filter(id => towers.has(id) && state.roads[id] === playerId).map(id => index.edge.get(id)!.a),
  ];
  for (const start of starts) {
    if (seenCorners.has(start)) continue;
    let total = 0;
    const queue = [start];
    const walk = (edgeId: string) => {
      if (!edges.has(edgeId) || seenEdges.has(edgeId)) return;
      seenEdges.add(edgeId);
      if (towers.has(edgeId) && state.roads[edgeId] === playerId) total++;
      const edge = index.edge.get(edgeId)!;
      queue.push(edge.a, edge.b);
    };
    while (queue.length) {
      const v = queue.pop()!;
      const building = state.buildings[v];
      const blocked = !!building && building.playerId !== playerId && !crosses(state, playerId, building.playerId);
      if (seenCorners.has(v) || blocked) continue;
      seenCorners.add(v);
      if (building?.playerId === playerId) total += building.kind === 'city' ? 2 : 1;
      for (const id of index.vertex.get(v)!.edgeIds) walk(id);
    }
    points.push(total);
  }
  return points.sort((a, b) => b - a);
}

/** Points left out because they stand on a player's third network and beyond (0 in every other game). */
export function strandedPoints(state: NetworkState & Pick<GameState, 'design' | 'settings'>, playerId: string): number {
  if (!scoutRules(state) || !state.design || !boardExpansions(state.design).includes('cartographers')) return 0;
  return networkPoints(state, playerId)
    .slice(COUNTED_NETWORKS)
    .reduce((sum, n) => sum + n, 0);
}
