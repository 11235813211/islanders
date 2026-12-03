// What stands along a candy railway: tunnel mouths at the ends of each leg, the start sign with
// the train's number, the END sign, and level crossings where roads meet the rails.
import { DEFAULT_TRAIN_DOTS, numbersWithDots, type RailPoint } from '../../../../shared/maps/candy-train';
import { outlineTone } from '../solids';
import { onRail, type RailSample } from './rail-geometry';

/** A road drawn on the board, which the rails may have to cross. */
export interface RailRoad {
  from: RailPoint;
  to: RailPoint;
  color: string;
}

/** Arch colors of the tunnels joining one leg to the next, in order; the line's two ends are gray. */
export const TUNNEL_COLORS = ['#3d9a5b', '#cc3d56', '#3a6fc4', '#8a4fc0', '#d9a429'];
export const END_TUNNEL = '#8d969e';
/** How far the rails run on into a tunnel, under its mound. */
export const INTO_TUNNEL = 14;

/** A rail end and the direction into its tunnel: on along the track at the end, back at the start. */
function railEnd(path: RailSample[], end: boolean) {
  const p = onRail(path, end ? path.at(-1)!.distance : 0);
  const angle = end ? p.angle : p.angle + Math.PI;
  return { x: p.x, y: p.y, dx: Math.cos(angle), dy: Math.sin(angle) };
}

/** Mound and arch sizes, in board units (the arch is the mouth's upright face). */
const MOUND = { radius: 14.4, rise: 14.4, back: 13.2 };
const ARCH = { half: 9.6, high: 12.6, inner: 0.72 };
/** The tunnel's flag: pole height, and the pennant's length and depth. */
const FLAG = { pole: 14, long: 20, deep: 13 };
/** A sign's outline around its foot: half its width, and how far it rises. */
const SIGN = { half: 12, rise: 34 };

export interface Box {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

/** The middle of a tunnel's mound, set back from the rail end into the tunnel. */
function moundAt(path: RailSample[], end: boolean): RailPoint {
  const { x, y, dx, dy } = railEnd(path, end);
  return { x: x + dx * MOUND.back, y: y + dy * MOUND.back };
}

/** A mound settles this far off a piece standing just behind it, and its pole moves this far out along it. */
const ASIDE = { mound: 5, pole: 11 };

/** The mound moved a little off the pieces just above it on the screen, so it doesn't bury their feet. */
function settled(m: RailPoint, pieces: RailPoint[]): RailPoint {
  const near = pieces.find(p => p.y < m.y && Math.hypot(p.x - m.x, p.y - m.y) < MOUND.radius * 1.7);
  if (!near) return m;
  const away = Math.hypot(m.x - near.x, m.y - near.y) || 1;
  return { x: m.x + ((m.x - near.x) / away) * ASIDE.mound, y: m.y + ((m.y - near.y) / away) * ASIDE.mound };
}

/** Boxes a sign must stay off: the tunnel mouth with the rails the train comes out on, and the flag. */
export function keepClear(path: RailSample[], end: boolean): Box[] {
  const { x, y, dx, dy } = railEnd(path, end);
  const m = moundAt(path, end);
  const face = { x: x + dx * 2.4, y: y + dy * 2.4 };
  const length = path.at(-1)!.distance;
  const rails = path
    .filter(p => (end ? length - p.distance : p.distance) < 30)
    .map(p => ({ left: p.x - 7, right: p.x + 7, top: p.y - 14, bottom: p.y + 6 }));
  return [
    ...rails,
    { left: face.x - ARCH.half, right: face.x + ARCH.half, top: face.y - ARCH.high, bottom: face.y + 4 },
    {
      left: m.x,
      right: m.x + 2.6 + FLAG.long,
      top: m.y - MOUND.rise - FLAG.pole - 1,
      bottom: m.y - MOUND.rise - FLAG.pole + FLAG.deep + 1,
    },
  ];
}

/** About the space a building, tower, or ship standing at `at` takes up. */
export const pieceBox = (at: RailPoint): Box => ({
  left: at.x - 14,
  right: at.x + 14,
  top: at.y - 22,
  bottom: at.y + 6,
});

/** The space a sign standing at `spot` takes up. */
export const signBox = (spot: RailPoint): Box => ({
  left: spot.x - SIGN.half,
  right: spot.x + SIGN.half,
  top: spot.y - SIGN.rise,
  bottom: spot.y + 3,
});

const overlap = (a: Box, b: Box) =>
  Math.max(0, Math.min(a.right, b.right) - Math.max(a.left, b.left)) *
  Math.max(0, Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top));

