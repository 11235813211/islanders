// Where candy railways meet: a stretch two trains share is drawn as one track, with a switch stand
// where they part; tunnels at the same spot are one tunnel with a flag for each train; and station
// signs stand clear of each other. Only boards with more than one train have any of this.
import type { RailPoint } from '../../../../shared/maps/candy-train';
import { onRail, type RailSample } from './rail-geometry';

/** Each train's color when a board has more than one: its line between the rails, flags, and sign ring. */
export const TRAIN_COLORS = ['#d6304b', '#2f74c9', '#2b9457', '#8a4fc0'];
/** How close two rail lines run to count as the same track. */
const SAME_TRACK = 0.8;
/** A shared stretch at least this long is a junction; shorter ones are tracks crossing. */
const SHARED_RUN = 12;
/** Step along a rail line when comparing it with another. */
const STEP = 2;
/** Switch stands closer than this are the same switch, found from both tracks. */
const SAME_SWITCH = 10;

/** Distance from `p` to the nearest point of the line. */
function distanceTo(line: RailSample[], p: RailPoint): number {
  let best = Number.POSITIVE_INFINITY;
  for (let i = 1; i < line.length; i++) {
    const a = line[i - 1]!;
    const b = line[i]!;
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
    best = Math.min(best, Math.hypot(p.x - (a.x + dx * t), p.y - (a.y + dy * t)));
  }
  return best;
}

/** A switch stand beside the track where two trains' tracks part (or join), on the side away from the branch. */
export interface Switch extends RailPoint {
  /** Unit vector from the track to the stand. */
  out: RailPoint;
}

/** Where `a` leaves or joins `b` (both rail lines), with neither ending there. */
function partings(a: RailSample[], b: RailSample[]): Switch[] {
  const length = a.at(-1)!.distance;
  const steps = Math.floor(length / STEP);
  const shared = Array.from({ length: steps + 1 }, (_, i) => distanceTo(b, onRail(a, i * STEP)) < SAME_TRACK);
  const found: Switch[] = [];
  let i = 0;
  while (i <= steps) {
    if (!shared[i]) {
      i++;
      continue;
    }
    let j = i;
    while (j < steps && shared[j + 1]) j++;
    if ((j - i) * STEP >= SHARED_RUN) {
      // A boundary inside a: the side the stand goes is away from where a turns off.
      for (const [edge, off] of [
        [i, i - 3],
        [j, j + 3],
      ] as const) {
        if (edge === 0 || edge === steps || off < 0 || off > steps) continue;
        const at = onRail(a, edge * STEP);
        const away = onRail(a, off * STEP);
        const normal = { x: -Math.sin(at.angle), y: Math.cos(at.angle) };
        const lean = (away.x - at.x) * normal.x + (away.y - at.y) * normal.y;
        const sign = lean > 0 ? -1 : 1;
        found.push({ x: at.x, y: at.y, out: { x: normal.x * sign, y: normal.y * sign } });
      }
    }
    i = j + 1;
  }
  return found;
}

/** Every switch between different trains' tracks, each once. `lines` is each train's legs' rail lines. */
export function switches(lines: RailSample[][][]): Switch[] {
  const found: Switch[] = [];
  for (const [i, legs] of lines.entries())
    for (const [j, others] of lines.entries()) {
      if (i === j) continue;
      for (const a of legs)
        for (const b of others)
          for (const s of partings(a, b))
            if (!found.some(f => Math.hypot(f.x - s.x, f.y - s.y) < SAME_SWITCH)) found.push(s);
    }
  return found;
}

/** A switch stand: a lever on a low box and a red target disc on a post, standing 10 off the rails. */
export function SwitchStand({ x, y, out }: Switch) {
  return (
    <g className="candy-switch" transform={`translate(${x + out.x * 10} ${y + out.y * 10})`}>
      <ellipse cy="1" rx="3.4" ry="1.3" fill="#183b47" opacity=".25" />
      <rect x="-2.6" y="-2" width="5.2" height="3" rx=".6" fill="#5b4a3d" stroke="#3b2f28" strokeWidth=".5" />
      <path d="M1.4-1.4 5-4.6" stroke="#6b5a4a" strokeWidth="1.1" strokeLinecap="round" />
      <path d="M0-1V-10" stroke="#3f3a3a" strokeWidth="1.3" />
      <circle cy="-11.6" r="3.2" fill="#d6304b" stroke="#fff8e4" strokeWidth="1" />
      <path d="M-2.4-11.6H2.4" stroke="#fff8e4" strokeWidth="1.1" />
    </g>
  );
}

/** One tunnel mouth to draw: the leg end it sits at, its arch color, and a flag per train using it. */
export interface Portal {
  path: RailSample[];
  end: boolean;
  color: string;
  flags: string[];
}

/** Rail ends this close share one tunnel. */
const SAME_PORTAL = 4;

/** Tunnels at the same spot (two trains starting or ending together) merge into one with both flags. */
export function mergePortals(portals: Portal[]): Portal[] {
  const merged: Portal[] = [];
  for (const portal of portals) {
    const at = onRail(portal.path, portal.end ? portal.path.at(-1)!.distance : 0);
    const same = merged.find(m => {
      const there = onRail(m.path, m.end ? m.path.at(-1)!.distance : 0);
      return Math.hypot(there.x - at.x, there.y - at.y) < SAME_PORTAL;
    });
    if (!same) merged.push({ ...portal, flags: [...portal.flags] });
    else for (const flag of portal.flags) if (!same.flags.includes(flag)) same.flags.push(flag);
  }
  return merged;
}
