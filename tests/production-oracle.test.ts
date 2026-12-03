import { describe, expect, it } from 'vitest';
import { applyAction } from '../shared/engine';
import { produce } from '../shared/engine/production';
import { BUILTIN_BOARDS } from '../shared/maps';
import { type GameState, type Hex, RESOURCES } from '../shared/types';
import { playBotGame } from './bot-harness';
import { seaLobby, seeded, settled, TEST_NOW } from './fixtures';

// What each roll pays, checked against a second calculator written only from the rules. It works
// from where things are on the map (distances between points) and imports none of the rules code,
// so a mistake in the engine's tables or payout code can't hide in both.

type Paid = Record<string, number>;
const near = (p: { x: number; y: number }, hex: Hex) => Math.abs(Math.hypot(p.x - hex.x, p.y - hex.y) - 60) < 2;
const PAYS_CARDS = ['wood', 'brick', 'sheep', 'wheat', 'ore', 'lodestone'];
const PAYS_NOTHING = ['desert', 'sea', 'iceberg'];

/** Numbers of a tile that pay under the rules: the standard robber stops them all, Variant 2's only the likeliest. */
function payingNow(g: GameState, hex: Hex): number[] {
  const all = hex.number === null ? [] : [hex.number, ...(hex.extra ?? [])];
  if (hex.id !== g.robber) return all;
  if (g.settings.cartographersVariant === 1) return [];
  const best = Math.min(...all.map(n => Math.abs(n - 7)));
  return all.filter((_, i) => i !== all.findIndex(n => Math.abs(n - 7) === best));
}

/** Cards owed, as "player resource" → count ("player pick" for gold and volcanoes, "player find" for jungles). */
function oracle(g: GameState, roll: number): Paid {
  const paid: Paid = {};
  const corner = new Map(g.board.vertices.map(v => [v.id, v]));
  const standard = g.settings.cartographersVariant === 1;
  const give = (playerId: string, hex: Hex, count: number) => {
    const kind = PAYS_CARDS.includes(hex.terrain) ? hex.terrain : hex.terrain === 'jungle' ? 'find' : 'pick';
    if (hex.terrain === 'volcano' && !g.settings.volcanoGold) return;
    if (PAYS_NOTHING.includes(hex.terrain) || hex.terrain === 'fog' || !count) return;
    paid[`${playerId} ${kind}`] = (paid[`${playerId} ${kind}`] ?? 0) + count;
  };
  const rolled = (numbers: number[]) => numbers.filter(n => n === roll).length;
  for (const hex of g.board.hexes) {
    const times = rolled(payingNow(g, hex));
    for (const [id, b] of Object.entries(g.buildings))
      if (near(corner.get(id)!, hex))
        give(b.playerId, hex, times * (g.megacities.includes(id) ? 3 : b.kind === 'city' ? 2 : 1));
  }
  for (const edgeId of g.relays) {
    const edge = g.board.edges.find(e => e.id === edgeId)!;
    const [a, b] = [corner.get(edge.a)!, corner.get(edge.b)!];
    const sides = g.board.hexes.filter(h => near(a, h) && near(b, h));
    const ends = g.board.hexes.filter(h => near(a, h) !== near(b, h));
    const owner = g.roads[edgeId]!;
    if (!standard) {
      // Relay stations: one from each side, robber or not.
      for (const h of sides) give(owner, h, rolled(h.number === null ? [] : [h.number, ...(h.extra ?? [])]));
      continue;
    }
    const good = sides.filter(h => !PAYS_NOTHING.includes(h.terrain));
    for (const h of good) give(owner, h, rolled(payingNow(g, h)) * (good.length === 1 ? 2 : 1));
    if (g.watchtowers.includes(edgeId)) for (const h of ends) give(owner, h, rolled(payingNow(g, h)));
  }
  return paid;
}

/** What the engine paid for a roll, in the oracle's terms (the bank never runs out here). */
function engine(g: GameState, roll: number): Paid {
  const now = structuredClone(g);
  for (const r of RESOURCES) now.bank[r] = 999;
  const gains = produce(now, roll);
  const paid: Paid = {};
  for (const [id, bag] of Object.entries(gains)) for (const r of RESOURCES) if (bag[r]) paid[`${id} ${r}`] = bag[r];
  for (const [id, n] of Object.entries(now.pendingGold)) paid[`${id} pick`] = n;
  now.players.forEach((p, i) => {
    const found = p.discoveries - g.players[i]!.discoveries;
    if (found) paid[`${p.id} find`] = found;
  });
  return paid;
}

/** A board with pieces, charts, and the robber strewn at random (some placements no real game allows). */
function strewn(g: GameState, random: () => number): GameState {
  const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)]!;
  const players = g.players.map(p => p.id);
  g.buildings = {};
  g.roads = {};
  g.ships = {};
  g.relays = [];
  g.watchtowers = [];
  g.megacities = [];
  g.board = structuredClone(g.board);
  for (const hex of g.board.hexes) {
    if (hex.number === null || random() < 0.5) continue;
    const spare = [2, 3, 4, 5, 6, 8, 9, 10, 11, 12].filter(n => n !== hex.number).sort(() => random() - 0.5);
    hex.extra = spare.slice(0, random() < 0.5 ? 1 : 2);
  }
  g.robber = pick(g.board.hexes.filter(h => h.number !== null)).id;
  for (const v of g.board.vertices) {
    if (random() > 0.3) continue;
    g.buildings[v.id] = { playerId: pick(players), kind: random() < 0.4 ? 'city' : 'settlement' };
    if (g.settings.cartographersVariant === 2 && g.buildings[v.id]!.kind === 'city' && random() < 0.2)
      g.megacities.push(v.id);
  }
  for (const e of g.board.edges) {
    if (random() > 0.12) continue;
    g.roads[e.id] = pick(players);
    g.relays.push(e.id);
    if (g.settings.cartographersVariant === 1 && random() < 0.5) g.watchtowers.push(e.id);
  }
  return g;
}

