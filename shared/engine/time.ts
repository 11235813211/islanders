import { type BotThought, botThink, chooseBotAction } from '../bots';
import { burnChoice } from '../bots/burn';
import { candyChoice } from '../bots/candy';
import { choiceGroups, fillChoice } from '../choices';
import { candyPickers, hasAnswered } from '../rules';
import {
  type BotLevel,
  type BotPersonality,
  type CandyCargo,
  DEFAULT_BOT_LEVEL,
  type GameAction,
  type GameState,
} from '../types';
import { applyAction } from './apply';
import { addLog, cloneState, GameError, getActivePlayerId, undoEndsTurn } from './core';
import { reproposeDeferred } from './trade';
import { getView } from './view';

/** How long a bot "thinks" before each move, so people can follow along. */
export const BOT_THINK_MS = 450;
/**
 * Extra wait before a bot starts its turn after a person ends theirs, so that person can undo. It
 * also lets the person's roll finish tumbling (2.6 s) on a slow device before the bot rolls, even
 * when they end their turn straight after rolling.
 */
export const UNDO_GRACE_MS = 3500;
/**
 * Extra wait after a bot's roll (with its icebergs and eruptions) before its next move, so the
 * dice, drifting icebergs, and cards flying out play out before it builds or ends its turn.
 */
export const ROLL_SHOW_MS = 3000;
/** How long a bot's offer stays open for people to answer once someone has already said yes. */
export const BOT_OFFER_WAIT_MS = 8000;
/**
 * A bot answers another bot's offer this long after it was made, plus up to BOT_ANSWER_SPREAD_MS
 * (different for each bot), so people can read a trade between bots before it closes.
 */
export const BOT_ANSWER_MS = 1500;
export const BOT_ANSWER_SPREAD_MS = 1500;
/** Safety valve: a bot that has done this much in one turn ends it. */
const MAX_BOT_STEPS_PER_TURN = 30;

const isBot = (state: GameState, id: string) => !!state.players.find(p => p.id === id)?.bot;
const playing = (state: GameState) => !['lobby', 'pick-board', 'finished'].includes(state.phase);

/** The bot seat that should act next, or null when no bot needs to act. */
export function pendingBotActor(state: GameState): string | null {
  if (state.pausedAt !== null || !playing(state)) return null;
  if (state.phase === 'discard')
    return Object.keys(state.pendingDiscards).find(id => state.pendingDiscards[id]! > 0 && isBot(state, id)) ?? null;
  if (state.phase === 'gold') return Object.keys(state.pendingGold).find(id => isBot(state, id)) ?? null;
  if (state.phase === 'candy') {
    return candyPickers(state.candyLoad).find(id => isBot(state, id)) ?? null;
  }
  if (state.phase === 'catastrophe') {
    const id = state.pendingBurns[0]?.playerId;
    return id && isBot(state, id) ? id : null;
  }
  if (state.phase === 'gift') return Object.keys(state.ck?.gifts ?? {}).find(id => isBot(state, id)) ?? null;
  const offers = state.phase === 'build' ? state.tradeOffers : [];
  for (const offer of offers) {
    const responder = offer.to.find(id => isBot(state, id) && !hasAnswered(offer, id));
    if (responder) return responder;
  }
  // A bot that made an offer picks a partner once someone says yes (see botDueAt for the wait) or everyone has answered.
  const botOffer = offers.find(offer => isBot(state, offer.fromId));
  if (botOffer)
    return botOffer.acceptedBy.length || botOffer.to.every(id => hasAnswered(botOffer, id)) ? botOffer.fromId : null;
  const active = getActivePlayerId(state);
  return active && isBot(state, active) ? active : null;
}

/** True right after a person ended their turn, while they can still undo it. */
const endTurnUndoable = (state: GameState) => undoEndsTurn(state) && !isBot(state, state.undo!.actorId);

/** The active bot's own roll (or the icebergs and eruptions it set off) is the latest move. */
const justRolled = (state: GameState, actor: string) =>
  getActivePlayerId(state) === actor && ['roll', 'iceberg', 'eruption'].includes(state.log.at(-1)?.event?.kind ?? '');

