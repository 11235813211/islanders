import { placePiece } from '../crossings';
import { TUNING } from '../default-settings';
import { setupPieceNow, setupPieces, setupSites } from '../maps/special';
import { CHOICE_CLOCKS, canGiveTime, timedChoosers } from '../rules';
import { boardIndex, islandBonus, vertexIsland } from '../seafaring';
import { type GameState, type Player, RESOURCES, type Tradable } from '../types';
import { loadTrains, shiftCandyClocks } from './candy';
import { clearPaths } from './cartographers';
import {
  addBag,
  addLog,
  BUILD_COSTS,
  bagCount,
  bumpStat,
  canAfford,
  discoveryRule,
  emptyBag,
  getActivePlayerId,
  type Handlers,
  handSize,
  holding,
  isLargeGame,
  needPhase,
  pay,
  pieceCounts,
  pieceLimits,
  requireRule,
  tally,
} from './core';
import { rollDice } from './dice';
import { revealFog } from './fog';
import { noteRoute } from './goals';
import { afterDiscards, aqueduct, discardLimit, endKnightsTurn, resolveEventDie } from './knights';
import { legalMoves, roadSites, shipSites, stealTargets } from './legal';
import { collectStart, drift, eruptingVolcanoes, produce } from './production';
import { santaComes } from './santa';

/** "A", "A and B", "A, B and C". */
const listNames = (names: string[]) =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

/** The least auto-roll wait left after a held roll restarts, so the roller can still tap Roll. */
const ROLL_RESUME_MS = 3000;

/**
 * Take one weighted-random card (or, where the room allows it, a discovery) from the victim, then
 * return to the phase the robber interrupted.
 */
export function stealResource(
  state: GameState,
  actorId: string,
  victimId: string,
  random: () => number,
  finish = true,
): void {
  const player = state.players.find(p => p.id === actorId)!;
  const victim = state.players.find(p => p.id === victimId)!;
  const pool: Tradable[] = discoveryRule(state).stealable ? [...RESOURCES, 'discovery'] : [...RESOURCES];
  state.stealDraws[victimId] ??= random();
  let index = Math.floor(state.stealDraws[victimId] * pool.reduce((n, item) => n + holding(victim, item), 0));
  for (const resource of pool) {
    if (index < holding(victim, resource)) {
      const one = { ...emptyBag(), [resource]: 1 };
      addBag(victim, one, -1);
      addBag(player, one);
      tally(state, actorId, 'cardsIn', 'steal');
      tally(state, victimId, 'cardsOut', 'steal');
      addLog(state, `${player.name} took one resource from ${victim.name}.`, {
        kind: 'steal',
        thiefId: actorId,
        victimId,
        resource,
      });
      break;
    }
    index -= holding(victim, resource);
  }
  if (finish) afterRobber(state);
}

/** The robber (or pirate) is done: back to what the 7 or knight interrupted. */
export function afterRobber(state: GameState): void {
  state.phase = state.resumePhase ?? 'build';
  state.resumePhase = null;
}

export function finishFreeRoads(next: GameState): void {
  next.phase = next.resumePhase ?? 'build';
  next.resumePhase = null;
  next.freeRoads = 0;
}

/** After a free road or ship from Road Building: stop when both are used or nothing more fits. */
export function afterFreePiece(next: GameState, playerId: string): void {
  next.freeRoads--;
  const pieces = pieceCounts(next, playerId);
  const limits = pieceLimits(next, playerId);
  const roads = pieces.roads < limits.roads && roadSites(next, playerId, false).length;
  const ships = pieces.ships < limits.ships && shipSites(next, playerId, false).length;
  if (!next.freeRoads || (!roads && !ships)) finishFreeRoads(next);
}

