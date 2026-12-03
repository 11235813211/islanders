// Christmas Candy railways: each train's track is one or more legs. The train comes out of a tunnel
// at the start of the first leg, always drives forward, and goes into a tunnel at the end of each
// leg, coming out of the same-colored tunnel at the start of the next.
import { useEffect, useMemo, useRef, useState } from 'react';
import { candyGraph, type RailPoint } from '../../../../shared/maps/candy-train';
import type { BoardDesign, CandyRoute } from '../../../../shared/maps/types';
import { CLASSIC_RESOURCES, type ClassicResource } from '../../../../shared/types';
import { mergePortals, type Portal, TRAIN_COLORS } from './junctions';
import { cornerDistance, onRail, type RailSample, railPath } from './rail-geometry';
import { TrackBeds } from './track-bed';
import { CAR_GAP, CARGO, Car } from './train-car';
import {
  type Box,
  END_TUNNEL,
  EndSign,
  keepClear,
  pieceBox,
  type RailRoad,
  StartSign,
  signBox,
  stationSpot,
  TUNNEL_COLORS,
  Tunnel,
} from './train-stations';

export type { RailRoad } from './train-stations';

/** Rail units a train covers per second. */
const SPEED = 55;
/** Seconds a train is wholly out of sight in a tunnel between two legs. */
const TUNNEL_SECONDS = 0.5;
/** Seconds a looping train (the editor's) waits in the start tunnel between runs. */
const TUNNEL_WAIT = 1.5;
/** How far a car's middle may be from a rail end and still show (the tunnel hides the rest). */
const PORTAL_DEPTH = 4;

const reducedMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** One leg of a train's track: corners in order, and the side of the edges its rails run on. */
export interface RailLeg {
  points: RailPoint[];
  side: 1 | -1;
}

/** One train's track to draw: its legs from the start tunnel, and what it carries. */
export interface RailTrack {
  legs: RailLeg[];
  /** The roll that loads it; absent shows both rolls with `dots` dots (drawn each game). */
  number?: number;
  /** Editor and previews: the route's dots, when no number is drawn yet. */
  dots?: number;
  /** Candy on the flatcars; absent fills them with one of each, as in the editor. */
  cargo?: ClassicResource[];
  /** Parked trains: the corner (counted through all legs) whose building the train is stopped at. */
  stop?: number;
}

/**
 * The legs laid end to end as one run: where each leg starts along it. Between legs the run has a
 * gap the whole train fits in plus TUNNEL_SECONDS of driving, the time it is out of sight.
 */
function runLayout(paths: RailSample[][], span: number) {
  const gap = span + 2 * PORTAL_DEPTH + TUNNEL_SECONDS * SPEED;
  const starts: number[] = [];
  let at = 0;
  for (const path of paths) {
    starts.push(at);
    at += path.at(-1)!.distance + gap;
  }
  return { starts, end: at - gap };
}

/**
 * A parked train's locomotive, as a distance along the run. It only drives forward: out of the
 * start tunnel to `depot` (its next stop), and with no stop on through the end tunnel, after which
 * it waits, unseen, back at `hidden`. A stop behind it means going round: out the end, in at the start.
 */
function useParkedFront(depot: number | null, hidden: number, exit: number): number {
  const [at, setAt] = useState(hidden);
  const from = useRef(hidden);
  useEffect(() => {
    const legs: [number, number][] = [];
    let start = from.current;
    if (depot === null || depot < start - 0.5) {
      if (start > hidden + 0.5) legs.push([start, exit]);
      start = hidden;
    }
    if (depot !== null && Math.abs(depot - start) > 0.5) legs.push([start, depot]);
    const final = depot ?? hidden;
    const settle = () => {
      from.current = final;
      setAt(final);
    };
    if (!legs.length || reducedMotion()) return settle();
    // Steady speed, so the time out of sight between legs is the same as in the editor.
    let leg = 0;
    let began = 0;
    let frame = requestAnimationFrame(function step(now) {
      const [a, b] = legs[leg]!;
      began ||= now;
      const t = Math.min(1, (now - began) / 1000 / Math.max(0.3, (b - a) / SPEED));
      from.current = a + (b - a) * t;
      setAt(from.current);
      if (t < 1) frame = requestAnimationFrame(step);
      else if (++leg < legs.length) {
        began = 0;
        frame = requestAnimationFrame(step);
      } else settle();
    });
    return () => cancelAnimationFrame(frame);
  }, [depot, hidden, exit]);
  return at;
}

/** Where along the run a corner lies, counting corners through all the legs. */
function cornerAlongRun(track: RailTrack, paths: RailSample[][], starts: number[], corner: number): number {
  let rest = corner;
  for (const [i, leg] of track.legs.entries()) {
    if (rest < leg.points.length) return starts[i]! + cornerDistance(paths[i]!, rest, leg.points.length);
    rest -= leg.points.length;
  }
  return starts.at(-1)! + paths.at(-1)!.at(-1)!.distance;
}

