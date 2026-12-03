import { MAX_PLAYERS, VICTORY_POINT_RANGE, validCatastrophe, validReward } from '../settings';
import {
  CLASSIC_RESOURCES,
  type ClassicResource,
  SEA_TERRAINS,
  type Terrain,
  TILE_RESOURCES,
  type TileResource,
} from '../types';
import { NUMBER_LEVELS } from './balance';
import { parseCandyRoutes } from './candy-train';
import { DEFAULT_SETUP, PIECE_LIMITS, SPECIAL_LIMITS, SUPPLY_LIMITS, type SupplyKind } from './special';
import { keptSplit } from './split';
import {
  type BoardCategory,
  type BoardDesign,
  type BoardLabel,
  type BoardVersion,
  type DesignHarbor,
  type DesignKind,
  type DesignTile,
  EXPANSIONS,
  type Expansion,
  type FillKind,
  type FogKind,
  type FogMix,
  type LandMix,
  type LinkRule,
  type Milestone,
  NUMBER_KINDS,
  type NumberLevels,
  PIECE_KINDS,
  type PieceSupply,
  type Pool,
  type RouteGoal,
  type RouteZones,
  type SetupPiece,
} from './types';

/** Limits that keep a board small enough to send and to play within the server's CPU budget. */
export const DESIGN_LIMITS = {
  tiles: 260,
  harbors: 60,
  coordinate: 24,
  categories: 24,
  boards: 120,
  labels: 6,
  libraryLabels: 24,
} as const;
/** Most of the sea that random icebergs may cover. */
export const ICEBERG_MAX_PERCENT = 50;
export const DESIGN_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
export const LINK_LETTERS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';

const KINDS: DesignKind[] = [...TILE_RESOURCES, 'desert', ...SEA_TERRAINS, 'land'];
const FILL_KINDS: FillKind[] = [...TILE_RESOURCES, 'desert', 'gold', 'jungle', 'volcano', 'iceberg'];
const FOG_KINDS: FogKind[] = ['sea', ...TILE_RESOURCES, 'desert', 'gold', 'jungle', 'volcano'];
/** Fog contents in the order the editor lists them. */
export const FOG_POOL_KINDS = FOG_KINDS;

/** A terrain mix: shares 0–20 in steps of 0.1 (icebergs: a whole percent of the sea). */
function parsePool(value: unknown, kinds: readonly string[]): Record<string, number> {
  if (!record(value)) return fail('Invalid terrain mix.');
  const pool: Record<string, number> = {};
  for (const [kind, weight] of Object.entries(value)) {
    // Shares may use one decimal place (the editor steps by 0.1).
    const tenths = typeof weight === 'number' ? weight * 10 : Number.NaN;
    if (kind === 'iceberg') {
      if (!int(weight, 0, ICEBERG_MAX_PERCENT)) fail(`Icebergs cover 0–${ICEBERG_MAX_PERCENT}% of the sea.`);
    } else if (!kinds.includes(kind) || !(tenths >= 0 && tenths <= 200) || Math.abs(tenths - Math.round(tenths)) > 1e-6)
      fail('Terrain mix values are 0–20, in steps of 0.1.');
    if ((weight as number) > 0) pool[kind] = weight as number;
  }
  return pool;
}

export class DesignError extends Error {}
const fail = (message: string): never => {
  throw new DesignError(message);
};
const record = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const int = (v: unknown, min: number, max: number) =>
  Number.isInteger(v) && (v as number) >= min && (v as number) <= max;
const text = (v: unknown, max: number, label: string) => {
  if (typeof v !== 'string' || v.trim().length > max || /[\p{Cc}<>]/u.test(v))
    fail(`${label} must be at most ${max} characters.`);
  return (v as string).trim();
};
const link = (v: unknown) => {
  if (v === undefined) return undefined;
  if (typeof v !== 'string' || v.length !== 1 || !LINK_LETTERS.includes(v)) fail('Links are single letters A–Z.');
  return v as string;
};
const cell = (v: unknown, label: string) => {
  if (v === null || v === undefined) return null;
  const c = DESIGN_LIMITS.coordinate;
  if (!record(v) || !int(v.q, -c, c) || !int(v.r, -c, c)) fail(`${label} is not a tile.`);
  return { q: (v as { q: number }).q, r: (v as { r: number }).r };
};

/** A fog island's mix: shares (or counts) of what fog may hide. */
function parseFogMix(value: unknown): FogMix {
  if (!record(value) || (value.exact !== undefined && typeof value.exact !== 'boolean'))
    return fail('Invalid fog mix.');
  const pool = parsePool(value.pool, FOG_KINDS) as FogMix['pool'];
  return value.exact ? { pool, exact: true } : { pool };
}