/** Note the island a new settlement stands on; the first settlement there may earn its bonus. */
export function visitIsland(next: GameState, playerId: string, vertexId: string, setup: boolean): void {
  const island = vertexIsland(next.board, vertexId);
  if (island === null) return;
  const visited = next.islands[playerId] ?? [];
  if (visited.includes(island)) return;
  next.islands[playerId] = [...visited, island];
  const bonus = setup ? 0 : islandBonus(next.board, island);
  if (!bonus) return;
  next.bonusPoints[playerId] = (next.bonusPoints[playerId] ?? 0) + bonus;
  const name = next.players.find(p => p.id === playerId)!.name;
  addLog(next, `${name} settled a new island and earned ${bonus} bonus point${bonus === 1 ? '' : 's'}.`);
}

/** Keep the special build line in seat order after the player whose turn it is, whenever they asked. */
function sortSpecialQueue(next: GameState): void {
  const count = next.players.length;
  const after = (id: string) => (next.players.findIndex(p => p.id === id) - next.turnIndex + count) % count;
  next.specialQueue.sort((a, b) => after(a) - after(b));
}

/**
 * With five or more players, others may ask to build after a turn (no cards; no trading, except one
 * bank trade between turns with seven or eight). They go in
 * seat order after the player whose turn it is; bots that could build a city or settlement join when the turn ends.
 * Returns who builds next, or null when nobody is waiting.
 */
function nextSpecialBuilder(next: GameState): string | null {
  if (!isLargeGame(next.players.length)) return null;
  if (next.phase === 'build') {
    const count = next.players.length;
    for (let step = 1; step < count; step++) {
      const bot = next.players[(next.turnIndex + step) % count]!;
      if (!bot.bot || next.specialAsked.includes(bot.id)) continue;
      const legal = legalMoves({ ...next, phase: 'special-build', specialBuilder: bot.id }, bot.id);
      if (legal.cities.length || legal.settlements.length) {
        next.specialAsked.push(bot.id);
        next.specialQueue.push(bot.id);
      }
    }
  }
  sortSpecialQueue(next);
  return next.specialQueue.shift() ?? null;
}

/** After a roll pays out: gold choices first, then any eruption, then Santa, then building. */
export function afterProduction(next: GameState): GameState['phase'] {
  if (Object.keys(next.pendingGold).length) return 'gold';
  return next.eruption ? 'eruption' : afterEruption(next);
}

/** After any eruption: picks from a loaded candy train, then Santa. */
export function afterEruption(next: GameState): GameState['phase'] {
  return next.candyLoad ? 'candy' : afterCandy(next);
}

/** After the candy trains: Santa when his number was rolled (and the eruption left someone to visit). */
export function afterCandy(next: GameState): GameState['phase'] {
  const roller = next.players[next.turnIndex]!.id;
  const total = next.dice ? next.dice[0] + next.dice[1] : 0;
  return santaComes(next, total, roller) ? 'santa' : 'build';
}

/** End the setup round's road-or-ship placement. */
export function finishSetupLink(next: GameState): void {
  next.lastSettlement = null;
  next.setupIndex++;
  if (next.setupIndex === next.setupOrder.length) {
    next.phase = 'roll';
    next.turnIndex = 0;
    next.turn = 1;
    addLog(next, 'Setup complete.');
  } else next.phase = 'setup-settlement';
}

/**
 * Roll the dice (or, for an Alchemist, use the dice chosen) and pay out. With Cities & Knights the
 * event die goes first: the barbarians may land, or progress cards are drawn (`dice[0]` is the red die).
 */
