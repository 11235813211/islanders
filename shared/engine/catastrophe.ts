import { edgeOwners, pieceOn, removePiece } from '../crossings';
import { canBurnRoads, isCatastrophe } from '../maps/milestones';
import type { Catastrophe } from '../maps/types';
import { boardIndex } from '../seafaring';
import type { GameState } from '../types';
import { addLog, type Handlers, needPhase, requireRule } from './core';

/**
 * Catastrophes (maps/milestones.ts): a player whose public points reach one must burn a building.
 * They queue in `pendingBurns` and are handled one at a time as soon as play is back in a build
 * phase, whoever's turn it is. Burned pieces go back to their owner's supply.
 */

/** What burning a building of this kind leaves there, or undefined when this catastrophe can't take it. */
function leaves(burn: Catastrophe['burn'], kind: 'settlement' | 'city'): 'settlement' | null | undefined {
  if (kind === 'city') return burn === 'city' ? null : burn === 'settlement' ? undefined : 'settlement';
  return burn === 'settlement' || burn === 'either' ? null : undefined;
}

type BurnState = Pick<GameState, 'board' | 'buildings' | 'pendingBurns'> & {
  ck?: Pick<NonNullable<GameState['ck']>, 'metropolis'> | null;
};

/** The catastrophe to handle now, and who handles it. */
export function burnNow(
  state: Pick<GameState, 'board' | 'pendingBurns'>,
): { playerId: string; event: Catastrophe } | null {
  const [first] = state.pendingBurns;
  const event = first && state.board.rules?.rewards?.[first.index];
  return event && isCatastrophe(event) ? { playerId: first!.playerId, event } : null;
}

/** Corners the player may burn: never a metropolis, and never their last building outright. */
export function burnSites(state: BurnState): string[] {
  const now = burnNow(state);
  if (!now) return [];
  const own = Object.entries(state.buildings).filter(([, b]) => b.playerId === now.playerId);
  const held = new Set(Object.values(state.ck?.metropolis ?? {}));
  return own
    .filter(([id, b]) => {
      const after = leaves(now.event.burn, b.kind);
      return after !== undefined && !held.has(id) && (after !== null || own.length > 1);
    })
    .map(([id]) => id);
}

/** The roads that burn with the building on this corner, if it goes and the catastrophe takes them. */
export function burnedRoads(
  state: Pick<GameState, 'board' | 'buildings' | 'pendingBurns' | 'roads' | 'ships' | 'crossings'>,
  vertexId: string,
): string[] {
  const now = burnNow(state);
  const building = state.buildings[vertexId];
  if (!now?.event.roads || !canBurnRoads(now.event.burn) || !building) return [];
  if (leaves(now.event.burn, building.kind) !== null) return [];
  return boardIndex(state.board)
    .vertex.get(vertexId)!
    .edgeIds.filter(id => edgeOwners(state, id).includes(now.playerId) && pieceOn(state, now.playerId, id) === 'road');
}

/** Once play is in a build phase, stop for the next catastrophe waiting (one with nothing to burn passes). */
export function startCatastrophe(next: GameState): void {
  if (next.phase !== 'build' && next.phase !== 'special-build') return;
  while (next.pendingBurns.length && !burnSites(next).length) {
    const { playerId } = next.pendingBurns.shift()!;
    addLog(next, `${next.players.find(p => p.id === playerId)?.name ?? 'A player'} had nothing to burn.`);
  }
  if (!next.pendingBurns.length) return;
  next.resumePhase = next.phase;
  next.phase = 'catastrophe';
  next.tradeOffers = [];
}

export const catastropheHandlers: Pick<Handlers, 'burn'> = {
  /** Burn one building, with its roads when the catastrophe says so. */
  burn({ next, player, playerId }, action) {
    needPhase(next, 'catastrophe');
    const now = burnNow(next);
    requireRule(now?.playerId === playerId, 'Another player chooses what burns.');
    requireRule(burnSites(next).includes(action.vertexId), 'Choose one of your buildings this can burn.');
    const roads = burnedRoads(next, action.vertexId);
    const building = next.buildings[action.vertexId]!;
    const { kind } = building;
    const after = leaves(now!.event.burn, kind);
    if (after) building.kind = after;
    else delete next.buildings[action.vertexId];
    for (const id of roads) removePiece(next, playerId, id);
    if (next.ck) next.ck.walls = next.ck.walls.filter(v => v !== action.vertexId);
    const lost = roads.length ? ` with ${roads.length} road${roads.length === 1 ? '' : 's'}` : '';
    addLog(next, `${player.name}'s ${kind} burned down${after ? ' to a settlement' : lost}.`, {
      kind: 'burn',
      playerId,
      vertexId: action.vertexId,
      piece: kind,
      left: after ?? null,
      roads: roads.length,
    });
    next.pendingBurns.shift();
    next.phase = next.resumePhase ?? 'build';
    next.resumePhase = null;
  },
};