/**
 * Where a station's sign stands: as close to its tunnel as it can without covering the mouth, the
 * rails the train comes out on, the flag, or `avoid` (signs already placed; the snowy mound may be
 * covered). Ties go to the tile's side of the rails (`side`, as railPath offsets them); failing all,
 * the spot covering the least.
 */
export function stationSpot(path: RailSample[], end: boolean, side: 1 | -1, avoid: Box[] = []): RailPoint {
  const { x, y, dx, dy } = railEnd(path, end);
  const m = moundAt(path, end);
  const clear = keepClear(path, end);
  // The tile's side of the rails, as a direction across the track.
  const along = onRail(path, end ? path.at(-1)!.distance : 0).angle;
  const tile = { x: -Math.sin(along) * side, y: Math.cos(along) * side };
  let best: RailPoint = { x, y };
  let bestScore = Number.POSITIVE_INFINITY;
  for (let a = -28; a <= 16; a += 4)
    for (let b = -24; b <= 24; b += 4) {
      const spot = { x: x + dx * a - dy * b, y: y + dy * a + dx * b };
      const box = signBox(spot);
      const covered = [...clear, ...avoid].reduce((sum, c) => sum + overlap(box, c), 0);
      const away = (spot.x - x) * tile.x + (spot.y - y) * tile.y < 0 ? 6 : 0;
      const score = covered * 100 + Math.hypot(spot.x - m.x, spot.y - m.y) + away;
      if (score < bestScore) {
        bestScore = score;
        best = spot;
      }
    }
  return best;
}

/** The dots under a number, as on the board's number tokens. */
const dotsOf = (n: number) => 6 - Math.abs(7 - n);

/**
 * The start station: a striped post, like the END sign's, holding up the number that loads the
 * train (red for 6 and 8, as on the tiles). Before a game draws it (the editor), both rolls with
 * the route's dots, as "5/9".
 */
export function StartSign({
  at,
  number,
  dots = DEFAULT_TRAIN_DOTS,
  ring = '#cc3d56',
}: {
  /** Where it stands (stationSpot). */
  at: RailPoint;
  number?: number;
  dots?: number;
  /** The train's color when the board has several; candy red otherwise. */
  ring?: string;
}) {
  const { x, y } = at;
  const count = number === undefined ? dots : dotsOf(number);
  const red = count === 5;
  const label = number ?? numbersWithDots(dots).join('/');
  return (
    <g className="candy-station candy-start" transform={`translate(${x} ${y})`} data-number={number ?? ''}>
      <path d="M0 3V-12" stroke="#fff8e4" strokeWidth="3" />
      <path d="M0 3V-12" stroke="#cc3d56" strokeWidth="3" strokeDasharray="2 3" />
      <circle cy="-22" r="11" fill="#fff6dc" stroke={ring} strokeWidth="2" />
      <text
        y={number === undefined ? -19.8 : -20.4}
        textAnchor="middle"
        fill={red ? '#c22a3a' : '#33282a'}
        fontSize={number === undefined ? 6.4 : 11}
        fontFamily="sans-serif"
        fontWeight="800"
      >
        {label}
      </text>
      {Array.from({ length: count }, (_, i) => (
        <circle key={i} cx={(i - (count - 1) / 2) * 2.4} cy="-15.2" r=".85" fill={red ? '#c22a3a' : '#33282a'} />
      ))}
    </g>
  );
}

/** The end of the line: a striped post with an END board. */
export function EndSign({ at }: { at: RailPoint }) {
  const { x, y } = at;
  return (
    <g className="candy-station candy-end" transform={`translate(${x} ${y})`}>
      <path d="M0 3V-13" stroke="#fff8e4" strokeWidth="3" />
      <path d="M0 3V-13" stroke="#cc3d56" strokeWidth="3" strokeDasharray="2 3" />
      <rect x="-11" y="-22" width="22" height="12" rx="3" fill="#883444" stroke="#ffdda0" strokeWidth="1" />
      <text y="-14" textAnchor="middle" fill="#fff9e9" fontSize="6.6" fontFamily="sans-serif" fontWeight="700">
        END
      </text>
    </g>
  );
}

