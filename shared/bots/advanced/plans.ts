import { BUILD_COSTS } from '../../engine/core';
import { boardIndex } from '../../seafaring';
import { type GameView, type ResourceBag, TILE_RESOURCES } from '../../types';
import { COSTS, resourceWeights } from '../analysis';
import type { Economy, Target } from './economy';
import { distanceFrom, isOpen } from './geometry';
import { roadRace } from './road-race';
import { goalLean } from './strategy';
import { cornerYield } from './value';

/**
 * What the Advanced bot works toward, chosen the way a player weighs options: every concrete plan
 * (a city here, a settlement there, a route to a spot, exploring fog, a development card, Longest
 * Road) gets its full cost, the turns until we can pay it, and its payoff in points: points now
 * plus the cards its production brings over the rest of the game, times the chance an opponent
 * doesn't take it first. The plan with the most payoff per turn of waiting wins, and every other
 * decision (trades, spare cards, the robber) serves it.
 *
 * Everything is in one currency (points), so no plan needs its own weight: the knobs are only how
 * many cards a point is worth and how long the game has left.
 */

export type PlanKind = 'city' | 'settlement' | 'route' | 'explore' | 'development' | 'road';

export interface Plan {
  kind: PlanKind;
  /** Every card the plan still needs, routes included. */
  cost: ResourceBag;
  /** Points, now and from production over the rest of the game, if it succeeds. */
  payoff: number;
  /** The corner it builds on or heads for. */
  vertexId?: string;
  /** Routes: the way there. */
  path?: Target;
  /** Longest Road race: the next road or ship to build. */
  edge?: string;
  /** Only for cards nothing else needs: it never displaces a goal that compounds. */
  spare?: boolean;
}

const SHIP = BUILD_COSTS.ship;

/** Development deck shares (standard deck): points, knights, and progress cards. */
const DECK = { point: 5 / 25, knight: 14 / 25, progress: 6 / 25 };

/** Points per card, and rounds the game probably has left. */
export function horizon(econ: Economy): { card: number; rounds: number } {
  const { view, knobs } = econ;
  const leader = Math.max(...view.players.map(p => (p.id === view.selfId ? p.points : p.publicPoints)));
  const left = Math.max(1, view.settings.victoryPoints - leader);
  const rounds = knobs.horizonModel >= 0.5 ? roundsBySize(view.players.length, left) : knobs.roundsPerPoint * left;
  return { card: knobs.pointPerCard, rounds: Math.min(25, Math.max(2, rounds)) };
}

/**
 * Rounds left per point the leader still needs, by table size: every seat collects on every roll,
 * so a round brings more cards at a bigger table. Fit on 400 shipped self-play games
 * (training/analysis/2026-11-29-rounds-left.md); 7–8 seats use the 6-seat line.
 */
const ROUNDS_BY_SIZE: Record<number, [number, number]> = {
  2: [2.14, 6.9],
  3: [2.29, 0.3],
  4: [1.76, -0.4],
  5: [1.14, 0.4],
  6: [1.07, -0.2],
};

function roundsBySize(players: number, left: number): number {
  const [slope, constant] = ROUNDS_BY_SIZE[Math.min(6, Math.max(2, players))]!;
  return slope * left + constant;
}

/** Points from extra production (pips) over the rounds left, rarer resources for us worth more. */
const weightCache = new WeakMap<Economy, ReturnType<typeof resourceWeights>>();

/** Our resource weights (rarer for us counts more), once per decision. */
function weightsOf(econ: Economy): ReturnType<typeof resourceWeights> {
  let w = weightCache.get(econ);
  if (!w) {
    w = resourceWeights(econ.board, econ.view.selfId);
    weightCache.set(econ, w);
  }
  return w;
}

/**
 * `wait`: rounds until we can pay for the building; with `arrivalDiscount` it produces only for
 * the rounds left after that (a spot reached late in the game pays little).
 */
export function productionPoints(econ: Economy, gain: { production: ResourceBag; choice: number }, wait = 0): number {
  const { card } = horizon(econ);
  const rounds = Math.max(0, horizon(econ).rounds - econ.knobs.arrivalDiscount * wait);
  const weights = weightsOf(econ);
  let cards = gain.choice * 1.3;
  for (const r of TILE_RESOURCES) cards += gain.production[r] * weights[r];
  // Pips are 36ths of a roll; every seat rolls once a round.
  return (cards / 36) * econ.view.players.length * rounds * card;
}

