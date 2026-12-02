import { describe, expect, it } from 'vitest';
import { Economy } from '../shared/bots/advanced/economy';
import { makeParams } from '../shared/bots/advanced/params';
import { candyChoice } from '../shared/bots/candy';
import { TUNING } from '../shared/default-settings';
import {
  advanceTime,
  applyAction,
  candyRun,
  candyTurns,
  emptyBag,
  getView,
  normalizeGame,
  picksBefore,
  resourceCount,
} from '../shared/engine';
import { boardFor } from '../shared/engine/board-pick';
import { CANDY_SPARE, candyPicks } from '../shared/engine/candy';
import { buildBoard } from '../shared/maps';
import { neighborKeys, numberMix, pips, poorerMix } from '../shared/maps/balance';
import { trainCuts } from '../shared/maps/candy-board';
import { candyGraph, parseCandyRoutes } from '../shared/maps/candy-train';
import { baseGameDesign } from '../shared/maps/edit';
import { type BoardDesign, tileKey } from '../shared/maps/types';
import { timedChoosers } from '../shared/rules';
import { isLandTerrain } from '../shared/seafaring';
import { type Board, CLASSIC_RESOURCES, type ClassicResource, type GameState } from '../shared/types';
import { candyGame, makeLobby, sequence, TEST_NOW } from './fixtures';

/** p0 rolls `a` + `b` (random dice read floor(v * 6) + 1), then the train loads from later draws. */
const roll = (g: GameState, a: number, b: number) =>
  applyAction(
    g,
    'p0',
    { type: 'roll' },
    sequence((a - 1) / 6 + 0.01, (b - 1) / 6 + 0.01, 0.1, 0.3, 0.5, 0.7, 0.9),
    TEST_NOW,
  );
/** Every card on a loaded train. */
const onTrains = (g: GameState) => (g.candyLoad ?? []).flatMap(c => c.cards);
/** Every standard card: bank, hands, and loaded trains. */
const total = (g: GameState) =>
  CLASSIC_RESOURCES.map(
    r => g.bank[r] + g.players.reduce((n, p) => n + p.resources[r], 0) + onTrains(g).filter(c => c === r).length,
  );
/** A bag of one card (or none). */
const bag = (r?: ClassicResource) => {
  const out = emptyBag();
  if (r) out[r]++;
  return out;
};
const take = (g: GameState, id: string, resource = g.candyLoad![0]!.cards[0]!) =>
  applyAction(g, id, { type: 'take-candy', resource }, sequence(0.5), TEST_NOW);