/** The terrains of a mix given as exact counts, each once. */
function parseExact(value: unknown): FillKind[] | undefined {
  if (value === undefined) return undefined;
  if (!Array.isArray(value) || !value.every(k => FILL_KINDS.includes(k))) return fail('Invalid exact counts.');
  return [...new Set(value as FillKind[])];
}

/** An island's own land mix (icebergs belong to the board's mix). */
function parseLandMix(value: unknown): LandMix {
  if (!record(value)) return fail('Invalid island mix.');
  const { iceberg: _sea, ...pool } = parsePool(value.pool, FILL_KINDS) as Pool;
  const exact = parseExact(value.exact);
  return exact?.length ? { pool, exact } : { pool };
}

function parseTile(v: unknown): DesignTile {
  const c = DESIGN_LIMITS.coordinate;
  if (!record(v) || !int(v.q, -c, c) || !int(v.r, -c, c)) fail('A tile is outside the editing area.');
  const t = v as Record<string, unknown>;
  if (!KINDS.includes(t.kind as DesignKind)) fail('A tile has an unknown terrain.');
  const tile: DesignTile = { q: t.q as number, r: t.r as number, kind: t.kind as DesignKind };
  if (t.number !== undefined) {
    if (!int(t.number, 2, 12) || t.number === 7) fail('Numbers run from 2 to 12, without 7.');
    tile.number = t.number as number;
  }
  if (t.pips !== undefined) {
    if (!Array.isArray(t.pips) || !t.pips.every(p => int(p, 1, 5))) fail('Number limits are 1 to 5 dots.');
    const pips = [...new Set(t.pips as number[])].sort();
    if (pips.length && pips.length < 5) tile.pips = pips;
  }
  const l = link(t.link);
  const notL = link(t.notLink);
  if (l && tile.kind !== 'sea' && tile.kind !== 'iceberg') tile.link = l;
  else if (notL && tile.kind === 'land') tile.notLink = notL;
  if (t.noSetup === true) tile.noSetup = true;
  if (t.bonus !== undefined) {
    if (!int(t.bonus, 1, 3)) fail('Island bonuses are 1 to 3 points.');
    tile.bonus = t.bonus as number;
  }
  if (t.numberLevels !== undefined) {
    const levels = parseNumberLevels(t.numberLevels);
    if (Object.keys(levels).length && (isLandKind(tile.kind) || tile.kind === 'fog')) tile.numberLevels = levels;
  }
  if (t.fogMix !== undefined && tile.kind === 'fog') tile.fogMix = parseFogMix(t.fogMix);
  if (t.landMix !== undefined && isLandKind(tile.kind)) tile.landMix = parseLandMix(t.landMix);
  if (t.split !== undefined) {
    if (t.split !== 'random' && !CLASSIC_RESOURCES.includes(t.split as ClassicResource))
      fail('A split tile’s second side is random or a base resource.');
    tile.split = t.split as DesignTile['split'];
  }
  return keptSplit(tile);
}

function parseHarbor(v: unknown): DesignHarbor {
  const c = DESIGN_LIMITS.coordinate;
  if (!record(v) || !int(v.q, -c, c) || !int(v.r, -c, c) || !int(v.side, 0, 5)) fail('A harbor is not on a tile edge.');
  const h = v as Record<string, unknown>;
  if (h.kind !== 'any' && h.kind !== 'random' && !TILE_RESOURCES.includes(h.kind as TileResource))
    fail('A harbor has an unknown kind.');
  const harbor: DesignHarbor = {
    q: h.q as number,
    r: h.r as number,
    side: h.side as number,
    kind: h.kind as DesignHarbor['kind'],
  };
  const l = link(h.link);
  const notL = link(h.notLink);
  if (l && harbor.kind !== 'any') harbor.link = l;
  else if (notL && harbor.kind === 'random') harbor.notLink = notL;
  return harbor;
}

const isLandKind = (kind: DesignKind) => kind !== 'sea' && kind !== 'iceberg' && kind !== 'fog';

/** Number levels per terrain, zeros dropped. */
function parseNumberLevels(value: unknown): NumberLevels {
  if (!record(value)) return fail('Invalid number levels.');
  const levels: NumberLevels = {};
  for (const [kind, level] of Object.entries(value)) {
    if (!NUMBER_KINDS.includes(kind as FillKind) || !int(level, -NUMBER_LEVELS, NUMBER_LEVELS))
      fail(`Number levels run from -${NUMBER_LEVELS} to ${NUMBER_LEVELS}.`);
    if (level) levels[kind as FillKind] = level as number;
  }
  return levels;
}

