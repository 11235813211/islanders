import type { ClassicResource, Terrain, TileResource } from '../types';

/**
 * A board as an editor saves it. `buildBoard` (generate.ts) turns a design into a playable
 * Board, filling anything left random with a balanced draw each time a game is set up.
 */

/** A tile in a design. `land` is filled with a random terrain from the design's pool. */
export type DesignKind = Terrain | 'land';
/** Terrains random land can become. */
export type FillKind = Exclude<Terrain, 'sea' | 'fog'>;
/** What a fog tile may turn out to be. */
export type FogKind = Exclude<FillKind, 'iceberg'> | 'sea';
export type Pool = Partial<Record<FillKind, number>>;

export interface DesignTile {
  q: number;
  r: number;
  kind: DesignKind;
  /** Fixed number token. Absent on a producing tile means a balanced random number. */
  number?: number;
  /** Dot counts (1–5) a random number here may have; absent means any. */
  pips?: number[];
  /** Tiles and harbors sharing a letter get the same resource. Only random land is linked. */
  link?: string;
  /** "Not A": any resource but the one the tiles and harbors linked to this letter get. Random only. */
  notLink?: string;
  /** No setup settlement may touch this tile's island. */
  noSetup?: boolean;
  /** Victory points for each player who first settles this tile's island. */
  bonus?: number;
  /** How rich random numbers are on this tile's island, per terrain (see NumberLevels). Every tile of an island carries the same. */
  numberLevels?: NumberLevels;
  /** What this fog tile's island may hide (see shared/maps/fog.ts). Every tile of a fog island carries the same. */
  fogMix?: FogMix;
  /** The mix this tile's island draws its random land from (see shared/maps/land-mix.ts). Every tile of the island carries the same. */
  landMix?: LandMix;
  /** A split tile: it also pays this resource (random: one unlike its own each game). See shared/maps/split.ts. */
  split?: ClassicResource | 'random';
}

/** An island's own random-land mix: shares of each terrain, with `exact` terrains as exact counts. */
export interface LandMix {
  pool: Pool;
  exact?: FillKind[];
}

/** What a fog island may hide: shares of each kind, or with `exact`, how many of each. */
export interface FogMix {
  pool: Partial<Record<FogKind, number>>;
  exact?: boolean;
}

/**
 * Per terrain, -NUMBER_LEVELS (only 2, 3, 11 and 12) to NUMBER_LEVELS (only 6 and 8); the steps
 * between shift the usual mix toward those. Absent or 0 is the usual mix.
 */
export type NumberLevels = Partial<Record<FillKind, number>>;
/** Terrains that take random numbers, in the order the editor lists them. */
export const NUMBER_KINDS: FillKind[] = [
  'wood',
  'sheep',
  'wheat',
  'brick',
  'ore',
  'lodestone',
  'gold',
  'jungle',
  'volcano',
];

/** A harbor on side `side` (0–5, see SIDE_DIRECTIONS) of land tile (q, r). */
export interface DesignHarbor {
  q: number;
  r: number;
  side: number;
  kind: TileResource | 'any' | 'random';
  /** Same resource as the tiles with this letter. Only random harbors are linked. */
  link?: string;
  /** Any resource but the one linked to this letter. */
  notLink?: string;
}

/**
 * A rule over link letters: `in` keeps every listed letter to the given terrains ("B, C both in
 * mountains or hills"); `distinct` gives the listed letters different terrains ("A, B, C distinct").
 */
export type LinkRule = { kind: 'in'; links: string[]; terrains: FillKind[] } | { kind: 'distinct'; links: string[] };

/** What a player places in one setup round. */
export type SetupPiece = 'settlement' | 'city';

/** Pieces a reward may add. Ships need Seafarers, relays (lookouts) Cartographers, and the last two Cities & Knights. */
export const PIECE_KINDS = ['settlements', 'cities', 'roads', 'ships', 'relays', 'walls', 'knights'] as const;

/** What milestones share: the points they come at. */
interface MilestoneAt {
  points: number;
}

