import { describe, expect, it } from 'vitest';
import { generateBoard, islandSize, seededRandom } from '../shared/board';
import { DEFAULT_SETTINGS, TUNING } from '../shared/default-settings';
import { boardFor } from '../shared/engine/board-pick';
import { candyPicks } from '../shared/engine/candy';
import { BUILTIN_BOARDS } from '../shared/maps';
import { autoTrain } from '../shared/maps/auto-train';
import { pips } from '../shared/maps/balance';
import { trainCorners } from '../shared/maps/candy-board';
import { isLandTerrain } from '../shared/seafaring';
import type { Board, CandyTrain } from '../shared/types';
import { allMaps } from '../training/scenarios';

/** Checks every generated track must pass: rails over land on every edge, no corner twice or touching. */
function expectSound(board: Board, train: CandyTrain) {
  const vertices = new Map(board.vertices.map(v => [v.id, v]));
  const land = board.hexes.filter(h => isLandTerrain(h.terrain));
  const corners = trainCorners(train);
  expect(new Set(corners).size).toBe(corners.length);
  for (const leg of [train, ...(train.legs ?? [])])
    leg.vertexIds.slice(1).forEach((id, i) => {
      const a = vertices.get(leg.vertexIds[i]!)!;
      const b = vertices.get(id)!;
      expect(a.edgeIds.some(e => b.edgeIds.includes(e))).toBe(true);
      // The land tile on the rails' side: its center is across the edge, left of travel for side 1.
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const normal = { x: -(b.y - a.y) * leg.side, y: (b.x - a.x) * leg.side };
      const dry = land.some(
        h =>
          a.hexIds.includes(h.id) && b.hexIds.includes(h.id) && (h.x - mid.x) * normal.x + (h.y - mid.y) * normal.y > 0,
      );
      expect(dry).toBe(true);
    });
  // No corner of the track sits next to another, except its neighbors along the same leg.
  const along = new Set(
    [train, ...(train.legs ?? [])].flatMap(leg =>
      leg.vertexIds.slice(1).flatMap((id, i) => [`${leg.vertexIds[i]}|${id}`, `${id}|${leg.vertexIds[i]}`]),
    ),
  );
  for (const a of corners)
    for (const b of corners) {
      if (a === b || along.has(`${a}|${b}`)) continue;
      const va = vertices.get(a)!;
      expect(va.edgeIds.some(e => vertices.get(b)!.edgeIds.includes(e))).toBe(false);
    }
}

/** Land tiles with a track corner on them. */
function borderedTiles(board: Board, train: CandyTrain): number {
  const vertices = new Map(board.vertices.map(v => [v.id, v]));
  const land = new Set(board.hexes.filter(h => isLandTerrain(h.terrain)).map(h => h.id));
  return new Set(trainCorners(train).flatMap(c => vertices.get(c)!.hexIds.filter(h => land.has(h)))).size;
}

/** Track corners, those on the coast (fewer than three land tiles), and those with only 2s, 3s, 11s and 12s. */
function trackStats(board: Board) {
  const hexes = new Map(board.hexes.map(h => [h.id, h]));
  const vertices = new Map(board.vertices.map(v => [v.id, v]));
  const stats = { corners: 0, coastal: 0, poor: 0 };
  for (const train of board.trains ?? [])
    for (const id of trainCorners(train)) {
      const land = vertices
        .get(id)!
        .hexIds.map(h => hexes.get(h)!)
        .filter(h => isLandTerrain(h.terrain));
      stats.corners++;
      if (land.length < 3) stats.coastal++;
      if (land.every(h => h.number === null || pips(h.number) <= 2)) stats.poor++;
    }
  return stats;
}

describe('generated candy trains', () => {
  it('lay one snaking track past the tuned share of the standard island’s corners and tiles', () => {
    let tiles = 0;
    for (let seed = 1; seed <= 20; seed++) {
      const board = generateBoard(seededRandom(seed), 'random', islandSize(4), false);
      const [train, ...more] = autoTrain(board, seededRandom(seed * 7));
      expect(more).toEqual([]);
      expect(train!.legs).toBeUndefined();
      const want = Math.round(board.vertices.length * TUNING.candyTrainCornerShare);
      expect(train!.vertexIds.length).toBeGreaterThanOrEqual(want - 1);
      expect(train!.vertexIds.length).toBeLessThanOrEqual(want);
      tiles += borderedTiles(board, train!) / board.hexes.filter(h => isLandTerrain(h.terrain)).length;
      expect([5, 9]).toContain(train!.number);
      expectSound(board, train!);
    }
    expect(Math.abs(tiles / 20 - TUNING.candyTrainTileShare)).toBeLessThan(0.05);
  });

  it('keep mostly off the coast, and leave few track corners on only poor numbers', { timeout: 20_000 }, () => {
    let seed = 1;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    // Every standard island size and every live map without drawn tracks.
    const boards: (() => Board)[] = [4, 6, 8].map(
      players => () => boardFor(null, 'random', random, players, false, undefined, true).board,
    );
    for (const design of allMaps().filter(d => !d.candyRoutes?.length))
      boards.push(() => boardFor(design, 'random', random, design.players.min, true, undefined, true).board);
    const total = { corners: 0, coastal: 0, poor: 0 };
    for (const make of boards)
      for (let i = 0; i < 8; i++) {
        const stats = trackStats(make());
        total.corners += stats.corners;
        total.coastal += stats.coastal;
        total.poor += stats.poor;
      }
    // Before: 74% coastal and 38% on only 2, 3, 11 and 12; now about 30% and 13%.
    expect(total.coastal / total.corners).toBeLessThan(0.36);
    expect(total.poor / total.corners).toBeLessThan(0.17);
  });

  it('split into legs on different islands on a sea map, and picks run through every leg', () => {
    const design = BUILTIN_BOARDS.find(b => b.id === 'jungle-coast')!;
    let split = 0;
    for (let seed = 1; seed <= 10; seed++) {
      const { board } = boardFor(design, 'random', seededRandom(seed), 4, true, undefined, true);
      const train = board.trains![0]!;
      expectSound(board, train);
      if (train.legs?.length) split++;
      const corners = trainCorners(train);
      const buildings = { [corners.at(-1)!]: { playerId: 'p1', kind: 'city' as const } };
      expect(
        candyPicks({ board, buildings, roads: {}, relays: [], watchtowers: [], settings: DEFAULT_SETTINGS }, 0),
      ).toEqual([
        { playerId: 'p1', vertexId: corners.at(-1)! },
        { playerId: 'p1', vertexId: corners.at(-1)! },
      ]);
    }
    expect(split).toBeGreaterThan(5);
  });

  it('keep the standard spiral’s printed numbers, and stay off without the setting', () => {
    const plain = boardFor(null, 'ordered', seededRandom(3), 4, false);
    const trained = boardFor(null, 'ordered', seededRandom(3), 4, false, undefined, true);
    expect(plain.board.trains).toBeUndefined();
    expect(trained.board.trains).toHaveLength(1);
    expect(trained.board.hexes.map(h => h.number)).toEqual(plain.board.hexes.map(h => h.number));
  });
});
