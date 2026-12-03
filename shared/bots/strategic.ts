import { emptyBag } from '../engine/core';
import { setupSites } from '../maps/special';
import {
  type DevelopmentCard,
  type GameAction,
  type GameView,
  type Resource,
  type ResourceBag,
  TILE_RESOURCES,
  type TradeBag,
  type TradeOffer,
} from '../types';
import {
  Board,
  bagValue,
  COSTS,
  canPay,
  estimateHand,
  eventsThisTurn,
  expansionTarget,
  type Goal,
  linkAction,
  pips,
  resourceWeights,
  type SpotTuning,
  spotValue,
  turnsToAfford,
} from './analysis';
import type { Brain, TurnOptions } from './types';

/**
 * Intermediate: a hand-written planner (the Advanced bot before the trained one). It picks a
 * goal (city, settlement, development card), spends and trades toward it, targets the leader
 * with the robber, plays development cards on purpose, and estimates opponents' hands from what
 * they produce (for Monopoly, steals, and refusing trades with anyone close to winning).
 *
 * It is also the baseline the trained Advanced bot is measured against (training/README.md).
 * Ideas that tested no better than noise here, and were removed: lookahead on purchases,
 * city-vs-settlement comparison, Longest Road chasing, proactive harbor trades, and spending
 * down big hands.
 */
interface Profile {
  /** Corner scoring weights for setup choices. */
  spot: SpotTuning;
}

class Planner {
  readonly board: Board;
  readonly weights: ResourceBag;
  readonly production: ResourceBag;
  readonly self: GameView['players'][number];

  constructor(
    readonly view: GameView,
    readonly profile: Profile,
  ) {
    this.board = new Board(view);
    this.weights = resourceWeights(this.board, view.selfId);
    this.production = this.board.production(view.selfId);
    this.self = view.players.find(p => p.id === view.selfId)!;
  }

  get target() {
    return this.view.settings.victoryPoints;
  }

  /** Opponent closest to winning, by visible points. */
  leader() {
    return this.view.players
      .filter(p => p.id !== this.view.selfId)
      .sort((a, b) => b.publicPoints - a.publicPoints || b.resourceCount - a.resourceCount)[0];
  }

  ownSettlements(): string[] {
    return Object.entries(this.view.buildings)
      .filter(([, b]) => b.playerId === this.view.selfId && b.kind === 'settlement')
      .map(([id]) => id);
  }

  /** Main thing to save for, with its expected wait. */
  goal(): { goal: Goal; turns: number } {
    const options: { goal: Goal; turns: number; value: number }[] = [];
    const turns = (goal: Goal) => turnsToAfford(this.view, this.production, COSTS[goal]);
    if (this.self.citiesLeft && this.ownSettlements().length) {
      const gain = Math.max(...this.ownSettlements().map(id => bagValue(this.board.yieldAt(id), this.weights)));
      options.push({ goal: 'city', turns: turns('city'), value: 2 + gain / 6 });
    }
    const spot = expansionTarget(this.board, this.weights);
    if (this.self.settlementsLeft && (this.view.legal.settlements.length || spot)) {
      const roads = this.view.legal.settlements.length ? 0 : (spot?.distance ?? 0);
      options.push({ goal: 'settlement', turns: turns('settlement') + roads, value: 2 + (spot?.value ?? 4) / 6 });
    }
    if (this.view.developmentRemaining) options.push({ goal: 'development', turns: turns('development'), value: 1.4 });
    if (!options.length) return { goal: 'development', turns: 30 };
    options.sort((a, b) => b.value / (1 + b.turns) - a.value / (1 + a.turns));
    return options[0]!;
  }

  // ---- setup ----

  setupSettlement(): GameAction {
    const ids = setupSites(this.view.legal);
    const score = (id: string) => spotValue(this.board, id, this.weights, this.profile.spot);
    ids.sort((a, b) => score(b) - score(a) || a.localeCompare(b));
    return { type: 'place-settlement', vertexId: ids[0]! };
  }

  setupRoad(): GameAction {
    const edges = [...this.view.legal.roads, ...this.view.legal.ships].map(id => this.board.edge.get(id)!);
    const reach = (edgeId: string) => {
      const e = this.board.edge.get(edgeId)!;
      const far = this.view.buildings[e.a] ? e.b : e.a;
      const spots = [far, ...this.board.neighbors(far)].filter(v => this.board.isOpenSpot(v));
      return Math.max(0, ...spots.map(v => spotValue(this.board, v, this.weights)));
    };
    edges.sort((a, b) => reach(b.id) - reach(a.id));
    return linkAction(this.view, edges[0]!.id)!;
  }

