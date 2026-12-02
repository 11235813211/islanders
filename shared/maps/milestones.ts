import { type BurnKind, type Catastrophe, type Milestone, PIECE_KINDS, type PieceReward } from './types';

/**
 * Milestones: what happens to a player the first time their public points reach some number.
 * Extra pieces join their supply; a catastrophe makes them burn a building. Pure helpers shared by
 * the engine, editor, map picker, and the badges on the board.
 */

export const isCatastrophe = (m: Milestone): m is Catastrophe => 'burn' in m;
export const isReward = (m: Milestone): m is PieceReward => !isCatastrophe(m);

/** What each kind of catastrophe does, for pickers and rules text. */
export const BURNS: Record<BurnKind, { label: string; text: string }> = {
  downgrade: { label: 'City to settlement', text: 'a city burns down to a settlement' },
  city: { label: 'City burns down', text: 'a city burns down' },
  settlement: { label: 'Settlement burns down', text: 'a settlement burns down' },
  either: {
    label: 'Either (player picks)',
    text: 'a settlement burns down, or a city burns down to a settlement',
  },
};
/** Whether a kind can burn the building's roads too (it has to be able to take a building away). */
export const canBurnRoads = (burn: BurnKind): boolean => burn !== 'downgrade';

/** The milestones for a table of `players`, by points; ones at the same points keep the map's order. */
export function milestonesFor(list: readonly Milestone[], players: number): Milestone[] {
  return list.filter(m => !m.players || m.players.includes(players)).sort((a, b) => a.points - b.points);
}

/**
 * Pieces a player's milestones add, for the most points they have had. With `waiting` (the index of
 * a catastrophe they haven't handled), pieces listed after it wait until it is done.
 */
export function rewardTotals(list: readonly Milestone[] | undefined, peak: number, waiting = Infinity) {
  const total = { settlements: 0, cities: 0, roads: 0, ships: 0, relays: 0, walls: 0, knights: 0 };
  (list ?? []).forEach((m, i) => {
    if (m.points > peak || isCatastrophe(m) || i > waiting) return;
    for (const kind of PIECE_KINDS) total[kind] += rewardCount(m, kind);
  });
  return total;
}

/** How many of one kind a reward adds. Older rewards leave ships out and give as many as roads. */
export const rewardCount = (reward: PieceReward, kind: (typeof PIECE_KINDS)[number]): number =>
  reward[kind] ?? (kind === 'ships' ? reward.roads : 0);

/** Which expansions' pieces to mention: a game's, or a board's. */
export interface PieceContext {
  sea?: boolean;
  cartographers?: boolean;
  knights?: boolean;
  /** Cartographers Variant 2 calls its relay stations lookouts. */
  lookouts?: boolean;
}

/** The kinds of pieces worth showing in this context. */
export function shownKinds(c: PieceContext): (typeof PIECE_KINDS)[number][] {
  const needs = { ships: c.sea, relays: c.cartographers, walls: c.knights, knights: c.knights };
  return PIECE_KINDS.filter(kind => !(kind in needs) || needs[kind as keyof typeof needs]);
}

const NAMES = {
  settlements: ['settlement', 'settlements'],
  cities: ['city', 'cities'],
  roads: ['road', 'roads'],
  ships: ['ship', 'ships'],
  relays: ['relay station', 'relay stations'],
  walls: ['city wall', 'city walls'],
  knights: ['knight of each rank', 'knights of each rank'],
} as const;

/** "+1 city, +2 roads", or what burns: one milestone in words. */
export function milestoneText(m: Milestone, context: PieceContext = {}): string {
  if (isCatastrophe(m))
    return `Catastrophe: ${BURNS[m.burn].text}${m.roads && canBurnRoads(m.burn) ? ', with its roads' : ''}`;
  return shownKinds(context)
    .flatMap(kind => {
      const n = rewardCount(m, kind);
      const lookout = kind === 'relays' && context.lookouts;
      const names = lookout ? (['lookout', 'lookouts'] as const) : NAMES[kind];
      return n ? [`+${n} ${n === 1 ? names[0] : names[1]}`] : [];
    })
    .join(', ');
}
