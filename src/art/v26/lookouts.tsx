// Cartographers Variant 1 pieces: the lookout (a roof on posts), the watchtower (taller, with a
// cabin on legs), each with a small flag on top, and the temporary path.
import type { EdgePieceProps } from '../types';
import { project, type Vec3 } from './projection';
import { box, outlineTone, type Solid, Solids, tone } from './solids';

/** Legs, rails, and posts are thin, so they get a finer outline than walls. */
const THIN_EDGE = 0.6;

/** A thin square post standing at (x, z). */
function post(x: number, z: number, from: number, to: number, layer: number, half = 0.6): Solid {
  return { ...box(x - half, x + half, from, to, z - half, z + half).solid, edge: THIN_EDGE, layer };
}

/** Four posts at the corners of a square of this half-width. */
const posts = (half: number, from: number, to: number, layer: number) =>
  [1, -1].flatMap(z => [-1, 1].map(x => post(x * half, z * half, from, to, layer)));

/** A four-sided roof coming to a point. */
function peak(half: number, base: number, top: number, layer: number): Solid {
  const tip: Vec3 = [0, top, 0];
  const corners: Vec3[] = [
    [-half, base, -half],
    [half, base, -half],
    [half, base, half],
    [-half, base, half],
  ];
  return {
    faces: corners.map((c, i) => ({ points: [c, corners[(i + 1) % 4]!, tip], decals: [] })),
    center: [0, (base + top) / 3, 0],
    edge: 0.9,
    layer,
  };
}

/** A flat slab centered on the axis. */
const slab = (half: number, from: number, to: number, layer: number): Solid => ({
  ...box(-half, half, from, to, -half, half).solid,
  edge: 0.9,
  layer,
});

/** Towers are modeled small and drawn a little larger. */
const SCALE = 1.15;
const LOOKOUT_TOP = 11.6;
/** A roof on four posts: no walls, one story. */
function lookoutSolids(): Solid[] {
  return [...posts(3.8, 0, 6.2, 0), peak(5.8, 6.2, LOOKOUT_TOP, 1)];
}

/** How tall the watchtower stands, against the heights below. */
const TALL = 0.85;
const TOWER_TOP = 29 * TALL;
/** A tower on legs with a walled cabin under its roof and a beam between its legs. */
function watchtowerSolids(): Solid[] {
  const [beam, deck, floor, eave] = [6.6 * TALL, 13.8 * TALL, 15.2 * TALL, 21.6 * TALL];
  const [sill, lintel] = [17.6 * TALL, 20 * TALL];
  const cabin = box(-4.4, 4.4, floor, eave, -4.4, 4.4);
  // A dark window band on the two walls that show.
  const z = -4.42;
  cabin.front.decals.push({
    points: [
      [-2.9, sill, z],
      [2.9, sill, z],
      [2.9, lintel, z],
      [-2.9, lintel, z],
    ],
    fill: 'line',
  });
  const x = 4.42;
  cabin.right.decals.push({
    points: [
      [x, sill, -2.9],
      [x, sill, 2.9],
      [x, lintel, 2.9],
      [x, lintel, -2.9],
    ],
    fill: 'line',
  });
  return [
    ...posts(4, 0, beam, 0),
    slab(4.5, beam, beam + TALL, 1),
    ...posts(3.8, beam + TALL, deck, 2),
    slab(5.8, deck, floor, 3),
    { ...cabin.solid, layer: 4 },
    peak(6.6, eave, TOWER_TOP, 5),
  ];
}

/** A small flag standing on the roof's tip. */
function RoofFlag({ height, color }: { height: number; color: string }) {
  const [x, y] = project([0, height, 0]);
  const line = outlineTone(color);
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
      <path d="M0 1V-7.5" stroke={line} strokeWidth="1.3" strokeLinecap="round" />
      <path d="M0-7.5 6.5-5.2 0-3Z" fill={color} stroke={line} strokeWidth=".9" strokeLinejoin="round" />
    </g>
  );
}

/** A road bar from `from` to `to` in the seat color. */
function Bar({ from: a, to: b, color, inset }: EdgePieceProps) {
  const dx = (b.x - a.x) * inset;
  const dy = (b.y - a.y) * inset;
  const ends = { x1: a.x + dx, y1: a.y + dy, x2: b.x - dx, y2: b.y - dy, strokeLinecap: 'round' as const };
  return (
    <>
      <line {...ends} stroke={outlineTone(color)} strokeWidth={8.4} />
      <line {...ends} stroke={color} strokeWidth={5.8} />
    </>
  );
}

/** A tower standing at the middle of its road. */
function Station({ solids, top, ...edge }: EdgePieceProps & { solids: Solid[]; top: number }) {
  const { from, to, color } = edge;
  return (
    <g className="board-relay">
      <Bar {...edge} />
      <g transform={`translate(${(from.x + to.x) / 2} ${(from.y + to.y) / 2 + 3})`}>
        <g transform={`scale(${SCALE})`}>
          <Solids solids={solids} color={tone(color, 0.08)} />
          <RoofFlag height={top} color={color} />
        </g>
      </g>
    </g>
  );
}

/** A roof on four posts with a flag on top. */
export const Lookout = (props: EdgePieceProps) => <Station {...props} solids={lookoutSolids()} top={LOOKOUT_TOP} />;

/** A taller tower with a cabin, and a flag on top. */
export const Watchtower = (props: EdgePieceProps) => <Station {...props} solids={watchtowerSolids()} top={TOWER_TOP} />;

/** Dashes along a path: an edge two players share has one more, so each has the same number. */
const DASHES = 5;
/** Share of each dash's slot that is drawn. */
const DASH = 0.5;

/** A temporary road: short dashes in the seat color. On a shared edge each player has every other one. */
export function Path({ from: a, to: b, color, inset, turn }: EdgePieceProps & { turn?: number }) {
  const count = turn === undefined ? DASHES : DASHES + 1;
  const at = (t: number) => {
    const along = inset + t * (1 - 2 * inset);
    return [a.x + (b.x - a.x) * along, a.y + (b.y - a.y) * along] as const;
  };
  const dashes = Array.from({ length: count }, (_, i) => i).filter(i => turn === undefined || i % 2 === turn);
  return (
    <g className="board-path">
      {dashes.map(i => {
        const [x1, y1] = at((i + (1 - DASH) / 2) / count);
        const [x2, y2] = at((i + (1 + DASH) / 2) / count);
        const ends = { x1, y1, x2, y2 };
        return (
          <g key={i}>
            <line {...ends} stroke={outlineTone(color)} strokeWidth={7} />
            <line {...ends} stroke={color} strokeWidth={4.6} />
          </g>
        );
      })}
    </g>
  );
}