describe('the candy train', () => {
  it('loads one card per pick plus spares, and the track picks in order: settlements once, cities twice', () => {
    const g = candyGame();
    const before = total(g);
    const rolled = roll(g, 1, 3);
    expect(rolled.phase).toBe('candy');
    const load = rolled.candyLoad![0]!;
    expect(load.picks.map(p => p.playerId)).toEqual(['p1', 'p0', 'p0']);
    expect(load.cards).toHaveLength(3 + CANDY_SPARE);
    expect(total(rolled)).toEqual(before);
    // Everyone sees what is on the train.
    expect(getView(rolled, 'p2').candyLoad).toEqual([load]);
    expect(() => take(rolled, 'p0')).toThrow(/Wait for your pick/);
    const missing = CLASSIC_RESOURCES.find(r => !load.cards.includes(r));
    if (missing) expect(() => take(rolled, 'p1', missing)).toThrow(/on the train/);
    let next = take(rolled, 'p1');
    expect(next.players[1]!.resources[load.cards[0]!]).toBe(rolled.players[1]!.resources[load.cards[0]!] + 1);
    expect(next.log.at(-1)!.event).toMatchObject({ kind: 'candy', playerId: 'p1' });
    next = take(take(next, 'p0'), 'p0');
    // The spare cards go back to the bank and the turn goes on.
    expect(next.phase).toBe('build');
    expect(next.candyLoad).toBeNull();
    expect(total(next)).toEqual(before);
    expect(next.stats.p0!.cardsIn.candy).toBe(2);
  });

  it('takes a run of picks in one go, but never across someone else’s pick', () => {
    const rolled = roll(candyGame(), 1, 3);
    const [first, second, third] = rolled.candyLoad![0]!.cards as [ClassicResource, ClassicResource, ClassicResource];
    const pair = (g: GameState, id: string, a: ClassicResource, b: ClassicResource) =>
      applyAction(g, id, { type: 'take-candy', resource: a, more: bag(b) }, sequence(0.5), TEST_NOW);
    // p1 has one pick, then p0 two in a row (a city).
    expect(candyRun(rolled.candyLoad![0]!, 'p1')).toBe(1);
    expect(candyRun(rolled.candyLoad![0]!, 'p0')).toBe(0);
    expect(() => pair(rolled, 'p1', first, second)).toThrow(/one pick/);
    const p0Turn = take(rolled, 'p1', first);
    expect(candyRun(p0Turn.candyLoad![0]!, 'p0')).toBe(2);
    const done = pair(p0Turn, 'p0', second, third);
    expect(done.phase).toBe('build');
    expect(done.stats.p0!.cardsIn.candy).toBe(2);
    expect(done.log.filter(e => e.event?.kind === 'candy')).toHaveLength(3);
    // Asking for a card more often than the train has it fails.
    const scarce = CLASSIC_RESOURCES.find(r => p0Turn.candyLoad![0]!.cards.filter(c => c === r).length === 1);
    if (scarce) expect(() => pair(p0Turn, 'p0', scarce, scarce)).toThrow(/on the train/);
    expect(() =>
      applyAction(
        p0Turn,
        'p0',
        { type: 'take-candy', resource: second, more: { ...bag(), paper: 1 } },
        sequence(0.5),
        TEST_NOW,
      ),
    ).toThrow(/standard cards/);
    // p0, p1, p0: p0's two picks are split by p1's, so p0 takes one now and one later.
    const split = structuredClone(rolled);
    const [a, b, c] = split.candyLoad![0]!.picks;
    split.candyLoad![0]!.picks = [c!, a!, b!];
    expect(split.candyLoad![0]!.picks.map(p => p.playerId)).toEqual(['p0', 'p1', 'p0']);
    expect(candyRun(split.candyLoad![0]!, 'p0')).toBe(1);
    expect(() => pair(split, 'p0', first, second)).toThrow(/one pick/);
    // A bot (or the clock) takes its whole run at once.
    const choice = candyChoice(getView(p0Turn, 'p0'));
    expect(choice.type === 'take-candy' && resourceCount(choice.more ?? bag())).toBe(1);
    expect(advanceTime(p0Turn, p0Turn.candyLoad![0]!.deadline! + 1, sequence(0.5)).phase).toBe('build');
  });

  it('then Santa comes, when the North Pole has the same number', () => {
    let g = roll(candyGame(true), 1, 3);
    expect(g.phase).toBe('candy');
    for (const id of ['p1', 'p0', 'p0']) g = take(g, id);
    expect(g.phase).toBe('santa');
  });

  it('picks for a person who runs out of time, and bots pick a card that is on the train', () => {
    const g = roll(candyGame(), 1, 3);
    expect(g.candyLoad![0]!.deadline).not.toBeNull();
    const view = getView(g, 'p1');
    const choice = candyChoice(view);
    expect(choice.type === 'take-candy' && g.candyLoad![0]!.cards.includes(choice.resource)).toBe(true);
    const later = advanceTime(g, g.candyLoad![0]!.deadline! + 1, sequence(0.5));
    expect(later.candyLoad![0]!.picks.map(p => p.playerId)).toEqual(['p0', 'p0']);
    expect(later.log.some(e => e.text.includes('took from the candy train for'))).toBe(true);
  });

  it('only runs in Christmas Candy rooms, and not when nobody is on the track', () => {
    const plain = candyGame();
    plain.settings.christmasCandy = false;
    expect(roll(plain, 1, 3).phase).toBe('build');
    const empty = candyGame();
    empty.buildings = {};
    expect(candyPicks(empty, 0)).toEqual([]);
    expect(roll(empty, 1, 3).phase).toBe('build');
  });
});

