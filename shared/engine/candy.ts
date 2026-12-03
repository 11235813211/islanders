// Christmas Candy trains (room setting `christmasCandy`, tracks in `board.trains`). When a train's
// number is rolled it is loaded from the bank with one random standard card per pick, plus
// CANDY_SPARE more. Each settlement on its track picks one card (a city two; Cartographers lookouts and watchtowers one), from the start
// station to the end, so the first picks have the most choice. Leftovers go back to the bank.
// Trains on the same number all load at that roll and run at once: each has its own line of picks
// and its own clock, so nobody on one train waits for another.
import { scoutRules } from '../cartographers';
import { stationStop, trainCorners } from '../maps/candy-board';
import { choiceMs, timeFactor } from '../rules';
import { boardIndex } from '../seafaring';
import {
  type CandyCargo,
  CLASSIC_RESOURCES,
  type ClassicResource,
  type GameState,
  RESOURCES,
  type ResourceBag,
} from '../types';
import { addLog, type Handlers, needPhase, requireRule, tally } from './core';
import { afterCandy } from './turn';

/** Cards loaded beyond one per pick, so even the last pick has a choice. */
export const CANDY_SPARE = 2;

type PickState = Pick<GameState, 'board' | 'buildings' | 'roads' | 'relays' | 'watchtowers' | 'settings'>;

/** Who picks from a train, in track order: each settlement, lookout, and watchtower once, each city twice. */
export function candyPicks(state: PickState, train: number): CandyCargo['picks'] {
  const track = state.board.trains?.[train];
  const stops = trainCorners(track).flatMap((vertexId, at) => {
    const building = state.buildings[vertexId];
    if (!building) return [];
    const stop = { at, pick: { playerId: building.playerId, vertexId } };
    return building.kind === 'city' ? [stop, stop] : [stop];
  });
  if (scoutRules(state))
    for (const edgeId of state.relays) {
      const edge = boardIndex(state.board).edge.get(edgeId)!;
      const stop = stationStop(track, edge, state.watchtowers.includes(edgeId));
      if (stop) stops.push({ at: stop.at, pick: { playerId: state.roads[edgeId]!, vertexId: stop.vertexId } });
    }
  return stops.sort((a, b) => a.at - b.at).map(stop => stop.pick);
}

/** Take `count` random standard cards out of the bank (fewer if it runs out). */
function drawCards(state: GameState, count: number, random: () => number): ClassicResource[] {
  const cards: ClassicResource[] = [];
  for (let i = 0; i < count; i++) {
    const stocked = CLASSIC_RESOURCES.filter(r => state.bank[r] > 0);
    if (!stocked.length) break;
    const resource = stocked[Math.floor(random() * stocked.length)]!;
    state.bank[resource]--;
    cards.push(resource);
  }
  return cards;
}

/** Load each of `trains` that anyone is on, in order, with a card per pick plus spares (fewer if the bank runs out). */
export function loadCargo(state: GameState, trains: number[], random: () => number): CandyCargo[] {
  const loaded: CandyCargo[] = [];
  for (const train of trains) {
    const picks = candyPicks(state, train);
    if (!picks.length) continue;
    const cards = drawCards(state, picks.length + CANDY_SPARE, random);
    if (!cards.length) {
      addLog(state, 'The candy train came, but the bank had nothing left to load.');
      continue;
    }
    loaded.push({ train, cards, picks: picks.slice(0, cards.length), deadline: null });
    addLog(state, `The candy train is loaded with ${cards.length} cards.`);
  }
  return loaded;
}

/** After a roll pays out: load the trains showing `total` (Christmas Candy rooms only). */
export function loadTrains(state: GameState, total: number, random: () => number): void {
  state.candyLoad = null;
  if (!state.settings.christmasCandy) return;
  const rolled = (state.board.trains ?? []).flatMap((train, i) => (train.number === total ? [i] : []));
  const loaded = loadCargo(state, rolled, random);
  if (loaded.length) state.candyLoad = loaded;
}

/** Cards still on the train go back to the bank. */
function unload(state: GameState, cargo: CandyCargo): void {
  for (const card of cargo.cards) state.bank[card]++;
}