/** Pieces added to a player's supply the first time their public points reach `points`. */
export interface PieceReward extends MilestoneAt {
  settlements: number;
  cities: number;
  roads: number;
  /** Ships added. Absent (older rewards): as many as `roads`. */
  ships?: number;
  relays?: number;
  /** City walls, and knights of each rank. */
  walls?: number;
  knights?: number;
}

/** What a catastrophe burns: a city to a settlement, a whole city, a settlement, or (either) a settlement or a city to one. */
export type BurnKind = 'downgrade' | 'city' | 'settlement' | 'either';

/** A building of the player's choice burns; `roads`: one that is gone takes the roads touching it. */
export interface Catastrophe extends MilestoneAt {
  burn: BurnKind;
  roads?: true;
}
export type Milestone = PieceReward | Catastrophe;

/** How many of each piece a player has in all; absent kinds keep the usual count (PIECE_LIMITS). */
export type PieceSupply = Partial<Record<'settlements' | 'cities' | 'roads' | 'ships' | 'relays', number>>;

/**
 * One route, as tile keys (`q,r`). A player's starting settlements must include one touching
 * `start` and another touching `next`; that player must then build in `finish` (the finish line).
 */
export interface RouteZones {
  start: string[];
  next: string[];
  finish: string[];
}
export type RouteZone = keyof RouteZones;

/**
 * Finishing a route: `required` to win, and worth `points` (0–5) either way. `cross`: players on
 * different routes may build roads and ships through each other (see shared/crossings.ts).
 */
export interface RouteGoal {
  required: boolean;
  points: number;
  cross?: boolean;
}

/** A board's special rules as the game plays them, carried on the built Board (absent parts: usual rules). */
export interface BoardRules {
  setup?: SetupPiece[];
  /** In the order they happen (milestonesInOrder). */
  rewards?: Milestone[];
  routes?: RouteZones[];
  routeGoal?: RouteGoal;
  supply?: PieceSupply;
}

/** One corner of a tile, as the editor stores it: tile `q,r` and corner 0–5 (see Hex.vertexIds). */
export type CornerKey = string;

/** A candy train's track (Christmas Candy rooms): ordered adjacent corners from the start station. */
export interface CandyRoute {
  corners: CornerKey[];
  /** Which side of the directed route the rails sit on, leaving road edges clear. */
  side: 1 | -1;
  /** Dots (1–5) of the roll that loads the train, drawn each game from the two with that many;
   * absent is 4 (a 5 or a 9). */
  dots?: number;
  /** The exact roll that loads the train, when the map sets one (one of the two with `dots` dots). */
  roll?: number;
}

/** What a board's version for some player counts replaces; everything else is shared. */
export const VERSION_FIELDS = [
  'players',
  'victoryPoints',
  'tiles',
  'harbors',
  'robber',
  'pirate',
  'noStart',
  'routes',
  'candyRoutes',
  'pieceRewards',
] as const;
export type BoardVersion = Pick<BoardDesign, (typeof VERSION_FIELDS)[number]>;

