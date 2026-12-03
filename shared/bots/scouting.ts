import { stationShares } from '../cartographers';
import { BUILD_COSTS } from '../engine/core';
import { relaySpots } from '../engine/legal';
import { COUNTED_NETWORKS, networkPoints } from '../networks';
import { hexNumbers } from '../rules';
import { boardIndex } from '../seafaring';
import { type GameAction, type GameView, RESOURCES } from '../types';
import { bestRelay, givesLodestone, relayMove, tradeToward } from './cartographers';
import { chartMove, settleable, stationTrainPips, type TileTuning, tileDots } from './charting';

/**
 * Cartographers Variant 1 for every bot level, kept simple: a watchtower when it can, a path that
 * opens a settlement it can already pay for, a chart or lookout with the lodestone left over.
 */

/** Fewest dots a corner needs to be worth a path and the settlement after it. */
const PATH_MIN_DOTS = 7;

/** Dots this station collects, counting each card. */
const stationDots = (view: GameView, edgeId: string) =>
  stationTrainPips(view, edgeId) +
  stationShares(view, edgeId).reduce((sum, [hex, cards]) => sum + cards * tileDots(hexNumbers(hex)), 0);

/** The lookout whose watchtower would pay most. */
function watchtowerMove(view: GameView): GameAction | null {
  const tower = { ...view, watchtowers: view.legal.watchtowers };
  const [best] = [...view.legal.watchtowers].sort((a, b) => stationDots(tower, b) - stationDots(tower, a));
  return best ? { type: 'build-watchtower', edgeId: best } : null;
}

/** A path to a good corner where this seat can pay for a settlement now and has no other spot for one. */
function pathMove(view: GameView): GameAction | null {
  const self = view.players.find(p => p.id === view.selfId)!;
  const affordable = RESOURCES.every(r => view.hand[r] >= BUILD_COSTS.settlement[r]);
  // Paths join nothing: a settlement at one's end counts only as one of the networks that do.
  if (networkPoints(view, view.selfId).length >= COUNTED_NETWORKS) return null;
  if (!affordable || !self.settlementsLeft || view.legal.settlements.length) return null;
  const index = boardIndex(view.board);
  const relayEnd = (v: string) => index.vertex.get(v)!.edgeIds.some(id => view.relays.includes(id));
  let best: { edgeId: string; dots: number } | null = null;
  for (const edgeId of view.legal.paths) {
    const edge = index.edge.get(edgeId)!;
    for (const v of [edge.a, edge.b]) {
      if (!settleable(view, v) || relayEnd(v)) continue;
      const dots = index.vertex.get(v)!.hexIds.reduce((sum, id) => sum + tileDots(hexNumbers(index.hex.get(id)!)), 0);
      if (dots >= PATH_MIN_DOTS && (!best || dots > best.dots)) best = { edgeId, dots };
    }
  }
  return best && { type: 'build-path', edgeId: best.edgeId };
}

/** What this seat saves lodestone for: a lookout to upgrade, else a spot for one, else nothing. */
export function scoutUse(view: GameView): 'watchtower' | 'relay' | null {
  const self = view.players.find(p => p.id === view.selfId)!;
  if (view.relays.some(id => view.roads[id] === view.selfId && !view.watchtowers.includes(id))) return 'watchtower';
  return self.relaysLeft && bestRelay(view, relaySpots(view, view.selfId)) ? 'relay' : null;
}

/** A bot's own turn under Variant 1, given what its level planned. */
export function scoutTurn(view: GameView, planned: GameAction, tuning: TileTuning): GameAction {
  const first = watchtowerMove(view) ?? pathMove(view);
  if (first) return first;
  // Settlements and cities clear paths and score points: never put tile moves ahead of them.
  if (planned.type === 'build-settlement' || planned.type === 'build-city') return planned;
  const use = scoutUse(view);
  const spare = view.hand.lodestone - (use ? BUILD_COSTS[use].lodestone : 0);
  if (spare >= BUILD_COSTS.survey.lodestone) {
    const chart = chartMove(view, tuning);
    if (chart) return chart;
  }
  const lastStep = () => relayMove(view) ?? (use ? tradeToward(view, use) : null);
  if (use && givesLodestone(planned)) return lastStep() ?? { type: 'end-turn' };
  return planned.type === 'end-turn' ? (lastStep() ?? planned) : planned;
}
