import type { GameSettings } from './types';

/**
 * The settings every new room starts with. Edit the values here; the host can still change them
 * in the lobby. A wrong value fails `npm run typecheck` or `tests/settings.test.ts`.
 */
export const DEFAULT_SETTINGS: GameSettings = {
  // Points to win: 3 to 50.
  victoryPoints: 10,
  // Extra pieces at some points, on maps without their own. Changing points to win refills this
  // from POINT_REWARDS below; the host can then edit it.
  pieceRewards: [],
  // Seconds per turn: 15 to 900.
  turnSeconds: 90,
  // Seconds before the dice roll themselves: 0 (off), 5, 8, 10, 15, or 30.
  autoRollSeconds: 8,
  // Seconds a trade offer stays open: 15, 30, 45, 60, 90, or 120.
  tradeSeconds: 30,
  // The lobby's "Short choices" time: 10, 15, 20, 25, 30, 45, or 60. At 30 every short choice
  // gets the seconds in CHOICE_SECONDS below; a room set to 15 gets half of each, 60 twice.
  decisionSeconds: 30,
  // Cards you may hold on a 7 without discarding: 3 to 20.
  discardLimit: 10,
  // In games to 15 or more points, the limit rises to the leader's visible points: true or false.
  discardRises: true,
  // Robber can't block players with 2 or fewer points: true or false.
  friendlyRobber: true,
  // Dice: 'balanced' (shuffled deck of the 36 rolls) or 'random'.
  diceMode: 'balanced',
  // Show how often each number has been rolled: true or false.
  trackDice: true,
  // Number tokens on the standard island: 'ordered' (printed spiral) or 'random' (6s and 8s apart).
  numberLayout: 'ordered',
  // Show the bank's card counts: 'auto' (3+ players), 'always', or 'never'.
  showBank: 'auto',
  // Piece look: 'classic', 'chalet', 'korean', or 'gingerbread' (shown as Christmas).
  pieceStyle: 'classic',
  // The Christmas look (winter tiles, festive cards and colors): true or false.
  // Turning it on in the lobby also picks Christmas pieces and the North Pole (see linkChristmas).
  christmas: false,
  christmasCandy: false,
  // Christmas Candy rooms play with the candy train (a generated track on maps without routes).
  candyTrains: true,
  // Santa's North Pole on a desert, with its own number (with or without the Christmas look):
  // 'auto' (three or more players), 'always', or 'never'. Either Christmas look sets 'auto'.
  northPole: 'never',
  // Seafarers rules (ships, pirate): true or false.
  seafarers: false,
  // Where a road and a ship may join: 'anywhere' or 'settlement' (published rule).
  routeLinks: 'anywhere',
  // Jungle discoveries: 'kept', 'tradable', or 'card'.
  discoveries: 'kept',
  // Volcanoes pay a resource of the owner's choice: true or false.
  volcanoGold: true,
  // Setup settlements may touch a volcano: true or false.
  volcanoStart: true,
  // Eruption dice: 'balanced' or 'random'.
  volcanoDice: 'balanced',
  // Cartographers: gold fields and volcanoes may be charted too: true or false.
  chartSpecial: true,
  // Cartographers rules variant: 1 (standard) or 2 (shared/cartographers.ts). Only admins can change it in a room.
  cartographersVariant: 1,
  // Cities & Knights: true or false. Turning it on in the lobby also sets points to win to 13.
  citiesKnights: false,
};

/**
 * Seconds for each short choice before a bot chooses for the player, at the default "Short
 * choices" time (decisionSeconds 30 above). Edit them here. A room with another short-choice time
 * scales them all alike (choiceMs in rules.ts), and double time doubles them.
 */
export const CHOICE_SECONDS = {
  // Moving the robber (or the pirate) after a 7 or a knight.
  robber: 30,
  // Choosing whom to steal from once the robber has moved.
  steal: 20,
  // Picking which cards to discard on a 7.
  discard: 30,
  // Picking resources from a gold field or a paying volcano.
  gold: 30,
  // Each pick off a candy train.
  candy: 30,
  // Choosing what burns in a catastrophe.
  burn: 30,
  // Choosing whose buildings Santa visits.
  santa: 30,
  // Cities & Knights Wedding: picking the cards to give.
  gift: 30,
  // Each player's turn in the special build phase (5+ players), or the turn limit if shorter.
  // Not scaled by "Short choices".
  specialBuild: 20,
} as const;

/**
 * Extra pieces a room gets when the host sets points to win, on a map without its own: `pieces`
 * at `first` points, then again every `every` points, for each step at least `ahead` points below
 * the goal (10 from 14 points, 13 from 17, 16 from 20, ...).
 */
export const POINT_REWARDS = {
  first: 10,
  every: 3,
  ahead: 4,
  pieces: { settlements: 1, cities: 1, roads: 3, ships: 0 },
  /** With Seafarers on, the same count of roads is split between roads and ships. */
  seaPieces: { settlements: 1, cities: 1, roads: 2, ships: 2 },
} as const;

/**
 * Back-end tuning: the same for every room, never shown in the lobby. Edit the values here.
 */
export const TUNING = {
  // Seconds each trade, build, card played, or road to place adds to the turn clock (never above
  // a full turn).
  actionBonusSeconds: 20,
  // Seconds one player's Give time button adds to the clock of the player who is moving.
  giveTimeSeconds: 20,
  // Least seconds left on the turn clock after taking back a move the clock ended.
  undoSeconds: 20,
  // Trade offers one person may have open at once.
  maxOpenOffers: 3,
  // Maps one person may propose (or back) in the lobby at once.
  mapProposalsPerPlayer: 3,
  // Seconds the host may be disconnected before hosting passes to someone connected.
  hostAwaySeconds: 20,
  // Seconds between a client's pings. Background tabs may slow this down.
  pingSeconds: 3,
  // Seconds without a ping before a person counts as disconnected. Keep well above pingSeconds,
  // or background tabs flicker between connected and disconnected.
  disconnectSeconds: 10,
  // Generated candy trains (maps without drawn routes): share of the board's corners the track
  // runs past, and share of the land tiles it should border. The track length comes from the
  // first; among walks of that length the generator picks the one bordering closest to the second.
  candyTrainCornerShare: 0.12,
  candyTrainTileShare: 0.4,
  // Random numbers on tiles touching a candy train on 5 or 9 average this many dots fewer than the
  // rest of the board: the first at the start station, the second at the end of the track. Scaled by
  // the train number's dots; several trains combine as the root of the sum of squares (trainCuts).
  candyStartCut: 0.6,
  candyEndCut: 0.2,
} as const;
