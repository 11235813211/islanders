import { type CSSProperties, type ReactNode, useMemo } from 'react';
import type { BoardDesign } from '../../../shared/maps';
import { candyEdges, candyExtensions, candyRoutePoints, startsCandyRoute } from '../../../shared/maps/candy-edit';
import { candyGraph, type RailPoint } from '../../../shared/maps/candy-train';
import { keyboardActivate } from '../game/BoardConfirm';
import { EdgeMark } from '../game/TargetMarks';
import type { TrainAction } from './useTrainTool';
import '../Board.css';

/** Hover color of the highlights: candy red, as the game uses the seat's color. */
const TARGET_STYLE = { '--target-color': '#c22a3a' } as CSSProperties;

function Target({
  label,
  className,
  activate,
  children,
}: {
  label: string;
  className: string;
  activate: (shift: boolean) => void;
  children: ReactNode;
}) {
  return (
    // biome-ignore lint/a11y/useSemanticElements: SVG targets support keyboard activation.
    <g
      className={`board-target ${className}`}
      role="button"
      tabIndex={0}
      aria-label={label}
      onKeyDown={event => keyboardActivate(event, () => activate(event.shiftKey))}
    >
      {children}
    </g>
  );
}

/** The selected train: its edges, with its start filled in green and its end in white. */
function SelectedTrack({ points }: { points: RailPoint[] }) {
  if (points.length < 2) return null;
  const ends: [RailPoint, string][] = [
    [points[0]!, '#256d55'],
    [points.at(-1)!, '#fff9e9'],
  ];
  return (
    <>
      <polyline className="candy-selected-line" points={points.map(p => `${p.x},${p.y}`).join(' ')} />
      {ends.map(([p, fill]) => (
        <circle
          key={fill}
          className="candy-head"
          cx={p.x}
          cy={p.y}
          r="7"
          fill={fill}
          stroke="#c22a3a"
          strokeWidth="2.5"
        />
      ))}
    </>
  );
}

/**
 * Where trains can go, drawn as the game's road highlights: any edge for a new train, or the edges
 * the selected one grows along from either end. Pointer taps and drags are read by the canvas
 * (useTrainTool); these handle the keyboard and name each target and piece of track.
 */
export default function CandyTrainTargets({
  design,
  route,
  erasing,
  activate,
}: {
  design: BoardDesign;
  route: number;
  erasing: boolean;
  activate: (action: TrainAction) => void;
}) {
  // The canvas re-renders on every pan frame; the board's edges don't change with it.
  const { tracks, starts, extensions } = useMemo(() => {
    const graph = candyGraph(design.tiles);
    return {
      tracks: (design.candyRoutes ?? []).map(r => candyRoutePoints(graph, r)),
      starts: startsCandyRoute(design, route) ? candyEdges(design) : [],
      extensions: candyExtensions(design, route),
    };
  }, [design, route]);
  return (
    <g className={`candy-train-targets${erasing ? ' candy-erasing' : ''}`} style={TARGET_STYLE}>
      {tracks.flatMap((points, i) =>
        points.slice(1).map((b, edge) => {
          const a = points[edge]!;
          const ends = { x1: a.x, y1: a.y, x2: b.x, y2: b.y };
          return (
            <Target
              key={`${i} ${a.key}`}
              label={`Train ${i + 1} track ${edge + 1}`}
              className="candy-track"
              activate={shift =>
                activate(shift || erasing ? { kind: 'erase', route: i, edge } : { kind: 'select', route: i })
              }
            >
              <line className="board-hit-area" {...ends} stroke="transparent" strokeWidth="22" />
              <line className="candy-track-focus" {...ends} />
            </Target>
          );
        }),
      )}
      {!erasing && (
        <>
          {starts.map(([a, b]) => (
            <Target
              key={`${a.key} ${b.key}`}
              label={`Start train on ${a.key} to ${b.key}`}
              className="board-road-target"
              activate={() => activate({ kind: 'start', from: a.key, to: b.key })}
            >
              <EdgeMark a={a} b={b} still />
            </Target>
          ))}
          {extensions.map(({ end, from, to }) => (
            <Target
              key={`${end} ${to.key}`}
              label={`Extend train ${end} to ${to.key}`}
              className="board-road-target"
              activate={() => activate({ kind: 'extend', end, to: to.key })}
            >
              <EdgeMark a={from} b={to} />
            </Target>
          ))}
        </>
      )}
      <SelectedTrack points={tracks[route] ?? []} />
    </g>
  );
}
