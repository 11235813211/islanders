import { type IslandSize, islandSize } from '../board';
import { isPath, scoutRules } from '../cartographers';
import { copyData } from '../copy';
import { ownEdges } from '../crossings';
import { KNIGHTS_LIMITS } from '../knights';
import { rewardTotals } from '../maps/milestones';
import { PIECE_LIMITS } from '../maps/special';

export { PIECE_LIMITS };

import { type BoardDesign, boardExpansions } from '../maps/types';
import { boardIndex } from '../seafaring';
import { DISCOVERY_RULES } from '../settings';
import {
  type GameAction,
  type GameEvent,
  type GameState,
  type Player,
  type PlayerStats,
  RESOURCES,
  type ResourceBag,
  type Tradable,
  type TradeBag,
} from '../types';

/** Thrown for any rejected command. The message is shown to the player. */
export class GameError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GameError';
  }
}

export function requireRule(condition: unknown, message: string): asserts condition {
  if (!condition) throw new GameError(message);
}

export const emptyBag = (): ResourceBag => ({
  wood: 0,
  brick: 0,
  sheep: 0,
  wheat: 0,
  ore: 0,
  lodestone: 0,
  paper: 0,
  cloth: 0,
  coin: 0,
});
export const resourceCount = (bag: ResourceBag): number => RESOURCES.reduce((sum, resource) => sum + bag[resource], 0);
/** Cards plus discoveries in a trade or discard bag. */
export const bagCount = (bag: TradeBag): number => resourceCount(bag) + (bag.discovery ?? 0);
/** What this room lets jungle discoveries do (see DISCOVERY_RULES). */
export const discoveryRule = (state: Pick<GameState, 'settings'>) =>
  DISCOVERY_RULES[state.settings.discoveries ?? 'kept'];
/** Cards that count toward the discard limit on a 7 (from the game, or a player's own view). */
export const handSize = (
  state: Pick<GameState, 'settings'>,
  player: Pick<Player, 'resources' | 'discoveries'>,
): number => resourceCount(player.resources) + (discoveryRule(state).inHand ? player.discoveries : 0);
/** How many of `item` a player holds. */
export const holding = (player: Player, item: Tradable): number =>
  item === 'discovery' ? player.discoveries : player.resources[item];
/** Add (or with a negative sign, remove) a bag to a player's hand. */
export function addBag(player: Player, bag: TradeBag, sign: 1 | -1 = 1): void {
  for (const r of RESOURCES) player.resources[r] += sign * bag[r];
  player.discoveries += sign * (bag.discovery ?? 0);
}
export const emptyStats = (): PlayerStats => ({
  cardsIn: {},
  cardsOut: {},
  produced: {},
  rolls: {},
  built: {},
  played: {},
  blocked: 0,
  robberMoves: 0,
  trades: 0,
  bankTrades: 0,
  erupted: 0,
});
export const emptyDiceCounts = (): Record<number, number> =>
  Object.fromEntries(Array.from({ length: 11 }, (_, index) => [index + 2, 0]));

export { MAX_PLAYERS } from '../settings';
/** Ships and the pirate are in play: the map has sea and the room plays Seafarers. */
export const seaRules = (state: Pick<GameState, 'board' | 'settings'>): boolean =>
  state.settings.seafarers !== false && boardIndex(state.board).seafaring;
/** Cartographers rules (lodestone, relay stations, charts, splits): the map asks for them. */
export const cartographersRules = (state: Pick<GameState, 'design'>): boolean =>
  !!state.design && boardExpansions(state.design).includes('cartographers');
/** Five or more players get a larger island, a bigger bank and deck, and a special build phase. */
export const isLargeGame = (players: number): boolean => players >= 5;
/** Seven and eight players: the huge island, and one bank trade between turns in the special build phase. */
export const isHugeGame = (players: number): boolean => players >= 7;
/**
 * Seven or eight players: whether the one building now may still make their one bank trade between
 * their own turns. Works on a state (builder = specialBuilder) or a view (builder = activePlayerId).
 */
export function specialTradeOpen(
  game: { phase: GameState['phase']; players: unknown[]; specialTraded: string[] },
  builderId: string | null,
  playerId: string,
): boolean {
  return (
    game.phase === 'special-build' &&
    isHugeGame(game.players.length) &&
    builderId === playerId &&
    !game.specialTraded.includes(playerId)
  );
}
/**
 * Seven or eight players: whether the one building now may still play their one development card
 * (not a knight) between their own turns.
 */
export function specialCardOpen(state: GameState, playerId: string): boolean {
  return (
    state.phase === 'special-build' &&
    isHugeGame(state.players.length) &&
    state.specialBuilder === playerId &&
    !state.specialPlayed.includes(playerId)
  );
}

/** Bank cards of each resource, commodity, and jungle discovery, by island. */
const SUPPLY: Record<IslandSize, { resource: number; commodity: number; discovery: number }> = {
  standard: { resource: 19, commodity: 12, discovery: 12 },
  large: { resource: 24, commodity: 15, discovery: 15 },
  huge: { resource: 30, commodity: 18, discovery: 18 },
};

