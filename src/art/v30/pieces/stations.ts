// Lookouts and watchtowers (Cartographers Variant 1) in each piece style. Each style is one
// `StationDesign` in STATIONS; a style without its own uses the classic towers.
import type { PieceStyle } from '../../../../shared/types';
import type { Camera, Vec3 } from '../projection';
import {
  arch,
  box,
  type Decal,
  type Face,
  gabledHouse,
  type House,
  type Palette,
  paintFaces,
  rect,
  type Solid,
  tone,
} from '../solids';
import { shuttered } from './chalet';
import { candyCane, GINGER, gingerPalette } from './gingerbread';
import { KOREAN_DESIGN } from './korean';
import { moved } from './megacity';
import { curvedRoof } from './roofs';
import { block, platform } from './timber';

/** One tower: its model, how high its roof's tip is, and what flies from it. */
interface Tower {
  build: () => Solid[];
  top: number;
  /** A pennant on the roof's tip, or a war banner on a pole standing at this point. */
  flag: 'pennant' | 'none' | { banner: Vec3 };
  /** A brass bell hanging from this point, or a lit lantern standing on it. */
  bell?: Vec3;
  lantern?: Vec3;
}
export interface StationDesign {
  lookout: Tower;
  watchtower: Tower;
  scale: number;
  palette?: (seat: string) => Palette;
  camera?: Camera;
}

/** Legs, rails, and posts are thin, so they get a finer outline than walls. */
const THIN_EDGE = 0.6;

/** A thin square post standing at (x, z). */
function post(x: number, z: number, from: number, to: number, layer: number, half = 0.6): Solid {
  return { ...box(x - half, x + half, from, to, z - half, z + half).solid, edge: THIN_EDGE, layer };
}

/** Four posts at the corners of a square of this half-width. */
const posts = (half: number, from: number, to: number, layer: number) =>
  [1, -1].flatMap(z => [-1, 1].map(x => post(x * half, z * half, from, to, layer)));

/** The four corners of a level square. */
const square = (half: number, y: number): Vec3[] => [
  [-half, y, -half],
  [half, y, -half],
  [half, y, half],
  [-half, y, half],
];

