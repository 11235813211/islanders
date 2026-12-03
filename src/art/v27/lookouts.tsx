// Cartographers Variant 1 pieces: lookouts and watchtowers (modeled per piece style in
// pieces/stations.ts) and the temporary path.
import { memo } from 'react';
import type { EdgePieceProps, StationProps } from '../types';
import { STATIONS, stationTone } from './pieces/stations';
import { type Camera, project } from './projection';
import { outlineTone, Solids } from './solids';

/** A small pennant standing on the roof's tip. */
function Pennant({ height, color, camera }: { height: number; color: string; camera?: Camera }) {
  const [x, y] = project([0, height, 0], camera);
  const line = outlineTone(color);
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
      <path d="M0 1V-7.5" stroke={line} strokeWidth="1.3" strokeLinecap="round" />
      <path d="M0-7.5 6.5-5.2 0-3Z" fill={color} stroke={line} strokeWidth=".9" strokeLinejoin="round" />
    </g>
  );
}

/** A square fortress banner with a pale edge, on a pole. */
function Banner({ at, color, camera }: { at: readonly [number, number, number]; color: string; camera?: Camera }) {
  const [x, y] = project(at, camera);
  const line = outlineTone(color);
  return (
    <g transform={`translate(${x.toFixed(2)} ${y.toFixed(2)})`}>
      <path d="M0 1V-15.5" stroke={line} strokeWidth="1.9" strokeLinecap="round" />
      <path d="M0 1V-15.5" stroke="#a5734b" strokeWidth=".9" strokeLinecap="round" />
      <path d="M0-15.2H-6V-9.6H0Z" fill="#f4ead2" stroke={line} strokeWidth=".7" strokeLinejoin="round" />
      <path d="M-.9-14.3H-5V-10.5H-.9Z" fill={color} />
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

/** A tower at the middle of its road. Memoized: detailed roofs are costly to rebuild. */
const TowerPiece = memo(function TowerPiece({
  kind,
  x,
  y,
  color,
  style = 'classic',
}: {
  kind: 'lookout' | 'watchtower';
  x: number;
  y: number;
  color: string;
  style?: StationProps['style'];
}) {
  const design = STATIONS[style];
  const { build, top, flag } = design[kind];
  const { camera } = design;
  return (
    <g className="board-relay" transform={`translate(${x} ${y + 3})`}>
      <g transform={`scale(${design.scale})`}>
        <Solids
          solids={build()}
          color={design.palette ? color : stationTone(color)}
          palette={design.palette?.(color)}
          camera={camera}
        />
        {/* A banner's pole stands at the near corner of the wall, so it is drawn over the tower. */}
        {typeof flag === 'object' && <Banner at={flag.banner} color={color} camera={camera} />}
        {flag === 'pennant' && <Pennant height={top} color={color} camera={camera} />}
      </g>
    </g>
  );
});

/** A tower on its road, or only one of the two (the board draws trains between them). */
function Station({ kind, part, style, ...edge }: StationProps & { kind: 'lookout' | 'watchtower' }) {
  const { from, to, color } = edge;
  return (
    <>
      {part !== 'tower' && <Bar {...edge} />}
      {part !== 'bar' && (
        <TowerPiece kind={kind} x={(from.x + to.x) / 2} y={(from.y + to.y) / 2} color={color} style={style} />
      )}
    </>
  );
}

/** An open shelter on posts: one story, no walls. */
export const Lookout = (props: StationProps) => <Station {...props} kind="lookout" />;

/** A taller tower with a cabin or pavilion on top. */
export const Watchtower = (props: StationProps) => <Station {...props} kind="watchtower" />;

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
