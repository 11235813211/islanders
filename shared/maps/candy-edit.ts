import { CANDY_LIMITS, candyGraph, type RailCorner, type RailPoint, railDry, railSideIsLand } from './candy-train';
import type { BoardDesign, CandyRoute } from './types';

/** The board editor's changes to candy train tracks: pure, one edge at a time. */

export type RailEnd = 'start' | 'end';
/** An edge a track can grow along: out of `from` (its first or last corner) to `to`. */
export interface CandyExtension {
  end: RailEnd;
  from: RailCorner;
  to: RailCorner;
}
/** A track under a point: its route, the edge (its index in the route), and how far off the point is. */
export interface CandyTrackHit {
  route: number;
  edge: number;
  distance: number;
}

type Edge = [RailCorner, RailCorner];
const flipSide = (side: 1 | -1): 1 | -1 => (side === 1 ? -1 : 1);

/** Update one railway while preserving the editor's snapshot undo history. */
export function replaceCandyRoute(design: BoardDesign, index: number, route: CandyRoute): BoardDesign {
  return { ...design, candyRoutes: design.candyRoutes?.map((r, i) => (i === index ? route : r)) };
}

/** Remove one railway. */
export function deleteCandyRoute(design: BoardDesign, index: number): BoardDesign {
  return { ...design, candyRoutes: design.candyRoutes?.filter((_, i) => i !== index) };
}

/** The same rails with the start and end stations swapped. */
export function reverseCandyRoute(route: CandyRoute): CandyRoute {
  return { ...route, corners: [...route.corners].reverse(), side: flipSide(route.side) };
}

/** Whether the route's rails can switch to its other side without running into the sea. */
export function canFlipRail(design: BoardDesign, index: number): boolean {
  const route = design.candyRoutes?.[index];
  if (!route) return false;
  return railDry(design.tiles, candyGraph(design.tiles), route.corners, flipSide(route.side));
}

/** The corners of a route as points on the graph. */
export function candyRoutePoints(graph: Map<string, RailCorner>, route: CandyRoute): RailCorner[] {
  return route.corners.flatMap(key => graph.get(key) ?? []);
}

/** Every edge tracks can run along, once each, from its left corner. */
export function candyEdges(design: BoardDesign): Edge[] {
  const graph = candyGraph(design.tiles);
  const leftFirst = (a: RailCorner, b: RailCorner) => a.x - b.x || a.y - b.y;
  return [...new Set(graph.values())].flatMap(a =>
    [...a.neighbors].map(key => graph.get(key)!).flatMap((b): Edge[] => (leftFirst(a, b) < 0 ? [[a, b]] : [])),
  );
}

/** Whether the next edge starts a train: the route isn't there yet, or has no edge, and there is room. */
export function startsCandyRoute(design: BoardDesign, index: number): boolean {
  const routes = design.candyRoutes ?? [];
  const route = routes[index];
  return route ? route.corners.length < 2 : routes.length < CANDY_LIMITS.routes;
}

/** Start a train on one edge, on the side with land: a new route, or the empty one at `index`. */
export function startCandyRoute(design: BoardDesign, index: number, a: string, b: string): BoardDesign {
  const graph = candyGraph(design.tiles);
  const from = graph.get(a);
  const to = graph.get(b);
  if (!from || !to?.neighbors.has(from.key) || !startsCandyRoute(design, index)) return design;
  const side = railSideIsLand(design.tiles, from, to, 1) ? 1 : -1;
  const route: CandyRoute = { ...design.candyRoutes?.[index], corners: [from.key, to.key], side };
  if (design.candyRoutes?.[index]) return replaceCandyRoute(design, index, route);
  return { ...design, candyRoutes: [...(design.candyRoutes ?? []), route] };
}

/** The corners with `key` added past one end. */
const grown = (keys: string[], end: RailEnd, key: string) => (end === 'start' ? [key, ...keys] : [...keys, key]);

/** The side of `corners` with land all along, `side` first; null when neither has. */
function drySide(design: BoardDesign, graph: Map<string, RailCorner>, corners: string[], side: 1 | -1) {
  return [side, flipSide(side)].find(s => railDry(design.tiles, graph, corners, s)) ?? null;
}