export interface BoardDesign {
  /** Candy train tracks, per layout; played only in Christmas Candy rooms (see maps/candy-board.ts). */
  candyRoutes?: CandyRoute[];
  id: string;
  name: string;
  categoryId: string;
  /** One line shown under the name in the map picker. */
  description: string;
  /** Ids of the library's labels it carries. The map picker hides a board once all of its labels are turned off. */
  labels?: string[];
  players: { min: number; max: number };
  victoryPoints: number;
  tiles: DesignTile[];
  harbors: DesignHarbor[];
  /** Starting tiles. Robber defaults to a desert; the pirate starts off the board when unset. */
  robber: { q: number; r: number } | null;
  pirate: { q: number; r: number } | null;
  /**
   * Relative share of each terrain when filling random land. Missing or 0 means never.
   * `iceberg` is different: the percent of sea tiles that become icebergs.
   */
  pool: Partial<Record<FillKind, number>>;
  /** Kinds random harbors never become (the editor shows the rest as what they can give). */
  harborExclude: (TileResource | 'any')[];
  /**
   * Each game, numbers swap with their equal-odds partner (2↔12, 3↔11, 4↔10, 5↔9, 6↔8), half
   * each way, so a board with set numbers plays differently with the same odds.
   */
  swapNumbers?: boolean;
  /**
   * Terrains the board's mix gives an exact count of (its value, rounded) instead of a share, under
   * the key ''. The other terrains share the rest of the tiles. Island mixes hold their own.
   */
  exactMix?: Record<string, FillKind[]>;
  /** Random numbers are never 2 or 12 (set numbers and dot limits still may be). */
  noTwoTwelve?: boolean;
  /** Expansions whose rules or pieces the board needs. Absent: Seafarers when it has sea (see boardExpansions). */
  expansions?: Expansion[];
  /** Rules between link letters (all must hold when random land is drawn). */
  linkRules?: LinkRule[];
  /** Corners where no starting settlement may go, beyond closed islands. */
  noStart?: CornerKey[];
  /** What each player places in each setup round (2–4 rounds). Absent: two settlements. */
  setupPieces?: SetupPiece[];
  /**
   * Extra pieces and catastrophes at some points, in order for the same points (see maps/milestones.ts).
   * Each version has its own (empty: none); boards saved before that share the main layout's.
   */
  pieceRewards?: Milestone[];
  /** Routes players are held to (see RouteZones). Tile-based, so each version has its own. */
  routes?: RouteZones[];
  /** Whether finishing a route is needed to win, and the points it gives. Absent: 2 bonus points. */
  routeGoal?: RouteGoal;
  /** Other layouts of this board for other player counts (the first whose range fits is played). */
  versions?: BoardVersion[];
  /** The fewest players of the layout the map browser shows as this board's picture (absent: see thumbnailLayout). */
  thumbnail?: number;
  /** Each player's pieces, where they differ from the usual 5 settlements, 4 cities, 15 roads, 15 ships. */
  supply?: PieceSupply;
  updatedAt: number;
}

/** The layout to play with `players` seated: the first version made for that count, or the board itself. */
export function designFor(design: BoardDesign, players: number): BoardDesign {
  const version = design.versions?.find(v => players >= v.players.min && players <= v.players.max);
  return version ? { ...design, ...version, candyRoutes: version.candyRoutes ?? [] } : design;
}

/** "3–4", or "3" when the range is one number. */
export const playerRange = (p: { min: number; max: number }): string =>
  p.min === p.max ? `${p.min}` : `${p.min}–${p.max}`;

/** Every player count the board (or one of its versions) is made for, fewest players first. */
export function playerRanges(design: Pick<BoardDesign, 'players' | 'versions'>): { min: number; max: number }[] {
  return [design.players, ...(design.versions ?? []).map(v => v.players)].sort((a, b) => a.min - b.min);
}

/** The board and each of its versions as a whole design to show or play, fewest players first. */
export function layoutsOf(design: BoardDesign): BoardDesign[] {
  const versions = (design.versions ?? []).map(version => ({
    ...design,
    ...version,
    candyRoutes: version.candyRoutes ?? [],
  }));
  return [design, ...versions].sort((a, b) => a.players.min - b.players.min);
}

/** The layout the map browser pictures a board by: the one the editor picked, else the one for 3 players (or nearest). */
export function thumbnailLayout(design: BoardDesign): BoardDesign {
  const layouts = layoutsOf(design);
  const picked = layouts.find(l => l.players.min === design.thumbnail);
  if (picked) return picked;
  const distance = (l: BoardDesign) => (3 < l.players.min ? l.players.min - 3 : Math.max(0, 3 - l.players.max));
  return layouts.reduce((best, l) => (distance(l) < distance(best) ? l : best));
}

/** Expansions a board can say it needs, in the order the picker lists them. */
export const EXPANSIONS = {
  seafarers: 'Seafarers',
  'cities-knights': 'Cities & Knights',
  'traders-barbarians': 'Traders & Barbarians',
  'explorers-pirates': 'Explorers & Pirates',
  cartographers: 'Cartographers',
} as const;
export type Expansion = keyof typeof EXPANSIONS;

