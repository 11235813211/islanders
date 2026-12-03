import { generateHarbors } from '../board';
import { firstFreeColor, isPlayerColor } from '../colors';
import { upgradeDesign } from '../maps/numbers';
import { playerRanges } from '../maps/types';
import { developmentDeck, updateAwards } from '../rules';
import { AUTO_ROLL_SECONDS, DEFAULT_SETTINGS } from '../settings';
import type { CandyCargo, GameSettings, GameState, UndoRecord } from '../types';
import { loadCargo } from './candy';
import { emptyDiceCounts, emptyStats } from './core';
import { startHandGuess } from './hands';

/**
 * Stored rooms are upgraded by running each numbered step once, in order.
 * To change the stored shape: append a step here (never edit an old one).
 * SCHEMA_VERSION follows automatically. Step N upgrades version N to N+1.
 */
// biome-ignore lint/suspicious/noExplicitAny: migrations read shapes older than GameState.
type Migration = (state: any, ctx: { now: number; random: () => number }) => void;

const MIGRATIONS: Migration[] = [
  // 0 → 1: everything added before rooms were versioned.
  (s, { now, random }) => {
    s.tradeOffer ??= null;
    s.board.harbors ??= generateHarbors(s.board);
    s.spectators ??= [];
    s.chat ??= [];
    for (const p of s.players) {
      p.development ??= [];
      p.knights ??= 0;
    }
    s.developmentDeck ??= developmentDeck(random);
    s.developmentPlayed ??= false;
    s.freeRoads ??= 0;
    s.resumePhase ??= null;
    s.longestRoadId ??= null;
    s.largestArmyId ??= null;
    s.turnExpired ??= false;
    s.pausedAt ??= null;
    s.proposal ??= null;
    s.undo ??= null;
    s.undoHistory ??= [];
    if (s.proposal) s.proposal.rejected ??= [];
    s.turnDeadline ??= ['lobby', 'finished'].includes(s.phase)
      ? null
      : now + (s.settings?.turnSeconds ?? DEFAULT_SETTINGS.turnSeconds) * 1000;
    s.testMode = s.testMode === true;
    // Colors were indexes into a four-color palette.
    const legacyColors = ['orange', 'blue', 'white', 'purple'] as const;
    s.players.forEach((p: { color: unknown }, index: number) => {
      const wanted = isPlayerColor(p.color) ? p.color : typeof p.color === 'number' ? legacyColors[p.color] : undefined;
      const taken = s.players.slice(0, index).map((other: { color: string }) => other.color);
      p.color = wanted && !taken.includes(wanted) ? wanted : firstFreeColor(taken);
    });
    // Trade offers went to everyone and had no counter-offers.
    if (s.tradeOffer) {
      s.tradeOffer.createdAt ??= now;
      s.tradeOffer.expiresAt ??= now + 30_000;
      s.tradeOffer.to ??= s.players.map((p: { id: string }) => p.id).filter((id: string) => id !== s.tradeOffer.fromId);
      s.tradeOffer.counters ??= [];
    }
    s.stats ??= Object.fromEntries(s.players.map((p: { id: string }) => [p.id, emptyStats()]));
    s.pauseReason ??= s.pausedAt === null ? null : 'vote';
    s.updatedAt ??= now;
    s.finishedAt ??= s.phase === 'finished' ? now : null;
  },
  // 1 → 2: sea maps (ships, pirate, gold, discoveries, island bonuses, chosen map).
  s => {
    s.ships ??= {};
    s.pirate ??= null;
    s.stealHex ??= null;
    s.pendingGold ??= {};
    s.shipsBuilt ??= [];
    s.shipMoved ??= false;
    s.islands ??= {};
    s.bonusPoints ??= {};
    s.design ??= null;
    s.map ??= null;
    for (const p of s.players) p.discoveries ??= 0;
  },
  // 2 → 3: five and six players (special build phase).
  s => {
    s.specialBuilder ??= null;
  },
  // 3 → 4: trade offers record who said yes; the offering player picks a partner.
  s => {
    if (s.tradeOffer) s.tradeOffer.acceptedBy ??= [];
  },
  // 4 → 5: Seafarers as a room setting, timed gold choices, and the eruption phase.
  s => {
    s.settings = { ...s.settings, seafarers: !!s.design?.tiles.some((t: { kind: string }) => t.kind === 'sea') };
    s.goldDeadline ??= null;
    s.robberDeadline ??= null;
    s.eruption ??= null;
    s.volcanoDecks ??= {};
    s.fog ??= {};
    s.specialQueue ??= [];
    s.specialAsked ??= [];
  },
  // 5 → 6: fields added to the step above after it shipped (rooms already at 5 missed them).
  s => {
    s.robberDeadline ??= null;
    s.specialQueue ??= [];
    s.specialAsked ??= [];
  },
  // 6 → 7: a chosen map lists each layout's player counts, and which layout the host picked.
  s => {
    if (s.map && !s.map.layouts)
      s.map = {
        id: s.map.id,
        name: s.map.name,
        layouts: s.design ? playerRanges(s.design) : [s.map.players],
        layout: null,
      };
  },
  // 7 → 8: "show bank cards" became auto / always / never (auto, the old default, hides them with two players).
  s => {
    const old = s.settings?.showBank as unknown;
    if (typeof old === 'boolean') s.settings.showBank = old ? 'always' : 'auto';
  },
  // 8 → 9: the public card count for bots. Earlier moves are unknown, so it starts from card counts.
  s => {
    s.handGuess ??= startHandGuess(s);
  },
  // 9 → 10: detailed end-of-game stats. Old totals carry over where they map onto the new ones.
  s => {
    for (const [id, old] of Object.entries(s.stats ?? {}) as [string, Record<string, number>][]) {
      if ('cardsIn' in old) continue;
      const stats = emptyStats();
      stats.cardsIn = { roll: old.gained ?? 0, steal: old.stolen ?? 0 };
      stats.cardsOut = { steal: old.lost ?? 0, discard: old.discarded ?? 0 };
      stats.trades = old.trades ?? 0;
      s.stats[id] = stats;
    }
  },
  // 10 → 11: lobby color swap requests.
  s => {
    s.colorSwaps ??= [];
  },
  // 11 → 12: balanced dice deck. Existing rooms keep their dice as they were.
  s => {
    s.diceDeck ??= [];
    s.lastRollTotal ??= null;
    s.settings.diceMode ??= 'random';
  },
  // 12 → 13: number leanings moved into profiles islands follow (closed-island richness, terrain bias).
  s => {
    if (s.design) s.design = upgradeDesign(s.design);
  },
  // 13 → 14: each island holds its own number level per terrain (no shared groups or overall level).
  s => {
    if (s.design) s.design = upgradeDesign(s.design);
  },
  // 14 → 15: Cartographers. Lodestone joins every resource bag (hands, bank, logs, undo); relay
  // stations, survey ships, and charting start empty. No room before this played Cartographers.
  s => {
    const { board, design, ...rest } = s;
    addLodestone(rest);
    s.relays ??= [];
    s.surveys ??= [];
    s.pendingCharts ??= {};
    s.chartDeadline ??= null;
  },
  // 15 → 16: players can trade off turn; trades agreed between two waiting players wait here.
  s => {
    s.deferredTrades ??= [];
  },
  // 16 → 17: Cartographers players can peek at fog tiles for a lodestone.
  s => {
    s.fogPeeks ??= {};
  },
  // 17 → 18: Cartographers charting moves from 7s to a paid move on your turn; survey ships collect
  // from a target tile (older ones have none); split tiles leave picks like gold.
  s => {
    delete s.pendingCharts;
    delete s.chartDeadline;
    if (s.phase === 'charting') s.phase = 'build';
    s.surveyTargets ??= {};
    s.pendingSplit ??= {};
  },
  // 18 → 19: survey ships chart the tiles around their nearest town when fitted out instead of
  // collecting from a target; old targets stop paying, and their private fog finds leave the log.
  s => {
    delete s.surveyTargets;
    for (const entry of s.log ?? []) if (entry.event?.kind === 'survey-find') delete entry.event;
  },
  // 19 → 20: each fog island holds its own mix; the layout's one fog mix moves onto its fog tiles.
  s => {
    if (s.design) s.design = upgradeDesign(s.design);
  },
  // 20 → 21: map special rules (routes each player chose, most points reached for piece rewards).
  s => {
    s.routeOf ??= {};
    s.peakPoints ??= {};
  },
  // 21 → 22: the pick-board phase keeps the seed of each board drawn.
  s => {
    s.boardSeeds ??= [];
    s.boardShown ??= 0;
  },
  // 22 → 23: several trade offers may be open at once; players propose maps in the lobby.
  s => {
    s.tradeOffers ??= s.tradeOffer ? [s.tradeOffer] : [];
    delete s.tradeOffer;
    s.mapProposals ??= [];
  },
  // 23 → 24: an admin host may give the room its own code.
  s => {
    s.inviteCode ??= null;
  },
  // 24 → 25: the host may set the player count maps are shown for.
  s => {
    s.boardPlayers ??= null;
  },
  // 25 → 26: players may give the person moving more time, once each per turn.
  s => {
    s.timeGivenBy ??= [];
  },
  // 26 → 27: an island's own land mix moves from one tile's key onto all of the island's tiles.
  s => {
    if (s.design) s.design = upgradeDesign(s.design);
  },
  // 27 → 28: survey ships are gone. Each one standing becomes a plain ship and its point is kept as
  // a bonus point; undo is cleared in those rooms so it can't bring the old piece back.
  s => {
    const standing = (s.surveys ?? []).filter((id: string) => s.ships?.[id]);
    for (const id of standing) {
      const owner = s.ships[id];
      s.bonusPoints[owner] = (s.bonusPoints[owner] ?? 0) + 1;
    }
    if (standing.length) {
      s.undo = null;
      s.undoHistory = [];
    }
    delete s.surveys;
    for (const stats of Object.values(s.stats ?? {}) as { built?: Record<string, number> }[])
      delete stats.built?.survey;
    for (const entry of s.log ?? []) if (entry.event?.piece === 'survey') entry.event.piece = 'ship';
  },
  // 28 → 29: a full tile scores for whoever is alone beside it, so nobody holds a claim on one.
  s => {
    for (const hex of s.board?.hexes ?? []) delete hex.chartedBy;
  },
  // 29 → 30: roads and ships may share an edge with another route's piece (the map's routeGoal.cross).
  s => {
    s.crossings ??= {};
  },
  // 30 → 31: the turn clock holds while others discard or pick gold (discards get their own
  // clock), the auto-roll can wait while a card is considered, and giving time has no limit.
  s => {
    s.discardDeadline ??= null;
    s.turnHeldAt ??= null;
    s.rollHeldMs ??= null;
    delete s.timeGivenBy;
  },
  // 31 → 32: Cities & Knights. Every card bag gains the three commodities; older games play without it.
  s => {
    addCommodities(s);
    s.ck ??= null;
  },
  // 32 → 33: Cartographers megacities replace the point for a fully charted tile.
  s => {
    s.megacities ??= [];
  },
  // 33 → 34: seven and eight players, who get one bank trade between turns in the special build phase.
  s => {
    s.specialTraded ??= [];
  },
  // 34 → 35: Christmas and the North Pole.
  s => {
    s.northPole ??= null;
  },
  // 35 → 36: seven and eight players may also play one development card between turns.
  s => {
    s.specialPlayed ??= [];
  },
  // 36 → 37: Christmas Candy is a separate look; older Christmas rooms keep their art.
  next => {
    next.settings.christmasCandy ??= false;
  },
  // 37 → 38: Christmas Candy trains, loaded on their number and picked from in order.
  next => {
    next.candyLoad ??= null;
    next.candyDeadline ??= null;
  },
  // 38 → 39: Christmas Candy rooms may turn the candy train off.
  next => {
    next.settings.candyTrains ??= true;
  },
  // 39 → 40: the North Pole follows the table size (off with two players unless set to always).
  next => {
    const pole = next.settings.northPole as unknown;
    if (typeof pole === 'boolean') next.settings.northPole = pole ? 'auto' : 'never';
  },
  // 40 → 41: trains on the same number all load at the roll; the ones still waiting load now.
  (next, { random }) => {
    const load = next.candyLoad;
    if (!load) return;
    const waiting: number[] = load.waiting ?? [];
    delete load.waiting;
    load.later = loadCargo(next, waiting, random);
  },
  // 41 → 42: players may ask the host to play a drawn board; a room already choosing can still redraw.
  next => {
    next.boardFixed ??= false;
    next.boardWants ??= [];
  },
  // 42 → 43: trains on the same number are picked from at once, each on its own clock.
  next => {
    const load = next.candyLoad;
    const deadline: number | null = next.candyDeadline ?? null;
    delete next.candyDeadline;
    if (!load) return;
    const { later = [], ...first } = load;
    next.candyLoad = [first, ...later].map((cargo: CandyCargo) => ({ ...cargo, deadline }));
  },
  // 43 → 44: Cartographers Variant 2 paths and watchtowers (older rooms play Variant 1).
  next => {
    next.paths ??= [];
    next.watchtowers ??= [];
  },
  // 44 → 45: catastrophes.
  next => {
    next.pendingBurns ??= [];
  },
  // 45 → 46: Cartographers variants swap numbers (older rooms keep their rules), and paths may be shared.
  next => {
    next.settings.cartographersVariant = next.settings.cartographersVariant === 2 ? 1 : 2;
    const states = [next, next.undo?.snapshot, ...(next.undoHistory ?? []).map((u: UndoRecord) => u.snapshot)];
    for (const s of states)
      if (Array.isArray(s?.paths)) s.paths = Object.fromEntries(s.paths.map((id: string) => [id, [s.roads[id]]]));
  },
  // 46 → 47: steals the clock made can be taken back.
  next => {
    next.stealDraws ??= {};
  },
  // 47 → 48: the discard limit may rise in long games; older rooms (and saved games, which replay from the lobby) don't.
  next => {
    next.settings.discardRises ??= false;
  },
];

