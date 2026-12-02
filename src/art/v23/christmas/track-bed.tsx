// The candy railways' track, drawn in passes across every train (beds, then the trains' color
// lines, sleepers, road decks, rails, signs), so a stretch two trains share reads as one track
// and the place they part as a switch instead of one track painted over the other.
import type { RailPoint } from '../../../../shared/maps/candy-train';
import { SwitchStand, switches, TRAIN_COLORS } from './junctions';
import { onRail, type RailSample } from './rail-geometry';
import { CrossingSigns, crossings, INTO_TUNNEL, type RailRoad, RoadDeck } from './train-stations';

/** Spacing of the sleepers along the line. */
const SLEEPER_GAP = 7;
/** Half the gauge: each rail's distance from the line's middle. */
const GAUGE = 3;

/** Distances along a plain point list, so sleepers can be spaced on it. */
function withDistances(points: RailPoint[]): RailSample[] {
  let distance = 0;
  return points.map((p, i) => {
    if (i) distance += Math.hypot(p.x - points[i - 1]!.x, p.y - points[i - 1]!.y);
    return { x: p.x, y: p.y, distance };
  });
}

/** The rails' line run on INTO_TUNNEL at both ends, under the tunnel mounds. */
function intoTunnels(path: RailSample[]): RailSample[] {
  const a = onRail(path, 0);
  const b = onRail(path, path.at(-1)!.distance);
  return withDistances([
    { x: a.x - Math.cos(a.angle) * INTO_TUNNEL, y: a.y - Math.sin(a.angle) * INTO_TUNNEL },
    ...path,
    { x: b.x + Math.cos(b.angle) * INTO_TUNNEL, y: b.y + Math.sin(b.angle) * INTO_TUNNEL },
  ]);
}

/** The line moved `offset` across itself (left of travel for positive), as polyline points. */
function parallel(line: RailSample[], offset: number): string {
  return line
    .map((p, i) => {
      const a = line[Math.max(0, i - 1)]!;
      const b = line[Math.min(line.length - 1, i + 1)]!;
      const angle = Math.atan2(b.y - a.y, b.x - a.x);
      return `${p.x - Math.sin(angle) * offset},${p.y + Math.cos(angle) * offset}`;
    })
    .join(' ');
}

/**
 * Each train's color line between its rails: a thin lane, side by side with the others' where
 * tracks are shared, never filling the gauge.
 */
function lane(train: number, trains: number): { offset: number; width: number } {
  const spacing = Math.min(1.3, 2.4 / Math.max(1, trains - 1));
  return { offset: (train - (trains - 1) / 2) * spacing, width: Math.min(1, spacing * 0.75) };
}

/** Sleepers along every line, leaving out any that would sit on one already laid (shared track). */
function sleepers(lines: RailSample[][]): { x: number; y: number; angle: number }[] {
  const laid: { x: number; y: number; angle: number }[] = [];
  for (const line of lines) {
    const length = line.at(-1)!.distance;
    for (let d = 0; d <= length; d += SLEEPER_GAP) {
      const p = onRail(line, d);
      if (!laid.some(q => Math.hypot(q.x - p.x, q.y - p.y) < SLEEPER_GAP / 2)) laid.push(p);
    }
  }
  return laid;
}

/**
 * Every train's track bed, sleepers, rails, and level crossings. `paths` is each train's legs'
 * rail lines. With more than one train each gets its color line under the sleepers, and a switch
 * stand marks where two tracks part.
 */
export function TrackBeds({ paths, roads }: { paths: RailSample[][][]; roads: RailRoad[] }) {
  const marked = paths.length > 1;
  const legs = paths.flatMap((train, i) => train.map(path => ({ path, line: intoTunnels(path), train: i })));
  const decks = legs.flatMap(leg => crossings(leg.path, roads));
  return (
    <g className="candy-railway" pointerEvents="none">
      {legs.map((leg, i) => (
        <polyline
          key={i}
          points={leg.line.map(p => `${p.x},${p.y}`).join(' ')}
          fill="none"
          stroke="#ecf5f5"
          strokeWidth="13"
          strokeLinejoin="round"
        />
      ))}
      {marked &&
        legs.map((leg, i) => {
          const { offset, width } = lane(leg.train, paths.length);
          return (
            <polyline
              key={i}
              className="candy-train-line"
              data-train={leg.train}
              points={parallel(leg.line, offset)}
              fill="none"
              stroke={TRAIN_COLORS[leg.train % TRAIN_COLORS.length]}
              strokeWidth={width}
              strokeLinejoin="round"
            />
          );
        })}
      {sleepers(legs.map(leg => leg.line)).map((p, i) => (
        <path
          key={i}
          d="M0-4.8V4.8"
          transform={`translate(${p.x} ${p.y}) rotate(${(p.angle * 180) / Math.PI})`}
          stroke="#96734f"
          strokeWidth="2.4"
        />
      ))}
      {decks.map((crossing, i) => (
        <RoadDeck key={i} crossing={crossing} />
      ))}
      {legs.flatMap((leg, i) =>
        [-GAUGE, GAUGE].map(offset => {
          const rail = parallel(leg.line, offset);
          return (
            <g key={`${i}:${offset}`}>
              <polyline points={rail} fill="none" stroke="#496373" strokeWidth="2" strokeLinejoin="round" />
              <polyline points={rail} fill="none" stroke="#d1e4e8" strokeWidth=".8" strokeLinejoin="round" />
            </g>
          );
        }),
      )}
      {decks.map((crossing, i) => (
        <g key={i} className="candy-crossing">
          <CrossingSigns crossing={crossing} />
        </g>
      ))}
      {marked && switches(paths).map((s, i) => <SwitchStand key={i} {...s} />)}
    </g>
  );
}
