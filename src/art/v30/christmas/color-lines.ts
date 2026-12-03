// Where each train's color line runs: centered between its rails, and side by side with the others'
// only where trains share rails, easing between the two.
import type { RailPoint } from '../../../../shared/maps/candy-train';
import type { RailSample } from './rail-geometry';

/** Spacing of the points a color line is drawn through. */
const STEP = 1.5;
/** Lines closer than this, running the same way or opposite, would overlap: they share the rails. */
const SHARED = 1.5;
/** How far along the track a line takes to move over. */
const EASE = 18;

type Point = RailPoint & { angle: number };

/** Evenly spaced points along a line, with their headings. */
function resample(line: RailSample[]): Point[] {
  return line.slice(1).flatMap((b, i) => {
    const a = line[i]!;
    const length = Math.hypot(b.x - a.x, b.y - a.y);
    const count = Math.ceil(length / STEP);
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    const last = i === line.length - 2 ? 1 : 0;
    return Array.from({ length: count + last }, (_, j) => ({
      x: a.x + ((b.x - a.x) * j) / count,
      y: a.y + ((b.y - a.y) * j) / count,
      angle,
    }));
  });
}

/** Distance from `p` to segment a–b. */
function segmentDistance(p: RailPoint, a: RailPoint, b: RailPoint): number {
  const length = (b.x - a.x) ** 2 + (b.y - a.y) ** 2 || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length));
  return Math.hypot(a.x + (b.x - a.x) * t - p.x, a.y + (b.y - a.y) * t - p.y);
}

/** The heading of `line` where it runs along the rails at `p`, or null if it doesn't. */
function headingBeside(p: Point, line: RailSample[]): number | null {
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const angle = Math.atan2(b.y - a.y, b.x - a.x);
    // Lines that only cross at an angle stay centered.
    if (Math.abs(Math.cos(angle - p.angle)) > 0.8 && segmentDistance(p, a, b) < SHARED) return angle;
  }
  return null;
}

/** Spacing between `count` lines sharing one track, never filling the gauge. */
const spacing = (count: number) => Math.min(1.3, 2.4 / Math.max(1, count - 1));

/** The trains on the rails at `p`, with their headings there, lowest first. */
function sharers(p: Point, train: number, legs: { train: number; line: RailSample[] }[]) {
  const found = new Map([[train, p.angle]]);
  for (const leg of legs) {
    if (found.has(leg.train)) continue;
    const angle = headingBeside(p, leg.line);
    if (angle !== null) found.set(leg.train, angle);
  }
  return [...found].sort(([a], [b]) => a - b);
}

/** Every point keeps the offset of the nearest shared point within half an EASE, so lines part only after their tracks do. */
function holdPastShared(targets: number[], shared: boolean[]): number[] {
  const reach = Math.ceil(EASE / 2 / STEP);
  return targets.map((target, i) => {
    if (shared[i]) return target;
    for (let d = 1; d <= reach; d++)
      for (const j of [i - d, i + d]) if (j >= 0 && j < targets.length && shared[j]) return targets[j]!;
    return 0;
  });
}

/** A moving average with a soft (raised-cosine) window EASE long. */
function ease(values: number[]): number[] {
  const reach = Math.ceil(EASE / 2 / STEP);
  return values.map((_, i) => {
    let sum = 0;
    let weights = 0;
    for (let d = -reach; d <= reach; d++) {
      const value = values[Math.max(0, Math.min(values.length - 1, i + d))]!;
      const weight = 1 + Math.cos((Math.PI * d) / (reach + 1));
      sum += value * weight;
      weights += weight;
    }
    return sum / weights;
  });
}

/** Each leg's color line and its width: `offsets` are its distances from the middle of the rails, point by point. */
export function colorLines(legs: { train: number; line: RailSample[] }[]) {
  return legs.map(({ train, line }) => {
    const points = resample(line);
    const beside = points.map(p => sharers(p, train, legs));
    const targets = beside.map((trains, i) => {
      const rank = trains.findIndex(([t]) => t === train);
      // Sides are counted facing the lowest train's way, so trains going opposite ways keep apart.
      const way = Math.cos(trains[0]![1] - points[i]!.angle) < 0 ? -1 : 1;
      return (rank - (trains.length - 1) / 2) * spacing(trains.length) * way;
    });
    const offsets = ease(
      holdPastShared(
        targets,
        beside.map(trains => trains.length > 1),
      ),
    );
    const most = Math.max(1, ...beside.map(trains => trains.length));
    return {
      points: points.map((p, i) => ({
        x: p.x - Math.sin(p.angle) * offsets[i]!,
        y: p.y + Math.cos(p.angle) * offsets[i]!,
      })),
      offsets,
      width: Math.min(1, spacing(most) * 0.75),
    };
  });
}
