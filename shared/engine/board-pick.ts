import { generateBoard, islandSize, seededRandom } from '../board';
import { layTrains, trainStandardBoard } from '../maps/candy-board';
import { buildBoard } from '../maps/generate';
import { type BoardDesign, designFor } from '../maps/types';
import type { Board, GameSettings, GameState, GameView } from '../types';
import { addLog, type Handlers, humanPlayers, needPhase, requireRule } from './core';
import { placeNorthPole } from './santa';

/** Whether the room plays with candy trains: Christmas Candy with its train setting on. */
export const trainsOn = (settings: GameSettings) => settings.christmasCandy && settings.candyTrains;

/** A fresh board for the room's map: the standard island, or a new draw of the chosen design. */
export function boardFor(
  design: BoardDesign | null,
  layout: GameSettings['numberLayout'],
  random: () => number,
  players = 4,
  seafarers = !!design,
  /** Play the layout made for this many players instead of the one that fits `players`. */
  layoutFor?: number,
  /** Christmas Candy: lay the map's candy train tracks, or a generated one on a map without any. */
  trains = false,
): { board: Board; robber: string; pirate: string | null; fog: GameState['fog'] } {
  if (design) {
    const built = buildBoard(designFor(design, layoutFor ?? players), random, { trains });
    return seafarers ? built : { ...built, pirate: null };
  }
  const board = generateBoard(random, layout, islandSize(players), seafarers);
  // The standard spiral's numbers are the printed ones; a random layout's are drawn again around the track.
  if (trains && layout === 'ordered') layTrains({}, board, random);
  else if (trains) trainStandardBoard(board, random);
  return {
    board,
    robber: board.hexes.find(hex => hex.terrain === 'desert')!.id,
    // One ring of sea is all coast, so the pirate starts off the board until a 7 or a knight.
    pirate: null,
    fog: {},
  };
}

/**
 * How many players the map's layout is picked for: the host's chosen layout, or the table's size
 * (designFor then plays the layout that fits it).
 */
export const layoutCount = (next: GameState) => next.map?.layout?.min ?? next.players.length;

/** Most boards kept to go back to in the pick-board phase (the oldest is dropped). */
const MAX_BOARD_DRAWS = 19;
/** Extra draws compared to tell a map with nothing random; more makes a false "fixed" rarer. */
const FIXED_CHECK_DRAWS = 3;

/** A board for the room's map, seats, and settings. */
export function drawFor(state: GameState, random: () => number): ReturnType<typeof boardFor> {
  const { design, players, settings } = state;
  return boardFor(
    design,
    settings.numberLayout,
    random,
    players.length,
    settings.seafarers,
    layoutCount(state),
    trainsOn(settings),
  );
}

/** The board drawn from `seed`. The same seed always draws the same board. */
function drawFrom(state: GameState, seed: number): ReturnType<typeof boardFor> {
  return drawFor(state, seededRandom(seed));
}

/** The board, robber, pirate, and North Pole drawn from `seed`. */
function drawWithPole(state: GameState, seed: number) {
  const drawn = drawFrom(state, seed);
  // Its own stream, so the board drawn from a seed stays the same with or without Santa.
  const pole = placeNorthPole({ ...state, board: drawn.board }, seededRandom(seed ^ 0x5a17a));
  return { ...drawn, board: pole?.board ?? drawn.board, northPole: pole?.northPole ?? null };
}

/** Put the board drawn from `seed` on the table. */
function showDraw(next: GameState, seed: number): void {
  Object.assign(next, drawWithPole(next, seed));
}

/**
 * Whether every draw of the room's map looks the same (nothing on it is random), so drawing
 * another board would change nothing anyone can see.
 */
function sameEveryDraw(state: GameState, seed: number): boolean {
  const look = (s: number) => {
    const { board, robber, pirate, northPole } = drawWithPole(state, s);
    return JSON.stringify([board, robber, pirate, northPole]);
  };
  // Seeds taken from the first one, not the room's random, so the rest of the game draws the same.
  const others = seededRandom(seed ^ 0x6b1d);
  const first = look(seed);
  for (let i = 0; i < FIXED_CHECK_DRAWS; i++) if (look(Math.floor(others() * 2 ** 32)) !== first) return false;
  return true;
}

