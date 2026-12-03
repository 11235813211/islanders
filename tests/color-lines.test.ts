import { expect, test } from 'vitest';
import { colorLines } from '../src/art/v27/christmas/color-lines';
import { railPath } from '../src/art/v27/christmas/rail-geometry';

const A = { x: 0, y: 0 };
const B = { x: 60, y: 0 };
const C = { x: 120, y: 0 };
const UP = { x: 150, y: -52 };
const DOWN = { x: 150, y: 52 };
const leg = (train: number, ...corners: { x: number; y: number }[]) => ({ train, line: railPath(corners, 1) });
const [near, far] = [0.65, 0.01];

test('a color line is centered on rails of its own', () => {
  const lines = colorLines([leg(0, A, B, C), leg(1, { x: 0, y: 100 }, { x: 60, y: 100 })]);
  for (const line of lines) expect(Math.max(...line.offsets.map(Math.abs))).toBe(0);
});

test('lines sharing track sit side by side, then ease back to the center with no jumps', () => {
  const lines = colorLines([leg(0, A, B, C, UP), leg(1, A, B, C, DOWN)]);
  for (const { offsets } of lines) {
    expect(Math.abs(offsets[20]!)).toBeCloseTo(near);
    expect(Math.abs(offsets.at(-1)!)).toBeLessThan(far);
    for (let i = 1; i < offsets.length; i++) expect(Math.abs(offsets[i]! - offsets[i - 1]!)).toBeLessThan(0.15);
  }
  expect(lines[0]!.offsets[20]! * lines[1]!.offsets[20]!).toBeLessThan(0);
});

test('trains going opposite ways on one track keep apart', () => {
  const back = { train: 1, line: [...railPath([A, B, C], 1)].reverse() };
  const [one, two] = colorLines([leg(0, A, B, C), back]);
  expect(Math.abs(one!.points[40]!.y - two!.points[40]!.y)).toBeCloseTo(1.3);
});
