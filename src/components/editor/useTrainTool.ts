import { type RefObject, useRef } from 'react';
import type { BoardDesign } from '../../../shared/maps';
import {
  type CandyTrackHit,
  candyEdgeAt,
  candyExtensionAt,
  candyRoutePoints,
  candyTracksAt,
  eraseCandyEdge,
  extendCandyRoute,
  type RailEnd,
  replaceCandyRoute,
  reverseCandyRoute,
  startCandyRoute,
  startsCandyRoute,
} from '../../../shared/maps/candy-edit';
import { candyGraph, type RailPoint } from '../../../shared/maps/candy-train';
import { RAIL_OFFSET } from '../../art';
import type { CandyTrainControls } from './CandyTrainTools';

/** How close, in board units, a press must be to an edge or track, and a drag to lay or lift one. */
const PRESS_REACH = 24;
const DRAG_REACH = 14;
/** Track hits this close together are on the same shared rails. */
const SAME_SPOT = 1;

/** One change to the trains, whether from a tap, a drag or the keyboard. */
export type TrainAction =
  | { kind: 'start'; from: string; to: string }
  | { kind: 'extend'; end: RailEnd; to: string }
  | { kind: 'erase'; route: number; edge: number }
  | { kind: 'select'; route: number };

/** What a press took hold of: the action it makes, and which end of the train a drag lays from. */
interface Grab {
  action: TrainAction | null;
  route: number;
  /** Null until the first drag step picks an end of a train just started. */
  end: RailEnd | null;
  /** Whether the press's own action is done, so a drag goes on from it. */
  begun: boolean;
  /** How many trains there were, so an erasing drag stops once its train is gone. */
  trains: number;
}

/**
 * The editor's Train tool. A press grabs an edge or track; a tap acts on it, and a drag acts and
 * then lays (or erases) track along the way. One press is one undo.
 */