/**
 * Cards of each kind in the bank: 19 resources, 24 with five or six players, 30 with seven or eight.
 * Lodestone only on Cartographers maps; commodities (12 / 15 / 18) only with Cities & Knights.
 */
export function bankFor(players: number, cartographers = false, knights = false): ResourceBag {
  const supply = SUPPLY[islandSize(players)];
  const n = supply.resource;
  const c = knights ? supply.commodity : 0;
  return {
    wood: n,
    brick: n,
    sheep: n,
    wheat: n,
    ore: n,
    lodestone: cartographers ? n : 0,
    paper: c,
    cloth: c,
    coin: c,
  };
}
/**
 * Jungle discoveries in the supply at the start: 12, grown with the table by about the same share as
 * the resource bank (15 for 5–6 players, 18 for 7–8).
 */
export function discoverySupply(players: number): number {
  return SUPPLY[islandSize(players)].discovery;
}
/** Discoveries still in the supply: the total less what players hold (spent ones come back). */
export function discoveriesLeft(state: Pick<GameState, 'players'>): number {
  return Math.max(0, discoverySupply(state.players.length) - state.players.reduce((n, p) => n + p.discoveries, 0));
}
export const BUILD_COSTS: Record<
  | 'road'
  | 'ship'
  | 'settlement'
  | 'city'
  | 'development'
  | 'relay'
  | 'peek'
  | 'chart'
  | 'split'
  | 'megacity'
  | 'survey'
  | 'path'
  | 'watchtower',
  ResourceBag
> = {
  road: { wood: 1, brick: 1, sheep: 0, wheat: 0, ore: 0, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
  ship: { wood: 1, brick: 0, sheep: 1, wheat: 0, ore: 0, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
  settlement: { wood: 1, brick: 1, sheep: 1, wheat: 1, ore: 0, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
  city: { wood: 0, brick: 0, sheep: 0, wheat: 2, ore: 3, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
  development: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 1, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
  relay: { wood: 1, brick: 0, sheep: 0, wheat: 1, ore: 0, lodestone: 1, paper: 0, cloth: 0, coin: 0 },
  /** Cartographers: a look under one fog tile, for your eyes only. */
  peek: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, lodestone: 1, paper: 0, cloth: 0, coin: 0 },
  /** Cartographers: one step toward 7 on any tile. */
  chart: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, lodestone: 1, paper: 0, cloth: 0, coin: 0 },
  /** Cartographers: the lodestone for a split; one card of the resource being added is paid too. */
  split: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, lodestone: 1, paper: 0, cloth: 0, coin: 0 },
  /** Cartographers: a city beside a tile with two or more numbers becomes a megacity. */
  megacity: { wood: 0, brick: 1, sheep: 0, wheat: 1, ore: 0, lodestone: 3, paper: 0, cloth: 0, coin: 0 },
  /** Variant 1: a one-time chart (chartCost picks between this and `chart`). */
  survey: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, lodestone: 3, paper: 0, cloth: 0, coin: 0 },
  /** Variant 1: a temporary road. */
  path: { wood: 0, brick: 0, sheep: 0, wheat: 0, ore: 0, lodestone: 1, paper: 0, cloth: 0, coin: 0 },
  /** Variant 1: a lookout becomes a watchtower. */
  watchtower: { wood: 0, brick: 0, sheep: 1, wheat: 1, ore: 0, lodestone: 2, paper: 0, cloth: 0, coin: 0 },
};

/** What charting a tile costs in this room's Cartographers variant. */
export const chartCost = (state: Pick<GameState, 'settings'>): ResourceBag =>
  scoutRules(state) ? BUILD_COSTS.survey : BUILD_COSTS.chart;

/** A player's supply: the map's (or the usual) pieces plus any its rewards gave them. */
export function pieceLimits(
  state: Pick<GameState, 'board' | 'peakPoints'> & Partial<Pick<GameState, 'pendingBurns'>>,
  playerId: string,
) {
  const waiting = state.pendingBurns?.find(b => b.playerId === playerId)?.index;
  const extra = rewardTotals(state.board.rules?.rewards, state.peakPoints?.[playerId] ?? 0, waiting);
  const base = { ...PIECE_LIMITS, ...state.board.rules?.supply };
  return {
    ...base,
    roads: base.roads + extra.roads,
    ships: base.ships + extra.ships,
    settlements: base.settlements + extra.settlements,
    cities: base.cities + extra.cities,
    relays: base.relays + extra.relays,
    walls: KNIGHTS_LIMITS.walls + extra.walls,
    knights: KNIGHTS_LIMITS.knightsPerLevel + extra.knights,
  };
}

/**
 * Copy a state for the next move. The board is shared, not copied: it changes only on rare moves
 * (fog, icebergs, lobby redraws), which call ownBoard first. Log, chat, and undo entries are never
 * changed once written, so only their lists are copied. Copying the board on every move was most
 * of the engine's CPU time.
 */
export function cloneState(state: GameState): GameState {
  const { board, log, chat, undoHistory, ...rest } = state;
  return { ...copyData(rest), board, log: [...log], chat: [...chat], undoHistory: [...undoHistory] };
}

