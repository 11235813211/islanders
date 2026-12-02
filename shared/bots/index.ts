import { picksNow } from '../choices';
import { hasAnswered } from '../rules';
import {
  type BotLevel,
  type BotPersonality,
  DEFAULT_BOT_LEVEL,
  type GameAction,
  type GameView,
  TILE_RESOURCES,
} from '../types';
import { advanced } from './advanced';
import { goldChoice, keepRoutePiece, specialBuild } from './analysis';
import { beginner } from './beginner';
import { burnChoice } from './burn';
import { candyChoice } from './candy';
import { cartographersTurn, keepsLodestone } from './cartographers';
import { splitGoldChoice } from './charting';
import { declinesCommodities, knightsAct } from './knights';
import { PERSONALITIES } from './personalities';
import { santaChoice } from './santa';
import { intermediate } from './strategic';
import type { BotOptions, BotThought, Brain, TurnOptions } from './types';

export type { BotOptions, BotThought, Brain } from './types';

/** Bot levels, weakest first. */
export const BOTS: Record<BotLevel, { brain: Brain; label: string }> = {
  beginner: { brain: beginner, label: 'Beginner' },
  intermediate: { brain: intermediate, label: 'Intermediate' },
  advanced: { brain: advanced, label: 'Advanced' },
};

/** A level's brain; an Advanced bot may have a personality. */
const brainOf = (level: BotLevel, personality: BotPersonality = 'standard'): Brain =>
  (level === 'advanced' && PERSONALITIES[personality].brain) || BOTS[level].brain;

/**
 * Choose one action for a seat from its own view (never hidden information).
 * Handles every situation a seat can be asked to act in: its turn, a discard,
 * an offer sent to it, or reviewing answers to its own offer.
 */
export function chooseBotAction(view: GameView, options: BotOptions = {}): GameAction {
  return actWith(brainOf(options.level ?? DEFAULT_BOT_LEVEL, options.personality), view, options);
}

/** One more piece of work on a slow decision, or null when `chooseBotAction` can simply answer. */
export function botThink(
  view: GameView,
  level: BotLevel,
  done?: BotThought,
  personality?: BotPersonality,
): BotThought | null {
  return brainOf(level, personality).think?.(keepRoutePiece(view), done) ?? null;
}

/** The same, for any brain (training plays candidate brains this way). */
export function actWith(brain: Brain, given: GameView, options: TurnOptions = {}): GameAction {
  const view = keepRoutePiece(given);
  if (view.phase === 'catastrophe') return burnChoice(view);
  const knights = knightsAct(view, () => cartographersTurn(view, brain.turn(view, options), brain.tiles));
  if (knights) return knights;
  if (view.phase === 'discard') {
    // Where discoveries count toward the limit, a bot gives them up only once its cards run out.
    const owed = view.pendingDiscards[view.selfId] ?? 0;
    const cards = TILE_RESOURCES.reduce((n, r) => n + view.hand[r], 0);
    if (owed > cards) return { type: 'discard', resources: { ...view.hand, discovery: owed - cards } };
    return brain.discard(view);
  }
  if (picksNow(view, view.selfId)) {
    const gold = brain.gold ?? goldChoice;
    return view.pendingSplit[view.selfId]?.length ? splitGoldChoice(view, gold) : gold(view);
  }
  if (view.phase === 'special-build') return (brain.specialBuild ?? specialBuild)(view);
  if (view.phase === 'eruption') return { type: 'roll-volcanoes' };
  if (view.phase === 'santa') return santaChoice(view);
  if (view.phase === 'candy') return candyChoice(view);
  if (view.phase === 'build') {
    // The player whose turn it is can be sent an offer too, by someone trading off turn.
    const incoming = view.tradeOffers.find(o => o.to.includes(view.selfId) && !hasAnswered(o, view.selfId));
    if (incoming)
      // Bots don't value discoveries, so they pass on offers that include them.
      return incoming.give.discovery ||
        incoming.want.discovery ||
        keepsLodestone(view, incoming) ||
        declinesCommodities(view, incoming)
        ? { type: 'decline-trade', offerId: incoming.id }
        : answerOnly(brain.respond(view, incoming), incoming);
    const own = view.tradeOffers.find(o => o.fromId === view.selfId);
    if (own) return brain.review(view, own);
  }
  return cartographersTurn(view, brain.turn(view, options), brain.tiles);
}

/** A counter-offer takes only a yes or a no: a bot that would counter it says no. */
function answerOnly(action: GameAction, offer: { id: string; counterOf?: string }): GameAction {
  return offer.counterOf && action.type === 'counter-trade' ? { type: 'decline-trade', offerId: offer.id } : action;
}