/**
 * Pick-board phase: one of the drawn boards (1-based), for anyone to look at without changing what
 * the host shows. Only public parts: fog tiles stay hidden.
 */
export function peekBoard(state: GameState, board: number): Pick<GameState, 'board' | 'robber' | 'pirate'> {
  requireRule(state.phase === 'pick-board', 'The board has been chosen.');
  const seed = state.boardSeeds[board - 1];
  requireRule(seed !== undefined, 'That board is gone.');
  const { board: drawn, robber, pirate } = drawFrom(state, seed);
  return { board: drawn, robber, pirate };
}

/** Draw a fresh board and keep its seed, so the host can come back to it. */
export function drawBoard(next: GameState, random: () => number): void {
  requireRule(!next.boardFixed, 'This map is the same every game.');
  const seed = Math.floor(random() * 2 ** 32);
  next.boardSeeds = [...next.boardSeeds.slice(-(MAX_BOARD_DRAWS - 1)), seed];
  next.boardShown = next.boardSeeds.length - 1;
  showDraw(next, seed);
}

/** Open the pick-board phase's draws: the first board, and whether the map can draw any other. */
export function firstDraw(next: GameState, random: () => number): void {
  next.boardSeeds = [];
  next.boardWants = [];
  next.boardFixed = false;
  drawBoard(next, random);
  next.boardFixed = sameEveryDraw(next, next.boardSeeds[0]!);
}

/** Close the pick-board phase: the board shown is the one played. */
export function endBoardPick(next: GameState): void {
  next.boardSeeds = [];
  next.boardShown = 0;
  next.boardWants = [];
  next.boardFixed = false;
}

/** The pick-board phase as everyone sees it; null in other phases. */
export function boardPickView(state: GameState): GameView['boardPick'] {
  if (state.phase !== 'pick-board') return null;
  const seated = new Set(humanPlayers(state).map(p => p.id));
  const wants = state.boardWants.flatMap(({ playerId, seed }) => {
    const board = state.boardSeeds.indexOf(seed) + 1;
    return board && seated.has(playerId) && playerId !== state.hostId ? [{ playerId, board }] : [];
  });
  return { shown: state.boardShown + 1, count: state.boardSeeds.length, fixed: state.boardFixed, wants };
}

/** The pick-board moves besides drawing: the host shows a drawn board or goes back to the lobby; anyone else asks to play one. */
export const boardPickHandlers: Pick<Handlers, 'show-board' | 'want-board' | 'back-to-lobby'> = {
  'show-board'({ next, playerId }, action) {
    needPhase(next, 'pick-board');
    requireRule(next.hostId === playerId, 'Only the host can choose the board.');
    const seed = next.boardSeeds[action.board - 1];
    requireRule(seed !== undefined, 'That board is gone.');
    next.boardShown = action.board - 1;
    showDraw(next, seed);
  },

  /** Reopen the lobby (seats, settings, map). Starting again deals the table afresh. */
  'back-to-lobby'({ next, player, playerId, random }) {
    needPhase(next, 'pick-board');
    requireRule(next.hostId === playerId, 'Only the host can go back to the lobby.');
    endBoardPick(next);
    // The points a version for this many players brought go back to the map's own, as the seats may change.
    const { design, settings } = next;
    if (design && settings.victoryPoints === designFor(design, layoutCount(next)).victoryPoints && !next.map?.layout)
      settings.victoryPoints = design.victoryPoints;
    Object.assign(next, drawFor(next, random), { northPole: null });
    next.phase = 'lobby';
    addLog(next, `${player.name} went back to the lobby.`);
  },

  /** Ask the host to play this board; asking for the same board again takes it back. */
  'want-board'({ next, playerId }, action) {
    needPhase(next, 'pick-board');
    requireRule(next.hostId !== playerId, 'The host starts the game with Play.');
    const seed = next.boardSeeds[action.board - 1];
    requireRule(seed !== undefined, 'That board is gone.');
    const again = next.boardWants.some(w => w.playerId === playerId && w.seed === seed);
    next.boardWants = next.boardWants.filter(w => w.playerId !== playerId);
    if (!again) next.boardWants.push({ playerId, seed });
  },
};