/**
 * Chance an open corner is still ours when we get there, `turns` from now: the rival model's odds
 * (rivals.ts, which already counts how long each player needs), or a rule of thumb by distance.
 */
function raceOdds(econ: Economy, c: number, distance: number, turns: number): number {
  if (econ.knobs.raceModel >= 0.5) return econ.raceFactor(c, distance);
  const them = econ.opponentDistance(c);
  if (them > distance + 1) return 1;
  const p = 1 - econ.knobs.racePenalty * (them <= distance ? 1 : 0.5);
  // The longer we wait, the likelier they get there first.
  return Math.max(0.05, p - 0.04 * turns);
}

function plus(a: ResourceBag, b: ResourceBag, times = 1): ResourceBag {
  const out = { ...a };
  for (const r of TILE_RESOURCES) out[r] += b[r] * times;
  return out;
}

/**
 * A settlement's return: its point, island bonus, and production over the rounds left, plus what
 * it makes possible next (a city there later: `cityOption` of that city's own return).
 */
function settlementPayoff(econ: Economy, vertexId: string, wait: number): number {
  const c = econ.geo.indexOf.get(vertexId)!;
  const production = productionPoints(econ, cornerYield(econ, vertexId), wait);
  let points = 1 + econ.islandBonus(c) + production;
  if (econ.self.citiesLeft) points += econ.knobs.cityOption * (1 + production / 2);
  if (econ.knobs.frontierOption > 0) points += econ.knobs.frontierOption * frontierGain(econ, c);
  const harbor = econ.geo.harbor[c];
  if (harbor === 'any') points += 0.3;
  else if (harbor && econ.production[harbor] >= 5) points += 0.5;
  return points;
}

/**
 * What settling corner `c` opens up: the best open corner two or three pieces beyond it that our
 * routes don't already come closer to, as a share of a settlement's return there, discounted by
 * distance and by the race for it.
 */
function frontierGain(econ: Economy, c: number): number {
  const { geo } = econ;
  let best = 0;
  for (const t of frontierSpots(econ)) {
    const d = geo.distance[c * geo.n + t.corner]!;
    // Two or three pieces on (one away is too close to settle), and not nearer to a route we have.
    if (d < 2 || d > 3 || t.ours <= d) continue;
    best = Math.max(best, (t.gain * econ.raceFactor(t.corner, d)) / (1 + econ.knobs.distanceCost * d ** 1.5));
  }
  return best;
}

const spotCache = new WeakMap<Economy, { corner: number; ours: number; gain: number }[]>();

/** Open land corners with our distance to them and a settlement's return there (once per decision). */
function frontierSpots(econ: Economy): { corner: number; ours: number; gain: number }[] {
  let spots = spotCache.get(econ);
  if (spots) return spots;
  const { geo } = econ;
  const occupied = new Uint8Array(geo.n);
  for (const id of Object.keys(econ.view.buildings)) occupied[geo.indexOf.get(id)!] = 1;
  const ours = econ.frontiers[econ.seat]!;
  spots = [];
  for (let t = 0; t < geo.n; t++) {
    if (!geo.land[t] || !isOpen(geo, occupied, t)) continue;
    const gain = 1 + productionPoints(econ, cornerYield(econ, geo.ids[t]!));
    spots.push({ corner: t, ours: distanceFrom(geo, ours, t), gain });
  }
  spotCache.set(econ, spots);
  return spots;
}