/** An upright arch across the track at `at`, its face square to the rails (along `ux`, `uy`). */
function archPath(at: RailPoint, ux: number, uy: number, half: number, high: number): string {
  const points = Array.from({ length: 13 }, (_, i) => {
    const t = (Math.PI * i) / 12;
    const s = half * Math.cos(t);
    return `${at.x + ux * s},${at.y + uy * s - high * Math.sin(t)}`;
  });
  return `M${points.join('L')}Z`;
}

/**
 * A tunnel mouth at one end of a leg: a snowy mound over the rails with an arch in `color`, its
 * face square to the track, drawn over the cars so the train slips in and out of it. Two tunnels
 * of one color are the same tunnel. A track running down the screen into it hides the face.
 */
export function Tunnel({
  path,
  end,
  color,
  flags = [color],
  pieces = [],
}: {
  path: RailSample[];
  end: boolean;
  color: string;
  /** One pennant per train using this tunnel, stacked on its pole; one in the arch's color by default. */
  flags?: string[];
  /** Where pieces stand: the pennants fly to the side that covers less of them. */
  pieces?: RailPoint[];
}) {
  const { x, y, dx, dy } = railEnd(path, end);
  const face = { x: x + dx * 2.4, y: y + dy * 2.4 };
  const m = settled(moundAt(path, end), pieces);
  const { radius: r, rise: h } = MOUND;
  // Across the track, on the ground.
  const ux = -dy;
  const uy = dx;
  // Several pennants share a taller pole, each a little smaller.
  const deep = flags.length > 1 ? FLAG.deep * 0.75 : FLAG.deep;
  const long = flags.length > 1 ? FLAG.long * 0.8 : FLAG.long;
  const pole = FLAG.pole + (flags.length - 1) * deep;
  /** How much of the pieces the pennants would cover, flying this way from a pole this far along the mound. */
  const covered = (way: 1 | -1, out: number) => {
    const top = m.y - h - pole;
    const foot = m.x + way * out;
    const reach = foot + way * long;
    const flag = {
      left: Math.min(foot, reach),
      right: Math.max(foot, reach),
      top,
      bottom: top + flags.length * deep,
    };
    return pieces.reduce((sum, p) => sum + overlap(flag, pieceBox(p)), 0);
  };
  const stands = ([1, -1] as const).flatMap(way => [2, ASIDE.pole].map(out => ({ way, out })));
  const { way, out } = stands.reduce((best, s) => (covered(s.way, s.out) < covered(best.way, best.out) ? s : best));
  // Out along the mound its side is lower, so the pole reaches down to it.
  const drop = out > 2 ? h * 0.45 : 0;
  const mound = `M${m.x - r},${m.y}C${m.x - r},${m.y - h * 1.3} ${m.x + r},${m.y - h * 1.3} ${m.x + r},${m.y}A${r} ${r * 0.55} 0 0 1 ${m.x - r},${m.y}Z`;
  return (
    <g className="candy-tunnel" data-color={color} pointerEvents="none">
      <path d={mound} fill="#eef5f9" stroke="#a9c3d2" strokeWidth="1" />
      <path
        d={`M${m.x - r * 0.6},${m.y - h * 0.55}Q${m.x - r * 0.3},${m.y - h * 0.9} ${m.x + r * 0.1},${m.y - h * 0.92}`}
        fill="none"
        stroke="#ffffff"
        strokeWidth="3"
        strokeLinecap="round"
      />
      <path
        d={`M${m.x - r},${m.y}A${r} ${r * 0.55} 0 0 0 ${m.x + r},${m.y}`}
        fill="none"
        stroke={color}
        strokeWidth="2.6"
      />
      {/* A flag in the tunnel's color on top, so a pair reads even where the arch faces away. */}
      <path d={`M${m.x + way * out},${m.y - h + drop}v-${pole + drop}`} stroke="#6b5a4a" strokeWidth="1.4" />
      {flags.map((flag, i) => (
        <path
          key={flag}
          className="candy-flag"
          d={`M${m.x + way * (out + 0.6)},${m.y - h - pole + i * deep}l${way * long} ${deep / 2} ${-way * long} ${deep / 2}Z`}
          fill={flag}
          stroke="#fff8e4"
          strokeWidth=".8"
        />
      ))}
      {dy < 0.15 && (
        <>
          <path
            d={archPath(face, ux, uy, ARCH.half, ARCH.high)}
            fill={color}
            stroke="#fff8e4"
            strokeWidth="1.4"
            strokeDasharray="2.2 2.2"
          />
          <path d={archPath(face, ux, uy, ARCH.half * ARCH.inner, ARCH.high * ARCH.inner)} fill="#2a2430" />
        </>
      )}
    </g>
  );
}