/** A flatcar per kind of candy, each carrying all of that kind; without a load, one of each (the editor). */
function carLoads(cards: ClassicResource[] | undefined): { resource: ClassicResource; count: number }[] {
  if (!cards) return CARGO.map(resource => ({ resource, count: 1 }));
  return CLASSIC_RESOURCES.map(resource => ({ resource, count: cards.filter(c => c === resource).length })).filter(
    load => load.count > 0,
  );
}

function Train({
  track,
  paths,
  seconds,
  parked,
}: {
  track: RailTrack;
  paths: RailSample[][];
  seconds: number;
  parked: boolean;
}) {
  const cargo = carLoads(track.cargo);
  const first = paths[0]!.at(-1)!.distance;
  const fits = Math.max(1, Math.min(5, Math.floor((Math.max(first, 60) - 20) / CAR_GAP)));
  const cars = Math.max(fits, cargo.length);
  const span = cars * CAR_GAP;
  const { starts, end } = runLayout(paths, span);
  // Wholly inside the start tunnel, and wholly inside the end one.
  const hidden = -PORTAL_DEPTH - 1;
  const exit = end + span + PORTAL_DEPTH + 1;
  // The editor's train loops: it waits in the start tunnel, then runs through to the end tunnel.
  const duration = (exit - hidden) / SPEED;
  const time = seconds % (duration + TUNNEL_WAIT);
  const progress = parked || time <= TUNNEL_WAIT ? 0 : (time - TUNNEL_WAIT) / duration;
  const depot = track.stop === undefined ? null : cornerAlongRun(track, paths, starts, track.stop);
  const driven = useParkedFront(depot === null ? null : Math.max(span + 5, depot), hidden, exit);
  // With reduced motion the editor's train stands just out of the start tunnel.
  const still = !parked && seconds === 0 && reducedMotion();
  const front = parked ? driven : still ? Math.min(first, span + 5) : hidden + progress * (exit - hidden);
  const positions = Array.from({ length: cars + 1 }, (_, i) => {
    const d = front - i * CAR_GAP;
    const leg = Math.max(0, starts.filter(s => s <= d + PORTAL_DEPTH).length - 1);
    const along = d - starts[leg]!;
    const length = paths[leg]!.at(-1)!.distance;
    return { ...onRail(paths[leg]!, along), i, shown: along >= PORTAL_DEPTH && along <= length - PORTAL_DEPTH };
  });
  return (
    <g data-train-progress={progress.toFixed(3)} data-train-front={front.toFixed(0)}>
      {positions.slice(1).map((p, i) => (
        <line
          key={p.i}
          x1={p.x}
          y1={p.y - 3}
          x2={positions[i]!.x}
          y2={positions[i]!.y - 3}
          stroke="#7b6b59"
          strokeWidth="1.3"
          visibility={p.shown && positions[i]!.shown ? undefined : 'hidden'}
        />
      ))}
      {[...positions]
        .sort((a, b) => a.y - b.y)
        .map(p => (
          <g key={p.i} visibility={p.shown ? undefined : 'hidden'}>
            <Car {...p} cargo={cargo[p.i - 1]?.resource} count={cargo[p.i - 1]?.count} empty={p.i > cargo.length} />
          </g>
        ))}
    </g>
  );
}

const NO_PIECES: RailPoint[] = [];

/** Which part of the railways to draw: the track bed, the cars with tunnels and signs, or both. */
export type RailLayer = 'all' | 'rails' | 'cars';

/** A tunnel's arch color: gray at the line's two ends, else the color pairing it with the other leg's tunnel. */
function tunnelColor(legs: number, leg: number, end: boolean): string {
  if (end) return leg === legs - 1 ? END_TUNNEL : TUNNEL_COLORS[leg % TUNNEL_COLORS.length]!;
  return leg === 0 ? END_TUNNEL : TUNNEL_COLORS[(leg - 1) % TUNNEL_COLORS.length]!;
}

/** Each leg's tunnel at both ends: a line end's arch is gray, with the train's flag when the board has several. */
function trackPortals(paths: RailSample[][], train: number, marked: boolean): Portal[] {
  return paths.flatMap((path, leg) =>
    [false, true].map(end => {
      const color = tunnelColor(paths.length, leg, end);
      const lineEnd = color === END_TUNNEL;
      const flag = marked && lineEnd ? TRAIN_COLORS[train % TRAIN_COLORS.length]! : color;
      return { path, end, color, flags: [flag] };
    }),
  );
}

/** The start and END signs of every track, each kept clear of every tunnel and of the signs placed before it. */
function Stations({
  tracks,
  paths,
  portals,
  pieces,
}: {
  tracks: RailTrack[];
  paths: RailSample[][][];
  portals: Portal[];
  pieces: RailPoint[];
}) {
  const marked = tracks.length > 1;
  const avoid: Box[] = [...portals.flatMap(p => keepClear(p.path, p.end)), ...pieces.map(pieceBox)];
  const ends: RailPoint[] = [];
  return (
    <>
      {paths.map((legs, i) => {
        if (!legs.length) return null;
        const track = tracks[i]!;
        const last = legs.length - 1;
        const start = stationSpot(legs[0]!, false, track.legs[0]!.side, avoid);
        avoid.push(signBox(start));
        // Trains ending in the same tunnel share one END sign.
        const finish = onRail(legs[last]!, legs[last]!.at(-1)!.distance);
        const shared = ends.some(e => Math.hypot(e.x - finish.x, e.y - finish.y) < 4);
        ends.push(finish);
        const end = shared ? null : stationSpot(legs[last]!, true, track.legs[last]!.side, avoid);
        if (end) avoid.push(signBox(end));
        return (
          <g key={i}>
            <StartSign
              at={start}
              number={track.number}
              dots={track.dots}
              {...(marked ? { ring: TRAIN_COLORS[i % TRAIN_COLORS.length] } : {})}
            />
            {end && <EndSign at={end} />}
          </g>
        );
      })}
    </>
  );
}

