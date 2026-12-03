import type { CartographersVariant } from './cartographers';
import type { KnightsState, KnightsView, Track } from './knights';
import type { BoardDesign, BoardRules, PieceReward } from './maps/types';
/**
 * Every card kind in a hand. Lodestone is only in play on Cartographers maps (see
 * cartographersRules); paper, cloth, and coin are Cities & Knights commodities (see knightsRules).
 */
export const RESOURCES = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'lodestone', 'paper', 'cloth', 'coin'] as const;
export type Resource = (typeof RESOURCES)[number];
/** The resources a tile can be (commodities never are). */
export const TILE_RESOURCES = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'lodestone'] as const;
export type TileResource = (typeof TILE_RESOURCES)[number];
export const isTileResource = (resource: string): resource is TileResource =>
  TILE_RESOURCES.includes(resource as TileResource);
/** Cities & Knights: what cities on forest, pasture, and mountains make besides their resource. */
export const COMMODITIES = ['paper', 'cloth', 'coin'] as const;
export type Commodity = (typeof COMMODITIES)[number];
/** The base game's five resources, for code that never meets lodestone (the trained bot's features). */
export const CLASSIC_RESOURCES = ['wood', 'brick', 'sheep', 'wheat', 'ore'] as const;
export type ClassicResource = (typeof CLASSIC_RESOURCES)[number];
export type ResourceBag = Record<Resource, number>;
/** Jungle discoveries, when room rules let them move like cards (see DISCOVERY_RULES). */
export type Tradable = Resource | 'discovery';
/** Resources plus, where the room allows it, jungle discoveries. */
export type TradeBag = ResourceBag & { discovery?: number };
/** How jungle discoveries behave. Defined with their labels in shared/settings.ts. */
export type DiscoveryRule = 'kept' | 'tradable' | 'card';
/**
 * Tiles added for sea maps. Sea and icebergs are water; fog is unexplored (its terrain is
 * revealed when a road or ship reaches one of its corners); the rest are land.
 */
export const SEA_TERRAINS = ['sea', 'gold', 'jungle', 'volcano', 'iceberg', 'fog'] as const;
export type SeaTerrain = (typeof SEA_TERRAINS)[number];
/** The base game's tiles. */
export type BaseTerrain = (typeof CLASSIC_RESOURCES)[number] | 'desert';
/** Every tile: base, lodestone (Cartographers), and sea-map tiles. */
export type Terrain = BaseTerrain | 'lodestone' | SeaTerrain;
export interface Hex {
  id: string;
  q: number;
  r: number;
  x: number;
  y: number;
  terrain: Terrain;
  number: number | null;
  /** Numbers charted onto the tile (Cartographers), after `number`. See hexNumbers. */
  extra?: number[];
  /** A split tile (the map's, or a Cartographers split) also pays this resource; whoever it pays picks either half. */
  split?: TileResource;
  /** Corner vertices in order: lower right, bottom, lower left, upper left, top, upper right. */
  vertexIds: string[];
  /** Land tiles on sea maps: which island (connected land) the tile belongs to. */
  island?: number;
  /** Victory points for settling this tile's island for the first time (sea maps). */
  bonus?: number;
  /** No setup settlements may touch this tile's island. */
  noSetup?: boolean;
}
/** Cards from split tiles: each of `count` is one of the two `options`. */
export interface SplitChoice {
  options: [Resource, Resource];
  count: number;
}
export interface Vertex {
  id: string;
  x: number;
  y: number;
  hexIds: string[];
  edgeIds: string[];
  /** The map marks this corner as no place for a starting settlement. */
  noSetup?: boolean;
}
export interface Edge {
  id: string;
  a: string;
  b: string;
}
export interface Harbor {
  id: string;
  edgeId: string;
  vertices: [string, string];
  resource: TileResource | 'any';
  x: number;
  y: number;
}
export interface Board {
  hexes: Hex[];
  vertices: Vertex[];
  edges: Edge[];
  harbors: Harbor[];
  /** The map's special rules (setup pieces, piece rewards, routes); absent on boards without any. */
  rules?: BoardRules;
  /** Christmas Candy: the candy trains drawn on this board, absent without the setting or routes. */
  trains?: CandyTrain[];
}
/** A candy train's track: corners in order from its start station, and the number that loads it. */
export interface CandyTrain {
  vertexIds: string[];
  number: number;
  /** Which side of the track the rails are drawn on (as the editor saved it). */
  side: 1 | -1;
  /**
   * More legs of the same train, in order (generated tracks): it goes into a tunnel at the end of
   * one leg and comes out at the start of the next. Picks run through every leg.
   */
  legs?: { vertexIds: string[]; side: 1 | -1 }[];
}
/** One loaded candy train: the cards on it and who picks, in order. */
export interface CandyCargo {
  /** Index into `board.trains`. */
  train: number;
  cards: ClassicResource[];
  /** One entry per pick (a city picks twice), from the start of the track to the end. */
  picks: { playerId: string; vertexId: string }[];
  /** When this train's next pick is made for whoever hasn't picked; null until its clock starts. */
  deadline: number | null;
}
export interface Building {
  playerId: string;
  kind: 'settlement' | 'city';
}
export const DEVELOPMENT_TYPES = ['knight', 'road-building', 'year-of-plenty', 'monopoly', 'victory-point'] as const;
export type DevelopmentType = (typeof DEVELOPMENT_TYPES)[number];
export interface DevelopmentCard {
  id: string;
  kind: DevelopmentType;
  boughtTurn: number;
}
/** Seat colors players can pick in the lobby. Display values live in shared/colors.ts. */
export const PLAYER_COLOR_IDS = [
  'white',
  'orange',
  'red',
  'blue',
  'green',
  'brown',
  'black',
  'purple',
  'pink',
  'teal',
  'yellow',
] as const;
export type PlayerColor = (typeof PLAYER_COLOR_IDS)[number];
/** Bot strength. Advanced is the default, and also plays turns that time out. */
/** How an Advanced bot leans (an admin's choice per seat; shared/bots/personalities.ts). */
export const BOT_PERSONALITIES = ['standard', 'lodestone'] as const;
export type BotPersonality = (typeof BOT_PERSONALITIES)[number];
export const BOT_LEVELS = ['beginner', 'intermediate', 'advanced'] as const;
export type BotLevel = (typeof BOT_LEVELS)[number];
export const DEFAULT_BOT_LEVEL: BotLevel = 'advanced';
export interface Player {
  id: string;
  name: string;
  color: PlayerColor;
  resources: ResourceBag;
  development: DevelopmentCard[];
  knights: number;
  /** Jungle finds. Each one stands in for any resource when buying a development card. */
  discoveries: number;
  /** Set for bot seats, including humans who left mid-game (their seat is taken over). */
  bot?: BotLevel;
  /** An Advanced bot's personality, when an admin gave it one. */
  personality?: BotPersonality;
  /** The host gave this person double time on every clock (see timeFactor in rules.ts). */
  doubleTime?: true;
}
/** Where a player's cards came from (counts only, so a stolen card's kind stays hidden). */
export const CARD_SOURCES = [
  'roll',
  'gold',
  'setup',
  'explore',
  'steal',
  'monopoly',
  'plenty',
  'bank',
  'trade',
  'santa',
  'candy',
] as const;
export type CardSource = (typeof CARD_SOURCES)[number];
/** Where a player's cards went. */
export const CARD_LOSSES = ['build', 'discard', 'steal', 'monopoly', 'bank', 'trade'] as const;
export type CardLoss = (typeof CARD_LOSSES)[number];
export type BuiltPiece =
  | 'road'
  | 'ship'
  | 'settlement'
  | 'city'
  | 'development'
  | 'relay'
  | 'megacity'
  | 'path'
  | 'watchtower';