  // ---- robber ----

  robberHex(): string {
    const leader = this.leader();
    const score = (hexId: string) => {
      const hex = this.board.hex.get(hexId)!;
      let value = 0;
      for (const id of hex.vertexIds) {
        const b = this.view.buildings[id];
        if (!b) continue;
        const owner = this.view.players.find(p => p.id === b.playerId)!;
        if (b.playerId === this.view.selfId) {
          value -= 12;
          continue;
        }
        const threat = 1 + owner.publicPoints / 4 + (owner.id === leader?.id ? 0.5 : 0);
        value += threat * (b.kind === 'city' ? 2 : 1) * pips(hex.number) + (owner.resourceCount ? 1 : 0);
      }
      return value;
    };
    return [...this.view.legal.robberHexes].sort((a, b) => score(b) - score(a))[0]!;
  }

  stealTarget(): string {
    const { goal } = this.goal();
    const need = COSTS[goal];
    const score = (id: string) => {
      const player = this.view.players.find(p => p.id === id)!;
      let value = player.resourceCount + player.publicPoints * 0.5;
      const hand = estimateHand(this.board, id);
      value += TILE_RESOURCES.reduce((n, r) => n + (this.view.hand[r] < need[r] ? hand[r] : 0), 0) * 1.5;
      return value;
    };
    return [...this.view.legal.stealTargets].sort((a, b) => score(b) - score(a))[0]!;
  }

  // ---- development cards ----

  playable(kind: DevelopmentCard['kind']): DevelopmentCard | undefined {
    return this.view.development.find(c => c.kind === kind && this.view.playableDevelopment.includes(c.id));
  }

  robberOnMe(): boolean {
    // The robber can start off the board on sea maps.
    const hex = this.board.hex.get(this.view.robber);
    return (
      !!hex && pips(hex.number) >= 3 && hex.vertexIds.some(id => this.view.buildings[id]?.playerId === this.view.selfId)
    );
  }

  knightTakesArmy(): boolean {
    const mine = this.self.knights + 1;
    const others = Math.max(0, ...this.view.players.filter(p => p.id !== this.view.selfId).map(p => p.knights));
    return mine >= 3 && mine > others && this.view.largestArmyId !== this.view.selfId;
  }

  developmentPlay(): GameAction | null {
    const knight = this.playable('knight');
    if (knight && (this.robberOnMe() || this.knightTakesArmy())) return { type: 'play-knight', cardId: knight.id };
    const { goal } = this.goal();
    const plenty = this.playable('year-of-plenty');
    if (plenty) {
      const missing = TILE_RESOURCES.flatMap(r =>
        Array<Resource>(Math.max(0, COSTS[goal][r] - this.view.hand[r])).fill(r),
      ).filter(r => this.view.bank[r]);
      const picks = [...missing, ...TILE_RESOURCES.filter(r => this.view.bank[r])].slice(0, 2);
      if (missing.length && missing.length <= 2 && picks.length) {
        const resources = emptyBag();
        for (const r of picks) resources[r]++;
        return { type: 'play-plenty', cardId: plenty.id, resources };
      }
    }
    const monopoly = this.playable('monopoly');
    if (monopoly) {
      const others = this.view.players.filter(p => p.id !== this.view.selfId);
      const held = (r: Resource) => others.reduce((n, p) => n + estimateHand(this.board, p.id)[r], 0);
      const resource = [...TILE_RESOURCES].sort((a, b) => held(b) * this.weights[b] - held(a) * this.weights[a])[0]!;
      if (held(resource) >= 3) return { type: 'play-monopoly', cardId: monopoly.id, resource };
    }
    const roadBuilding = this.playable('road-building');
    const links = this.view.legal.roads.length + this.view.legal.ships.length;
    if (roadBuilding && this.self.roadsLeft + this.self.shipsLeft >= 2 && this.self.settlementsLeft && links) {
      const spot = expansionTarget(this.board, this.weights);
      if (spot && spot.distance >= 1) return { type: 'play-road-building', cardId: roadBuilding.id };
    }
    return null;
  }

  // ---- building and trading ----

