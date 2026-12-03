// Christmas Candy trains on a built board. A train is like an extra tile its track runs past, and
// its start station is like a gold field (the first pick has the most choice), so the numbers
// around the track are drawn poorer: on average TUNING.candyStartCut dots fewer at the start and
// TUNING.candyEndCut at the end, scaled by the train number (trainCuts). They are drawn with the rest of the board's numbers
// (balancedNumbers), so they still avoid matching their neighbors.

import { TUNING } from '../default-settings';
import type { Board, CandyTrain } from '../types';
import { autoTrain } from './auto-train';
import { balancedNumbers, pips } from './balance';
import { DEFAULT_TRAIN_DOTS, trainNumber } from './candy-train';
import type { BoardDesign } from './types';
import { tileKey } from './types';

/** Every corner of a train's track, through all its legs, in order. */
export function trainCorners(train: CandyTrain | undefined): string[] {
  if (!train) return [];
  return [...train.vertexIds, ...(train.legs ?? []).flatMap(leg => leg.vertexIds)];
}

/**
 * Where a lookout or watchtower takes from a train: how far along the track (an index into
 * `trainCorners`, halves between corners) and the corner there, or null when the train passes it by.
 * A lookout needs the track to run along its edge; a watchtower only to pass either of its corners.
 */
export function stationStop(
  train: CandyTrain | undefined,
  edge: { a: string; b: string },
  tower: boolean,
): { at: number; vertexId: string } | null {
  if (!train) return null;
  const on = (id: string | undefined) => id === edge.a || id === edge.b;
  let start = 0;
  for (const { vertexIds } of [train, ...(train.legs ?? [])]) {
    const i = vertexIds.findIndex((id, k) => on(id) && (tower || (on(vertexIds[k + 1]) && vertexIds[k + 1] !== id)));
    if (i >= 0) return { at: start + i + 0.5, vertexId: vertexIds[i]! };
    start += vertexIds.length;
  }
  return null;
}

/** The design's routes as trains on the built board (routes too short to drive are left out). */
function designTrains(design: Pick<BoardDesign, 'candyRoutes'>, board: Board, random: () => number): CandyTrain[] {
  const byKey = new Map(board.hexes.map(h => [tileKey(h.q, h.r), h]));
  return (design.candyRoutes ?? []).flatMap(route => {
    const vertexIds = route.corners.flatMap(corner => {
      const [q, r, c] = corner.split(',').map(Number) as [number, number, number];
      const id = byKey.get(tileKey(q, r))?.vertexIds[c];
      return id ? [id] : [];
    });
    if (vertexIds.length < 2) return [];
    return [{ vertexIds, number: route.roll ?? trainNumber(random, route.dots), side: route.side }];
  });
}

/**
 * Put trains on the board (before its numbers are drawn): the design's routes, or with none, a
 * generated track (autoTrain) when `generate` is set. Changes `board` in place; call it while building.
 */
export function layTrains(
  design: Pick<BoardDesign, 'candyRoutes'>,
  board: Board,
  random: () => number,
  generate = true,
): void {
  let trains = designTrains(design, board, random);
  if (!trains.length && generate) trains = autoTrain(board, random);
  if (trains.length) board.trains = trains;
}

/**
 * Tile key → dots fewer its number should average. Each train cuts its tiles by candyStartCut at
 * its start station down to candyEndCut at the end (its nearest corner counts), scaled by its
 * number's dots against the usual 5/9 (a train on 2 cuts a quarter as much, one on 6 a quarter
 * more). A tile beside several trains takes the root of the sum of their squares, so two equal
 * cuts make about 1.4 of one rather than double.
 */
export function trainCuts(board: Board): Map<string, number> {
  const vertices = new Map(board.vertices.map(v => [v.id, v]));
  const hexes = new Map(board.hexes.map(h => [h.id, h]));
  const { candyStartCut: start, candyEndCut: end } = TUNING;
  const squares = new Map<string, number>();
  for (const train of board.trains ?? []) {
    const corners = trainCorners(train);
    const weight = pips(train.number) / DEFAULT_TRAIN_DOTS;
    const own = new Map<string, number>();
    corners.forEach((id, i) => {
      const cut = (start + ((end - start) * i) / Math.max(1, corners.length - 1)) * weight;
      for (const hexId of vertices.get(id)!.hexIds) {
        const hex = hexes.get(hexId)!;
        const k = tileKey(hex.q, hex.r);
        own.set(k, Math.max(cut, own.get(k) ?? 0));
      }
    });
    for (const [k, cut] of own) squares.set(k, (squares.get(k) ?? 0) + cut * cut);
  }
  return new Map([...squares].map(([k, sum]) => [k, Math.sqrt(sum)]));
}

/**
 * Lay a train on a standard island with random numbers, and draw all its numbers again with the
 * tiles beside the track poorer. Changes `board` in place.
 */
export function trainStandardBoard(board: Board, random: () => number): void {
  layTrains({}, board, random);
  const cuts = trainCuts(board);
  const producing = board.hexes
    .filter(h => h.number !== null)
    .map(h => ({ q: h.q, r: h.r, terrain: h.terrain, cut: cuts.get(tileKey(h.q, h.r)) }));
  const numbers = balancedNumbers(producing, new Map(), random);
  for (const hex of board.hexes) if (hex.number !== null) hex.number = numbers.get(tileKey(hex.q, hex.r)) ?? hex.number;
}