/** Public per-player totals for the whole game, shown on the end-of-game screen. */
export interface PlayerStats {
  cardsIn: Partial<Record<CardSource, number>>;
  cardsOut: Partial<Record<CardLoss, number>>;
  /** Resources paid by rolls and gold choices, by kind. */
  produced: Partial<ResourceBag>;
  /** This player's own dice totals. Hidden until the end when the room doesn't track dice. */
  rolls: Partial<Record<number, number>>;
  /** Pieces placed (setup included) and development cards bought. */
  built: Partial<Record<BuiltPiece, number>>;
  played: Partial<Record<DevelopmentType, number>>;
  /** Cards a robber kept from this player's buildings on rolls. */
  blocked: number;
  robberMoves: number;
  /** Completed trades with other players, and with the bank or a harbor. */
  trades: number;
  bankTrades: number;
  /** Settlements and cities a volcano damaged. */
  erupted: number;
}
export interface Spectator {
  id: string;
  name: string;
}
export type Phase =
  | 'lobby'
  /** Seats are fixed; the host draws boards (and can go back to earlier ones) before setup. */
  | 'pick-board'
  | 'setup-settlement'
  | 'setup-road'
  | 'roll'
  | 'discard'
  | 'robber'
  | 'steal'
  | 'gold'
  /** Volcanoes showing the roll erupt: the roller rolls a die for each (after any gold choices). */
  | 'eruption'
  | 'free-roads'
  | 'build'
  /** Five or six players: after each turn, the others may build in order (no trading). */
  | 'special-build'
  /** Cities & Knights, Wedding: richer players each give the active player cards of their choice. */
  | 'gift'
  /** Cities & Knights, Deserter: the active player places the knight they won. */
  | 'place-knight'
  /** Christmas: the North Pole's number came up; the roller picks another player's building for Santa. */
  | 'santa'
  /** A player reached a catastrophe's points and picks what burns (resumePhase says what follows). */
  | 'catastrophe'
  /** Christmas Candy: a candy train's number came up; the players on its track take cards in order. */
  | 'candy'
  | 'finished';
/**
 * Structured record of what a log line describes, for bots, stats, and UI.
 * `steal.resource` is only visible to the two players involved (see getView).
 */