export interface Crossing extends RailPoint {
  road: number;
  color: string;
}

/** Where each road segment meets the rail line, with the road's direction for drawing the crossing. */
export function crossings(path: RailSample[], roads: RailRoad[]): Crossing[] {
  const found: Crossing[] = [];
  for (const { from: a, to: b, color } of roads) {
    const rx = b.x - a.x,
      ry = b.y - a.y;
    for (let i = 1; i < path.length; i++) {
      const p = path[i - 1]!,
        q = path[i]!;
      const sx = q.x - p.x,
        sy = q.y - p.y;
      const denominator = rx * sy - ry * sx;
      if (Math.abs(denominator) < 1e-9) continue;
      const t = ((p.x - a.x) * sy - (p.y - a.y) * sx) / denominator;
      const u = ((p.x - a.x) * ry - (p.y - a.y) * rx) / denominator;
      if (t >= 0 && t <= 1 && u >= 0 && u < 1)
        found.push({ x: a.x + rx * t, y: a.y + ry * t, road: Math.atan2(ry, rx), color });
    }
  }
  return found;
}

/** A small candy-striped crossbuck on a post. */
function Crossbuck({ x, y }: RailPoint) {
  const bar = 'M-5-3.2 5 3.2M-5 3.2 5-3.2';
  return (
    <g transform={`translate(${x} ${y})`}>
      <ellipse cy="1" rx="3" ry="1.2" fill="#183b47" opacity=".25" />
      <path d="M0 1V-14" stroke="#fff8e4" strokeWidth="1.8" />
      <path d="M0 1V-14" stroke="#cc3d56" strokeWidth="1.8" strokeDasharray="1.6 2" />
      <g transform="translate(0 -15)">
        <path d={bar} stroke="#7d2238" strokeWidth="3" strokeLinecap="round" />
        <path d={bar} stroke="#fffaf0" strokeWidth="2" strokeLinecap="round" />
        <path d={bar} stroke="#d5304b" strokeWidth="2" strokeDasharray="1.4 1.6" />
      </g>
    </g>
  );
}

/** The road carried across the track bed, so it reads as a level crossing rather than a gap. */
export function RoadDeck({ crossing }: { crossing: Crossing }) {
  const dx = Math.cos(crossing.road) * 9,
    dy = Math.sin(crossing.road) * 9;
  const bar = (stroke: string, width: number) => (
    <line
      x1={crossing.x - dx}
      y1={crossing.y - dy}
      x2={crossing.x + dx}
      y2={crossing.y + dy}
      stroke={stroke}
      strokeWidth={width}
    />
  );
  return (
    <>
      {bar(outlineTone(crossing.color), 9.6)}
      {bar('#e9dccb', 8)}
      {bar(crossing.color, 5.8)}
    </>
  );
}

/** A sign on each road approach, beside the road on its upper side and clear of the track bed. */
export function CrossingSigns({ crossing }: { crossing: Crossing }) {
  const along = { x: Math.cos(crossing.road), y: Math.sin(crossing.road) };
  // The road's normal that points up the screen, so the posts stand behind the road.
  const side = along.x >= 0 ? { x: along.y, y: -along.x } : { x: -along.y, y: along.x };
  return (
    <>
      {[1, -1].map(d => (
        <Crossbuck
          key={d}
          x={crossing.x + d * along.x * 12 + side.x * 6}
          y={crossing.y + d * along.y * 12 + side.y * 6}
        />
      ))}
    </>
  );
}