/** When the next bot move is due, or null. */
export function botDueAt(state: GameState): number | null {
  const actor = pendingBotActor(state);
  if (!actor) return null;
  if (state.phase === 'build') {
    // A person's offer is answered at once; another bot's after a moment people can follow.
    const incoming = state.tradeOffers.find(o => o.to.includes(actor) && !hasAnswered(o, actor));
    if (incoming)
      return isBot(state, incoming.fromId)
        ? Math.max(state.updatedAt, incoming.createdAt + answerDelay(state, incoming.id, actor))
        : state.updatedAt;
    // A bot's offer with a yes but people still to answer waits a while, so they can say yes too.
    const offer = state.tradeOffers.find(o => o.fromId === actor);
    if (offer && !offer.to.every(id => hasAnswered(offer, id)))
      return Math.max(state.updatedAt + BOT_THINK_MS, Math.min(offer.createdAt + BOT_OFFER_WAIT_MS, offer.expiresAt));
  }
  const grace = endTurnUndoable(state) ? UNDO_GRACE_MS : justRolled(state, actor) ? ROLL_SHOW_MS : 0;
  return state.updatedAt + BOT_THINK_MS + grace;
}

/**
 * When a bot answers a bot's offer, after it was made: BOT_ANSWER_MS plus a per-bot share of the
 * spread. Hashed by seat, not player id, so recorded games (which rename ids) replay the same.
 */
function answerDelay(state: GameState, offerId: string, botId: string): number {
  const seat = state.players.findIndex(p => p.id === botId);
  let hash = seat + 1;
  for (const c of offerId) hash = (Math.imul(hash, 31) + c.charCodeAt(0)) >>> 0;
  return BOT_ANSWER_MS + (hash % (BOT_ANSWER_SPREAD_MS + 1));
}

function botStepsThisTurn(state: GameState, id: string): number {
  const name = state.players.find(p => p.id === id)!.name;
  return state.log.filter(entry => entry.turn === state.turn && entry.text.startsWith(name)).length;
}

/** A bot's work on one starting placement, kept by the room between requests. */
export interface BotThinking {
  key: string;
  thought: BotThought;
}

/** Identifies the decision: who is placing, and what is on the board. */
function placementKey(state: GameState, id: string): string {
  const pieces = Object.entries(state.buildings).map(([vertex, b]) => `${vertex}=${b.playerId}`);
  return `${id}|${pieces.sort().join()}`;
}

const thoughtFor = (state: GameState, id: string, thinking?: BotThinking | null) =>
  thinking?.key === placementKey(state, id) ? thinking.thought : undefined;

/** A bot seat's personality (people have none, whoever plays for them). */
const personalityOf = (state: GameState, id: string): BotPersonality | undefined => {
  const seat = state.players.find(p => p.id === id);
  return seat?.bot ? seat.personality : undefined;
};

/** The level whose placement is due now (a bot's, or one made for a seat out of time), or null. */
function placementDue(
  state: GameState,
  now: number,
): { id: string; level: BotLevel; personality?: BotPersonality } | null {
  if (state.phase !== 'setup-settlement' || state.pausedAt !== null) return null;
  const id = getActivePlayerId(state);
  if (!id) return null;
  if (state.turnDeadline !== null && state.turnDeadline <= now) {
    const personality = personalityOf(state, id);
    return { id, level: DEFAULT_BOT_LEVEL, personality };
  }
  const due = botDueAt(state);
  const bot = state.players.find(p => p.id === id)?.bot;
  return bot && due !== null && due <= now ? { id, level: bot, personality: personalityOf(state, id) } : null;
}

/**
 * Does one piece of a slow bot decision that is due now. Returns the work so far, to hand to the
 * next call and then to `advanceTime`, or null when the move can be made. The state never changes
 * here and the move comes out the same, so a lost result only costs the work again.
 */
export function thinkAhead(state: GameState, now: number, held?: BotThinking | null): BotThinking | null {
  const due = placementDue(state, now);
  if (!due) return null;
  const thought = botThink(getView(state, due.id), due.level, thoughtFor(state, due.id, held), due.personality);
  return thought && { key: placementKey(state, due.id), thought };
}