export type GameEvent =
  | { kind: 'roll'; playerId: string; dice: [number, number]; gains: Record<string, ResourceBag> }
  /** `paid`: the cards that went to the bank for it (absent when it was free: setup, Road Building). */
  | {
      kind: 'build';
      playerId: string;
      piece: BuiltPiece;
      paid?: ResourceBag;
      /** The vertex or edge built on (absent for development cards and older logs): the paid cards fly there. */
      at?: string;
    }
  | { kind: 'bank-trade'; playerId: string; give: ResourceBag; get: ResourceBag }
  | { kind: 'player-trade'; fromId: string; toId: string; give: TradeBag; get: TradeBag }
  | { kind: 'offer'; playerId: string; give: TradeBag; want: TradeBag; to?: string[] }
  | { kind: 'counter'; playerId: string; toId: string; give: TradeBag; want: TradeBag }
  | { kind: 'discard'; playerId: string; resources: TradeBag }
  | { kind: 'steal'; thiefId: string; victimId: string; resource: Tradable | null }
  | { kind: 'development'; playerId: string; card: DevelopmentType; gains: TradeBag | null }
  | { kind: 'gold'; playerId: string; resources: ResourceBag }
  /** A catastrophe burned a building (`left`: what stands there now). */
  | {
      kind: 'burn';
      playerId: string;
      vertexId: string;
      piece: 'settlement' | 'city';
      left: 'settlement' | null;
      roads: number;
    }
  /** Santa flew from the North Pole to `vertexId` and gave its owner one card. */
  | { kind: 'santa'; playerId: string; targetId: string; vertexId: string; resource: ClassicResource }
  /** A player took one card off a candy train, for the building at `vertexId`. */
  | { kind: 'candy'; playerId: string; vertexId: string; resource: ClassicResource }
  | {
      kind: 'eruption';
      hexId: string;
      die: number;
      vertexId: string;
      playerId: string | null;
      damage: 'none' | 'city' | 'settlement';
      /** The building the lava reached, before the damage. */
      piece: 'settlement' | 'city' | null;
    }
  | {
      kind: 'iceberg';
      die: number;
      edgeId: string;
      playerId: string | null;
      /** Where the iceberg was, and where it moved (null when land or the pirate stopped it). */
      hexId: string;
      toHexId: string | null;
    }
  | { kind: 'discover'; playerId: string; hexId: string; terrain: Terrain }
  /** Which fog tile someone peeked at; what it hides stays theirs alone. */
  | { kind: 'peek'; playerId: string; hexId: string }
  /** Someone charted a tile: `numbers` is what it shows now. */
  | { kind: 'chart'; playerId: string; hexId: string; numbers: number[] }
  /** Someone split a tile: it now pays `resource` too. */
  | { kind: 'split'; playerId: string; hexId: string; resource: Resource }
  /** A person's connection came or went (logged by the room, see logPresence). */
  | { kind: 'presence'; playerId: string; online: boolean }
  /** A person ran out of time and the game made a forced choice for them (see engine/time.ts). */
  | { kind: 'takeover'; playerId: string; action: GameAction['type'] }
  | { kind: 'win'; playerId: string; points: number };
export interface GameLog {
  id: number;
  text: string;
  turn?: number;
  event?: GameEvent;
}
export interface ChatMessage {
  id: string;
  senderId: string;
  name: string;
  text: string;
  at: number;
  spectator: boolean;
}
export const PIECE_STYLES = ['classic', 'chalet', 'korean', 'gingerbread'] as const;
/** How settlements and cities are drawn. Purely visual; the rules are the same. */
export type PieceStyle = (typeof PIECE_STYLES)[number];
/**
 * Whether everyone sees the bank's card counts. `auto` (the default) shows them except with two
 * players, where the counts would reveal the other player's hand by subtraction.
 */
/** A setting that can follow the table size: 'auto' is on with three or more players. */
export type PlayerCountSwitch = 'auto' | 'always' | 'never';
export type BankDisplay = PlayerCountSwitch;
/** Christmas: the tile where Santa lives, and the number that sends him out. */
export interface NorthPole {
  hexId: string;
  number: number;
}
export interface GameSettings {
  autoRollSeconds: number;
  trackDice: boolean;
  numberLayout: 'random' | 'ordered';
  turnSeconds: number;
  friendlyRobber: boolean;
  discardLimit: number;
  /** In games to 15 or more points, the discard limit rises with the leader's visible points. */
  discardRises: boolean;
  victoryPoints: number;
  /** Extra pieces at some points (see POINT_REWARDS). Used only on maps without their own. */
  pieceRewards: PieceReward[];
  pieceStyle: PieceStyle;
  /** The Christmas look: winter tiles, festive cards and colors, for everyone in the room. */
  christmas: boolean;
  /** Christmas Candy shares the winter look, with five candy resource illustrations. */
  christmasCandy: boolean;
  /** Christmas Candy: play with the candy train (the map's routes, or a generated track without any). */
  candyTrains: boolean;
  /** Santa's North Pole on a desert, with its own number; nobody settles beside it (engine/santa.ts). */
  northPole: PlayerCountSwitch;
  /** Seconds a trade offer stays open. */
  tradeSeconds: number;
  /** Seconds for short choices (the robber or pirate, gold, volcano picks) before one is made for you. */
  decisionSeconds: number;
  /** Everyone sees how many cards of each resource the bank has left. */
  showBank: BankDisplay;
  /** How jungle discoveries behave (only matters on maps with a jungle). */
  discoveries: DiscoveryRule;
  /** Volcanoes pay a resource of each owner's choice before erupting (the gold variant). */
  volcanoGold: boolean;
  /** Seafarers rules: ships and the pirate. On the standard island this adds a ring of sea. */
  seafarers: boolean;
  /** Dice: plain random, or balanced (draws from a shuffled deck of the 36 combinations). */
  diceMode: 'random' | 'balanced';
  /** Setup settlements may touch a volcano. */
  volcanoStart: boolean;
  /** Eruption dice: plain random, or balanced (each volcano draws from its own shuffled deck holding each face twice). */
  volcanoDice: 'random' | 'balanced';
  /** Seafarers: where a road and a ship may join. `settlement` is the published rule (only at your own building). */
  routeLinks: 'anywhere' | 'settlement';
  /** Cartographers: gold fields and volcanoes may be charted too. */
  chartSpecial: boolean;
  /** Cartographers rules variant (shared/cartographers.ts). Only admins may change it. */
  cartographersVariant: CartographersVariant;
  /** Cities & Knights: commodities, city improvements, knights, barbarians, and progress cards. */
  citiesKnights: boolean;
}
/** Edge id → player id → the piece that player has there, on top of the edge's `roads`/`ships` owner. */
export type Crossings = Record<string, Record<string, 'road' | 'ship'>>;
/** A recipient's alternative terms. `give` is what the countering player gives. */
export interface TradeCounter {
  id: string;
  fromId: string;
  give: TradeBag;
  want: TradeBag;
}
export interface TradeOffer {
  id: string;
  fromId: string;
  give: TradeBag;
  want: TradeBag;
  /** Players the offer was sent to. */
  to: string[];
  /** Recipients who said yes; the offering player picks one of them to trade with. */
  acceptedBy: string[];
  declinedBy: string[];
  counters: TradeCounter[];
  createdAt: number;
  expiresAt: number;
  /** A counter-offer sent out to everyone else: the offer it answers. */
  counterOf?: string;
}
/**
 * A trade two players agreed on while neither was taking their turn. It is offered again,
 * already accepted by the other, at the start of the next turn of either player.
 */