describe('what a roll pays', () => {
  it('matches the second calculator on every built-in map, both variants, and the standard island', {
    timeout: 20_000,
  }, () => {
    const random = seeded(2026);
    let payouts = 0;
    const boards = [null, ...BUILTIN_BOARDS];
    for (const design of boards)
      for (const variant of [1, 2] as const)
        for (let seed = 1; seed <= 2; seed++) {
          const base = design
            ? applyAction(
                seaLobby(design, design.players.min < 3 ? 3 : design.players.min, seed),
                'p0',
                { type: 'start' },
                seeded(seed),
                TEST_NOW,
              )
            : settled(4);
          base.settings.cartographersVariant = variant;
          base.settings.volcanoGold = seed % 2 === 0;
          const g = strewn(base, random);
          // Split tiles and discovery supplies have their own tests; keep them out of the sums here.
          for (const hex of g.board.hexes) hex.split = undefined;
          for (const roll of [2, 3, 4, 5, 6, 8, 9, 10, 11, 12]) {
            const want = oracle(g, roll);
            const got = engine(g, roll);
            for (const bag of [want, got])
              for (const key of Object.keys(bag)) if (key.endsWith(' find')) delete bag[key];
            const where = `${design?.id ?? 'standard'} variant ${variant} seed ${seed} roll ${roll}`;
            expect({ where, paid: got }).toEqual({ where, paid: want });
            payouts += Object.values(want).reduce((a, b) => a + b, 0);
          }
        }
    expect(payouts).toBeGreaterThan(5_000);
  });

  it('matches it on every roll of whole games, and hands grow by exactly that', { timeout: 20_000 }, () => {
    const design = BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!;
    let checked = 0;
    for (const seed of [4, 9]) {
      let last: GameState | null = null;
      const onStep = (g: GameState) => {
        const before = last;
        last = g;
        const fresh = g.log.filter(entry => entry.id > (before?.log.at(-1)?.id ?? 0));
        const event = fresh.find(entry => entry.event?.kind === 'roll')?.event;
        if (!before || event?.kind !== 'roll' || fresh.some(entry => entry.text.startsWith('The bank is short')))
          return;
        const roll = event.dice[0] + event.dice[1];
        const want = roll === 7 ? {} : oracle(before, roll);
        const cards = Object.fromEntries(Object.entries(want).filter(([key]) => !/ (pick|find)$/.test(key)));
        const got: Paid = {};
        const grown: Paid = {};
        for (const [i, p] of g.players.entries())
          for (const r of RESOURCES) {
            if (event.gains[p.id]?.[r]) got[`${p.id} ${r}`] = event.gains[p.id]![r]!;
            const more = p.resources[r] - before.players[i]!.resources[r];
            if (more) grown[`${p.id} ${r}`] = more;
          }
        expect(got).toEqual(cards);
        // Before anything else happens to the hands, they hold exactly the cards paid.
        expect(grown).toEqual(cards);
        checked++;
      };
      playBotGame(['intermediate', 'beginner', 'intermediate'], seed, 9000, design, onStep, {
        cartographersVariant: 1,
      });
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('pays 6 lumber and 3 lumber in a reported game: two cities on a charted 11-10-3 forest, one also on a 10', () => {
    const g = settled(2);
    g.settings.cartographersVariant = 1;
    g.buildings = {};
    g.board = structuredClone(g.board);
    const shared = (a: Hex, b: Hex) => a.vertexIds.filter(v => b.vertexIds.includes(v));
    const inland = g.board.hexes.filter(
      a => g.board.hexes.filter(b => b !== a && shared(a, b).length === 2).length === 6,
    );
    const charted = inland[0]!;
    const ten = g.board.hexes.find(h => h !== charted && shared(charted, h).length === 2)!;
    for (const hex of g.board.hexes) if (hex.number === 10) hex.number = 4;
    Object.assign(charted, { terrain: 'wood', number: 11, extra: [10, 3] });
    Object.assign(ten, { terrain: 'wood', number: 10, extra: undefined });
    g.robber = g.board.hexes.find(h => h !== charted && h !== ten)!.id;
    const onlyCharted = charted.vertexIds.find(v => !ten.vertexIds.includes(v))!;
    const [both] = shared(charted, ten);
    const onlyTen = ten.vertexIds.filter(v => !charted.vertexIds.includes(v));
    g.buildings = {
      [onlyCharted]: { playerId: 'p0', kind: 'city' },
      [both!]: { playerId: 'p0', kind: 'city' },
      [onlyTen[0]!]: { playerId: 'p1', kind: 'settlement' },
      [onlyTen[2]!]: { playerId: 'p1', kind: 'city' },
    };
    const gains = produce(g, 10);
    expect([gains.p0!.wood, gains.p1!.wood]).toEqual([6, 3]);
    // Its other charted number pays only that tile's cities, and the robber stops all three.
    expect(produce(structuredClone(g), 3).p0!.wood).toBe(4);
    g.robber = charted.id;
    expect(produce(structuredClone(g), 10).p0!.wood).toBe(2);
    expect(produce(structuredClone(g), 11).p0?.wood ?? 0).toBe(0);
  });
});
