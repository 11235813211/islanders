import type { GameRecord } from '../shared/replay';
import type { GameAction, GameState } from '../shared/types';
import { replayGame } from './replays';

/**
 * A person's moves in a saved game with the position before each (records-positions). Kept apart
 * from the bot code so `positions-at.ts` can run it in a worktree at an old commit, on the engine
 * the game was played on.
 */

/**
 * Game moves compared. Trade offers and answers are left out: they resolve over several steps, and
 * the rollouts drop open offers.
 */
export const COMPARED = new Set<GameAction['type']>([
  'place-settlement',
  'place-road',
  'place-ship',
  'roll',
  'roll-volcanoes',
  'discard',
  'move-robber',
  'steal',
  'choose-gold',
  'build-road',
  'build-ship',
  'move-ship',
  'build-settlement',
  'build-city',
  'build-relay',
  'buy-development',
  'play-knight',
  'play-monopoly',
  'play-plenty',
  'play-road-building',
  'finish-free-roads',
  'bank-trade',
  'trade',
  'chart-hex',
  'split-hex',
  'peek-fog',
  'end-turn',
]);

/** Is an offer open to this seat? Older engines kept a single `tradeOffer`. */
function offersTo(state: GameState, actor: string): boolean {
  const old = (state as { tradeOffer?: { to?: string[] } | null }).tradeOffer;
  const offers = state.tradeOffers ?? (old ? [old] : []);
  return offers.some(o => !o.to || o.to.includes(actor));
}

/** One of the person's moves and the position before it, as saved by `records-positions`. */
export interface Position {
  game: number;
  step: number;
  actor: string;
  person: GameAction;
  state: GameState;
}

/**
 * The person's compared moves in one record, with the position before each. This half needs the
 * engine the game was played on, so it can run at an old commit; the positions are upgraded with
 * the room migrations before the bot judges them (`decisionsAt`).
 */
export function recordPositions(record: GameRecord, game: number): Position[] {
  const actor = `s${record.seats.indexOf(null)}`;
  const out: Position[] = [];
  replayGame(record, ({ index, step, before }) => {
    if (step.kind !== 'action' || step.actor !== actor || !step.action || !COMPARED.has(step.action.type)) return;
    // Answers to offers made to the person are trade moves too.
    if (offersTo(before, actor)) return;
    out.push({ game, step: index, actor, person: step.action, state: before });
  });
  return out;
}