/** Edges the route can grow along from either end: onto free corners, with land all along one side. */
export function candyExtensions(design: BoardDesign, index: number): CandyExtension[] {
  const route = design.candyRoutes?.[index];
  if (!route || route.corners.length < 2 || route.corners.length >= CANDY_LIMITS.corners) return [];
  const graph = candyGraph(design.tiles);
  const keys = candyRoutePoints(graph, route).map(p => p.key);
  if (keys.length < 2) return [];
  return (['start', 'end'] as const).flatMap(end => {
    const from = graph.get(keys.at(end === 'start' ? 0 : -1)!)!;
    return [...from.neighbors]
      .filter(key => !keys.includes(key) && drySide(design, graph, grown(keys, end, key), route.side) !== null)
      .map(key => ({ end, from, to: graph.get(key)! }));
  });
}

/** Grow a route one edge past `end`; its rails switch sides when only the other side stays on land. */
export function extendCandyRoute(design: BoardDesign, index: number, end: RailEnd, key: string): BoardDesign {
  const graph = candyGraph(design.tiles);
  const corner = graph.get(key)?.key;
  if (!candyExtensions(design, index).some(e => e.end === end && e.to.key === corner)) return design;
  const route = design.candyRoutes![index]!;
  const corners = grown(
    candyRoutePoints(graph, route).map(p => p.key),
    end,
    corner!,
  );
  return replaceCandyRoute(design, index, {
    ...route,
    corners,
    side: drySide(design, graph, corners, route.side) ?? route.side,
  });
}

/**
 * Take one edge out of a route. The longer part stays (the start's when equal); a route left
 * without an edge is removed.
 */
export function eraseCandyEdge(design: BoardDesign, index: number, edge: number): BoardDesign {
  const route = design.candyRoutes?.[index];
  if (!route || edge < 0 || edge >= route.corners.length - 1) return design;
  const before = route.corners.slice(0, edge + 1);
  const after = route.corners.slice(edge + 1);
  const corners = after.length > before.length ? after : before;
  if (corners.length < 2) return deleteCandyRoute(design, index);
  return replaceCandyRoute(design, index, { ...route, corners });
}

/** How far `p` is from the line between `a` and `b`. */
export function segmentDistance(p: RailPoint, a: RailPoint, b: RailPoint): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t));
}

const middle = (a: RailPoint, b: RailPoint): RailPoint => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });

/** The item nearest by `distance`, if one is within `reach`. */
function nearest<T>(items: T[], reach: number, distance: (item: T) => number): { item: T; distance: number } | null {
  let best: { item: T; distance: number } | null = null;
  for (const item of items) {
    const d = distance(item);
    if (d < (best?.distance ?? reach)) best = { item, distance: d };
  }
  return best;
}

/** The edge a train could start on at `p`. */
export function candyEdgeAt(design: BoardDesign, p: RailPoint, reach: number): Edge | null {
  return nearest(candyEdges(design), reach, ([a, b]) => segmentDistance(p, a, b))?.item ?? null;
}

/** The extension at `p` (of one `end`, if given), read from its far half, so a drag passes an edge's middle first. */
export function candyExtensionAt(
  design: BoardDesign,
  index: number,
  p: RailPoint,
  reach: number,
  end: RailEnd | null = null,
) {
  const open = candyExtensions(design, index).filter(e => end === null || e.end === end);
  return nearest(open, reach, e => segmentDistance(p, middle(e.from, e.to), e.to));
}

/** The track of each train at `p`, nearest first: on its edge or on its rails, `railOffset` beside it. */
export function candyTracksAt(design: BoardDesign, p: RailPoint, reach: number, railOffset: number): CandyTrackHit[] {
  const graph = candyGraph(design.tiles);
  return (design.candyRoutes ?? [])
    .flatMap((route, index) => {
      const points = candyRoutePoints(graph, route);
      const edges = points.slice(1).map((b, i) => ({ a: points[i]!, b, edge: i }));
      const hit = nearest(edges, reach, ({ a, b }) => {
        const d = Math.hypot(b.x - a.x, b.y - a.y);
        const x = (-(b.y - a.y) / d) * route.side * railOffset;
        const y = ((b.x - a.x) / d) * route.side * railOffset;
        const rails = segmentDistance(p, { x: a.x + x, y: a.y + y }, { x: b.x + x, y: b.y + y });
        return Math.min(segmentDistance(p, a, b), rails);
      });
      return hit ? [{ route: index, edge: hit.item.edge, distance: hit.distance }] : [];
    })
    .sort((a, b) => a.distance - b.distance);
}