export interface DeferredTrade {
  id: string;
  /** Who gives `give` and receives `want`. */
  fromId: string;
  toId: string;
  give: TradeBag;
  want: TradeBag;
}
export interface Proposal {
  id: string;
  kind: 'undo' | 'pause' | 'resume';
  fromId: string;
  required: string[];
  accepted: string[];
  rejected: string[];
  expiresAt: number;
  description: string;
}
/** A lobby request from one player to take another's color (the two trade colors if accepted). */
export interface ColorSwap {
  from: string;
  to: string;
}
export interface UndoRecord {
  actorId: string;
  description: string;
  at: number;
  /** The clock made this move for its player. */
  timedOut?: true;
  snapshot: { board?: Board } & Omit<
    GameState,
    | 'undo'
    | 'undoHistory'
    | 'proposal'
    | 'board'
    | 'roomId'
    | 'inviteCode'
    | 'boardPlayers'
    | 'hostId'
    | 'version'
    | 'chat'
    | 'log'
    | 'spectators'
    | 'settings'
    | 'setupOrder'
    | 'developmentDeck'
    | 'testMode'
    | 'design'
    | 'map'
    | 'volcanoDecks'
    | 'diceDeck'
    | 'fog'
    | 'colorSwaps'
    | 'mapProposals'
    | 'stealDraws'
  >;
}
/** A map someone put forward in the lobby, with everyone backing it (first is the proposer). */
export interface MapProposal {
  /** A board id, or 'base' for the standard island. */
  mapId: string;
  name: string;
  /** The layout picked for a map with several, as in choose-map. */
  layoutFor: number | null;
  by: string[];
}
export interface GameState {
  /** See shared/engine/migrations.ts. Bump when the stored shape changes. */
  schemaVersion: number;
  roomId: string;
  /** The code an admin host chose for the room, set once; joining with it reaches this room. */
  inviteCode: string | null;
  /** Lobby: the player count the host set for showing and proposing maps; null follows the seats. */
  boardPlayers: number | null;
  version: number;
  board: Board;
  players: Player[];
  spectators: Spectator[];
  hostId: string;
  /** Lobby color swap requests waiting for an answer. */
  colorSwaps: ColorSwap[];
  /** Lobby: maps players would like to play, for the host to pick from. */
  mapProposals: MapProposal[];
  phase: Phase;
  buildings: Record<string, Building>;
  roads: Record<string, string>;
  /** Edge id → owner. Only on sea maps. */
  ships: Record<string, string>;
  /** Pieces sharing an edge that already holds another route's road or ship (the map's routeGoal.cross). */
  crossings: Crossings;
  /** Robber hex id, or '' when it starts off the board (sea maps without a desert). */
  robber: string;
  /** Pirate hex id on sea maps, or null when it is not on the board. */
  pirate: string | null;
  /** The hex the robber or pirate just moved to, during the steal phase. */
  stealHex: string | null;
  /** Pick-board phase: the seed of each board drawn so far (oldest first), redrawn from it to go back. */
  boardSeeds: number[];
  /** Which of `boardSeeds` is on the table (0-based). */
  boardShown: number;
  /** Pick-board phase: every draw of this map looks the same, so there is no other board to draw. */
  boardFixed: boolean;
  /** Pick-board phase: players (not the host) asking to play a drawn board, by its seed. */
  boardWants: { playerId: string; seed: number }[];
  bank: ResourceBag;
  setupOrder: string[];
  setupIndex: number;
  lastSettlement: string | null;
  turnIndex: number;
  turn: number;
  dice: [number, number] | null;
  pendingDiscards: Record<string, number>;
  /** Players choosing resources from gold fields, volcanoes, or split tiles, and how many each. */
  pendingGold: Record<string, number>;
  /** The part of each player's `pendingGold` that split tiles limit to their two resources. */
  pendingSplit: Record<string, SplitChoice[]>;
  /** Catastrophes to handle, in order: who burns, and which of `board.rules.rewards` it is. */
  pendingBurns: { playerId: string; index: number }[];
  /** When gold choices are made for whoever hasn't chosen. */
  goldDeadline: number | null;
  /** Christmas Candy: every loaded train, all picked from at once, in board order; null without any. */
  candyLoad: CandyCargo[] | null;
  /** When the robber (or pirate) is placed, the steal made, or Santa sent for a player who hasn't. */
  robberDeadline: number | null;
  /** When discards are made for whoever hasn't discarded. */
  discardDeadline: number | null;
  /**
   * While others discard or pick gold, the turn clock holds: this is when it stopped (turnDeadline
   * moves on by the held time when it starts again), or null when it is running.
   */
  turnHeldAt: number | null;
  /** The auto-roll wait left while the roller looks at a card before rolling, or null. */
  rollHeldMs: number | null;
  /** Volcano hexes about to erupt (the eruption phase), or null. */
  eruption: string[] | null;
  /** Fog hex id → what it will turn out to be. Hidden, like the deck, until revealed. */
  fog: Record<string, { terrain: Terrain; number: number | null }>;
  /** Cartographers: fog tiles each player has peeked at (hidden; each sees only their own). */
  fogPeeks: Record<string, string[]>;
  /** Balanced volcano dice: faces left for each volcano. Hidden, like the deck. */
  volcanoDecks: Record<string, number[]>;
  /** Balanced dice: combinations not yet drawn, next first. Never sent to clients. */
  diceDeck: [number, number][];
  /** Total of the last roll (balanced dice make a repeat less likely). */
  lastRollTotal: number | null;
  /** Cartographers: edges in `roads` that hold relay stations. */
  relays: string[];
  /** Cartographers: corners whose city is a megacity (3 cards a number, 3 points). */
  megacities: string[];
  /** Cartographers Variant 1: temporary paths, as edge → who has one there (each also in `roads` or `crossings`). */
  paths: Record<string, string[]>;
  /** Cartographers Variant 1: edges in `relays` upgraded to watchtowers. */
  watchtowers: string[];
  /** Cities & Knights (null without it). Decks and progress hands are hidden; see getView. */
  ck: KnightsState | null;
  /** Ships built this turn (they may not move until next turn). */
  shipsBuilt: string[];
  shipMoved: boolean;
  /** Islands each player has settled, and the bonus points those islands gave. */
  islands: Record<string, number[]>;
  bonusPoints: Record<string, number>;
  /** Maps with routes: the route (index into board.rules.routes) each player's starting settlements chose. */
  routeOf: Record<string, number>;
  /** The most public points each player has had (piece rewards stay once earned). */
  peakPoints: Record<string, number>;
  /** The public count of each player's cards (engine/hands.ts). */
  handGuess: HandGuess;
  winnerId: string | null;
  log: GameLog[];
  settings: GameSettings;
  /** The chosen map's design (null for the standard island), kept so Play again can rebuild it. */
  design: BoardDesign | null;
  map: MapInfo | null;
  rollDeadline: number | null;
  diceCounts: Record<number, number>;
  /** Open player trade offers, oldest first (several people may offer at once). */
  tradeOffers: TradeOffer[];
  /** Off-turn trades waiting for either player's turn (engine/trade.ts reproposeDeferred). */
  deferredTrades: DeferredTrade[];
  testMode: boolean;
  developmentDeck: DevelopmentCard[];
  developmentPlayed: boolean;
  freeRoads: number;
  /** Who is building in the special build phase, or null. */
  specialBuilder: string | null;
  /** Players waiting to build after this turn, in seat order after the player whose turn it is. */
  specialQueue: string[];
  /** Who asked to build this turn (each player may ask once). */
  specialAsked: string[];
  /** Seven or eight players: who made their one special-build bank trade since their own last turn. */
  specialTraded: string[];
  /** Seven or eight players: who played their one special-build development card since their own last turn. */
  specialPlayed: string[];
  /** Christmas: Santa's tile and its number, or null without the North Pole. */
  northPole: NorthPole | null;
  /** Where a knight, Road Building, or a 7 returns to when it is done. */
  resumePhase: 'roll' | 'build' | 'special-build' | null;
  longestRoadId: string | null;
  largestArmyId: string | null;
  turnDeadline: number | null;
  turnExpired: boolean;
  pausedAt: number | null;
  /** 'idle' pauses start when nobody is connected and end when someone returns. */
  pauseReason: 'vote' | 'idle' | null;
  /** Last state change; bots act a short "thinking" delay after it. */
  updatedAt: number;
  finishedAt: number | null;
  stats: Record<string, PlayerStats>;
  proposal: Proposal | null;
  undo: UndoRecord | null;
  /** Random draws of steals that may yet be taken back, by victim, so a second try takes the same card. Hidden. */
  stealDraws: Record<string, number>;
  undoHistory: UndoRecord[];
  chat: ChatMessage[];
}
export interface PublicPlayer {
  id: string;
  name: string;
  color: PlayerColor;
  resourceCount: number;
  points: number;
  publicPoints: number;
  roadsLeft: number;
  shipsLeft: number;
  relaysLeft: number;
  /** Cartographers: megacities this player has. */
  megacities: number;
  /** Cartographers Variant 1: watchtowers this player has. */
  watchtowers: number;
  /** Cartographers Variant 1: points not counted, on networks beyond this player's best two. */
  strandedPoints: number;
  settlementsLeft: number;
  citiesLeft: number;
  /** Cities & Knights: city walls, and knights of each rank, the player may have in all. */
  wallLimit: number;
  knightLimit: number;
  developmentCount: number;
  knights: number;
  discoveries: number;
  bonusPoints: number;
  /** Maps with routes: this player's route (index into board.rules.routes), and whether they built in its finish. */
  route: number | null;
  routeDone: boolean;
  /** The most public points this player has had (what piece rewards count). */
  peakPoints: number;
  longestRoad: number;
  bot: BotLevel | null;
  personality: BotPersonality;
  doubleTime: boolean;
  stats: PlayerStats;
}
export interface LegalMoves {
  settlements: string[];
  roads: string[];
  ships: string[];
  cities: string[];
  /** Land hexes for the robber and, on sea maps, sea hexes for the pirate. */
  robberHexes: string[];
  stealTargets: string[];
  /** Cartographers: edges for a relay station, and tiles you can chart or split now. */
  relays: string[];
  chartHexes: string[];
  splitHexes: string[];
  /** Cartographers: your cities that can become megacities now. */
  megacities: string[];
  /** Cartographers Variant 1: edges for a path, and your lookouts that can become watchtowers now. */
  paths: string[];
  watchtowers: string[];
  /** A catastrophe is yours to handle: your buildings that may burn. */
  burns: string[];
  /** Fog tiles you may pay a lodestone to peek at. */
  peekHexes: string[];
  /** Ship edge → edges it may move to this turn. */
  shipMoves: Record<string, string[]>;
  /** Can buy a development card now (jungle discoveries count toward the cost). */
  development: boolean;
}
/** Which map a room plays. */
export interface MapInfo {
  id: string;
  name: string;
  /** The player counts of each of the map's layouts, fewest first. */
  layouts: { min: number; max: number }[];
  /** The layout the host chose, or null to play the one that fits the table. */
  layout: { min: number; max: number } | null;
}
/**
 * The public card count (engine/hands.ts): `likely` is what anyone watching could work out;
 * `seen` is the real hands at the last update, kept only to find what changed. Never sent.
 */