/** Every plan worth weighing now. */
export function makePlans(econ: Economy, paths: Map<string, Target>, fog: Map<string, Target>): Plan[] {
  const { view, self } = econ;
  const plans: Plan[] = [];
  // Only when we can build: other decisions don't need it, and it is the costly part of a plan list.
  const race =
    econ.knobs.roadRace > 0 && (view.phase === 'build' || view.phase === 'special-build') ? roadRace(econ) : null;
  const own = Object.entries(view.buildings).filter(([, b]) => b.playerId === view.selfId);
  const cityWait = econ.turnsToAfford(view.hand, COSTS.city);
  if (self.citiesLeft)
    for (const [id, b] of own)
      if (b.kind === 'settlement')
        plans.push({
          kind: 'city',
          cost: COSTS.city,
          payoff: 1 + productionPoints(econ, cornerYield(econ, id), cityWait),
          vertexId: id,
        });
  if (self.settlementsLeft) {
    const turns = econ.turnsToAfford(view.hand, COSTS.settlement);
    for (const id of econ.spotIds) {
      const odds = raceOdds(econ, econ.geo.indexOf.get(id)!, 0, turns);
      plans.push({
        kind: 'settlement',
        cost: COSTS.settlement,
        payoff: settlementPayoff(econ, id, turns) * odds + (race?.blockAt(econ.geo.indexOf.get(id)!) ?? 0),
        vertexId: id,
      });
    }
    for (const [id, path] of paths) {
      const c = econ.geo.indexOf.get(id)!;
      const piece = path.firstKind === 'ship' ? SHIP : COSTS.road;
      const cost = plus(COSTS.settlement, piece, path.distance);
      const turns = econ.turnsToAfford(view.hand, cost);
      const payoff =
        settlementPayoff(econ, id, turns) * raceOdds(econ, c, path.distance, turns) +
        (race ? race.blockAt(c) + race.routeCredit(path.firstEdge, path.distance) : 0);
      plans.push({ kind: 'route', cost, payoff, vertexId: id, path });
    }
  }
  plans.push(...explorePlans(econ, fog));
  if (view.developmentRemaining) plans.push({ kind: 'development', cost: COSTS.development, payoff: cardPayoff(econ) });
  // The race adds roads for spare cards; taking the award when it is close stays a goal of its own.
  plans.push(...fixedRoadGoal(econ));
  if (race) plans.push(...race.plans.map(p => ({ kind: 'road' as const, ...p })));
  if (econ.knobs.pieceScarcity > 0) chargeScarcePieces(econ, plans);
  // A strategy (strategy.ts) leans the same goals one way; 1 everywhere for the shipped bot.
  for (const plan of plans) plan.payoff *= goalLean(econ.knobs, plan.kind);
  return plans;
}

/**
 * With few settlement pieces left, a settlement here is one we can't place at a better spot later.
 * Payoff per turn of waiting favors the quick spot, which is right only while pieces remain for
 * the better one too. So each settlement or route plan is charged a share of how far it falls
 * short of the best spot we could still reach in time (the best is not charged). A city soon
 * frees a piece, so it counts as one more left.
 */
function chargeScarcePieces(econ: Economy, plans: Plan[]): void {
  const { view, self } = econ;
  const { rounds } = horizon(econ);
  const cityWait = Math.min(
    Infinity,
    ...plans.filter(p => p.kind === 'city').map(p => econ.turnsToAfford(view.hand, p.cost)),
  );
  const left = self.settlementsLeft + (cityWait < SOON_CITY ? 1 : 0);
  const share = (econ.knobs.pieceScarcity * Math.max(0, 4 - left)) / 3;
  if (share <= 0) return;
  const places = plans.filter(p => p.kind === 'settlement' || p.kind === 'route');
  const inTime = places.filter(p => econ.turnsToAfford(view.hand, p.cost) <= rounds * IN_TIME);
  const best = Math.max(0, ...inTime.map(p => p.payoff));
  for (const p of places) p.payoff = Math.max(p.payoff * 0.1, p.payoff - share * Math.max(0, best - p.payoff));
}

/** Rounds within which a city counts as freeing a settlement piece. */
const SOON_CITY = 6;
/** Share of the rounds left a spot may take to afford and still count as the one to save for. */
const IN_TIME = 0.6;