/** Give `next` its own copy of the board before changing it in place (see cloneState). */
export function ownBoard(next: GameState): void {
  next.board = copyData(next.board);
}

/** Append a log line (capped at 60), optionally with a structured event. */
export function addLog(state: GameState, text: string, event?: GameEvent): void {
  state.log.push({ id: (state.log.at(-1)?.id ?? 0) + 1, text, turn: state.turn, ...(event ? { event } : {}) });
  if (state.log.length > 60) state.log = state.log.slice(-60);
}

type FlatStat = { [K in keyof PlayerStats]: PlayerStats[K] extends number ? K : never }[keyof PlayerStats];
type GroupStat = Exclude<keyof PlayerStats, FlatStat>;

/** Add to one of a player's single-number stats. */
export function bumpStat(state: GameState, playerId: string, key: FlatStat, amount = 1): void {
  state.stats[playerId] ??= emptyStats();
  state.stats[playerId][key] += amount;
}

/** Add to one entry of a player's grouped stats (cards in by source, rolls by total, …). */
export function tally<G extends GroupStat>(
  state: GameState,
  playerId: string,
  group: G,
  key: keyof PlayerStats[G] & (string | number),
  amount = 1,
): void {
  if (!amount) return;
  state.stats[playerId] ??= emptyStats();
  const counts = state.stats[playerId][group] as Record<string | number, number>;
  counts[key] = (counts[key] ?? 0) + amount;
}

export function getActivePlayerId(state: GameState): string | null {
  if (['lobby', 'pick-board', 'finished'].includes(state.phase)) return null;
  if (state.phase === 'setup-settlement' || state.phase === 'setup-road')
    return state.setupOrder[state.setupIndex] ?? null;
  if (state.phase === 'special-build') return state.specialBuilder;
  if (state.phase === 'catastrophe' && state.resumePhase === 'special-build') return state.specialBuilder;
  // Road Building played while special building.
  if (state.phase === 'free-roads' && state.resumePhase === 'special-build') return state.specialBuilder;
  return state.players[state.turnIndex]?.id ?? null;
}

/**
 * True when the latest undoable move passed play to someone else: ending a turn or a special
 * build, or a starting road that finished its actor's setup step.
 */
export function undoEndsTurn(state: GameState): boolean {
  const snapshot = state.undo?.snapshot;
  if (!snapshot) return false;
  if (snapshot.phase === 'setup-road' || snapshot.phase === 'setup-settlement')
    return snapshot.setupIndex !== state.setupIndex;
  return (
    (snapshot.phase === 'build' || snapshot.phase === 'special-build') &&
    (snapshot.turn !== state.turn || snapshot.specialBuilder !== state.specialBuilder)
  );
}

export const isHuman = (player: Player): boolean => !player.bot;
export const humanPlayers = (state: GameState): Player[] => state.players.filter(isHuman);

export function canAfford(player: Player, cost: TradeBag): boolean {
  return (
    RESOURCES.every(resource => player.resources[resource] >= cost[resource]) &&
    player.discoveries >= (cost.discovery ?? 0)
  );
}

/** Pay a build cost into the bank. */
export function pay(state: GameState, player: Player, cost: ResourceBag): void {
  requireRule(canAfford(player, cost), 'You do not have enough resources.');
  tally(state, player.id, 'cardsOut', 'build', resourceCount(cost));
  for (const resource of RESOURCES) {
    player.resources[resource] -= cost[resource];
    state.bank[resource] += cost[resource];
  }
}

export function pieceCounts(
  state: Pick<GameState, 'buildings' | 'roads' | 'ships' | 'relays'> & Partial<Pick<GameState, 'crossings' | 'paths'>>,
  playerId: string,
) {
  const buildings = Object.values(state.buildings).filter(building => building.playerId === playerId);
  const settlements = buildings.filter(building => building.kind === 'settlement').length;
  const cities = buildings.filter(building => building.kind === 'city').length;
  // Relay stations stand on road edges but don't use up a road.
  const relays = (state.relays ?? []).filter(id => state.roads[id] === playerId).length;
  // Neither do temporary paths.
  const paths = Object.keys(state.paths ?? {}).filter(id => isPath(state, playerId, id)).length;
  const roads = ownEdges(state, playerId, 'road').length - relays - paths;
  const ships = ownEdges(state, playerId, 'ship').length;
  return { settlements, cities, roads, ships, relays, points: settlements + cities * 2 };
}

/** Context passed to every action handler. `next` is a private clone the handler mutates. */
export interface ActionContext {
  state: GameState;
  next: GameState;
  playerId: string;
  player: Player;
  now: number;
  random: () => number;
  /** The design for a `choose-map` action, looked up by the server. */
  design?: BoardDesign;
}

/** One handler per action type, split across the engine modules and merged in apply.ts. */
export type Handlers = {
  [K in GameAction['type']]: (ctx: ActionContext, action: Extract<GameAction, { type: K }>) => void;
};

export function needPhase(next: GameState, ...phases: GameState['phase'][]): void {
  requireRule(phases.includes(next.phase), 'That action is not available right now.');
}