describe('two trains on the same number', () => {
  /** candyGame with a second train on 4: the first train's track run backwards, so p0 picks first there. */
  function twoTrains(): GameState {
    const g = candyGame();
    const first = g.board.trains![0]!;
    g.board = { ...g.board, trains: [first, { ...first, vertexIds: [...first.vertexIds].reverse() }] };
    return g;
  }

  const takeFrom = (g: GameState, id: string, train: number) => {
    const resource = g.candyLoad!.find(c => c.train === train)!.cards[0]!;
    return applyAction(g, id, { type: 'take-candy', resource, train }, sequence(0.5), TEST_NOW + 5000);
  };

  it('load together and are picked from at once, in any order between trains', () => {
    const g = twoTrains();
    const before = total(g);
    const rolled = roll(g, 1, 3);
    const [one, two] = rolled.candyLoad!;
    expect([one!.train, two!.train]).toEqual([0, 1]);
    expect(two!.picks.map(p => p.playerId)).toEqual(['p0', 'p0', 'p1']);
    expect(two!.cards).toHaveLength(3 + CANDY_SPARE);
    expect(total(rolled)).toEqual(before);
    expect(getView(rolled, 'p2').candyLoad).toEqual(rolled.candyLoad);
    // Both first pickers may go now; p2 is on neither train.
    expect(timedChoosers(rolled, 'p0')).toEqual(['p1', 'p0']);
    expect(['p0', 'p1', 'p2'].map(id => picksBefore(rolled.candyLoad, id))).toEqual([0, 0, null]);
    expect(() => takeFrom(rolled, 'p0', 0)).toThrow(/Wait for your pick/);
    // The second train runs through first, while the first still waits with its clock untouched.
    let next = takeFrom(takeFrom(rolled, 'p0', 1), 'p0', 1);
    expect(next.candyLoad!.map(c => c.deadline! - TEST_NOW)).toEqual([
      one!.deadline! - TEST_NOW,
      two!.deadline! - TEST_NOW + 5000,
    ]);
    // p1 now has a turn on both, the one whose clock ends first in front.
    expect(candyTurns(next.candyLoad, 'p1').map(c => c.train)).toEqual([0, 1]);
    next = takeFrom(next, 'p1', 1);
    expect(next.candyLoad!.map(c => c.train)).toEqual([0]);
    expect(next.phase).toBe('candy');
    for (const id of ['p1', 'p0', 'p0']) next = takeFrom(next, id, 0);
    expect(next.phase).toBe('build');
    expect(next.candyLoad).toBeNull();
    expect(total(next)).toEqual(before);
  });

  it('a person thinking on one train holds up neither a bot on the other nor its clock', () => {
    const rolled = roll(twoTrains(), 1, 3);
    rolled.players[0]!.bot = 'beginner';
    const moved = advanceTime(rolled, TEST_NOW + 10_000, sequence(0.5));
    expect(moved.candyLoad!.map(c => c.picks.length)).toEqual([3, 1]);
    // p1 runs out of time on train 1 only: a bot picks there, and train 2's later clock keeps running.
    const late = advanceTime(moved, rolled.candyLoad![0]!.deadline!, sequence(0.5));
    expect(late.candyLoad!.map(c => c.picks.length)).toEqual([2, 1]);
    expect(late.candyLoad![1]!.deadline).toBe(moved.candyLoad![1]!.deadline);
    // Given time reaches every loaded train.
    const helped = applyAction(rolled, 'p2', { type: 'give-time' }, sequence(0.5), TEST_NOW);
    const added = TUNING.giveTimeSeconds * 1000;
    expect(helped.candyLoad!.map(c => c.deadline)).toEqual(rolled.candyLoad!.map(c => c.deadline! + added));
  });

  it('upgrade rooms saved when trains were picked from one after another', () => {
    const rolled = roll(twoTrains(), 1, 3);
    const save = (version: number, waiting: boolean) => {
      const [one, two] = structuredClone(rolled.candyLoad!).map(({ deadline: _deadline, ...cargo }) => cargo);
      const legacy = structuredClone(rolled) as unknown as Record<string, unknown> & GameState;
      if (waiting) for (const card of two!.cards) legacy.bank[card]++;
      const load = { ...one!, ...(waiting ? { waiting: [1] } : { later: [two!] }) };
      Object.assign(legacy, { candyLoad: load, candyDeadline: TEST_NOW + 9000, schemaVersion: version });
      return normalizeGame(legacy, TEST_NOW, sequence(0.2, 0.4, 0.6, 0.8, 0.1));
    };
    for (const upgraded of [save(40, true), save(42, false)]) {
      expect(upgraded.candyLoad!.map(c => c.train)).toEqual([0, 1]);
      expect(upgraded.candyLoad![1]!.cards).toHaveLength(3 + CANDY_SPARE);
      expect(upgraded.candyLoad!.map(c => c.deadline)).toEqual([TEST_NOW + 9000, TEST_NOW + 9000]);
      expect('candyDeadline' in upgraded || 'waiting' in upgraded.candyLoad![0]!).toBe(false);
      expect(total(upgraded)).toEqual(total(rolled));
    }
  });
});