/** Check an untrusted design (from the editor) and return a clean copy, or throw DesignError. */
export function parseDesign(value: unknown, categoryIds: string[]): BoardDesign {
  if (!record(value)) return fail('Invalid board.');
  if (typeof value.id !== 'string' || !DESIGN_ID.test(value.id)) fail('Invalid board id.');
  const name = text(value.name, 40, 'Name');
  if (!name) fail('Give the board a name.');
  if (typeof value.categoryId !== 'string' || !categoryIds.includes(value.categoryId)) fail('Choose a category.');
  const layout = parseLayout(value);
  const pool = parsePool(value.pool, FILL_KINDS) as Pool;
  const exactMix: Record<string, FillKind[]> = {};
  if (value.exactMix !== undefined) {
    if (!record(value.exactMix)) fail('Invalid exact counts.');
    for (const [key, kinds] of Object.entries(value.exactMix as Record<string, unknown>)) {
      if (key !== '') fail('Invalid exact counts.');
      const exact = parseExact(kinds);
      if (exact?.length) exactMix[key] = exact;
    }
  }
  const exclude = value.harborExclude;
  if (!Array.isArray(exclude) || !exclude.every(r => r === 'any' || TILE_RESOURCES.includes(r)))
    fail('Invalid harbor exclusions.');
  if (value.swapNumbers !== undefined && typeof value.swapNumbers !== 'boolean') fail('Invalid number swap setting.');
  if (value.noTwoTwelve !== undefined && typeof value.noTwoTwelve !== 'boolean') fail('Invalid 2 and 12 setting.');
  // "5–6 players" was once an expansion; the player count now decides it.
  const expansions = Array.isArray(value.expansions)
    ? value.expansions.filter(e => e !== 'five-six')
    : value.expansions;
  if (
    expansions !== undefined &&
    (!Array.isArray(expansions) || !expansions.every(e => Object.hasOwn(EXPANSIONS, e as string)))
  )
    fail('Unknown expansion.');
  const linkRules = value.linkRules === undefined ? [] : parseLinkRules(value.linkRules);
  if (value.versions !== undefined && (!Array.isArray(value.versions) || value.versions.length > 4))
    fail('A board has at most four versions.');
  const versions = ((value.versions as unknown[] | undefined) ?? []).map(v => parseLayout(record(v) ? v : {}));
  return {
    id: value.id as string,
    name,
    categoryId: value.categoryId as string,
    description: text(value.description ?? '', 120, 'Description'),
    ...parseLabels(value.labels),
    ...layout,
    pool,
    ...(Object.keys(exactMix).length ? { exactMix } : {}),
    harborExclude: [...new Set(exclude as BoardDesign['harborExclude'])],
    ...(value.swapNumbers ? { swapNumbers: true } : {}),
    ...(value.noTwoTwelve ? { noTwoTwelve: true } : {}),
    ...(expansions ? { expansions: [...new Set(expansions as Expansion[])] } : {}),
    ...(linkRules.length ? { linkRules } : {}),
    ...parseSpecial(value),
    ...(versions.length ? { versions } : {}),
    // A picked picture whose layout's players changed since falls back to the default.
    ...([layout, ...versions].some(l => l.players.min === value.thumbnail)
      ? { thumbnail: value.thumbnail as number }
      : {}),
    updatedAt: 0,
  };
}

/** A board's label ids: distinct, at most `DESIGN_LIMITS.labels`. Which exist is the library's to check. */
export function parseLabelIds(value: unknown): string[] {
  if (!Array.isArray(value) || value.length > DESIGN_LIMITS.labels)
    fail(`A board has at most ${DESIGN_LIMITS.labels} labels.`);
  return [...new Set((value as unknown[]).map(v => text(v, 40, 'A label')).filter(Boolean))];
}

function parseLabels(value: unknown): Pick<BoardDesign, 'labels'> {
  if (value === undefined) return {};
  const labels = parseLabelIds(value);
  return labels.length ? { labels } : {};
}

