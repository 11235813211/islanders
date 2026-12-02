import { drawChart, scoutRules } from '../cartographers';
import { removePiece } from '../crossings';
import { chartedNumbers, hexNumbers, megacityTile } from '../rules';
import { boardIndex, terrainResource } from '../seafaring';
import { type GameState, isTileResource, type Player } from '../types';
import { addLog, BUILD_COSTS, chartCost, type Handlers, needPhase, ownBoard, pay, requireRule, tally } from './core';
import { revealFog } from './fog';
import { chartHexes, legalMoves, peekHexes, splitCost, splitHexes } from './legal';

/** A settlement, city, lookout, or watchtower makes its builder's temporary paths disappear (Variant 2). */
export function clearPaths(next: GameState, playerId: string): void {
  const mine = next.paths.filter(id => next.roads[id] === playerId);
  if (!mine.length) return;
  for (const id of mine) removePiece(next, playerId, id);
  next.paths = next.paths.filter(id => !mine.includes(id));
  const name = next.players.find(p => p.id === playerId)!.name;
  addLog(next, `${name}'s ${mine.length === 1 ? 'path' : 'paths'} disappeared.`);
}

/** Relay stations (lookouts in Variant 2), peeks, charts, splits, megacities, paths, and watchtowers. */
export const cartographersHandlers: Pick<
  Handlers,
  'build-relay' | 'peek-fog' | 'chart-hex' | 'split-hex' | 'build-megacity' | 'build-path' | 'build-watchtower'
> = {
  /** A city beside a tile with two or more numbers becomes a megacity: 3 cards a number, 3 points. */
  'build-megacity'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(
      legalMoves(next, playerId).megacities.includes(action.vertexId),
      'Choose your city beside a tile charted to two or more numbers.',
    );
    pay(next, player, BUILD_COSTS.megacity);
    next.megacities.push(action.vertexId);
    tally(next, playerId, 'built', 'megacity');
    addLog(next, `${player.name} built a megacity.`, {
      kind: 'build',
      playerId,
      piece: 'megacity',
      paid: BUILD_COSTS.megacity,
      at: action.vertexId,
    });
  },

  /** A road that costs a lodestone, vanishes with your next building, and never counts for Longest Road. */
  'build-path'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(legalMoves(next, playerId).paths.includes(action.edgeId), 'Choose an open edge joined to your road.');
    pay(next, player, BUILD_COSTS.path);
    next.roads[action.edgeId] = playerId;
    next.paths.push(action.edgeId);
    tally(next, playerId, 'built', 'path');
    addLog(next, `${player.name} built a path.`, {
      kind: 'build',
      playerId,
      piece: 'path',
      paid: BUILD_COSTS.path,
      at: action.edgeId,
    });
    revealFog(next, action.edgeId, playerId);
  },

  /** A lookout becomes a watchtower: more cards, the tiles at its ends too, and a point. */
  'build-watchtower'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(legalMoves(next, playerId).watchtowers.includes(action.edgeId), 'Choose one of your lookouts.');
    pay(next, player, BUILD_COSTS.watchtower);
    next.watchtowers.push(action.edgeId);
    tally(next, playerId, 'built', 'watchtower');
    addLog(next, `${player.name} upgraded a lookout to a watchtower.`, {
      kind: 'build',
      playerId,
      piece: 'watchtower',
      paid: BUILD_COSTS.watchtower,
      at: action.edgeId,
    });
    clearPaths(next, playerId);
  },

  'build-relay'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(
      legalMoves(next, playerId).relays.includes(action.edgeId),
      `Choose an edge joined to your road, with nothing built at either end and no ${pieceName(next)} beside it.`,
    );
    pay(next, player, BUILD_COSTS.relay);
    next.roads[action.edgeId] = playerId;
    next.relays.push(action.edgeId);
    tally(next, playerId, 'built', 'relay');
    addLog(next, `${player.name} built a ${pieceName(next)}.`, {
      kind: 'build',
      playerId,
      piece: 'relay',
      paid: BUILD_COSTS.relay,
      at: action.edgeId,
    });
    revealFog(next, action.edgeId, playerId);
    clearPaths(next, playerId);
  },

  /** A lodestone to the bank to see what one fog tile hides. Everyone sees which tile; only you see what's there. */
  'peek-fog'({ next, player, playerId }, action) {
    needPhase(next, 'build');
    requireRule(peekHexes(next, player).includes(action.hexId), 'Choose a fog tile you haven’t peeked at.');
    pay(next, player, BUILD_COSTS.peek);
    next.fogPeeks[playerId] = [...(next.fogPeeks[playerId] ?? []), action.hexId];
    addLog(next, `${player.name} spent a lodestone to peek under the fog.`, {
      kind: 'peek',
      playerId,
      hexId: action.hexId,
    });
  },

  /** Lodestone to step one tile's number toward 7 (chartedNumbers), or in Variant 2 add numbers (drawChart). */
  'chart-hex'({ next, player, random }, action) {
    needPhase(next, 'build');
    requireRule(chartHexes(next).includes(action.hexId), 'Choose a tile with a number that can still be charted.');
    pay(next, player, chartCost(next));
    chartHex(next, player, action.hexId, random);
  },

  /** A lodestone and one card of a resource: the tile pays that resource too, at each owner's pick. */
  'split-hex'({ next, player, playerId }, action) {
    needPhase(next, 'build');
    requireRule(splitHexes(next).includes(action.hexId), 'Choose a resource tile with a number that isn’t split.');
    const own = terrainResource(boardIndex(next.board).hex.get(action.hexId)!.terrain);
    requireRule(action.resource !== own, 'Choose a different resource from the one the tile pays.');
    const added = action.resource;
    requireRule(added !== 'lodestone', 'A split can’t add lodestone.');
    requireRule(isTileResource(added), 'A split adds a resource a tile can pay.');
    pay(next, player, splitCost(added));
    ownBoard(next);
    boardIndex(next.board).hex.get(action.hexId)!.split = added;
    addLog(next, `${player.name} split a tile: it pays ${own} or ${action.resource}.`, {
      kind: 'split',
      playerId,
      hexId: action.hexId,
      resource: action.resource,
    });
  },
};

/** What this room calls the piece that stands on a road edge. */
const pieceName = (next: GameState) => (scoutRules(next) ? 'lookout' : 'relay station');

/** One chart step on a tile, logged for everyone, saying when its cities may now become megacities. */
function chartHex(next: GameState, player: Player, hexId: string, random: () => number): void {
  ownBoard(next);
  const hex = boardIndex(next.board).hex.get(hexId)!;
  const scouting = scoutRules(next);
  const opened = !scouting && !megacityTile(hex);
  const now = hexNumbers(hex);
  const [first, ...extra] = scouting ? [...now, ...drawChart(now, random)] : chartedNumbers(now)!;
  hex.number = first!;
  hex.extra = extra.length ? extra : undefined;
  const numbers = hexNumbers(hex).join(', ');
  const megacity = opened && megacityTile(hex) ? ' Cities beside it can now become megacities.' : '';
  addLog(next, `${player.name} charted a tile: it now pays on ${numbers}.${megacity}`, {
    kind: 'chart',
    playerId: player.id,
    hexId,
    numbers: hexNumbers(hex),
  });
}
