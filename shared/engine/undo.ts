import { scoutRules } from '../cartographers';
import { copyData } from '../copy';
import { TUNING } from '../default-settings';
import { CHOICE_CLOCKS, choiceMs, type ShortChoice, timeFactor } from '../rules';
import type { GameAction, GameState, UndoRecord } from '../types';

/**
 * Undo. A move can be taken back until something hidden comes out: a roll, a card drawn or stolen,
 * a tile revealed. Those clear the history. Choices the clock made for someone can be taken back
 * too, even a steal (a second try at the same player takes the same card, see stealDraws).
 */

/** Moves that show or draw something hidden, so nothing up to them can be taken back. */
const REVEALS = new Set<GameAction['type']>([
  'roll',
  'roll-volcanoes',
  'buy-development',
  'peek-fog',
  'send-santa',
  'play-monopoly',
  'play-progress',
  'give-cards',
]);
/** Game moves that can be taken back when they reveal nothing. */
const REVERSIBLE = new Set<GameAction['type']>([
  'place-settlement',
  'place-road',
  'place-ship',
  'build-road',
  'build-ship',
  'move-ship',
  'build-settlement',
  'build-city',
  'build-relay',
  'build-megacity',
  'build-path',
  'build-watchtower',
  'burn',
  'chart-hex',
  'split-hex',
  'trade',
  'bank-trade',
  'confirm-trade',
  'accept-counter',
  'end-turn',
  'discard',
  'move-robber',
  'steal',
  'choose-gold',
  'take-candy',
  'play-knight',
  'play-road-building',
  'play-plenty',
  'finish-free-roads',
  'build-knight',
  'activate-knight',
  'promote-knight',
  'move-knight',
  'chase-robber',
  'place-knight',
  'build-wall',
  'improve-city',
]);
/** Moves that neither create nor clear undo history. */
const PASSIVE = new Set<GameAction['type']>([
  'offer-trade',
  'accept-trade',
  'decline-trade',
  'cancel-trade',
  'counter-trade',
  // Another player asking to build after this turn, or giving time, mustn't take the active player's undo away.
  'request-special-build',
  'cancel-special-build',
  'give-time',
  'set-double-time',
  // Thinking about a card before rolling isn't a move either.
  'hold-roll',
  'leave',
  'transfer-host',
]);
/** Moves kept to take back: each holds a copy of the game, and rooms are stored whole. */
const MAX_HISTORY = 16;

/** Whether a move showed someone something hidden. A steal the clock made is let off: its player chose nothing. */
function revealed(state: GameState, next: GameState, action: GameAction, timedOut: boolean): boolean {
  if (REVEALS.has(action.type)) return true;
  // A standard chart's numbers are drawn at random.
  if (action.type === 'chart-hex' && scoutRules(state)) return true;
  if (next.board.hexes.some((h, i) => state.board.hexes[i]?.terrain === 'fog' && h.terrain !== 'fog')) return true;
  const last = state.log.at(-1)?.id ?? 0;
  return !timedOut && next.log.some(entry => entry.id > last && entry.event?.kind === 'steal');
}

/** After a move: remember how to take it back, or forget the history when it can't be. */
export function recordUndo(
  state: GameState,
  next: GameState,
  actorId: string,
  action: GameAction,
  now: number,
  timedOut: boolean,
): void {
  if (PASSIVE.has(action.type)) return;
  next.proposal = null;
  if (!REVERSIBLE.has(action.type) || next.phase === 'finished' || revealed(state, next, action, timedOut)) {
    forgetUndo(next);
    return;
  }
  const {
    undo: _undo,
    undoHistory: _history,
    proposal: _proposal,
    board,
    roomId: _room,
    inviteCode: _code,
    boardPlayers: _boardPlayers,
    hostId: _host,
    version: _version,
    chat: _chat,
    log: _log,
    spectators: _spectators,
    settings: _settings,
    setupOrder: _setup,
    developmentDeck: _deck,
    testMode: _test,
    design: _design,
    map: _map,
    mapProposals: _proposals,
    stealDraws: _draws,
    ...rest
  } = state;
  // Charts and splits change the board; everything else leaves it out of the copy.
  const snapshot = { ...copyData(rest), ...(next.board === state.board ? {} : { board }) };
  next.undoHistory = [...state.undoHistory, ...(state.undo ? [state.undo] : [])].slice(1 - MAX_HISTORY);
  next.undo = {
    actorId,
    at: now,
    description: next.log.at(-1)?.text ?? action.type,
    snapshot,
    ...(timedOut ? { timedOut: true as const } : {}),
  };
}

/** Nothing earlier can be taken back now. */
export function forgetUndo(next: GameState): void {
  next.undo = null;
  next.undoHistory = [];
  next.stealDraws = {};
}

