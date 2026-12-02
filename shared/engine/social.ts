import { copyData } from '../copy';
import { cleanName, nameTaken } from '../settings';
import type { GameAction, GameState, Proposal } from '../types';
import { shiftCandyClocks } from './candy';
import { addLog, cloneState, requireRule } from './core';

const ACTIVE_PHASES = (state: GameState) => !['lobby', 'pick-board', 'finished'].includes(state.phase);
export const PROPOSAL_MS = 45_000;

/** Push every running clock later, e.g. after a pause or an undo. */
export function shiftClocks(state: GameState, milliseconds: number): void {
  if (state.turnDeadline !== null) state.turnDeadline += milliseconds;
  if (state.rollDeadline !== null) state.rollDeadline += milliseconds;
  if (state.goldDeadline !== null) state.goldDeadline += milliseconds;
  if (state.robberDeadline !== null) state.robberDeadline += milliseconds;
  if (state.discardDeadline !== null) state.discardDeadline += milliseconds;
  shiftCandyClocks(state, milliseconds);
  // A held turn clock was already stopped for this time, so its start moves on too.
  if (state.turnHeldAt !== null) state.turnHeldAt += milliseconds;
  for (const offer of state.tradeOffers) {
    offer.createdAt += milliseconds;
    offer.expiresAt += milliseconds;
  }
}

/**
 * Votes a proposal needs: an undo needs one other person to agree (the proposer's vote counts,
 * so two in all); pause and resume need one other too, except with two people, where the
 * proposer alone decides.
 */
export function votesNeeded(proposal: Pick<Proposal, 'kind' | 'required'>): number {
  if (proposal.kind === 'undo') return Math.min(proposal.required.length, 2);
  return Math.min(proposal.required.length, proposal.required.length <= 2 ? 1 : 2);
}

function resolveProposal(state: GameState, now: number): GameState {
  const proposal = state.proposal!;
  const yes = proposal.accepted.filter(id => proposal.required.includes(id)).length;
  if (yes < votesNeeded(proposal)) return state;
  if (proposal.kind === 'pause') {
    state.pausedAt = now;
    state.pauseReason = 'vote';
    addLog(state, 'The players paused the game.');
  }
  if (proposal.kind === 'resume') {
    shiftClocks(state, now - state.pausedAt!);
    state.pausedAt = null;
    state.pauseReason = null;
    addLog(state, 'The players resumed the game.');
  }
  if (proposal.kind === 'undo') {
    const undo = state.undo!;
    const history = [...state.undoHistory];
    const snapshot = copyData(undo.snapshot);
    const restored: GameState = {
      ...state,
      ...snapshot,
      // A name changed since that move stays changed.
      players: snapshot.players.map(p => ({ ...p, name: state.players.find(q => q.id === p.id)?.name ?? p.name })),
      version: state.version,
      chat: state.chat,
      spectators: state.spectators,
      log: state.log,
      undo: history.pop() ?? null,
      undoHistory: history,
      proposal: null,
    };
    shiftClocks(restored, now - undo.at);
    addLog(restored, `The players undid: ${undo.description}`);
    return restored;
  }
  state.proposal = null;
  return state;
}

/**
 * Change a member's name. Names are unique in a room because guests get their seat back by typing
 * theirs. Not logged: it isn't a game move, and the scoreboard shows it.
 */
function setName(next: GameState, playerId: string, typed: string): void {
  const name = cleanName(typed);
  requireRule(name, 'Use a name of 1–24 characters, without markup or control characters.');
  const members = [...next.players, ...next.spectators];
  const member = members.find(m => m.id === playerId)!;
  requireRule(name !== member.name, 'That is already your name.');
  requireRule(!nameTaken(members, name, playerId), 'Someone in this room already has that name.');
  member.name = name;
}