export function useTrainTool(
  design: RefObject<BoardDesign>,
  edit: (change: (d: BoardDesign) => BoardDesign, group?: string) => void,
  train: CandyTrainControls,
) {
  const held = useRef<Grab | null>(null);

  function apply(change: (d: BoardDesign) => BoardDesign, group?: string): boolean {
    const next = change(design.current);
    if (next === design.current) return false;
    // Until the canvas re-renders, the next move must see this step.
    design.current = next;
    edit(change, group);
    return true;
  }

  function act(action: TrainAction, group?: string) {
    const routes = design.current.candyRoutes ?? [];
    const index = routes[train.route] ? train.route : routes.length;
    if (action.kind === 'select') train.select(action.route);
    if (action.kind === 'extend') apply(d => extendCandyRoute(d, train.route, action.end, action.to), group);
    if (action.kind === 'start' && apply(d => startCandyRoute(d, index, action.from, action.to), group)) {
      train.select(index);
      train.erase(false);
    }
    if (action.kind === 'erase' && apply(d => eraseCandyEdge(d, action.route, action.edge), group))
      selectAfterErase(action.route, (design.current.candyRoutes?.length ?? 0) < routes.length);
  }

  /** The erased train is selected if some of it is left; else the selection stays on its own train. */
  function selectAfterErase(route: number, removed: boolean) {
    if (!removed) train.select(route);
    else if (route <= train.route) train.select(Math.max(0, train.route - 1));
  }

  /** The track to erase at `p`, the selected train's first where several share the rails. */
  function erasable(hits: CandyTrackHit[]): CandyTrackHit | undefined {
    const shared = hits.filter(h => h.distance <= hits[0]!.distance + SAME_SPOT);
    return shared.find(h => h.route === train.route) ?? shared[0];
  }

  /** The other train to select; taps on shared rails go through them in turn. */
  function selectable(hits: CandyTrackHit[]): CandyTrackHit | undefined {
    const others = hits.filter(h => h.route !== train.route);
    const shared = others.filter(h => h.distance <= others[0]!.distance + SAME_SPOT).sort((a, b) => a.route - b.route);
    return shared.find(h => h.route > train.route) ?? shared[0];
  }

  /** Which end of the selected train is at `p`. */
  function endAt(p: RailPoint): RailEnd | null {
    const route = design.current.candyRoutes?.[train.route];
    const points = route ? candyRoutePoints(candyGraph(design.current.tiles), route) : [];
    if (points.length < 2) return null;
    const near = (c: RailPoint) => Math.hypot(p.x - c.x, p.y - c.y) < DRAG_REACH;
    if (near(points.at(-1)!)) return 'end';
    return near(points[0]!) ? 'start' : null;
  }

  function find(p: RailPoint, erasing: boolean): Pick<Grab, 'action' | 'end'> | null {
    const d = design.current;
    const hits = candyTracksAt(d, p, PRESS_REACH, RAIL_OFFSET);
    if (erasing) {
      const hit = erasable(hits);
      return hit ? { action: { kind: 'erase', route: hit.route, edge: hit.edge }, end: null } : null;
    }
    if (startsCandyRoute(d, train.route)) {
      const edge = candyEdgeAt(d, p, PRESS_REACH);
      return edge && { action: { kind: 'start', from: edge[0].key, to: edge[1].key }, end: null };
    }
    const other = selectable(hits);
    const select: TrainAction | null = other ? { kind: 'select', route: other.route } : null;
    const end = endAt(p);
    if (end) return { action: select, end };
    const extension = candyExtensionAt(d, train.route, p, PRESS_REACH);
    if (!extension || (other && other.distance < extension.distance)) return select && { action: select, end: null };
    return {
      action: { kind: 'extend', end: extension.item.end, to: extension.item.to.key },
      end: extension.item.end,
    };
  }

  /** Take hold of what is at `p`; false when a drag from there should move the view instead. */
  function grab(p: RailPoint, shift: boolean): boolean {
    const found = find(p, shift || train.erasing);
    const route = found?.action?.kind === 'erase' ? found.action.route : train.route;
    const trains = design.current.candyRoutes?.length ?? 0;
    held.current = found && { ...found, route, begun: false, trains };
    return !!found && (found.action?.kind !== 'select' || found.end !== null);
  }

  function tap(group: string) {
    const action = held.current?.action;
    held.current = null;
    if (action) act(action, group);
  }

  function drag(p: RailPoint, group: string) {
    const current = held.current;
    if (!current) return;
    if (!current.begun) {
      current.begun = true;
      if (current.action?.kind === 'start') current.route = Math.min(train.route, current.trains);
      if (current.action && current.action.kind !== 'select') act(current.action, group);
    }
    if (current.action?.kind === 'erase') eraseAlong(current, p, group);
    else layAlong(current, p, group);
  }

  function eraseAlong(current: Grab, p: RailPoint, group: string) {
    if ((design.current.candyRoutes?.length ?? 0) < current.trains) return;
    const hit = candyTracksAt(design.current, p, DRAG_REACH, RAIL_OFFSET).find(h => h.route === current.route);
    if (hit) act({ kind: 'erase', route: hit.route, edge: hit.edge }, group);
  }

  /** Lay track past the middle of the next edge, or lift the last edge on coming back to its near corner. */
  function layAlong(current: Grab, p: RailPoint, group: string) {
    const { route: index } = current;
    const next = candyExtensionAt(design.current, index, p, DRAG_REACH, current.end)?.item;
    if (next) {
      // A train just started runs the way it is dragged.
      const turn = current.end === null && next.end === 'start';
      current.end ??= 'end';
      const end = current.end;
      apply(d => {
        const turned = turn ? replaceCandyRoute(d, index, reverseCandyRoute(d.candyRoutes![index]!)) : d;
        return extendCandyRoute(turned, index, end, next.to.key);
      }, group);
      return;
    }
    const route = design.current.candyRoutes?.[index];
    if (!route || !current.end || route.corners.length < 3) return;
    const back = candyRoutePoints(candyGraph(design.current.tiles), route).at(current.end === 'start' ? 1 : -2)!;
    if (Math.hypot(p.x - back.x, p.y - back.y) >= DRAG_REACH) return;
    const last = current.end === 'start' ? 0 : route.corners.length - 2;
    apply(d => eraseCandyEdge(d, index, last), group);
  }

  return { grab, tap, drag, act };
}