/** Fewest picks others make before one of `playerId`'s, over every loaded train; null if they have none. */
export function picksBefore(load: CandyCargo[] | null, playerId: string): number | null {
  const waits = (load ?? []).map(cargo => cargo.picks.findIndex(p => p.playerId === playerId)).filter(at => at >= 0);
  return waits.length ? Math.min(...waits) : null;
}

/** The loaded trains where it is `playerId`'s pick, the one whose clock ends first in front. */
export function candyTurns(load: CandyCargo[] | null, playerId: string): CandyCargo[] {
  const mine = (load ?? []).filter(cargo => candyRun(cargo, playerId) > 0);
  return mine.sort((a, b) => (a.deadline ?? 0) - (b.deadline ?? 0));
}

/** How many picks in a row are `playerId`'s from the front of a train's line (zero if it isn't their turn). */
export function candyRun(cargo: Pick<CandyCargo, 'picks'>, playerId: string): number {
  const end = cargo.picks.findIndex(pick => pick.playerId !== playerId);
  return end < 0 ? cargo.picks.length : end;
}

/** Start the clock of each train whose next pick is new; the other trains' clocks keep running. */
export function startCandyClocks(state: GameState, now: number): void {
  if (state.phase !== 'candy') return;
  for (const cargo of state.candyLoad ?? []) {
    const factor = timeFactor(state.players, [cargo.picks[0]?.playerId]);
    cargo.deadline ??= now + choiceMs(state.settings, 'candy') * factor;
  }
}

/** Move every loaded train's running clock later. */
export function shiftCandyClocks(state: GameState, milliseconds: number): void {
  for (const cargo of state.candyLoad ?? []) if (cargo.deadline !== null) cargo.deadline += milliseconds;
}

/** The cards a take-candy action asks for, in pick order: `resource`, then `more`. */
function cardsAsked(action: { resource: ClassicResource; more?: ResourceBag }): ClassicResource[] {
  const more = action.more;
  if (more)
    requireRule(
      RESOURCES.every(r => (CLASSIC_RESOURCES as readonly string[]).includes(r) || !more[r]),
      'Only standard cards ride the candy train.',
    );
  return [action.resource, ...CLASSIC_RESOURCES.flatMap(r => Array<ClassicResource>(more?.[r] ?? 0).fill(r))];
}

export const candyHandlers: Pick<Handlers, 'take-candy'> = {
  /** Off-turn too: whoever is next along a loaded train's track takes a card off the train (or one per pick in their run). */
  'take-candy'({ next, player, playerId }, action) {
    needPhase(next, 'candy');
    const turns = candyTurns(next.candyLoad, playerId);
    const cargo = turns.find(c => action.train === undefined || c.train === action.train);
    const run = cargo ? candyRun(cargo, playerId) : 0;
    requireRule(cargo && run > 0, 'Wait for your pick from the candy train.');
    const asked = cardsAsked(action);
    requireRule(asked.length <= run, run === 1 ? 'You have one pick now.' : `You have ${run} picks in a row now.`);
    const cards = [...cargo.cards];
    for (const [i, resource] of asked.entries()) {
      const index = cards.indexOf(resource);
      requireRule(index >= 0, 'Choose cards that are on the train.');
      cards.splice(index, 1);
      player.resources[resource]++;
      tally(next, playerId, 'cardsIn', 'candy', 1);
      tally(next, playerId, 'produced', resource, 1);
      addLog(next, `${player.name} took a card from the candy train.`, {
        kind: 'candy',
        playerId,
        vertexId: cargo.picks[i]!.vertexId,
        resource,
      });
    }
    // The next picker's clock starts after this move (startCandyClocks).
    Object.assign(cargo, { cards, picks: cargo.picks.slice(asked.length), deadline: null });
    if (cargo.picks.length) return;
    unload(next, cargo);
    const left = next.candyLoad!.filter(c => c !== cargo);
    next.candyLoad = left.length ? left : null;
    if (!next.candyLoad) next.phase = afterCandy(next);
  },
};