export interface HandGuess {
  seen: Record<string, ResourceBag>;
  likely: Record<string, ResourceBag>;
  /** The last log entry already counted (steals are found in the log). */
  logId: number;
}
export interface GameView {
  roomId: string;
  inviteCode: string | null;
  boardPlayers: number | null;
  version: number;
  board: Board;
  players: PublicPlayer[];
  spectators: Spectator[];
  hostId: string;
  colorSwaps: ColorSwap[];
  mapProposals: MapProposal[];
  phase: Phase;
  buildings: Record<string, Building>;
  roads: Record<string, string>;
  ships: Record<string, string>;
  crossings: Crossings;
  /** Maps with routes: each player's route (see GameState.routeOf). */
  routeOf: Record<string, number>;
  relays: string[];
  megacities: string[];
  paths: Record<string, string[]>;
  watchtowers: string[];
  /** Cartographers rules are in play: lodestone, relay stations, charts, and splits. */
  cartographers: boolean;
  /** Fog tiles you peeked at, and what each hides. Only ever your own (all of them once the game ends). */
  fogPeeks: Record<string, { terrain: Terrain; number: number | null }>;
  robber: string;
  pirate: string | null;
  /** Bots only (null for people): each player's likely cards, counted from public moves. */
  likelyHands: Record<string, ResourceBag> | null;
  bank: Record<Resource, boolean>;
  /** Whether the discovery supply has any left (like `bank`, without the count). */
  discoveryInSupply: boolean;
  /** Cards left of each resource, when the room shows them (settings.showBank). */
  bankCounts: ResourceBag | null;
  /** Discoveries left in the supply, on jungle maps where bank counts are shown. */
  discoveryBank: number | null;
  /** The map has a jungle, so discovery rules matter. */
  jungle: boolean;
  activePlayerId: string | null;
  /** Who places in each setup step, and the step now (public; see setupSequence). */
  setupOrder: string[];
  setupIndex: number;
  /** Whose turn it is; differs from activePlayerId during setup and the special build phase. */
  turnPlayerId: string | null;
  turn: number;
  dice: [number, number] | null;
  pendingDiscards: Record<string, number>;
  pendingGold: Record<string, number>;
  pendingSplit: Record<string, SplitChoice[]>;
  pendingBurns: { playerId: string; index: number }[];
  goldDeadline: number | null;
  candyLoad: CandyCargo[] | null;
  robberDeadline: number | null;
  discardDeadline: number | null;
  turnHeldAt: number | null;
  eruption: string[] | null;
  specialQueue: string[];
  specialAsked: string[];
  specialTraded: string[];
  specialPlayed: string[];
  northPole: NorthPole | null;
  /** What the map has or may draw: sea (it needs Seafarers) and volcanoes. */
  features: { sea: boolean; volcano: boolean; fogLand: number };
  winnerId: string | null;
  log: GameLog[];
  selfId: string;
  role: 'player' | 'spectator';
  hand: ResourceBag;
  legal: LegalMoves;
  settings: GameSettings;
  rollDeadline: number | null;
  diceCounts: Record<number, number>;
  tradeOffers: TradeOffer[];
  testMode: boolean;
  development: DevelopmentCard[];
  developmentRemaining: number;
  playableDevelopment: string[];
  tradeRates: Record<Resource, number>;
  longestRoadId: string | null;
  largestArmyId: string | null;
  turnDeadline: number | null;
  turnExpired: boolean;
  pausedAt: number | null;
  pauseReason: 'vote' | 'idle' | null;
  proposal: Proposal | null;
  /** The latest move its actor may ask to undo. `endsTurn` when that move passed play on (a turn, special build, or setup step). */
  undoAvailable: { actorId: string; description: string; endsTurn: boolean; timedOut: boolean } | null;
  chat: ChatMessage[];
  map: MapInfo | null;
  /** True on maps with sea tiles: ships, the pirate, and island bonuses are in play. */
  seafaring: boolean;
  /**
   * Pick-board phase: which drawn board is shown (1-based) of how many, whether the map has only
   * one board, and who asks to play which board. Null in other phases.
   */
  boardPick: { shown: number; count: number; fixed: boolean; wants: { playerId: string; board: number }[] } | null;
  /** Cities & Knights: the public expansion state, your progress cards, and your moves. */
  ck: KnightsView | null;
}
export type GameAction =
  | { type: 'start' }
  /** Host: draw a board (from the lobby, this fixes the seats and opens the pick-board phase). */
  | { type: 'new-board' }
  /** Host, in the pick-board phase: return to the lobby to change seats, settings, or the map. */
  | { type: 'back-to-lobby' }
  /** Host: show an earlier drawn board again, 1-based. */
  | { type: 'show-board'; board: number }
  /** Not the host: ask the host to play this drawn board (1-based); again takes it back. */
  | { type: 'want-board'; board: number }
  | { type: 'configure'; settings: Partial<GameSettings> & Pick<GameSettings, 'autoRollSeconds' | 'trackDice'> }
  | { type: 'choose-color'; color: PlayerColor }
  | { type: 'ask-color-swap'; playerId: string }
  | { type: 'answer-color-swap'; playerId: string; accept: boolean }
  | { type: 'leave' }
  | { type: 'switch-role' }
  /** `watch`: move the person to the spectators instead of out of the room. */
  | { type: 'remove-player'; playerId: string; watch?: boolean }
  /** Put a map forward for the host, or back (or stop backing) one already proposed. */
  | { type: 'propose-map'; mapId: string; layoutFor?: number }
  /** Host: someone watching takes a seat: an open one in the lobby (no `playerId`), or a player's or bot's. */
  | { type: 'seat-spectator'; spectatorId: string; playerId?: string }
  /** Host: turn a map proposal down. */
  | { type: 'decline-map'; mapId: string }
  /** Host: show and propose maps for this many players; without `players`, follow the seats again. */
  | { type: 'set-board-players'; players?: number }
  | { type: 'transfer-host'; playerId: string }
  /** Host, mid-game: an Advanced bot takes the seat; the person watches (`watch`) or leaves the room. */
  | { type: 'seat-to-bot'; playerId: string; watch: boolean }
  /** The person a bot is playing for (after they left, or the host handed their seat over) takes it back. */
  | { type: 'reclaim-seat' }
  | { type: 'add-bot'; level: BotLevel }
  | { type: 'set-bot-level'; playerId: string; level: BotLevel }
  /** Host: give a person double time on every clock, or take it away. */
  | { type: 'set-double-time'; playerId: string; on: boolean }
  | { type: 'play-again' }
  | { type: 'offer-trade'; give: TradeBag; want: TradeBag; to?: string[] }
  | { type: 'counter-trade'; offerId: string; give: TradeBag; want: TradeBag }
  | { type: 'accept-counter'; offerId: string; counterId: string }
  | { type: 'accept-trade'; offerId: string }
  /** The offering player trades with one of the recipients who accepted. */
  | { type: 'confirm-trade'; offerId: string; playerId: string }
  | { type: 'decline-trade'; offerId: string }
  | { type: 'cancel-trade'; offerId: string }
  | { type: 'place-settlement'; vertexId: string }
  | { type: 'place-road'; edgeId: string }
  | { type: 'place-ship'; edgeId: string }
  | { type: 'build-ship'; edgeId: string }
  | { type: 'move-ship'; from: string; to: string }
  | { type: 'choose-gold'; resources: ResourceBag }
  /** `layoutFor`: play the map's layout made for this many players, whatever the table's size. */
  | { type: 'choose-map'; mapId: string; layoutFor?: number }
  | { type: 'roll' }
  | { type: 'roll-volcanoes' }
  | { type: 'send-santa'; vertexId: string }
  /**
   * Take a card off the candy train; `more` takes cards for the next picks too, as long as they
   * are this player's in an unbroken run (another player's pick in between ends the run). `train`
   * says which, by its index in `board.trains`; without it, the first one where it's their pick.
   */
  | { type: 'take-candy'; resource: ClassicResource; more?: ResourceBag; train?: number }
  | { type: 'build-road'; edgeId: string }
  | { type: 'build-settlement'; vertexId: string }
  | { type: 'build-city'; vertexId: string }
  | { type: 'build-relay'; edgeId: string }
  | { type: 'build-megacity'; vertexId: string }
  | { type: 'build-path'; edgeId: string }
  | { type: 'burn'; vertexId: string }
  | { type: 'build-watchtower'; edgeId: string }
  | { type: 'set-bot-personality'; playerId: string; personality: BotPersonality }
  /** Cartographers: pay a lodestone to see what a fog tile hides (only you see it). */
  | { type: 'peek-fog'; hexId: string }
  /** Cartographers: pay lodestone to step a tile's number toward 7. */
  | { type: 'chart-hex'; hexId: string }
  /** Cartographers: pay lodestone and one `resource` to make a tile pay that resource too. */
  | { type: 'split-hex'; hexId: string; resource: Resource }
  /** Bank or harbor trade: `count` times the rate of `give` for `count` of `receive`. */
  | { type: 'trade'; give: Resource; receive: Resource; count?: number }
  /** A bank trade mixing rates: see bankTradeSize in rules.ts. */
  | { type: 'bank-trade'; give: ResourceBag; receive: ResourceBag }
  | { type: 'end-turn' }
  /** Five or six players: during someone else's turn, ask to build when it ends. */
  | { type: 'request-special-build' }
  /** Leave the special build line, so you can be skipped (or ask again later). */
  | { type: 'cancel-special-build' }
  /** Add time to the clock of the person now moving (see canGiveTime in rules.ts). */
  | { type: 'give-time' }
  /** Before rolling: stop (or restart) the auto-roll while deciding whether to play a card. */
  | { type: 'hold-roll'; held: boolean }
  /** Change your own name in this room. */
  | { type: 'set-name'; name: string }
  | { type: 'discard'; resources: TradeBag }
  | { type: 'move-robber'; hexId: string }
  | { type: 'steal'; playerId: string }
  /** `discoveries`: which of the card's resources jungle discoveries pay for (default: missing ones first). */
  | { type: 'buy-development'; discoveries?: ResourceBag }
  | { type: 'play-knight'; cardId: string }
  | { type: 'play-road-building'; cardId: string }
  | { type: 'play-monopoly'; cardId: string; resource: Tradable }
  | { type: 'play-plenty'; cardId: string; resources: TradeBag }
  | { type: 'finish-free-roads' }
  /** Cities & Knights: knights, walls, city improvements, and progress cards (engine/knights-actions.ts). */
  | { type: 'build-knight'; vertexId: string }
  | { type: 'activate-knight'; vertexId: string }
  | { type: 'promote-knight'; vertexId: string }
  | { type: 'move-knight'; from: string; to: string }
  | { type: 'chase-robber'; vertexId: string }
  | { type: 'build-wall'; vertexId: string }
  | { type: 'improve-city'; track: Track }
  /** Deserter: place the knight won. */
  | { type: 'place-knight'; vertexId: string }
  /** Wedding: the cards you give the player who played it. */
  | { type: 'give-cards'; resources: TradeBag }
  /** The fields a card needs: see PROGRESS[kind].target in shared/knights.ts. */
  | {
      type: 'play-progress';
      cardId: string;
      playerId?: string;
      hexId?: string;
      otherHexId?: string;
      vertexId?: string;
      edgeId?: string;
      resource?: Resource;
      red?: number;
      yellow?: number;
    }
  | { type: 'chat'; text: string }
  | { type: 'propose'; kind: Proposal['kind'] }
  | { type: 'vote'; proposalId: string; accept: boolean };