/**
 * The expansions a board needs: what its editor chose, or Seafarers when ships are needed to play it.
 * Lodestone, set or in a random mix, always brings Cartographers.
 */
export function boardExpansions(
  design: Pick<BoardDesign, 'expansions' | 'tiles'> & Partial<Pick<BoardDesign, 'pool'>>,
): Expansion[] {
  const chosen = design.expansions ?? (needsShips(design.tiles) ? ['seafarers'] : []);
  const lodestone =
    design.tiles.some(t => t.kind === 'lodestone' || (t.landMix?.pool.lodestone ?? 0) > 0) ||
    (design.pool?.lodestone ?? 0) > 0;
  return lodestone && !chosen.includes('cartographers') ? [...chosen, 'cartographers'] : chosen;
}

/**
 * Ships (and so the pirate) are needed only when some land is out of reach by road: the land is
 * split into more than one island, or fog hides tiles to explore. One island ringed by sea isn't.
 */
function needsShips(tiles: Pick<DesignTile, 'q' | 'r' | 'kind'>[]): boolean {
  if (!tiles.some(t => t.kind === 'sea')) return false;
  if (tiles.some(t => t.kind === 'fog')) return true;
  const land = new Set(tiles.filter(t => t.kind !== 'sea').map(t => tileKey(t.q, t.r)));
  const [first] = land;
  if (!first) return false;
  const reached = new Set([first]);
  const queue = [first];
  while (queue.length) {
    const [q, r] = queue.pop()!.split(',').map(Number) as [number, number];
    for (const [dq, dr] of SIDE_DIRECTIONS) {
      const key = tileKey(q + dq, r + dr);
      if (land.has(key) && !reached.has(key)) {
        reached.add(key);
        queue.push(key);
      }
    }
  }
  return reached.size < land.size;
}

/** The Fog Islands stack: two sea, two gold, and eight land tiles. */
export const FOG_POOL: Partial<Record<FogKind, number>> = {
  sea: 2,
  gold: 2,
  wheat: 2,
  brick: 2,
  ore: 2,
  sheep: 1,
  wood: 1,
};

/** Random-land presets for the editor: shares per terrain (iceberg is a percent of sea). */
export const POOL_PRESETS: Record<'base' | 'tropic' | 'polar' | 'all', Partial<Record<FillKind, number>>> = {
  base: { wood: 4, sheep: 4, wheat: 4, brick: 3, ore: 3, desert: 1 },
  tropic: { wood: 4, sheep: 3, wheat: 4, brick: 3, ore: 3, gold: 1, jungle: 2, volcano: 1 },
  polar: { wood: 4, sheep: 4, wheat: 4, brick: 3, ore: 3, desert: 1, iceberg: 10 },
  all: { wood: 4, sheep: 3, wheat: 4, brick: 3, ore: 3, desert: 1, gold: 1, jungle: 2, volcano: 1, iceberg: 8 },
};

export interface BoardCategory {
  id: string;
  name: string;
  /** Hex color used for the category's label and card edges. */
  color: string;
}

/** A custom label boards can carry, shown as a filled tab on their cards. */
export interface BoardLabel {
  id: string;
  name: string;
  /** Fill color, #rrggbb. */
  color: string;
}

/** Everything the map picker and editor show. Boards are listed in array order. */
export interface BoardLibrary {
  categories: BoardCategory[];
  boards: BoardDesign[];
  /** Custom labels (absent: none). */
  labels?: BoardLabel[];
}

/** The base game's terrain mix (19 tiles). Random land uses it unless a design changes it. */
export const BASE_POOL: Partial<Record<FillKind, number>> = {
  wood: 4,
  sheep: 4,
  wheat: 4,
  brick: 3,
  ore: 3,
  desert: 1,
};

/** Axial neighbor across side k of a hex (side k joins corners k and k+1). */
export const SIDE_DIRECTIONS: readonly [number, number][] = [
  [0, 1],
  [-1, 1],
  [-1, 0],
  [0, -1],
  [1, -1],
  [1, 0],
];

export const tileKey = (q: number, r: number) => `${q},${r}`;
