import type { BotPersonality } from '../types';
import { makeAdvanced } from './advanced';
import { TRAINED } from './advanced/params';
import type { Brain } from './types';

/**
 * Advanced bots that lean one way, chosen per seat by admins (the `set-bot-personality` action).
 * Each is the shipped bot with a few numbers changed, so it still weighs what it likes against
 * everything else: a spot that is taken, blocked, or poor is passed over. Standard has no brain of its own: it plays the level's. To add one: list it in
 * BOT_PERSONALITIES (shared/types.ts) and here.
 */
export const PERSONALITIES: Record<BotPersonality, { label: string; brain: Brain | null }> = {
  standard: { label: 'Standard', brain: null },
  lodestone: {
    label: 'Lodestone',
    brain: makeAdvanced({
      ...TRAINED,
      knobs: { ...TRAINED.knobs, lodestoneSpot: 2.6, setupLodestone: 3, chartLodestoneTile: 2 },
    }),
  },
};