/** Give every resource bag found under `value` a lodestone count of 0 (a bag has wood and ore counts). */
function addLodestone(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (typeof record.wood === 'number' && typeof record.ore === 'number') record.lodestone ??= 0;
  for (const child of Object.values(record)) addLodestone(child);
}

/** Give every resource bag found under `value` zero paper, cloth, and coin. */
function addCommodities(value: unknown): void {
  if (!value || typeof value !== 'object') return;
  const record = value as Record<string, unknown>;
  if (typeof record.wood === 'number' && typeof record.ore === 'number') {
    record.paper ??= 0;
    record.cloth ??= 0;
    record.coin ??= 0;
  }
  for (const child of Object.values(record)) addCommodities(child);
}

export const SCHEMA_VERSION = MIGRATIONS.length;

/** Upgrade a stored room, then repair any invalid values. Never mutates its input. */
export function normalizeGame(state: GameState, now = Date.now(), random: () => number = Math.random): GameState {
  const next = structuredClone(state);
  for (let version = next.schemaVersion ?? 0; version < SCHEMA_VERSION; version++)
    MIGRATIONS[version]!(next, { now, random });
  next.schemaVersion = SCHEMA_VERSION;
  repair(next, now);
  return next;
}

/** Checks that run on every load: settings within range, dice counts, and the roll clock. */
function repair(next: GameState, now: number): void {
  // Settings that no longer exist are dropped, so a later change still validates.
  const known = Object.fromEntries(
    Object.entries(next.settings ?? {}).filter(([key]) => Object.hasOwn(DEFAULT_SETTINGS, key)),
  ) as Partial<GameSettings>;
  next.settings = {
    ...DEFAULT_SETTINGS,
    ...known,
    autoRollSeconds: AUTO_ROLL_SECONDS.includes(next.settings?.autoRollSeconds)
      ? next.settings.autoRollSeconds
      : DEFAULT_SETTINGS.autoRollSeconds,
    trackDice: typeof next.settings?.trackDice === 'boolean' ? next.settings.trackDice : DEFAULT_SETTINGS.trackDice,
  };
  next.diceCounts = Object.fromEntries(
    Object.keys(emptyDiceCounts()).map(total => {
      const count = next.diceCounts?.[Number(total)];
      return [total, Number.isSafeInteger(count) && count! >= 0 ? count : 0];
    }),
  );
  updateAwards(next);
  if (next.phase !== 'roll' || !next.settings.autoRollSeconds || next.rollHeldMs !== null) next.rollDeadline = null;
  else if (!Number.isFinite(next.rollDeadline) || next.rollDeadline === undefined)
    next.rollDeadline = now + next.settings.autoRollSeconds * 1000;
}