  /** A road or ship toward the best reachable open corner. */
  roadTowardTarget(maxDistance = 3): GameAction | null {
    const spot = expansionTarget(this.board, this.weights, maxDistance);
    return linkAction(this.view, spot?.firstEdge, spot?.firstKind);
  }

  bestSettlement(): string {
    return [...this.view.legal.settlements].sort(
      (a, b) => spotValue(this.board, b, this.weights) - spotValue(this.board, a, this.weights),
    )[0]!;
  }

  bestCity(): string {
    return [...this.view.legal.cities].sort(
      (a, b) => bagValue(this.board.yieldAt(b), this.weights) - bagValue(this.board.yieldAt(a), this.weights),
    )[0]!;
  }

  /** A bank trade that brings the goal within reach, never giving away goal resources. */
  bankTrade(goal: Goal): GameAction | null {
    const cost = COSTS[goal];
    const missing = TILE_RESOURCES.filter(r => this.view.hand[r] < cost[r] && this.view.bank[r]);
    if (!missing.length) return null;
    const shortfall = TILE_RESOURCES.reduce((n, r) => n + Math.max(0, cost[r] - this.view.hand[r]), 0);
    const credits = TILE_RESOURCES.reduce(
      (n, r) => n + Math.floor(Math.max(0, this.view.hand[r] - cost[r]) / this.view.tradeRates[r]),
      0,
    );
    if (credits < shortfall) return null;
    const give = [...TILE_RESOURCES]
      .filter(r => this.view.hand[r] - cost[r] >= this.view.tradeRates[r])
      .sort((a, b) => this.weights[a] - this.weights[b])[0];
    const receive = [...missing].sort((a, b) => this.weights[b] - this.weights[a])[0]!;
    return give ? { type: 'trade', give, receive } : null;
  }

  /**
   * One fair 1-for-1 offer per turn for a card the goal needs. Bots get it freely; people only when
   * it is the last card the goal needs, at most every third turn, and never the same offer again
   * within five turns (it was turned down, and little has changed since).
   */
  playerOffer(goal: Goal): GameAction | null {
    if (eventsThisTurn(this.view, ['offer'])) return null;
    const cost = COSTS[goal];
    const want = TILE_RESOURCES.filter(r => this.view.hand[r] < cost[r]).sort(
      (a, b) => this.weights[b] - this.weights[a],
    )[0];
    const give = TILE_RESOURCES.filter(r => this.view.hand[r] > cost[r]).sort(
      (a, b) => this.weights[a] - this.weights[b],
    )[0];
    if (!want || !give) return null;
    const short = TILE_RESOURCES.reduce((n, r) => n + Math.max(0, cost[r] - this.view.hand[r]), 0);
    const askPeople =
      short === 1 &&
      !recentOffer(this.view, 3, (_, __, people) => people) &&
      !recentOffer(this.view, 5, (g, w, people) => people && g[give] > 0 && w[want] > 0);
    const to = this.view.players
      .filter(p => p.id !== this.view.selfId && p.publicPoints < this.target - 2 && p.resourceCount > 0)
      .filter(p => p.bot || askPeople)
      .map(p => p.id);
    if (!to.length) return null;
    return {
      type: 'offer-trade',
      give: { ...emptyBag(), [give]: 1 },
      want: { ...emptyBag(), [want]: 1 },
      to,
    };
  }

  build({ builds = 0, allowOffers = true }: TurnOptions): GameAction {
    const { view } = this;
    if (builds >= 2 && !allowOffers) return { type: 'end-turn' };
    const play = this.developmentPlay();
    if (play) return play;
    const { goal } = this.goal();

    if (view.legal.cities.length) return { type: 'build-city', vertexId: this.bestCity() };
    if (view.legal.settlements.length) return { type: 'build-settlement', vertexId: this.bestSettlement() };

    if (goal === 'settlement') {
      const road = this.roadTowardTarget();
      if (road) return road;
    }
    const trade = this.bankTrade(goal);
    if (trade) return trade;
    if (view.developmentRemaining && canPay(view.hand, COSTS.development)) return { type: 'buy-development' };
    if (allowOffers) {
      const offer = this.playerOffer(goal);
      if (offer) return offer;
    }
    // Spare roads toward a nearby spot.
    if (this.self.roadsLeft + this.self.shipsLeft > 2) {
      const road = this.roadTowardTarget(2);
      if (road) return road;
    }
    return { type: 'end-turn' };
  }

