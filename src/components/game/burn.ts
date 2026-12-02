import { burnedRoads } from '../../../shared/engine';
import type { GameAction, GameView } from '../../../shared/types';
import type { SpotPicking } from '../knights/KnightPieces';

/** A catastrophe is yours to handle: your buildings it can burn, with the roads that go along. */
export function burnSpots(view: GameView, send: (action: GameAction) => void): SpotPicking | null {
  if (!view.legal.burns.length) return null;
  const kind = (v: string) => view.buildings[v]?.kind ?? 'building';
  return {
    vertices: [],
    edges: [],
    groups: view.legal.burns.map(v => ({ id: v, vertices: [v], edges: burnedRoads(view, v) })),
    hint: 'Catastrophe: choose what burns',
    label: v => `Burn the ${kind(v)} at ${v}`,
    confirmName: 'burn',
    confirmText: v => `Burn ${kind(v)}`,
    onPick: v => send({ type: 'burn', vertexId: v }),
  };
}