/** Chat, name changes, proposals, and votes. Returns null for any other action. */
export function socialAction(
  state: GameState,
  playerId: string,
  action: GameAction,
  now: number,
  online?: string[],
): GameState | null {
  if (!['chat', 'set-name', 'propose', 'vote'].includes(action.type)) return null;
  const member = [...state.players, ...state.spectators].find(p => p.id === playerId);
  requireRule(member, 'You are not a member of this room.');
  let next = cloneState(state);
  if (action.type === 'chat') {
    const last = [...next.chat].reverse().find(message => message.senderId === playerId);
    requireRule(!last || now - last.at >= 1000, 'Wait a moment before sending another message.');
    next.chat.push({
      id: `chat-${next.version + 1}`,
      senderId: playerId,
      name: member.name,
      text: action.text.trim(),
      at: now,
      spectator: !next.players.some(p => p.id === playerId),
    });
    next.chat = next.chat.slice(-80);
  } else if (action.type === 'set-name') {
    setName(next, playerId, action.name);
  } else if (action.type === 'propose' || action.type === 'vote') {
    requireRule(
      next.players.some(p => p.id === playerId),
      'Spectators cannot vote or change the game.',
    );
    requireRule(ACTIVE_PHASES(next), 'Start a game before proposing a change.');
    if (action.type === 'propose') {
      requireRule(
        !next.proposal || next.proposal.expiresAt <= now || next.proposal.rejected.length > 0,
        'A proposal is already open.',
      );
      if (action.kind === 'undo')
        requireRule(
          next.undo && next.undo.actorId === playerId && next.pausedAt === null,
          'You can request undo of your latest build, trade, or turn change.',
        );
      if (action.kind === 'pause') requireRule(next.pausedAt === null, 'The game is already paused.');
      if (action.kind === 'resume') requireRule(next.pausedAt !== null, 'The game is not paused.');
      // Bots never vote. In a solo test room one person holds every seat, so an undo needs no
      // votes (pause and resume still collect them there, to try out voting). Pause and resume
      // only need people who are connected.
      const required =
        next.testMode && action.kind === 'undo'
          ? [playerId]
          : next.players
              .filter(p => !p.bot && (action.kind === 'undo' || !online || online.includes(p.id) || p.id === playerId))
              .map(p => p.id);
      next.proposal = {
        id: `proposal-${next.version + 1}`,
        kind: action.kind,
        fromId: playerId,
        required,
        accepted: [playerId],
        rejected: [],
        expiresAt: now + PROPOSAL_MS,
        description:
          action.kind === 'undo'
            ? next.undo!.description
            : action.kind === 'pause'
              ? 'Pauses once another player agrees'
              : 'Resume the game',
      };
      next = resolveProposal(next, now);
    } else {
      const proposal = next.proposal;
      requireRule(
        proposal && proposal.id === action.proposalId && proposal.expiresAt > now && !proposal.rejected.length,
        'That proposal has expired.',
      );
      requireRule(
        proposal.required.includes(playerId) && !proposal.accepted.includes(playerId),
        'Your vote has already been recorded or is not needed.',
      );
      if (action.accept) {
        proposal.accepted.push(playerId);
        next = resolveProposal(next, now);
      } else {
        addLog(next, `${member.name} declined the ${proposal.kind} proposal.`);
        proposal.rejected.push(playerId);
        proposal.expiresAt = now + 5000;
      }
    }
  }
  next.version++;
  return next;
}

/** Freeze clocks while nobody is connected. Returns the same object when nothing changes. */
export function idlePause(state: GameState, now: number): GameState {
  if (!ACTIVE_PHASES(state) || state.pausedAt !== null) return state;
  const next = cloneState(state);
  next.pausedAt = now;
  next.pauseReason = 'idle';
  next.proposal = null;
  next.version++;
  addLog(next, 'Paused while everyone is away.');
  return next;
}

/** Undo an idle pause when someone reconnects. Vote pauses stay until players vote to resume. */
export function idleResume(state: GameState, now: number): GameState {
  if (state.pauseReason !== 'idle' || state.pausedAt === null) return state;
  const next = cloneState(state);
  shiftClocks(next, now - next.pausedAt!);
  next.pausedAt = null;
  next.pauseReason = null;
  next.updatedAt = now;
  next.version++;
  addLog(next, 'Resumed.');
  return next;
}

/**
 * Note in the log that a person connected or disconnected (no-op outside a game). The version stays
 * the same: a connection blip isn't a move, so it mustn't void undo proposals made against the
 * current version, or make a reconnect look like a replayed action.
 */
export function logPresence(state: GameState, playerId: string, online: boolean): GameState {
  const player = state.players.find(p => p.id === playerId && !p.bot);
  if (!ACTIVE_PHASES(state) || !player) return state;
  const next = cloneState(state);
  addLog(next, `${player.name} ${online ? 'connected' : 'disconnected'}.`, { kind: 'presence', playerId, online });
  return next;
}