/** The parts a version for other player counts can change: players, points, tiles, harbors, starts, extra pieces. */
function parseLayout(value: Record<string, unknown>): BoardVersion {
  const players = value.players as Record<string, unknown>;
  if (
    !record(players) ||
    !int(players.min, 2, MAX_PLAYERS) ||
    !int(players.max, 2, MAX_PLAYERS) ||
    (players.min as number) > (players.max as number)
  )
    fail(`Players must be a range within 2–${MAX_PLAYERS}.`);
  if (!int(value.victoryPoints, VICTORY_POINT_RANGE.min, VICTORY_POINT_RANGE.max))
    fail(`Points to win must be ${VICTORY_POINT_RANGE.min}–${VICTORY_POINT_RANGE.max}.`);
  if (!Array.isArray(value.tiles) || value.tiles.length < 1 || value.tiles.length > DESIGN_LIMITS.tiles)
    fail(`Use 1–${DESIGN_LIMITS.tiles} tiles.`);
  if (!Array.isArray(value.harbors) || value.harbors.length > DESIGN_LIMITS.harbors)
    fail(`Use at most ${DESIGN_LIMITS.harbors} harbors.`);
  const noStart = value.noStart ?? [];
  if (!Array.isArray(noStart) || noStart.length > 200 || !noStart.every(k => typeof k === 'string' && CORNER.test(k)))
    fail('Invalid no-start corners.');
  const tiles = (value.tiles as unknown[]).map(parseTile);
  let candyRoutes: BoardDesign['candyRoutes'];
  if (value.candyRoutes !== undefined) {
    try {
      candyRoutes = parseCandyRoutes(value.candyRoutes, tiles);
    } catch (error) {
      fail((error as Error).message);
    }
  }
  return {
    ...(candyRoutes ? { candyRoutes } : {}),
    players: { min: players.min as number, max: players.max as number },
    victoryPoints: value.victoryPoints as number,
    tiles,
    harbors: (value.harbors as unknown[]).map(parseHarbor),
    robber: cell(value.robber, 'Robber start'),
    pirate: cell(value.pirate, 'Pirate start'),
    ...((noStart as string[]).length ? { noStart: [...new Set(noStart as string[])] } : {}),
    ...(value.routes === undefined ? {} : { routes: parseRoutes(value.routes) }),
    ...(value.pieceRewards === undefined ? {} : { pieceRewards: parseRewards(value.pieceRewards) }),
  };
}

/** Each player's pieces: counts in SUPPLY_LIMITS, with enough settlements and cities for setup. */
function parseSupply(value: unknown, setup: SetupPiece[]): PieceSupply {
  if (!record(value)) return fail('Invalid pieces.');
  const out: PieceSupply = {};
  for (const [kind, n] of Object.entries(value)) {
    // Boards saved while survey ships existed may still list them.
    if (kind === 'surveys') continue;
    const range = SUPPLY_LIMITS[kind as SupplyKind];
    if (!range || !int(n, range.min, range.max)) fail('Invalid pieces.');
    out[kind as SupplyKind] = n as number;
  }
  const needs = (piece: SetupPiece) => setup.filter(p => p === piece).length;
  if (
    (out.settlements ?? PIECE_LIMITS.settlements) < needs('settlement') ||
    (out.cities ?? PIECE_LIMITS.cities) < needs('city')
  )
    fail('Players need enough settlements and cities for setup.');
  return out;
}

const TILE_KEY = /^-?\d{1,2},-?\d{1,2}$/;

/** Routes: up to six, each with start, second, and finish areas of tile keys. */
function parseRoutes(value: unknown): RouteZones[] {
  if (!Array.isArray(value) || value.length > SPECIAL_LIMITS.routes)
    return fail(`A board has at most ${SPECIAL_LIMITS.routes} routes.`);
  const zone = (v: unknown) => {
    if (
      !Array.isArray(v) ||
      v.length > SPECIAL_LIMITS.routeTiles ||
      !v.every(k => typeof k === 'string' && TILE_KEY.test(k))
    )
      fail('Invalid route area.');
    return [...new Set(v as string[])];
  };
  return value.map(r => {
    if (!record(r)) return fail('Invalid route.');
    return { start: zone(r.start), next: zone(r.next), finish: zone(r.finish) };
  });
}

/** Extra pieces and catastrophes, in order. */
function parseRewards(value: unknown): Milestone[] {
  if (!Array.isArray(value) || value.length > SPECIAL_LIMITS.rewards) return fail('Invalid piece rewards.');
  return (value as unknown[]).map(r => {
    if (!record(r)) return fail('Invalid piece reward.');
    const known = ['points', 'burn', ...('burn' in r ? ['roads'] : PIECE_KINDS)];
    const milestone = Object.fromEntries(known.filter(k => r[k] !== undefined).map(k => [k, r[k]]));
    if (!validReward(milestone) && !validCatastrophe(milestone)) return fail('Invalid piece reward.');
    return milestone;
  });
}