/** Apply one bot move. Falls back to simpler choices so a bot can never stall the table. */
function runBotStep(state: GameState, now: number, random: () => number, thinking?: BotThinking | null): GameState {
  const id = pendingBotActor(state)!;
  const level = state.players.find(p => p.id === id)!.bot ?? DEFAULT_BOT_LEVEL;
  const view = getView(state, id);
  const builds = botStepsThisTurn(state, id);
  const attempts: (() => GameAction)[] = [
    () =>
      builds > MAX_BOT_STEPS_PER_TURN && state.phase === 'build'
        ? { type: 'end-turn' }
        : chooseBotAction(view, {
            level,
            personality: personalityOf(state, id),
            thought: thoughtFor(state, id, thinking),
          }),
    () => chooseBotAction(view, { level: 'beginner', builds: 99 }),
    () => bankGold(state, id),
  ];
  for (const attempt of attempts) {
    try {
      return applyAction(state, id, attempt(), random, now);
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
    }
  }
  // Nothing legal came back: end the bot's turn if it is building, otherwise let the turn clock handle it.
  if (state.phase === 'build' && getActivePlayerId(state) === id)
    return applyAction(state, id, { type: 'end-turn' }, random, now);
  const next = cloneState(state);
  next.updatedAt = now + 60_000;
  return next;
}

/** The loaded candy train whose pick runs out of time first. */
function candyDue(state: GameState): CandyCargo | null {
  const timed = (state.candyLoad ?? []).filter(cargo => cargo.deadline !== null);
  return timed.sort((a, b) => a.deadline! - b.deadline!)[0] ?? null;
}

/** The phase deadline that is running, if any: the roll (or volcano dice), discards, gold picks, the robber, or a steal. */
function phaseDeadline(state: GameState): number | null {
  if (state.phase === 'roll' || state.phase === 'eruption') return state.rollDeadline;
  if (['discard', 'gift', 'catastrophe'].includes(state.phase)) return state.discardDeadline;
  if (state.phase === 'gold') return state.goldDeadline;
  if (state.phase === 'candy') return candyDue(state)?.deadline ?? null;
  if (state.phase === 'robber' || state.phase === 'steal' || state.phase === 'santa') return state.robberDeadline;
  return null;
}

/**
 * When advanceTime will next change this game by itself (a deadline or a bot move), or null. The
 * room's alarm is set from this, so every deadline fires on time even with nobody sending moves.
 */
export function nextDueAt(state: GameState): number | null {
  const times: (number | null)[] = [state.proposal?.expiresAt ?? null];
  if (state.pausedAt === null) {
    times.push(...state.tradeOffers.map(o => o.expiresAt), phaseDeadline(state), botDueAt(state));
    if (playing(state) && state.turnHeldAt === null) times.push(state.turnDeadline);
  }
  const due = times.filter((time): time is number => time !== null);
  return due.length ? Math.min(...due) : null;
}

/** What a bot did for a person who ran out of time, as the log says it. */
const TAKEOVER_TEXT: Partial<Record<GameAction['type'], string>> = {
  roll: 'rolled',
  'roll-volcanoes': 'rolled the volcano dice',
  discard: 'discarded',
  'move-robber': 'moved the robber',
  steal: 'picked whom to rob',
  'choose-gold': 'picked gold',
  'take-candy': 'took from the candy train',
  'give-cards': 'gave cards',
  burn: 'picked what burned',
  'place-knight': 'placed a knight',
  'build-settlement': 'placed a settlement',
  'build-road': 'placed a road',
  'build-ship': 'placed a ship',
};

/**
 * Apply a forced choice for `id`, noting it in the log when a bot made it for a person. The log entry
 * goes first so it sits before what the choice caused (a steal, a roll's payout).
 */
function forced(state: GameState, id: string, action: GameAction, random: () => number, now: number): GameState {
  const player = state.players.find(p => p.id === id);
  const text = TAKEOVER_TEXT[action.type];
  if (!text || !player || player.bot) return applyAction(state, id, action, random, now);
  const noted = cloneState(state);
  addLog(noted, `A bot ${text} for ${player.name}.`, { kind: 'takeover', playerId: id, action: action.type });
  return applyAction(noted, id, action, random, now);
}

