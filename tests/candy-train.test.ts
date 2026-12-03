import { describe, expect, it } from 'vitest';
import { buildBoard } from '../shared/maps';
import {
  candyEdgeAt,
  candyEdges,
  candyExtensionAt,
  candyExtensions,
  candyTracksAt,
  canFlipRail,
  eraseCandyEdge,
  extendCandyRoute,
  reverseCandyRoute,
  startCandyRoute,
} from '../shared/maps/candy-edit';
import { candyGraph, parseCandyRoutes, railSideIsLand } from '../shared/maps/candy-train';
import { newDesign, paint } from '../shared/maps/edit';
import { designFor } from '../shared/maps/types';
import { parseDesign } from '../shared/maps/validate';
import { onRail, RAIL_OFFSET, railPath } from '../src/art/v31/christmas/rail-geometry';
import { addVersion, editVersion, showVersion } from '../src/components/editor/versions';

function design() {
  const d = newDesign('blank', 'candy-test', 'test', 'Candy test');
  d.tiles = [
    { q: 0, r: 0, kind: 'wood' },
    { q: 1, r: 0, kind: 'sheep' },
  ];
  d.candyRoutes = [{ corners: [], side: 1 }];
  return d;
}

describe('candy railway editing', () => {
  it('starts on an edge, grows from either end, and rejects gaps and corners it already has', () => {
    let d = design();
    expect(new Set(candyGraph(d.tiles).values()).size).toBe(10);
    expect(candyEdges(d)).toHaveLength(11);
    expect(startCandyRoute(d, 0, '0,0,0', '0,0,3')).toBe(d);
    d = startCandyRoute(d, 0, '0,0,1', '0,0,2');
    expect(extendCandyRoute(d, 0, 'end', '0,0,0')).toBe(d);
    d = extendCandyRoute(d, 0, 'start', '0,0,0');
    d = extendCandyRoute(d, 0, 'end', '0,0,3');
    expect(d.candyRoutes![0]!.corners).toEqual(['0,0,0', '0,0,1', '0,0,2', '0,0,3']);
    expect(extendCandyRoute(d, 0, 'end', '0,0,1')).toBe(d);
    expect(parseCandyRoutes(d.candyRoutes, d.tiles)).toEqual(d.candyRoutes);
    // Past the last route, an edge adds a train, up to the limit.
    for (let i = 1; i < 4; i++) d = startCandyRoute(d, i, '0,0,1', '0,0,2');
    expect(d.candyRoutes).toHaveLength(4);
    expect(startCandyRoute(d, 4, '0,0,1', '0,0,2')).toBe(d);
  });

  it('keeps the rails on land: an edge picks its side, later edges and flips stay dry', () => {
    let d = design();
    const graph = candyGraph(d.tiles);
    // Counterclockwise around tile 0,0 puts side 1 outside, over the sea.
    d = startCandyRoute(d, 0, '0,0,3', '0,0,2');
    expect(d.candyRoutes![0]).toMatchObject({ corners: ['0,0,3', '0,0,2'], side: -1 });
    expect(railSideIsLand(d.tiles, graph.get('0,0,3')!, graph.get('0,0,2')!, 1)).toBe(false);
    expect(canFlipRail(d, 0)).toBe(false);
    expect(candyExtensions(d, 0).map(e => [e.end, e.to.key])).toEqual([
      ['start', graph.get('0,0,4')!.key],
      ['end', graph.get('0,0,1')!.key],
    ]);
    // Reversing keeps the rails where they are.
    expect(reverseCandyRoute(d.candyRoutes![0]!)).toMatchObject({ corners: ['0,0,2', '0,0,3'], side: 1 });
    // A route along the shared edge has land both ways, so it may flip, or grow along either coast.
    const shared = startCandyRoute(design(), 0, '0,0,5', '0,0,0');
    expect(canFlipRail(shared, 0)).toBe(true);
    expect(candyExtensions(shared, 0)).toHaveLength(4);
    for (const { end, to } of candyExtensions(shared, 0)) {
      const next = extendCandyRoute(shared, 0, end, to.key);
      expect(next.candyRoutes![0]!.corners).toHaveLength(3);
      expect(parseCandyRoutes(next.candyRoutes, d.tiles)).toEqual(next.candyRoutes);
    }
    // A saved route over the sea switches to its dry side, or is cut at its first wet edge.
    expect(parseCandyRoutes([{ corners: ['0,0,3', '0,0,2'], side: 1 }], d.tiles)[0]!.side).toBe(-1);
    const wet = parseCandyRoutes([{ corners: ['0,0,4', '0,0,5', '0,0,0', '1,0,1'], side: 1 }], d.tiles)[0]!;
    expect(wet).toEqual({ corners: ['0,0,4', '0,0,5', '0,0,0'], side: 1 });
  });

  it('erases an edge, keeping the longer part, and removes a train without edges', () => {
    const d = design();
    d.candyRoutes = [{ corners: ['0,0,0', '0,0,1', '0,0,2', '0,0,3'], side: 1, dots: 2 }];
    const corners = (edge: number) => eraseCandyEdge(d, 0, edge).candyRoutes![0]!.corners;
    expect(corners(0)).toEqual(['0,0,1', '0,0,2', '0,0,3']);
    expect(corners(1)).toEqual(['0,0,0', '0,0,1']);
    expect(corners(2)).toEqual(['0,0,0', '0,0,1', '0,0,2']);
    expect(eraseCandyEdge(d, 0, 3)).toBe(d);
    d.candyRoutes = [{ corners: ['0,0,0', '0,0,1'], side: 1 }];
    expect(eraseCandyEdge(d, 0, 0).candyRoutes).toEqual([]);
  });

  it('finds the edge, extension or train at a point', () => {
    let d = design();
    const graph = candyGraph(d.tiles);
    const at = (key: string) => graph.get(key)!;
    const mid = (a: string, b: string) => ({ x: (at(a).x + at(b).x) / 2, y: (at(a).y + at(b).y) / 2 });
    const edge = candyEdgeAt(d, mid('0,0,0', '0,0,1'), 24)!;
    expect(edge.map(p => p.key).sort()).toEqual([at('0,0,0').key, at('0,0,1').key].sort());
    expect(candyEdgeAt(d, { x: 9999, y: 0 }, 24)).toBeNull();
    d = startCandyRoute(d, 0, '0,0,1', '0,0,2');
    expect(candyExtensionAt(d, 0, mid('0,0,0', '0,0,1'), 24)?.item).toMatchObject({ end: 'start' });
    expect(candyExtensionAt(d, 0, mid('0,0,2', '0,0,3'), 24)?.item).toMatchObject({ end: 'end' });
    expect(candyExtensionAt(d, 0, mid('0,0,2', '0,0,3'), 24, 'start')).toBeNull();
    // A point on the rails counts as much as one on the edge.
    expect(candyTracksAt(d, mid('0,0,1', '0,0,2'), 10, 15)).toMatchObject([{ route: 0, edge: 0, distance: 0 }]);
    const m = mid('0,0,1', '0,0,2');
    const r = Math.hypot(m.x, m.y);
    const rails = { x: m.x * (1 - 15 / r), y: m.y * (1 - 15 / r) };
    expect(candyTracksAt(d, rails, 10, 15)[0]!.distance).toBeCloseTo(0);
  });

  it('round-trips routes through server validation and keeps them out of game board rules', () => {
    const d = design();
    d.candyRoutes![0]!.corners = ['0,0,0', '0,0,1', '0,0,2'];
    const saved = parseDesign(JSON.parse(JSON.stringify(d)), ['test']);
    expect(saved.candyRoutes).toEqual(d.candyRoutes);
    expect(JSON.stringify(buildBoard(saved).board)).not.toContain('candyRoutes');
    for (const corners of [['0,0,0', '0,0,3'], ['0,0,0', '0,0,1', '0,0,0'], ['99,0,0'], [null]])
      expect(() => parseDesign({ ...d, candyRoutes: [{ corners, side: 1 }] }, ['test'])).toThrow();
    expect(() => parseCandyRoutes(Array(5).fill({ corners: [], side: 1 }), d.tiles)).toThrow();
    expect(() => parseCandyRoutes([{ corners: [], side: 0 }], d.tiles)).toThrow();
  });

  it('removes invalid railway after painting or erasing its land', () => {
    const d = design();
    d.candyRoutes![0]!.corners = ['0,0,1', '0,0,2', '0,0,3'];
    const cleared = paint(d, [{ q: 0, r: 0 }], 'sea');
    expect(cleared.candyRoutes![0]!.corners).toEqual([]);
    expect(d.candyRoutes![0]!.corners).toHaveLength(3);
  });

  it('preserves a shared land edge when only one adjoining tile is erased', () => {
    const d = design();
    d.candyRoutes![0]!.corners = ['0,0,5', '0,0,0'];
    const changed = paint(d, [{ q: 0, r: 0 }], 'erase');
    expect(changed.candyRoutes![0]!.corners).toEqual(['1,0,3', '1,0,2']);
    expect(() => parseDesign(changed, ['test'])).not.toThrow();
  });

  it('keeps each layout’s route edits independent, including an empty route list', () => {
    let d = design();
    d.candyRoutes![0]!.corners = ['0,0,0', '0,0,1'];
    d = addVersion(d, d);
    d = editVersion(d, 0, shown => ({ ...shown, candyRoutes: [] }));
    const saved = parseDesign(JSON.parse(JSON.stringify(d)), ['test']);
    expect(showVersion(saved, 0).candyRoutes).toEqual([]);
    expect(designFor(saved, 5).candyRoutes).toEqual([]);
    expect(saved.candyRoutes![0]!.corners).toHaveLength(2);
    delete saved.versions![0]!.candyRoutes;
    expect(showVersion(saved, 0).candyRoutes).toEqual([]);
    expect(designFor(saved, 5).candyRoutes).toEqual([]);
  });

  it('offsets both rails from road edges and keeps sampled car positions on the route', () => {
    const points = [
      { x: 0, y: 0 },
      { x: 120, y: 0 },
    ];
    const left = railPath(points, 1),
      right = railPath(points, -1);
    expect(onRail(left, 60)).toEqual({ x: 60, y: RAIL_OFFSET, angle: 0 });
    expect(onRail(right, 60).y).toBe(-RAIL_OFFSET);
    expect(onRail(left, 10000).x).toBe(120);
    expect(onRail(left, -20).x).toBe(0);
    const curve = railPath([...points, { x: 180, y: 104 }], 1);
    expect(curve.length).toBeGreaterThan(10);
    expect(curve.every((p, i) => !i || p.distance > curve[i - 1]!.distance)).toBe(true);
  });
});