/** The simple Longest Road goal: a flat worth when one to three roads would take it. */
function fixedRoadGoal(econ: Economy): Plan[] {
  const { view, self } = econ;
  const end = econ.knobs.roadAtEnd;
  if (end >= 0.5 && end < 1.5 && econ.knobs.roadRace > 0) return [];
  // Early cards go to what compounds (as the road race holds back until `roadFrom`).
  const spare = econ.knobs.roadGoalSpare >= 0.5 && horizon(econ).rounds > econ.knobs.roadFrom;
  const others = Math.max(4, ...view.players.filter(p => p.id !== view.selfId).map(p => p.longestRoad));
  const holding = view.longestRoadId === view.selfId;
  const gap = others + 1 - self.longestRoad;
  if (gap < 1 || gap > Math.min(3, self.roadsLeft + self.shipsLeft)) return [];
  // Two points (or keeping them) while nobody passes us again.
  // Only the holder when someone wins scores the award: worth its points times the chance it sticks.
  const payoff = end >= 1.5 ? 2 * keepChance(view) : holding ? 1.2 : 1.4;
  return [{ kind: 'road', cost: plus(emptyCost(), COSTS.road, gap), payoff, spare }];
}

/**
 * Chance a seat that takes Longest Road now still holds it when the game ends: low early and at big
 * tables, where others have many turns to build past it. Fit by eye to shipped self-play
 * (`award-keep`, training/analysis/2026-11-29-award-keep.md): at 3 players about 25% before 40% of the
 * target, 60% midway, 90% near the end; at 2 players about 80% midway; at 6 about 35% midway.
 */
export function keepChance(view: GameView): number {
  const leader = Math.max(...view.players.map(p => (p.id === view.selfId ? p.points : p.publicPoints)));
  const progress = Math.min(1, leader / view.settings.victoryPoints);
  const size = Math.sqrt(3 / Math.max(2, view.players.length));
  return Math.min(0.95, Math.max(0.1, (0.25 + 0.6 * progress) * size));
}

const emptyCost = (): ResourceBag => ({
  wood: 0,
  brick: 0,
  sheep: 0,
  wheat: 0,
  ore: 0,
  lodestone: 0,
  paper: 0,
  cloth: 0,
  coin: 0,
});

/** A development card: a point, a knight (toward Largest Army, and a robber move), or a progress card. */
function cardPayoff(econ: Economy): number {
  const { view, self } = econ;
  const { card } = horizon(econ);
  const others = Math.max(2, ...view.players.filter(p => p.id !== view.selfId).map(p => p.knights));
  const held = view.development.filter(c => c.kind === 'knight').length;
  const needed = Math.max(1, others + 1 - self.knights - held);
  const army = view.largestArmyId === view.selfId ? 0 : 2 / (needed + 1);
  // A knight steals a card and frees a tile; a progress card is worth about two and a half cards.
  return DECK.point + DECK.knight * (army + 1.5 * card) + DECK.progress * 2.5 * card;
}

/**
 * Fog: reaching a corner reveals the fog tiles it touches. Each producing one pays a card at
 * once, and new land may give a spot to settle: worth a settlement's return less its cost (the
 * settlement still has to be paid for), at half for the chance the spot is poor or taken.
 * The odds come from the map's fog mix, which every player can see.
 */
function explorePlans(econ: Economy, fog: Map<string, Target>): Plan[] {
  const { view } = econ;
  const land = view.features.fogLand;
  if (!land || !fog.size) return [];
  const index = boardIndex(view.board);
  const { card } = horizon(econ);
  // A typical new corner: about ten pips, spread over the resources.
  const average = {
    production: { wood: 2, brick: 2, sheep: 2, wheat: 2, ore: 2, lodestone: 0, paper: 0, cloth: 0, coin: 0 },
    choice: 0,
  };
  const newSpot = Math.max(0, 1 + productionPoints(econ, average) - 4 * card);
  const plans: Plan[] = [];
  for (const [id, path] of fog) {
    const tiles = index.vertex.get(id)!.hexIds.filter(h => index.hex.get(h)!.terrain === 'fog').length;
    const piece = path.firstKind === 'ship' ? SHIP : COSTS.road;
    const cost = plus(emptyCost(), piece, path.distance);
    const payoff = econ.knobs.exploreValue * (tiles * land * card + (1 - (1 - land) ** tiles) * newSpot * 0.5);
    plans.push({ kind: 'explore', cost, payoff, vertexId: id, path });
  }
  return plans;
}

/** Payoff per turn of waiting: what the bot ranks plans by. */
export function planScore(econ: Economy, plan: Plan, hand = econ.view.hand): number {
  return plan.payoff / (1 + econ.turnsToAfford(hand, plan.cost));
}