export interface Session {
  roomId: string;
  playerId: string;
  token: string;
}
export interface AccountSession {
  username: string;
  /** The username as typed when registering (capitals kept); `username` is the lowercase login key. */
  displayName?: string;
  token: string;
  expiresAt: number;
}
export interface AccountRoom {
  roomId: string;
  playerId: string;
}
/** "My rooms" entry with live status from the room. */
export interface AccountRoomStatus extends AccountRoom {
  inviteCode: string | null;
  phase: Phase;
  players: string[];
  yourTurn: boolean;
  winner: string | null;
}
/**
 * Saving games for bot training: the host chooses to save, and anyone else may opt out.
 * `mine` and `declined` are this player's own choices (each remembered for next time).
 */
export interface RecordingStatus {
  /** As host, this player saves games. */
  mine: boolean;
  /** As a guest, this player opts out of saved games. */
  declined: boolean;
  /** The host chose to save this game. */
  hostSaves: boolean;
  /** This game is (or will be) saved. */
  on: boolean;
}
export type ClientMessage =
  | { type: 'auth'; token: string }
  | { type: 'view-as'; playerId: string }
  /** Pick-board phase: look at a drawn board (1-based) without changing the host's. */
  | { type: 'peek-board'; board: number }
  /** Host: save this game for bot training. */
  | { type: 'consent'; value: boolean }
  /** Anyone else: keep this game out of bot training. */
  | { type: 'decline'; value: boolean }
  /** Admin host, once, in the lobby: give the room its own code (see CUSTOM_ROOM_CODE). */
  | { type: 'set-code'; code: string }
  | { type: 'action'; id: string; version: number; action: GameAction };
export type ServerMessage =
  | { type: 'state'; state: GameView; online: string[]; recording?: RecordingStatus; acknowledgedId?: string }
  | { type: 'error'; message: string; id?: string }
  | { type: 'board-peek'; board: number; peek: Pick<GameView, 'board' | 'robber' | 'pirate'> };