/**
 * The move `playerId` may ask to take back: their latest, when every move after it was a bot's or
 * was made by the clock (those happen again). Null when another person has moved since.
 */
export function undoTarget(state: GameState, playerId: string): UndoRecord | null {
  return targetAt(state, playerId)?.record ?? null;
}

function targetAt(state: GameState, playerId: string): { record: UndoRecord; earlier: UndoRecord[] } | null {
  const records = [...state.undoHistory, ...(state.undo ? [state.undo] : [])];
  for (let i = records.length - 1; i >= 0; i--) {
    const record = records[i]!;
    if (record.actorId === playerId) return { record, earlier: records.slice(0, i) };
    const bot = !!state.players.find(p => p.id === record.actorId)?.bot;
    if (!bot && !record.timedOut) return null;
  }
  return null;
}

/** True when this move passed play on: ending a turn or a special build, or finishing a setup step. */
export function undoEndsTurn(state: GameState, record: UndoRecord | null): boolean {
  const snapshot = record?.snapshot;
  if (!snapshot) return false;
  if (snapshot.phase === 'setup-road' || snapshot.phase === 'setup-settlement')
    return snapshot.setupIndex !== state.setupIndex;
  return (
    (snapshot.phase === 'build' || snapshot.phase === 'special-build') &&
    (snapshot.turn !== state.turn || snapshot.specialBuilder !== state.specialBuilder)
  );
}

/** True right after a person's move that passed play on or was made by the clock, so bots give them a moment. */
export function undoGrace(state: GameState): boolean {
  return state.players.some(p => {
    if (p.bot) return false;
    const record = undoTarget(state, p.id);
    if (!record) return false;
    // Only right after it: once a bot has moved on, it plays at its own pace.
    return record === state.undo ? undoEndsTurn(state, record) || !!record.timedOut : fromSameMoment(state, record);
  });
}

/** A move the clock made together with the latest ones (several people ran out at once). */
const fromSameMoment = (state: GameState, record: UndoRecord) => !!record.timedOut && record.at === state.updatedAt;

/** Choices on the robberDeadline clock, and the seconds each gets. */
const AIMS: Partial<Record<GameState['phase'], ShortChoice>> = { robber: 'robber', steal: 'steal', santa: 'santa' };
const PICKS: Partial<Record<GameState['phase'], ShortChoice>> = {
  discard: 'discard',
  gift: 'gift',
  gold: 'gold',
  catastrophe: 'burn',
};

/** Clocks that had run out get time again, or the same thing would happen at once. */
function freshClocks(next: GameState, now: number): void {
  const factor = timeFactor(
    next.players,
    next.players.map(p => p.id),
  );
  const ms = (choice: ShortChoice) => now + choiceMs(next.settings, choice) * factor;
  const soon = now + TUNING.undoSeconds * 1000;
  const aim = AIMS[next.phase];
  if (aim && next.robberDeadline !== null && next.robberDeadline < soon) next.robberDeadline = ms(aim);
  const pick = PICKS[next.phase];
  const clock = CHOICE_CLOCKS[next.phase as keyof typeof CHOICE_CLOCKS];
  if (pick && clock && next[clock] !== null && next[clock]! < soon) next[clock] = ms(pick);
  for (const cargo of next.phase === 'candy' ? (next.candyLoad ?? []) : [])
    if (cargo.deadline !== null && cargo.deadline < soon) cargo.deadline = ms('candy');
  if (next.turnDeadline !== null && next.turnDeadline < soon) next.turnDeadline = soon;
  next.turnExpired = false;
}

/** The game as it was before `playerId`'s move, with what isn't part of a move kept as it is now. */
export function takeBack(
  state: GameState,
  playerId: string,
  now: number,
  shiftClocks: (state: GameState, milliseconds: number) => void,
): { game: GameState; description: string } | null {
  const target = targetAt(state, playerId);
  if (!target) return null;
  const { record, earlier } = target;
  const snapshot = copyData(record.snapshot);
  const game: GameState = {
    ...state,
    ...snapshot,
    // A name changed since that move stays changed.
    players: snapshot.players.map(p => ({ ...p, name: state.players.find(q => q.id === p.id)?.name ?? p.name })),
    version: state.version,
    chat: state.chat,
    spectators: state.spectators,
    log: state.log,
    undo: earlier.at(-1) ?? null,
    undoHistory: earlier.slice(0, -1),
    proposal: null,
  };
  // The log keeps what was undone; the card count must not read it again.
  game.handGuess = { ...game.handGuess, logId: state.log.at(-1)?.id ?? game.handGuess.logId };
  shiftClocks(game, now - record.at);
  if (record.timedOut || (game.turnDeadline ?? now) <= now) freshClocks(game, now);
  return { game, description: record.description };
}