describe('how much a train makes the tiles beside it poorer', () => {
  /** A board with the given trains (number and corners) on the standard island. */
  function withTrains(trains: { number: number; corners: number[] }[]): Board {
    const board = boardFor(null, 'random', sequence(0.3), 4, false).board;
    const ids = board.vertices.map(v => v.id);
    return {
      ...board,
      trains: trains.map(t => ({ vertexIds: t.corners.map(i => ids[i]!), number: t.number, side: 1 })),
    };
  }
  const cutsOf = (board: Board) => [...trainCuts(board).values()];

  it('scales with the train number’s dots, and two trains add as the root of the sum of squares', () => {
    const track = [0, 1, 2];
    const five = cutsOf(withTrains([{ number: 5, corners: track }]));
    const two = cutsOf(withTrains([{ number: 2, corners: track }]));
    const six = cutsOf(withTrains([{ number: 6, corners: track }]));
    five.forEach((cut, i) => {
      expect(two[i]).toBeCloseTo(cut / 4, 5);
      expect(six[i]).toBeCloseTo((cut * 5) / 4, 5);
    });
    const doubled = cutsOf(
      withTrains([
        { number: 5, corners: track },
        { number: 9, corners: track },
      ]),
    );
    for (const [i, cut] of doubled.entries()) expect(cut).toBeCloseTo(five[i]! * Math.SQRT2, 5);
  });
});

/** The base game with a train along the top of its middle tile, unset number. */
function trainDesign(dots?: number): BoardDesign {
  const base = baseGameDesign('test');
  const graph = candyGraph(base.tiles);
  const start = [...graph.values()].find(c => c.neighbors.size === 3)!;
  const corners = [start.key];
  while (corners.length < 6) {
    const last = graph.get(corners.at(-1)!)!;
    const step = [...last.neighbors].find(k => !corners.includes(k) && graph.get(k)!.neighbors.size === 3);
    if (!step) break;
    corners.push(step);
  }
  return { ...base, candyRoutes: [{ corners, side: 1, ...(dots ? { dots } : {}) }] };
}

