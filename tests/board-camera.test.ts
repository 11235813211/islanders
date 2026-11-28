import { describe, expect, it } from 'vitest';
import { generateBoard } from '../shared/board';
import { BUILTIN_BOARDS } from '../shared/maps/builtin';
import { buildBoard } from '../shared/maps/generate';
import { BASE_FRAME, boardFrame, cameraGesture, initialCamera } from '../src/lib/boardCamera';

describe('board gesture geometry', () => {
  const rect = { left: 20, top: 80, width: 800, height: 400 },
    units = 1.5;
  const world = (camera: typeof initialCamera, point: { x: number; y: number }) => ({
    x: camera.x + ((point.x - 420) * units) / camera.zoom,
    y: camera.y + ((point.y - 280) * units) / camera.zoom,
  });
  it('anchors a wheel zoom to the world point under the pointer', () => {
    const point = { x: 510, y: 220 };
    const next = cameraGesture(initialCamera, point, point, 2, rect);
    expect(world(next, point)).toEqual(world(initialCamera, point));
  });
  it('anchors a pinch to its moving midpoint and remains reversible', () => {
    const from = { x: 480, y: 220 },
      to = { x: 500, y: 230 };
    const next = cameraGesture(initialCamera, from, to, 1.5, rect);
    expect(world(next, to)).toEqual(world(initialCamera, from));
    expect(cameraGesture(next, to, from, 1 / 1.5, rect)).toEqual(initialCamera);
  });
  it('pans in screen pixels at every zoom and clamps zoom before computing its anchor', () => {
    const camera = { x: 0, y: 0, zoom: 3.9 },
      point = { x: 470, y: 280 };
    const next = cameraGesture(camera, point, point, 10, rect);
    expect(next.zoom).toBe(4);
    expect(world(next, point).x).toBeCloseTo(world(camera, point).x);
    const pan = cameraGesture(camera, point, { x: 490, y: 280 }, 1, rect);
    expect(pan.x).toBeCloseTo((-20 * units) / 3.9);
  });
});

describe('the board frame', () => {
  const R = 60;
  const inside = (frame: ReturnType<typeof boardFrame>, hex: { x: number; y: number }) =>
    hex.x - R >= frame.x &&
    hex.y - R >= frame.y &&
    hex.x + R <= frame.x + frame.width &&
    hex.y + R <= frame.y + frame.height;
  it('keeps the standard frame for the classic island', () => {
    expect(boardFrame(generateBoard().hexes)).toBe(BASE_FRAME);
  });
  it('contains every tile of every built-in map and of off-center land-only boards', () => {
    for (const design of BUILTIN_BOARDS) {
      const { hexes } = buildBoard(design, () => 0.3).board;
      const frame = boardFrame(hexes);
      expect(
        hexes.filter(h => !inside(frame, h)).map(h => h.id),
        design.id,
      ).toEqual([]);
    }
    // 19 land tiles in a tall column-ish shape: the case that used to be clipped at the top.
    const tall = Array.from({ length: 19 }, (_, i) => ({
      x: (i % 3) * 104,
      y: -400 + i * 45,
      terrain: 'wood' as const,
    }));
    const frame = boardFrame(tall);
    expect(tall.every(h => inside(frame, h))).toBe(true);
  });
});