export function performRoll(next: GameState, player: Player, random: () => number, chosen?: [number, number]): void {
  const playerId = player.id;
  const dice = chosen ?? rollDice(next, random);
  next.dice = dice;
  const total = dice[0] + dice[1];
  next.rollDeadline = null;
  next.diceCounts[total]++;
  tally(next, playerId, 'rolls', total);
  addLog(next, `${player.name} rolled ${total}.`, { kind: 'roll', playerId, dice, gains: {} });
  const rolled = next.log.at(-1)!;
  if (next.ck) resolveEventDie(next, dice[0], playerId, random);
  if (total === 7) {
    next.pendingDiscards = {};
    next.stealHex = null;
    for (const candidate of next.players) {
      const count = handSize(next, candidate);
      if (count > discardLimit(next, candidate.id)) next.pendingDiscards[candidate.id] = Math.floor(count / 2);
    }
    next.phase = Object.keys(next.pendingDiscards).length ? 'discard' : afterDiscards(next);
    return;
  }
  const gains = produce(next, total);
  // The roll's log entry carries what it paid, for the cards flying out and the bots' hand counts.
  next.log[next.log.indexOf(rolled)] = { ...rolled, event: { kind: 'roll', playerId, dice, gains } };
  if (next.ck) aqueduct(next, gains);
  drift(next, total, random);
  loadTrains(next, total, random);
  const volcanoes = eruptingVolcanoes(next, total);
  next.eruption = volcanoes.length ? volcanoes : null;
  next.phase = afterProduction(next);
}

export const turnHandlers: Pick<
  Handlers,
  | 'request-special-build'
  | 'cancel-special-build'
  | 'give-time'
  | 'hold-roll'
  | 'place-settlement'
  | 'place-road'
  | 'roll'
  | 'discard'
  | 'move-robber'
  | 'steal'
  | 'build-road'
  | 'build-settlement'
  | 'build-city'
  | 'finish-free-roads'
  | 'end-turn'