/** Setup pieces and the route goal (board-wide special rules). */
function parseSpecial(value: Record<string, unknown>): Partial<BoardDesign> {
  const out: Partial<BoardDesign> = {};
  const { min, max } = SPECIAL_LIMITS.setupRounds;
  if (value.setupPieces !== undefined) {
    const pieces = value.setupPieces;
    if (
      !Array.isArray(pieces) ||
      pieces.length < min ||
      pieces.length > max ||
      !pieces.every(p => p === 'settlement' || p === 'city')
    )
      fail(`Setup has ${min}–${max} rounds of settlements or cities.`);
    out.setupPieces = pieces as SetupPiece[];
  }
  if (value.supply !== undefined) out.supply = parseSupply(value.supply, out.setupPieces ?? DEFAULT_SETUP);
  if (value.routeGoal !== undefined) {
    const goal = value.routeGoal;
    if (
      !record(goal) ||
      typeof goal.required !== 'boolean' ||
      !int(goal.points, 0, SPECIAL_LIMITS.routePoints) ||
      (goal.cross !== undefined && typeof goal.cross !== 'boolean')
    )
      return fail('Invalid route goal.');
    out.routeGoal = {
      required: goal.required,
      points: goal.points as number,
      ...(goal.cross ? { cross: true } : {}),
    } as RouteGoal;
  }
  return out;
}

const CORNER = /^-?\d{1,2},-?\d{1,2},[0-5]$/;

/** Rules between link letters: letters A–Z, terrains from the land mix, at most 20 rules. */
function parseLinkRules(value: unknown): LinkRule[] {
  if (!Array.isArray(value) || value.length > 20) return fail('Invalid link rules.');
  return value.map(rule => {
    if (!record(rule) || !Array.isArray(rule.links) || rule.links.length < 1 || rule.links.length > 26)
      return fail('Invalid link rule.');
    const links = [...new Set(rule.links.map(l => link(l)!))];
    if (rule.kind === 'distinct') return { kind: 'distinct', links };
    if (rule.kind !== 'in' || !Array.isArray(rule.terrains) || !rule.terrains.length) return fail('Invalid link rule.');
    if (!rule.terrains.every(t => FILL_KINDS.includes(t as FillKind) && t !== 'iceberg')) fail('Invalid link rule.');
    return { kind: 'in', links, terrains: [...new Set(rule.terrains as FillKind[])] };
  });
}

/** Check an untrusted category list, or throw DesignError. */
export function parseCategories(value: unknown): BoardCategory[] {
  if (!Array.isArray(value) || value.length < 1 || value.length > DESIGN_LIMITS.categories)
    fail(`Use 1–${DESIGN_LIMITS.categories} categories.`);
  const ids = new Set<string>();
  return (value as unknown[]).map(item => {
    if (!record(item) || typeof item.id !== 'string' || !DESIGN_ID.test(item.id) || ids.has(item.id))
      return fail('Invalid category id.');
    ids.add(item.id);
    const name = text(item.name, 32, 'Category name');
    if (!name) fail('Name every category.');
    if (typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color)) fail('Category colors are #rrggbb.');
    return { id: item.id, name, color: (item.color as string).toLowerCase() };
  });
}

/** The library's labels: distinct ids, a name, and a #rrggbb fill each. */
export function parseLabelList(value: unknown): BoardLabel[] {
  if (!Array.isArray(value) || value.length > DESIGN_LIMITS.libraryLabels)
    fail(`Use at most ${DESIGN_LIMITS.libraryLabels} labels.`);
  const ids = new Set<string>();
  return (value as unknown[]).map(item => {
    if (!record(item)) return fail('Invalid label.');
    const id = text(item.id, 40, 'A label id');
    if (!id || ids.has(id)) fail('Invalid label id.');
    ids.add(id);
    const name = text(item.name, 20, 'A label name');
    if (!name) fail('Name every label.');
    if (typeof item.color !== 'string' || !/^#[0-9a-f]{6}$/i.test(item.color)) fail('Label colors are #rrggbb.');
    return { id, name, color: (item.color as string).toLowerCase() };
  });
}

/** Terrains a tile can be set to in the editor (`land` = random). */
export const EDITOR_KINDS: DesignKind[] = KINDS;
export const POOL_KINDS: FillKind[] = FILL_KINDS;
export const isTerrain = (kind: DesignKind): kind is Terrain => kind !== 'land';