/** Called by durable alarms; deadlines and bots never depend on an open browser. */
export function advanceTime(
  state: GameState,
  now: number,
  random: () => number = Math.random,
  thinking?: BotThinking | null,
): GameState {
  const next = cloneState(state);
  let changed = false;
  if (next.proposal && next.proposal.expiresAt <= now) {
    next.proposal = null;
    changed = true;
  }
  if (next.pausedAt === null) {
    if (next.tradeOffers.some(o => o.expiresAt <= now)) {
      next.tradeOffers = next.tradeOffers.filter(o => o.expiresAt > now);
      reproposeDeferred(next, now);
      next.updatedAt = now;
      changed = true;
    }
    if (next.turnDeadline !== null && next.turnDeadline <= now && next.turnHeldAt === null && playing(next))
      return finishTimedTurn(next, now, random, thinking);
    if (next.phase === 'roll' && next.rollDeadline !== null && next.rollDeadline <= now)
      return applyAction(next, getActivePlayerId(next)!, { type: 'roll' }, random, now);
    if (next.phase === 'eruption' && next.rollDeadline !== null && next.rollDeadline <= now)
      return applyAction(next, getActivePlayerId(next)!, { type: 'roll-volcanoes' }, random, now);
    if (next.phase === 'discard' && next.discardDeadline !== null && next.discardDeadline <= now)
      return discardForAll(next, now, random);
    if (next.phase === 'gift' && next.discardDeadline !== null && next.discardDeadline <= now)
      return giveForAll(next, now, random);
    if (next.phase === 'catastrophe' && next.discardDeadline !== null && next.discardDeadline <= now) {
      const id = next.pendingBurns[0]!.playerId;
      return forced(next, id, burnChoice(getView(next, id)), random, now);
    }
    if (next.phase === 'gold' && next.goldDeadline !== null && next.goldDeadline <= now)
      return chooseGoldForAll(next, now, random);
    const late = next.phase === 'candy' ? candyDue(next) : null;
    if (late && late.deadline! <= now) {
      const id = late.picks[0]!.playerId;
      return forced(next, id, candyChoice(getView(next, id)), random, now);
    }
    if (
      (next.phase === 'robber' || next.phase === 'steal' || next.phase === 'santa') &&
      next.robberDeadline !== null &&
      next.robberDeadline <= now
    ) {
      const id = getActivePlayerId(next)!;
      return forced(next, id, chooseBotAction(getView(next, id), { level: DEFAULT_BOT_LEVEL }), random, now);
    }
  }
  if (changed) {
    next.version++;
    return next;
  }
  const due = botDueAt(state);
  return due !== null && due <= now ? runBotStep(state, now, random, thinking) : state;
}

/**
 * A gold pick the bank can surely pay, spread over the resources it has most of. Bots can't
 * always know (bank counts are hidden at two players), so this is the fallback when theirs is refused.
 */
export function bankGold(state: GameState, id: string): GameAction {
  const groups = choiceGroups(state.pendingGold[id] ?? 0, state.pendingSplit[id]);
  const resources = fillChoice(groups, state.bank, (options, bag) =>
    [...options].sort((x, y) => state.bank[y] - bag[y] - (state.bank[x] - bag[x])),
  );
  return { type: 'choose-gold', resources };
}

/** Gold time ran out: pick for everyone still choosing, as an Advanced bot would. */
function chooseGoldForAll(state: GameState, now: number, random: () => number): GameState {
  let next = state;
  for (const id of Object.keys(state.pendingGold)) {
    if (next.phase !== 'gold' || !next.pendingGold[id]) continue;
    try {
      next = forced(next, id, chooseBotAction(getView(next, id), { level: DEFAULT_BOT_LEVEL }), random, now);
    } catch (error) {
      if (!(error instanceof GameError)) throw error;
      next = forced(next, id, bankGold(next, id), random, now);
    }
  }
  return next;
}

/** Discard time ran out: discard for everyone still choosing, as an Advanced bot would. */
function discardForAll(state: GameState, now: number, random: () => number): GameState {
  let next = state;
  for (const id of Object.keys(state.pendingDiscards)) {
    if (next.phase !== 'discard' || !next.pendingDiscards[id]) continue;
    for (const level of [DEFAULT_BOT_LEVEL, 'beginner'] as const) {
      try {
        next = forced(next, id, chooseBotAction(getView(next, id), { level }), random, now);
        break;
      } catch (error) {
        if (!(error instanceof GameError)) throw error;
      }
    }
  }
  return next;
}