/** A design's tracks, for the editor and map previews: one leg per route. */
export function designTracks(design: BoardDesign): RailTrack[] {
  const graph = candyGraph(design.tiles);
  return (design.candyRoutes ?? []).map((route: CandyRoute) => ({
    legs: [{ points: route.corners.flatMap(k => graph.get(k) ?? []), side: route.side }],
    ...(route.dots !== undefined ? { dots: route.dots } : {}),
    ...(route.roll !== undefined ? { number: route.roll } : {}),
  }));
}

/** Each drawable leg's rail line (legs too short to draw are left out). */
function trackPaths(track: RailTrack): RailSample[][] {
  return track.legs.map(leg => railPath(leg.points, leg.side)).filter(path => path.length > 1);
}

/**
 * Candy railways with a single animation clock and reduced-motion support; roads they meet get
 * level crossings. `parked` (in games) stops the looping: each train waits in its start tunnel,
 * or drives to its `stop` and waits there while that building's owner picks.
 */
export function CandyRailways({
  tracks,
  paused = false,
  parked = false,
  roads = [],
  layer = 'all',
  pieces = NO_PIECES,
}: {
  tracks: RailTrack[];
  paused?: boolean;
  parked?: boolean;
  roads?: RailRoad[];
  /** Boards with pieces draw the rails over roads, then the cars among the buildings (see trainInFront). */
  layer?: RailLayer;
  /** Where buildings, towers, and ships stand: tunnel flags and signs keep off them. */
  pieces?: RailPoint[];
}) {
  const paths = useMemo(() => tracks.map(trackPaths), [tracks]);
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const media = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0,
      previous = 0;
    const tick = (now: number) => {
      if (previous && now - previous >= 33) {
        const delta = Math.min(0.1, (now - previous) / 1000);
        setSeconds(s => s + delta);
        previous = now;
      }
      if (!previous) previous = now;
      frame = requestAnimationFrame(tick);
    };
    const update = () => {
      cancelAnimationFrame(frame);
      previous = 0;
      if (!paused && !parked && !media.matches && paths.some(p => p.length)) frame = requestAnimationFrame(tick);
    };
    update();
    media.addEventListener('change', update);
    return () => {
      cancelAnimationFrame(frame);
      media.removeEventListener('change', update);
    };
  }, [paused, parked, paths]);
  const portals = useMemo(
    () => mergePortals(paths.flatMap((legs, i) => trackPortals(legs, i, paths.length > 1))),
    [paths],
  );
  const drawn = useMemo(() => paths.filter(legs => legs.length), [paths]);
  const rails = <TrackBeds paths={drawn} roads={roads} />;
  const cars = (
    <g className="candy-railway-cars" pointerEvents="none">
      {paths.map((legs, i) =>
        legs.length ? <Train key={i} track={tracks[i]!} paths={legs} seconds={seconds} parked={parked} /> : null,
      )}
      {portals.map((portal, i) => (
        <Tunnel key={i} path={portal.path} end={portal.end} color={portal.color} flags={portal.flags} pieces={pieces} />
      ))}
      <Stations tracks={tracks} paths={paths} portals={portals} pieces={pieces} />
    </g>
  );
  return (
    <g aria-label="Candy trains" data-train-layer={layer}>
      {layer !== 'cars' && rails}
      {layer !== 'rails' && cars}
    </g>
  );
}

/** How near the rails a building must stand for the cars to pass in front of or behind it. */
const NEAR_RAILS = 40;

/** The point of segment a–b nearest `p`. */
function nearestOn(p: RailPoint, a: RailPoint, b: RailPoint): RailPoint {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * (b.x - a.x) + (p.y - a.y) * (b.y - a.y)) / length ** 2));
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
}

/**
 * Whether trains pass in front of a piece standing at `p`: the rails nearest it run lower on the
 * screen, so a car there overlaps the piece's base. Pieces away from every track never meet a car.
 */
export function trainInFront(tracks: RailTrack[], p: RailPoint): boolean {
  let nearest: RailPoint | undefined;
  let distance = NEAR_RAILS;
  for (const path of tracks.flatMap(trackPaths))
    for (let i = 1; i < path.length; i++) {
      const point = nearestOn(p, path[i - 1]!, path[i]!);
      const d = Math.hypot(point.x - p.x, point.y - p.y);
      if (d < distance) {
        nearest = point;
        distance = d;
      }
    }
  return !!nearest && nearest.y > p.y;
}
