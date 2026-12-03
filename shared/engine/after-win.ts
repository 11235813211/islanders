import type { GameAction, GameState } from '../types';
import { GameError } from './core';

/**
 * Once the game is won, the winner may go on spending their hand: build, buy, and trade with the
 * bank as on their own turn. Nothing changes who won, and nobody else can move.
 */
const AFTER_WIN = new Set<GameAction['type']>([
  'build-road',
  'build-ship',
  'move-ship',
  'build-settlement',
  'build-city',
  'build-relay',
  'build-megacity',
  'build-path',
  'build-watchtower',
  'chart-hex',
  'split-hex',
  'peek-fog',
  'buy-development',
  'trade',
  'bank-trade',
  'build-knight',
  'activate-knight',
  'promote-knight',
  'build-wall',
  'improve-city',
]);

/** Whether this move is the winner playing on after the game. */
export const playsOn = (state: GameState, playerId: string, type: GameAction['type']): boolean =>
  state.phase === 'finished' && state.winnerId === playerId && AFTER_WIN.has(type);

/** The finished game as if it were the winner's own build phase, for checking and making their moves. */
export function winnersTurn(state: GameState): GameState {
  const turnIndex = state.players.findIndex(p => p.id === state.winnerId);
  if (turnIndex < 0) throw new GameError('This game has finished.');
  return { ...state, phase: 'build', turnIndex, resumePhase: null };
}

/** Back to a finished game after the winner's move: any choice it would have opened is dropped. */
export function backToFinished(state: GameState, next: GameState): void {
  next.phase = 'finished';
  next.turnIndex = state.turnIndex;
  next.resumePhase = null;
  next.freeRoads = 0;
  next.pendingGold = {};
  next.pendingSplit = {};
  next.pendingBurns = [];
}