describe('numbers beside a candy train', () => {
  it('lean toward 3, 4, 10 and 11, keeping 2 and 12 at their usual share', () => {
    const base = numberMix(0, false);
    const poorer = poorerMix(base, 1);
    const share = (mix: Map<number, number>, n: number) => mix.get(n)! / [...mix.values()].reduce((a, b) => a + b, 0);
    for (const n of [2, 12]) expect(share(poorer, n)).toBeCloseTo(share(base, n), 5);
    for (const n of [3, 11]) expect(share(poorer, n)).toBeGreaterThan(share(base, n));
    for (const n of [6, 8]) expect(share(poorer, n)).toBeLessThan(share(base, n));
  });

  /** Dots beside the track (start half, end half), elsewhere, and equal neighbors touching the track, over many boards. */
  function trainStats(boards: () => Board) {
    const sums = { start: [0, 0], end: [0, 0], rest: [0, 0] };
    let repeats = 0;
    let count = 0;
    for (let i = 0; i < 200; i++) {
      const board = boards();
      const cuts = trainCuts(board);
      const mid = (TUNING.candyStartCut + TUNING.candyEndCut) / 2;
      const byKey = new Map(board.hexes.map(h => [tileKey(h.q, h.r), h]));
      for (const hex of board.hexes) {
        if (hex.number === null || !isLandTerrain(hex.terrain)) continue;
        const cut = cuts.get(tileKey(hex.q, hex.r));
        const sum = cut === undefined ? sums.rest : cut > mid ? sums.start : sums.end;
        sum[0]! += pips(hex.number);
        sum[1]!++;
        if (cut === undefined) continue;
        for (const k of neighborKeys(hex)) if (byKey.get(k)?.number === hex.number) repeats++;
      }
      count++;
    }
    const average = ([dots, tiles]: number[]) => dots! / tiles!;
    return {
      start: average(sums.start),
      end: average(sums.end),
      rest: average(sums.rest),
      repeats: repeats / count,
    };
  }

  it('are drawn poorer, about 0.6 dots near the start and 0.2 near the end, with the rest of the board', () => {
    let seed = 7;
    const random = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const design = trainDesign();
    const designed = trainStats(() => buildBoard(design, random, { trains: true }).board);
    const standard = trainStats(() => boardFor(null, 'random', random, 4, false, undefined, true).board);
    for (const stats of [designed, standard]) {
      expect(stats.rest - stats.start).toBeGreaterThan(0.3);
      expect(stats.rest - stats.start).toBeLessThan(0.9);
      expect(stats.rest - stats.end).toBeGreaterThan(0);
      expect(stats.rest - stats.end).toBeLessThan(0.45);
      expect(stats.start).toBeLessThan(stats.end);
    }
  });

  it('draws the train’s number from the dots the editor set', () => {
    const drawn = new Set(
      Array.from(
        { length: 30 },
        () => buildBoard(trainDesign(5), Math.random, { trains: true }).board.trains![0]!.number,
      ),
    );
    expect([...drawn].sort()).toEqual([6, 8]);
  });

  it('turns on Christmas Candy and its trains when the host picks a map with train routes (or a new room starts on one)', () => {
    const design = trainDesign();
    const lobby = makeLobby(3);
    expect(lobby.settings.christmasCandy).toBe(false);
    const chosen = applyAction(lobby, 'p0', { type: 'choose-map', mapId: design.id }, sequence(0.3), TEST_NOW, {
      design,
    });
    expect(chosen.settings).toMatchObject({ christmas: true, christmasCandy: true, candyTrains: true });
    expect(chosen.settings.pieceStyle).toBe('gingerbread');
    expect(chosen.board.trains).toHaveLength(1);
    // A map without routes leaves the look as the host set it.
    const plain = { ...design, id: 'plain', candyRoutes: [] };
    const other = applyAction(lobby, 'p0', { type: 'choose-map', mapId: 'plain' }, sequence(0.3), TEST_NOW, {
      design: plain,
    });
    expect(other.settings.christmasCandy).toBe(false);
    // Drawing the same map again keeps what the host set since.
    const turnedOff = structuredClone(chosen);
    turnedOff.settings.christmasCandy = false;
    const again = applyAction(turnedOff, 'p0', { type: 'choose-map', mapId: design.id }, sequence(0.3), TEST_NOW, {
      design,
    });
    expect(again.settings.christmasCandy).toBe(false);
  });

  it('plays the exact roll the editor set, and rejects one without the route’s dots', () => {
    const design = trainDesign(5);
    design.candyRoutes = [{ ...design.candyRoutes![0]!, roll: 8 }];
    for (let i = 0; i < 10; i++)
      expect(buildBoard(design, Math.random, { trains: true }).board.trains![0]!.number).toBe(8);
    const saved = design.candyRoutes[0]!;
    expect(parseCandyRoutes([saved], design.tiles)[0]!.roll).toBe(8);
    expect(() => parseCandyRoutes([{ ...saved, roll: 9 }], design.tiles)).toThrow(/dots/);
  });

  it('reads a number saved before dots as its dots', () => {
    const { corners } = trainDesign().candyRoutes![0]!;
    const tiles = trainDesign().tiles;
    expect(parseCandyRoutes([{ corners, side: 1, number: 9 }], tiles)[0]!.dots).toBe(4);
  });
});

describe('the Advanced bot and candy trains', () => {
  /** p0's free-choice pips (gold and train stops) as the Advanced bot's economy sees them. */
  function choiceWith(trainSpot: number) {
    const { knobs } = makeParams({ knobs: { trainSpot } });
    return new Economy(getView(candyGame(), 'p0'), knobs).choicePips;
  }

  it('counts a building on the track as a card of choice on the train’s number, a city twice', () => {
    // p0's city is the last stop of a track rolled on 4 (3 pips): two picks at the end-of-line share.
    expect(choiceWith(0)).toBe(0);
    expect(choiceWith(1)).toBeCloseTo(3 * 2 * 0.7, 5);
  });
});