/** A four-sided roof coming to a point. */
function peak(half: number, base: number, top: number, layer: number): Solid {
  const tip: Vec3 = [0, top, 0];
  const corners = square(half, base);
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

const CLASSIC_LOOKOUT_TOP = 11.6;
/** A roof on four posts: no walls, one story. */
function classicLookout(): Solid[] {
  return [...posts(3.8, 0, 6.2, 0), peak(5.8, 6.2, CLASSIC_LOOKOUT_TOP, 1)];
}

/** How tall the watchtower stands, against the heights below. */
const TALL = 0.85;
const CLASSIC_TOWER_TOP = 29 * TALL;

/** A band across the two walls of a cabin that show. */
function windowBand(cabin: ReturnType<typeof box>, half: number, sill: number, lintel: number, decal: Partial<Decal>) {
  const reach = half * 0.66;
  const out = half + 0.02;
  cabin.front.decals.push({
    points: rect(-reach, sill, reach, lintel).map(([x, y]): Vec3 => [x, y, -out]),
    ...decal,
  });
  cabin.right.decals.push({
    points: rect(-reach, sill, reach, lintel).map(([z, y]): Vec3 => [out, y, z]),
    ...decal,
  });
}

/** A tower on legs with a walled cabin under its roof and a beam between its legs. */
function classicWatchtower(): Solid[] {
  const [beam, deck, floor, eave] = [6.6 * TALL, 13.8 * TALL, 15.2 * TALL, 21.6 * TALL];
  const cabin = box(-4.4, 4.4, floor, eave, -4.4, 4.4);
  windowBand(cabin, 4.4, 17.6 * TALL, 20 * TALL, { fill: 'line' });
  return [
    ...posts(4, 0, beam, 0),
    slab(4.5, beam, beam + TALL, 1),
    ...posts(3.8, beam + TALL, deck, 2),
    slab(5.8, deck, floor, 3),
    { ...cabin.solid, layer: 4 },
    peak(6.6, eave, CLASSIC_TOWER_TOP, 5),
  ];
}

const CLASSIC: StationDesign = {
  lookout: { build: classicLookout, top: CLASSIC_LOOKOUT_TOP, flag: 'pennant' },
  watchtower: { build: classicWatchtower, top: CLASSIC_TOWER_TOP, flag: 'pennant' },
  scale: 1.15,
};

// ---- Mountain chalet: mountain rescue ----

/** A timber gable over an open front: a wall from the eaves to the peak, framed like a chalet's. */
function gable(house: House): Solid {
  const { x0, x1, z0, spec } = house;
  const front: Face = {
    points: [
      [x0, spec.wall, z0],
      [x1, spec.wall, z0],
      [spec.x, house.peak, z0],
    ],
    decals: [
      {
        points: [house.onFront(spec.x, spec.wall), house.onFront(spec.x, house.peak - 0.4)],
        open: true,
        width: 0.6,
      },
    ],
  };
  return { faces: [front], center: [spec.x, spec.wall + 1, 0], edge: 0.9 };
}

const RESCUE_LOOKOUT = { wall: 6.8, rise: 4.2, fascia: 1.1 };
const RESCUE_LOOKOUT_TOP = RESCUE_LOOKOUT.wall + RESCUE_LOOKOUT.rise + RESCUE_LOOKOUT.fascia;
/** An open shelter on four posts under a chalet roof. Its rescue bell hangs in the open front. */
function rescueShelter(): Solid[] {
  const house = gabledHouse({ x: 0, z: 0, width: 9, depth: 7.6, overhang: 1.5, ...RESCUE_LOOKOUT });
  return [
    ...posts(3.6, 0, RESCUE_LOOKOUT.wall, 0),
    { ...gable(house), layer: 1 },
    { ...house.solids[1]!, edge: 0.9, layer: 2 },
  ];
}

const RESCUE_DECK = 9.4;
const RESCUE_HUT = { wall: 5.4, rise: 4.2, fascia: 1.2 };
const RESCUE_TOWER_TOP = RESCUE_DECK + RESCUE_HUT.wall + RESCUE_HUT.rise + RESCUE_HUT.fascia;

/** Dressed stone on the two walls that show: a darker face with a few block edges. */
function stoneWalls(made: ReturnType<typeof box>, half: number, height: number) {
  const out = half + 0.02;
  const front = (x: number, y: number): Vec3 => [x, y, -out];
  const right = (z: number, y: number): Vec3 => [out, y, z];
  for (const [f, at] of [
    [made.front, front],
    [made.right, right],
  ] as const) {
    f.decals.push({ points: rect(-half, 0, half, height).map(([a, b]) => at(a, b)), fill: -0.2 });
    for (const [a, b, y] of [
      [-half, -1, 2.4],
      [1.2, half, 4],
      [-half, -1.6, 5.6],
      [0.6, half, 6.8],
    ] as const)
      f.decals.push({ points: [at(a, y), at(b, y)], open: true, width: 0.45 });
  }
}

/** A rescue hut: a timber lodge jutting over a stone tower, shuttered windows, and a lantern on the ridge. */
function rescueHut(): Solid[] {
  const half = 4;
  const base = box(-half, half, 0, 8.2, -half, half);
  stoneWalls(base, half, 8.2);
  base.front.decals.push({ points: arch(-1.4, 1.4, 0, 4.2).map(([x, y]): Vec3 => [x, y, -half - 0.04]), fill: 'line' });
  const house = gabledHouse({ x: 0, z: 0, width: 10, depth: 9, overhang: 1.6, ...RESCUE_HUT });
  house.front.decals.push(
    ...shuttered(house, -2.4, 1.8, 2),
    ...shuttered(house, 2.4, 1.8, 2),
    {
      points: [house.onFront(house.x0, RESCUE_HUT.wall), house.onFront(house.x1, RESCUE_HUT.wall)],
      open: true,
      width: 0.7,
    },
    { points: [house.onFront(0, RESCUE_HUT.wall), house.onFront(0, house.peak - 0.4)], open: true, width: 0.6 },
  );
  house.right.decals.push({
    points: rect(-1.2, 1.8, 1.2, 3.8).map(([z, y]) => house.onRight(z, y)),
    fill: 'line',
  });
  const [walls, roof] = moved(house.solids, 0, RESCUE_DECK, 0) as [Solid, Solid];
  return [
    { ...base.solid, layer: 0 },
    slab(5.6, 8.2, RESCUE_DECK, 1),
    { ...walls, edge: 0.9, layer: 2 },
    { ...roof, edge: 0.9, layer: 3 },
  ];
}

const CHALET: StationDesign = {
  lookout: { build: rescueShelter, top: RESCUE_LOOKOUT_TOP, flag: 'pennant', bell: [0, RESCUE_LOOKOUT.wall, -3.8] },
  watchtower: { build: rescueHut, top: RESCUE_TOWER_TOP, flag: 'none', lantern: [0, RESCUE_TOWER_TOP, -2] },
  scale: 1.15,
};

// ---- Korean ----

/** Seat-colored tile over red-brown posts and green beams (dancheong), on stone and gray brick. */
const koreanStationPalette = (seat: string): Palette => ({
  ...KOREAN_DESIGN.palette!(seat),
  post: '#93402f',
  lintel: '#3f7c68',
  brick: '#8d857b',
  course: '#6f685f',
  finial: '#57544f',
});

const painted = (solid: Solid, material: string, layer: number): Solid => ({ ...paintFaces(solid, material), layer });

/** Red posts under a green lintel: an open pavilion's frame. */
const pavilion = (half: number, from: number, to: number, layer: number): Solid[] => [
  ...posts(half, from, to, layer).map(p => paintFaces(p, 'post')),
  { ...block(half * 2 + 1.4, half * 2 + 1.4, to - 0.9, to, 'lintel').solid, layer: layer + 0.5 },
];

const JEONGJA_TOP = 12.2;
/**
 * A jeongja: the one-story pavilion people rest and look out from. Open sides, a stone footing,
 * and a four-sided tiled roof gathered to a point under a jar-shaped finial (jeolbyeongtong).
 */
function jeongja(): Solid[] {
  return [
    { ...platform(10.6, 10.6, 0, 1), layer: 0 },
    ...pavilion(3.9, 1, 7, 1),
    {
      ...curvedRoof({
        halfWidth: 6.2,
        halfDepth: 6.2,
        eave: 6.9,
        ridge: JEONGJA_TOP,
        ridgeHalf: 0,
        sag: 0.14,
        lift: 1.3,
        inset: 0.7,
        fascia: 0.75,
        courses: 7,
        ridgeWidth: 0.8,
        ridgeMortar: false,
      }),
      layer: 3,
    },
    painted(box(-0.65, 0.65, JEONGJA_TOP - 0.3, JEONGJA_TOP + 0.8, -0.65, 0.65).solid, 'finial', 4),
    painted(box(-0.35, 0.35, JEONGJA_TOP + 0.8, JEONGJA_TOP + 1.9, -0.35, 0.35).solid, 'finial', 5),
  ].map(s => (s.layer !== undefined && s.layer >= 4 ? { ...s, edge: 0.4 } : s));
}

/** Level courses across the two walls that show. */
function courses(made: ReturnType<typeof box>, half: number, heights: number[]) {
  const out = half + 0.02;
  for (const y of heights) {
    const line = (points: Vec3[]): Decal => ({ points, open: true, stroke: 'course', width: 0.3 });
    made.front.decals.push(
      line([
        [-half, y, -out],
        [half, y, -out],
      ]),
    );
    made.right.decals.push(
      line([
        [out, y, -half],
        [out, y, half],
      ]),
    );
  }
}

/** Gun ports: small dark slots, spread across the two walls that show. */
function ports(made: ReturnType<typeof box>, half: number, y: number, across: number[]) {
  const out = half + 0.03;
  for (const c of across) {
    const slot = rect(c - 0.4, y, c + 0.4, y + 1.1);
    made.front.decals.push({ points: slot.map(([a, b]): Vec3 => [a, b, -out]), fill: 'line', width: 0.15 });
    made.right.decals.push({ points: slot.map(([a, b]): Vec3 => [out, b, a]), fill: 'line', width: 0.15 });
  }
}

const GONGSIMDON_TOP = 20.4;
/**
 * A gongsimdon: the hollow watchtower of Hwaseong Fortress in Suwon. Dressed stone below, gray
 * brick with gun ports above, and an open guard pavilion under a hip-and-gable tiled roof.
 */
function gongsimdon(): Solid[] {
  const stone = block(10.4, 10.4, 0, 5.6, 'stone');
  courses(stone, 5.2, [1.9, 3.8]);
  const brick = block(9, 9, 5.6, 12, 'brick');
  courses(brick, 4.5, [7.2, 8.8, 10.4]);
  ports(brick, 4.5, 7.5, [-2.4, 0, 2.4]);
  ports(brick, 4.5, 10.5, [-1.2, 1.2]);
  return [
    { ...stone.solid, layer: 0 },
    { ...brick.solid, layer: 1 },
    { ...block(9.8, 9.8, 12, 12.8, 'stone').solid, layer: 2 },
    ...pavilion(3.4, 12.8, 16.4, 3),
    {
      ...curvedRoof({
        halfWidth: 6.4,
        halfDepth: 5.4,
        eave: 16.2,
        ridge: GONGSIMDON_TOP,
        ridgeHalf: 3.5,
        gable: 0.42,
        sag: 0.12,
        lift: 1.2,
        inset: 0.7,
        ridgeCurve: 0.35,
        fascia: 0.75,
        courses: 7,
      }),
      layer: 5,
    },
  ];
}

const KOREAN: StationDesign = {
  lookout: { build: jeongja, top: JEONGJA_TOP + 1.9, flag: 'none' },
  watchtower: { build: gongsimdon, top: GONGSIMDON_TOP, flag: { banner: [-4.9, 12, -4.9] } },
  scale: 1.2,
  palette: koreanStationPalette,
  camera: KOREAN_DESIGN.camera,
};

// ---- Gingerbread (Christmas and Christmas Candy) ----

/** A four-sided candy roof with icing dripping along each eave. */
function icedPeak(half: number, base: number, top: number, layer: number): Solid {
  const roof = peak(half, base, top, layer);
  for (const f of roof.faces) iceEave(f);
  return { ...roof, edge: GINGER.roofLine };
}

/** Icing along a roof face's lower edge, its inner side a row of rounded scallops. */
function iceEave(f: Face) {
  const [a, b, tip] = f.points as [Vec3, Vec3, Vec3];
  const at = (u: number, v: number): Vec3 =>
    [0, 1, 2].map(k => {
      const along = a[k]! + (b[k]! - a[k]!) * v;
      return along + (tip[k]! - along) * u;
    }) as unknown as Vec3;
  const n = 24;
  const scallops = Array.from({ length: n + 1 }, (_, i) =>
    at(0.16 + 0.12 * Math.abs(Math.sin((Math.PI * 4 * i) / n)), i / n),
  );
  f.decals.push({ points: [at(0, 0), ...scallops, at(0, 1)], fill: 'icing', stroke: 'icing', width: 0.2 });
  // A gumdrop on each side of the roof.
  const drop = Array.from({ length: 10 }, (_, i) => {
    const t = (i / 10) * Math.PI * 2;
    return at(0.46 + 0.1 * Math.sin(t), 0.5 + 0.13 * Math.cos(t));
  });
  f.decals.push({ points: drop, fill: 'gumdrop', stroke: 'line', width: 0.3 });
}

/** Candy-cane posts at the corners of a square. */
const canes = (half: number, height: number, layer: number): Solid[] =>
  [1, -1].flatMap(z => [-1, 1].map(x => ({ ...candyCane(x * half, z * half, height), layer })));

const GINGER_LOOKOUT_TOP = 12.4;
/** An iced candy roof on four candy canes. */
function gingerLookout(): Solid[] {
  return [...canes(3.8, 6.4, 0), icedPeak(6, 6.4, GINGER_LOOKOUT_TOP, 1)];
}

const GINGER_TOWER_TOP = 24.4;
/** A gingerbread cabin with sugar windows on candy-cane legs, under an iced candy roof. */
function gingerWatchtower(): Solid[] {
  const cabin = block(8.8, 8.8, 12, 18, 'cookie');
  windowBand(cabin, 4.4, 13.8, 16.2, { fill: 'window', stroke: 'icing', width: 0.5 });
  return [
    ...canes(3.8, 10.8, 0),
    { ...block(11.6, 11.6, 10.8, 11.5, 'icing').solid, layer: 1 },
    { ...block(11, 11, 11.5, 12, 'cookie').solid, layer: 2 },
    { ...cabin.solid, edge: GINGER.wallLine, layer: 3 },
    icedPeak(6.6, 18, GINGER_TOWER_TOP, 4),
  ];
}

const GINGERBREAD: StationDesign = {
  lookout: { build: gingerLookout, top: GINGER_LOOKOUT_TOP, flag: 'pennant' },
  watchtower: { build: gingerWatchtower, top: GINGER_TOWER_TOP, flag: 'pennant' },
  scale: 1.15,
  palette: gingerPalette,
};

/** Every style's towers. */
export const STATIONS: Record<PieceStyle, StationDesign> = {
  classic: CLASSIC,
  chalet: CHALET,
  korean: KOREAN,
  gingerbread: GINGERBREAD,
};

/** The seat color towers without a palette are drawn in. */
export const stationTone = (color: string) => tone(color, 0.08);