/** Wedding time ran out: everyone who still owes cards gives what a bot would. */
function giveForAll(state: GameState, now: number, random: () => number): GameState {
  let next = state;
  for (const id of Object.keys(state.ck?.gifts ?? {})) {
    if (next.phase !== 'gift' || !next.ck?.gifts[id]) continue;
    next = forced(next, id, chooseBotAction(getView(next, id), { level: DEFAULT_BOT_LEVEL }), random, now);
  }
  return next;
}

/**
 * A person ran out of time: only the choices the game can't go on without are made for them
 * (setup placements, the roll, discards, the robber, a steal, gold, volcano dice), as an Advanced
 * bot would. Nothing is built, bought, traded, or played; Road Building just stops.
 */
function forcedChoice(state: GameState, id: string, level: BotLevel, thought?: BotThought): GameAction | null {
  switch (state.phase) {
    case 'roll':
      return { type: 'roll' };
    case 'eruption':
      return { type: 'roll-volcanoes' };
    case 'free-roads':
      return { type: 'finish-free-roads' };
    case 'build':
      return null;
    default:
      return chooseBotAction(getView(state, id), { level, allowOffers: false, thought });
  }
}

/** Who must act next during an expired turn: someone discarding or choosing gold, else the active seat. */
function nextChooser(state: GameState): string {
  if (state.phase === 'discard') return Object.keys(state.pendingDiscards).find(id => state.pendingDiscards[id]! > 0)!;
  if (state.phase === 'gold') return Object.keys(state.pendingGold)[0]!;
  if (state.phase === 'candy') return candyPickers(state.candyLoad)[0]!;
  if (state.phase === 'gift') return Object.keys(state.ck!.gifts)[0]!;
  if (state.phase === 'catastrophe') return state.pendingBurns[0]!.playerId;
  return getActivePlayerId(state)!;
}

/**
 * Finish exactly one expired turn (or setup placement). A bot seat plays the rest of its turn; for
 * a person only the forced choices are made (see forcedChoice), then the turn ends.
 */
function finishTimedTurn(
  state: GameState,
  now: number,
  random: () => number,
  thinking?: BotThinking | null,
): GameState {
  // A special builder who runs out of time just passes; nobody builds for them.
  if (state.phase === 'special-build') {
    const next = applyAction(state, state.specialBuilder!, { type: 'end-turn' }, random, now);
    next.undo = null;
    next.undoHistory = [];
    return next;
  }
  let next = cloneState(state);
  let builds = 0;
  const turn = state.turn;
  const setupIndex = state.setupIndex;
  const active = next.players.find(p => p.id === getActivePlayerId(next))!;
  if (!active.bot) addLog(next, `${active.name} ran out of time.`);
  for (let step = 0; step < 40; step++) {
    if (next.phase === 'finished' || next.phase === 'special-build') break;
    if (next.turn !== turn || next.setupIndex !== setupIndex) break;
    const id = nextChooser(next);
    const view = getView(next, id);
    const thought = thoughtFor(next, id, thinking);
    const choices: (() => GameAction | null)[] = active.bot
      ? [
          () =>
            chooseBotAction(view, {
              level: DEFAULT_BOT_LEVEL,
              personality: active.personality,
              builds,
              allowOffers: false,
              thought,
            }),
          () => chooseBotAction(view, { level: 'beginner', builds: 99 }),
        ]
      : [() => forcedChoice(next, id, DEFAULT_BOT_LEVEL, thought), () => forcedChoice(next, id, 'beginner')];
    let applied: GameAction | null = null;
    for (const choose of choices) {
      const action = choose();
      if (!action) continue;
      try {
        next = active.bot ? applyAction(next, id, action, random, now) : forced(next, id, action, random, now);
        applied = action;
        break;
      } catch (error) {
        if (!(error instanceof GameError)) throw error;
      }
    }
    if (!applied) break;
    if (['build-road', 'build-ship', 'build-settlement', 'build-city', 'buy-development'].includes(applied.type))
      builds++;
  }
  if (next.phase === 'build' && next.turn === turn)
    next = applyAction(next, getActivePlayerId(next)!, { type: 'end-turn' }, random, now);
  next.undo = null;
  next.undoHistory = [];
  next.proposal = null;
  return next;
}