  /** Is a trade worth it: better value for us, and not feeding someone about to win? */
  tradeIsGood(partnerId: string, get: ResourceBag, give: ResourceBag): boolean {
    const partner = this.view.players.find(p => p.id === partnerId);
    if (!partner || partner.publicPoints >= this.target - 2) return false;
    if (!canPay(this.view.hand, give)) return false;
    const { goal } = this.goal();
    const hand = { ...this.view.hand };
    for (const r of TILE_RESOURCES) hand[r] += get[r] - give[r];
    const before = turnsToAfford(this.view, this.production, COSTS[goal]);
    const after = turnsToAfford({ ...this.view, hand }, this.production, COSTS[goal]);
    return bagValue(get, this.weights) >= bagValue(give, this.weights) * 0.95 && after <= before;
  }
}

/** Did this seat make a matching offer within its last `turns` turns? `people`: it went to a person. */
function recentOffer(
  view: GameView,
  turns: number,
  matches: (give: TradeBag, want: TradeBag, people: boolean) => boolean,
): boolean {
  const since = view.turn - turns * view.players.length;
  const person = new Set(view.players.filter(p => !p.bot).map(p => p.id));
  return view.log.some(
    entry =>
      entry.event?.kind === 'offer' &&
      entry.event.playerId === view.selfId &&
      (entry.turn ?? 0) > since &&
      matches(
        entry.event.give,
        entry.event.want,
        (entry.event.to ?? []).some(id => person.has(id)),
      ),
  );
}

/** Intermediate's settings. */
const INTERMEDIATE: Profile = { spot: { variety: 2.5, harbor: 0.3 } };

function makeBrain(profile: Profile): Brain {
  return {
    turn(view: GameView, options: TurnOptions): GameAction {
      const p = new Planner(view, profile);
      switch (view.phase) {
        case 'setup-settlement':
          return p.setupSettlement();
        case 'setup-road':
          return p.setupRoad();
        case 'roll': {
          const knight = p.playable('knight');
          return knight && (p.robberOnMe() || p.knightTakesArmy())
            ? { type: 'play-knight', cardId: knight.id }
            : { type: 'roll' };
        }
        case 'robber':
          return { type: 'move-robber', hexId: p.robberHex() };
        case 'steal':
          return { type: 'steal', playerId: p.stealTarget() };
        case 'free-roads':
          return (
            p.roadTowardTarget(4) ??
            linkAction(view, view.legal.roads[0] ?? view.legal.ships[0]) ?? { type: 'finish-free-roads' }
          );
        case 'build':
          return p.build(options);
        default:
          return { type: 'end-turn' };
      }
    },

    discard(view: GameView): GameAction {
      const p = new Planner(view, profile);
      const keep = COSTS[p.goal().goal];
      const hand = { ...view.hand };
      const bag = emptyBag();
      for (let i = 0; i < (view.pendingDiscards[view.selfId] ?? 0); i++) {
        // Drop surplus over the goal first, cheapest-valued first; then the most-held card.
        const surplus = TILE_RESOURCES.filter(r => hand[r] > keep[r]).sort((a, b) => p.weights[a] - p.weights[b]);
        const resource = surplus[0] ?? [...TILE_RESOURCES].sort((a, b) => hand[b] - hand[a])[0]!;
        hand[resource]--;
        bag[resource]++;
      }
      return { type: 'discard', resources: bag };
    },

    respond(view: GameView, offer: TradeOffer): GameAction {
      const p = new Planner(view, profile);
      return p.tradeIsGood(offer.fromId, offer.give, offer.want)
        ? { type: 'accept-trade', offerId: offer.id }
        : { type: 'decline-trade', offerId: offer.id };
    },

    review(view: GameView, offer: TradeOffer): GameAction {
      const p = new Planner(view, profile);
      // Of those who said yes, trade with whoever is furthest from winning.
      const points = (id: string) => view.players.find(pl => pl.id === id)?.publicPoints ?? 0;
      const partner = [...offer.acceptedBy].sort((a, b) => points(a) - points(b))[0];
      if (partner) return { type: 'confirm-trade', offerId: offer.id, playerId: partner };
      const good = offer.counters.find(c => p.tradeIsGood(c.fromId, c.give, c.want));
      return good
        ? { type: 'accept-counter', offerId: offer.id, counterId: good.id }
        : { type: 'cancel-trade', offerId: offer.id };
    },
  };
}

export const intermediate = makeBrain(INTERMEDIATE);