> = {
  'place-settlement'({ next, player, playerId }, action) {
    needPhase(next, 'setup-settlement');
    requireRule(
      setupSites(legalMoves(next, playerId)).includes(action.vertexId),
      'Choose an open intersection at least two roads from other settlements.',
    );
    const pieces = setupPieces(next.board.rules);
    const round = Math.floor(next.setupIndex / next.players.length);
    const kind = setupPieceNow(next);
    next.buildings[action.vertexId] = { playerId, kind };
    next.lastSettlement = action.vertexId;
    tally(next, playerId, 'built', kind);
    visitIsland(next, playerId, action.vertexId, true);
    noteRoute(next, playerId);
    // The last setup round's piece collects one of each adjacent resource.
    if (round === pieces.length - 1) collectStart(next, playerId, action.vertexId);
    next.phase = 'setup-road';
    addLog(next, `${player.name} founded a ${kind}.`, { kind: 'build', playerId, piece: kind });
  },

  'place-road'({ next, player, playerId }, action) {
    needPhase(next, 'setup-road');
    requireRule(!next.pendingGold[playerId], 'Choose your starting resources first.');
    requireRule(
      legalMoves(next, playerId).roads.includes(action.edgeId),
      'Connect this road to the piece you just placed.',
    );
    placePiece(next, playerId, action.edgeId, 'road');
    tally(next, playerId, 'built', 'road');
    addLog(next, `${player.name} built a road.`, { kind: 'build', playerId, piece: 'road' });
    revealFog(next, action.edgeId, playerId);
    finishSetupLink(next);
  },

  roll({ next, player, random }) {
    needPhase(next, 'roll');
    performRoll(next, player, random);
  },

  discard({ next, player, playerId }, action) {
    needPhase(next, 'discard');
    const amount = next.pendingDiscards[playerId];
    requireRule(amount && amount > 0, 'You do not need to discard.');
    requireRule(bagCount(action.resources) === amount, `Choose exactly ${amount} resources to discard.`);
    requireRule(
      !action.resources.discovery || discoveryRule(next).inHand,
      'Discoveries are not discarded in this room.',
    );
    requireRule(canAfford(player, action.resources), 'You do not have enough resources.');
    addBag(player, action.resources, -1);
    for (const r of RESOURCES) next.bank[r] += action.resources[r];
    delete next.pendingDiscards[playerId];
    tally(next, playerId, 'cardsOut', 'discard', amount);
    if (!Object.keys(next.pendingDiscards).length) next.phase = afterDiscards(next);
    addLog(next, `${player.name} discarded ${amount} resources.`, {
      kind: 'discard',
      playerId,
      resources: action.resources,
    });
  },

  'move-robber'({ next, player, playerId, random }, action) {
    needPhase(next, 'robber');
    requireRule(legalMoves(next, playerId).robberHexes.includes(action.hexId), 'Move the robber to a different hex.');
    const pirate = boardIndex(next.board).hex.get(action.hexId)!.terrain === 'sea';
    bumpStat(next, playerId, 'robberMoves');
    if (pirate) next.pirate = action.hexId;
    else next.robber = action.hexId;
    next.stealHex = action.hexId;
    if (next.ck?.bishop && !pirate) {
      next.ck.bishop = false;
      addLog(next, `${player.name} moved the robber.`);
      for (const victim of stealTargets(next, playerId)) stealResource(next, playerId, victim, random, false);
      afterRobber(next);
      return;
    }
    const victims = stealTargets(next, playerId);
    if (victims.length) next.phase = 'steal';
    else afterRobber(next);
    addLog(next, `${player.name} moved the ${pirate ? 'pirate' : 'robber'}.`);
    if (victims.length === 1) stealResource(next, playerId, victims[0]!, random);
  },

  steal({ next, playerId, random }, action) {
    needPhase(next, 'steal');
    requireRule(
      legalMoves(next, playerId).stealTargets.includes(action.playerId),
      'Choose an opponent with resources bordering the robber.',
    );
    stealResource(next, playerId, action.playerId, random);
  },

  'build-road'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'free-roads', 'special-build');
    requireRule(
      legalMoves(next, playerId).roads.includes(action.edgeId),
      'Choose a connected, open road and make sure you can pay its cost.',
    );
    const paid = next.phase === 'free-roads' ? undefined : BUILD_COSTS.road;
    if (paid) pay(next, player, paid);
    placePiece(next, playerId, action.edgeId, 'road');
    tally(next, playerId, 'built', 'road');
    addLog(next, `${player.name} built a road.`, {
      kind: 'build',
      playerId,
      piece: 'road',
      at: action.edgeId,
      ...(paid && { paid }),
    });
    if (next.phase === 'free-roads') afterFreePiece(next, playerId);
    revealFog(next, action.edgeId, playerId);
  },

  'build-settlement'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(
      legalMoves(next, playerId).settlements.includes(action.vertexId),
      'Choose a legal settlement connected to your road and make sure you can pay its cost.',
    );
    pay(next, player, BUILD_COSTS.settlement);
    next.buildings[action.vertexId] = { playerId, kind: 'settlement' };
    tally(next, playerId, 'built', 'settlement');
    addLog(next, `${player.name} founded a settlement.`, {
      kind: 'build',
      playerId,
      piece: 'settlement',
      paid: BUILD_COSTS.settlement,
      at: action.vertexId,
    });
    visitIsland(next, playerId, action.vertexId, false);
    clearPaths(next, playerId);
  },

  'build-city'({ next, player, playerId }, action) {
    needPhase(next, 'build', 'special-build');
    requireRule(
      legalMoves(next, playerId).cities.includes(action.vertexId),
      'Upgrade one of your settlements and make sure you can pay its cost.',
    );
    pay(next, player, BUILD_COSTS.city);
    next.buildings[action.vertexId] = { playerId, kind: 'city' };
    tally(next, playerId, 'built', 'city');
    addLog(next, `${player.name} upgraded a settlement to a city.`, {
      kind: 'build',
      playerId,
      piece: 'city',
      paid: BUILD_COSTS.city,
      at: action.vertexId,
    });
    clearPaths(next, playerId);
  },

  'finish-free-roads'({ next, player }) {
    needPhase(next, 'free-roads');
    finishFreeRoads(next);
    addLog(next, `${player.name} finished Road Building.`);
  },

  /** Off-turn, five or more players: ask to build once this turn ends. Each player may ask once per turn. */
  'request-special-build'({ next, player, playerId }) {
    requireRule(isLargeGame(next.players.length), 'Special building is for five or more players.');
    requireRule(
      !['lobby', 'finished', 'setup-settlement', 'setup-road'].includes(next.phase),
      'That action is not available right now.',
    );
    requireRule(next.players[next.turnIndex]?.id !== playerId, 'It is your turn.');
    requireRule(next.specialBuilder !== playerId, 'You are building now.');
    requireRule(!next.specialAsked.includes(playerId), 'You already asked to build this turn.');
    next.specialAsked.push(playerId);
    next.specialQueue.push(playerId);
    sortSpecialQueue(next);
    addLog(next, `${player.name} wants to build after this turn.`);
  },

  /** Leave the special build line. Asking again is allowed, in case of a change of mind. */
  'cancel-special-build'({ next, player, playerId }) {
    requireRule(next.specialQueue.includes(playerId), 'You are not in line to build.');
    next.specialQueue = next.specialQueue.filter(id => id !== playerId);
    next.specialAsked = next.specialAsked.filter(id => id !== playerId);
    addLog(next, `${player.name} no longer wants to build after this turn.`);
  },

  /**
   * Any other player may add time for the people choosing, without a vote: the person moving, or,
   * while the turn clock holds, those discarding or picking cards on their own short clock.
   */
  'give-time'({ next, player, playerId }) {
    const activeId = getActivePlayerId(next);
    requireRule(canGiveTime(next, activeId, playerId), 'You can’t give time right now.');
    const added = TUNING.giveTimeSeconds * 1000;
    const choice = CHOICE_CLOCKS[next.phase as keyof typeof CHOICE_CLOCKS];
    if (next.phase === 'candy') shiftCandyClocks(next, added);
    else if (choice) next[choice]! += added;
    else {
      next.turnDeadline! += added;
      if (next.robberDeadline !== null) next.robberDeadline += added;
    }
    const names = timedChoosers(next, activeId).map(id => next.players.find(p => p.id === id)!.name);
    addLog(next, `${player.name} gave ${listNames(names)} ${TUNING.giveTimeSeconds} seconds.`);
  },

  /**
   * The roller stops the auto-roll while deciding whether to play a card first, and starts it again
   * (with what was left, but never under a few seconds) after deciding not to.
   */
  'hold-roll'({ next, now }, action) {
    needPhase(next, 'roll');
    if (action.held && next.rollDeadline !== null) {
      next.rollHeldMs = Math.max(0, next.rollDeadline - now);
      next.rollDeadline = null;
    } else if (!action.held && next.rollHeldMs !== null) {
      next.rollDeadline = now + Math.max(next.rollHeldMs, ROLL_RESUME_MS);
      next.rollHeldMs = null;
    }
  },

  /** Ends a turn, or one player's part of the special build phase. */
  'end-turn'({ next, player }) {
    needPhase(next, 'build', 'special-build');
    if (next.phase === 'build') addLog(next, `${player.name} ended their turn.`);
    next.tradeOffers = [];
    const builder = nextSpecialBuilder(next);
    if (builder) {
      next.phase = 'special-build';
      next.specialBuilder = builder;
      return;
    }
    next.specialBuilder = null;
    next.specialQueue = [];
    next.specialAsked = [];
    next.turnIndex = (next.turnIndex + 1) % next.players.length;
    // A new turn of your own gives back the special-build trade.
    const starting = next.players[next.turnIndex]!.id;
    next.specialTraded = next.specialTraded.filter(id => id !== starting);
    next.specialPlayed = next.specialPlayed.filter(id => id !== starting);
    next.turn++;
    next.dice = null;
    next.phase = 'roll';
    next.developmentPlayed = false;
    endKnightsTurn(next);
    next.shipsBuilt = [];
    next.shipMoved = false;
  },
};
