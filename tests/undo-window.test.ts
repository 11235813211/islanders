import { describe, expect, it } from 'vitest';
import { advanceTime, applyAction, botDueAt, emptyBag, getView, UNDO_GRACE_MS } from '../shared/engine';
import type { GameAction, GameState } from '../shared/types';
import { candyGame, cartographersGame, conserved, grant, seeded, sequence, settled, TEST_NOW } from './fixtures';

// A move can be taken back until something hidden comes out, including moves the clock made.

const act = (g: GameState, id: string, action: GameAction, at = TEST_NOW) => applyAction(g, id, action, seeded(), at);
function undo(g: GameState, id: string, voter: string, at = TEST_NOW): GameState {
  const asked = act(g, id, { type: 'propose', kind: 'undo' }, at);
  return asked.proposal ? act(asked, voter, { type: 'vote', proposalId: asked.proposal.id, accept: true }, at) : asked;
}
const canUndo = (g: GameState, id: string) => getView(g, id).undoAvailable?.actorId === id;
const hands = (g: GameState) => g.players.map(p => p.resources);

/** p0 to move the robber after a 7, every player holding two lumber. */
function robbing(players = 3): GameState {
  const g = settled(players);
  Object.assign(g, { phase: 'robber', rollDeadline: null, robberDeadline: TEST_NOW + 30_000 });
  g.settings.friendlyRobber = false;
  for (const p of g.players) grant(g, p.id, { wood: 2, ore: 1 });
  return g;
}
/** Tiles with exactly this many other players' buildings' owners beside them. */
const tiles = (g: GameState, owners: number) =>
  g.board.hexes.filter(
    h =>
      getView(g, 'p0').legal.robberHexes.includes(h.id) &&
      new Set(
        h.vertexIds.flatMap(v => (g.buildings[v] && g.buildings[v].playerId !== 'p0' ? [g.buildings[v].playerId] : [])),
      ).size === owners,
  );

describe('moves that reveal nothing', () => {
  it('discards', () => {
    const g = settled(3);
    grant(g, 'p1', { wood: 8 });
    Object.assign(g, { phase: 'discard', pendingDiscards: { p1: 4 }, discardDeadline: TEST_NOW + 30_000 });
    const done = act(g, 'p1', { type: 'discard', resources: { ...emptyBag(), wood: 4 } });
    expect(done.phase).toBe('robber');
    const back = undo(done, 'p1', 'p0');
    expect(back).toMatchObject({ phase: 'discard', pendingDiscards: { p1: 4 } });
    expect(hands(back)).toEqual(hands(g));
    expect(conserved(back)).toBe(true);
  });

  it('moving the robber, when nobody was robbed yet', () => {
    const g = robbing();
    const moved = act(g, 'p0', { type: 'move-robber', hexId: (tiles(g, 2)[0] ?? tiles(g, 0)[0]!).id });
    const back = undo(moved, 'p0', 'p1');
    expect(back).toMatchObject({ phase: 'robber', robber: g.robber });
  });

  it('gold picks, knights, Road Building, and Year of Plenty', () => {
    const gold = settled(2);
    Object.assign(gold, { phase: 'gold', pendingGold: { p0: 1 }, goldDeadline: TEST_NOW + 30_000 });
    const picked = act(gold, 'p0', { type: 'choose-gold', resources: { ...emptyBag(), ore: 1 } });
    expect(undo(picked, 'p0', 'p1').pendingGold).toEqual({ p0: 1 });
    for (const [kind, action] of [
      ['knight', { type: 'play-knight', cardId: 'c' }],
      ['road-building', { type: 'play-road-building', cardId: 'c' }],
      ['year-of-plenty', { type: 'play-plenty', cardId: 'c', resources: { ...emptyBag(), ore: 2 } }],
    ] as const) {
      const g = settled(2);
      g.phase = 'build';
      g.players[0]!.development = [{ id: 'c', kind, boughtTurn: -1 }];
      const back = undo(act(g, 'p0', action), 'p0', 'p1');
      expect(back.players[0]!.development).toHaveLength(1);
      expect([back.phase, back.developmentPlayed]).toEqual(['build', false]);
      expect(hands(back)).toEqual(hands(g));
    }
  });

  it('candy train picks', () => {
    const start = candyGame(true);
    const g = applyAction(start, 'p0', { type: 'roll' }, sequence(0.01, 0.4, 0.1, 0.3, 0.5, 0.7, 0.9), TEST_NOW);
    const id = g.candyLoad![0]!.picks[0]!.playerId;
    const other = g.players.find(p => p.id !== id)!.id;
    const taken = act(g, id, { type: 'take-candy', resource: g.candyLoad![0]!.cards[0]! });
    const back = undo(taken, id, other);
    expect(back.candyLoad![0]!.cards).toEqual(g.candyLoad![0]!.cards);
    expect(hands(back)).toEqual(hands(g));
  });

  it('charts that draw nothing at random bring the board back too', () => {
    const g = cartographersGame();
    grant(g, 'p0', { lodestone: 2 });
    const hexId = getView(g, 'p0').legal.chartHexes[0]!;
    const before = g.board.hexes.find(h => h.id === hexId)!.number;
    const back = undo(act(g, 'p0', { type: 'chart-hex', hexId }), 'p0', 'p1');
    expect(back.board.hexes.find(h => h.id === hexId)!.number).toBe(before);
    // The standard chart draws its numbers, so it is final.
    g.settings.cartographersVariant = 1;
    grant(g, 'p0', { lodestone: 3 });
    expect(canUndo(act(g, 'p0', { type: 'chart-hex', hexId }), 'p0')).toBe(false);
  });
});

describe('what ends the window', () => {
  it('a steal you made, a bought card, Monopoly, and the next roll', () => {
    const g = robbing();
    const hex = tiles(g, 1)[0]!;
    expect(canUndo(act(g, 'p0', { type: 'move-robber', hexId: hex.id }), 'p0')).toBe(false);
    const build = settled(2);
    build.phase = 'build';
    grant(build, 'p0', { sheep: 1, wheat: 1, ore: 1, wood: 1, brick: 1 });
    expect(canUndo(act(build, 'p0', { type: 'buy-development' }), 'p0')).toBe(false);
    build.players[0]!.development = [{ id: 'm', kind: 'monopoly', boughtTurn: -1 }];
    expect(canUndo(act(build, 'p0', { type: 'play-monopoly', cardId: 'm', resource: 'ore' }), 'p0')).toBe(false);
    const ended = act(build, 'p0', { type: 'end-turn' });
    expect(canUndo(ended, 'p0')).toBe(true);
    const rolled = act(ended, 'p1', { type: 'roll' });
    expect(rolled.undo).toBeNull();
    expect(() => act(rolled, 'p0', { type: 'propose', kind: 'undo' })).toThrow('hidden');
  });

  it('another person’s own move, but not a bot’s', () => {
    const g = settled(3);
    for (const id of ['p1', 'p2']) grant(g, id, { wood: 8 });
    Object.assign(g, { phase: 'discard', pendingDiscards: { p1: 4, p2: 4 }, discardDeadline: TEST_NOW + 30_000 });
    const four: GameAction = { type: 'discard', resources: { ...emptyBag(), wood: 4 } };
    const both = act(act(g, 'p1', four), 'p2', four);
    expect([canUndo(both, 'p1'), canUndo(both, 'p2')]).toEqual([false, true]);
    both.players[2]!.bot = 'beginner';
    expect(canUndo(both, 'p1')).toBe(true);
    expect(undo(both, 'p1', 'p0').pendingDiscards).toEqual({ p1: 4, p2: 4 });
  });
});

describe('moves the clock made', () => {
  it('a discard, with time to choose again, even when others ran out too', () => {
    const g = settled(3);
    for (const id of ['p1', 'p2']) grant(g, id, { wood: 8 });
    Object.assign(g, { phase: 'discard', pendingDiscards: { p1: 4, p2: 4 }, discardDeadline: TEST_NOW + 1000 });
    const late = advanceTime(g, TEST_NOW + 1000, seeded());
    expect(late.phase).toBe('robber');
    expect(getView(late, 'p1').undoAvailable).toMatchObject({ actorId: 'p1', timedOut: true });
    const now = TEST_NOW + 5000;
    const back = undo(late, 'p1', 'p0', now);
    expect(back.pendingDiscards).toEqual({ p1: 4, p2: 4 });
    expect(back.discardDeadline).toBeGreaterThanOrEqual(now + 20_000);
    expect(advanceTime(back, now + 1000, seeded())).toBe(back);
    expect(hands(back)).toEqual(hands(g));
  });

  it('where the robber went and whom it robbed; robbing the same player again takes the same card', () => {
    const g = robbing();
    g.robberDeadline = TEST_NOW + 1000;
    let late = advanceTime(g, TEST_NOW + 1000, seeded(5));
    for (let i = 0; late.phase === 'steal' && i < 2; i++) late = advanceTime(late, late.robberDeadline!, seeded(5));
    const steal = late.log.find(e => e.event?.kind === 'steal')?.event;
    if (steal?.kind !== 'steal') throw new Error('Nobody was robbed.');
    expect(canUndo(late, 'p0')).toBe(true);
    let back = late;
    while (back.phase !== 'robber') back = undo(back, 'p0', 'p1', TEST_NOW + 60_000);
    expect(hands(back)).toEqual(hands(g));
    expect(back.robberDeadline).toBeGreaterThanOrEqual(TEST_NOW + 80_000);
    // Whatever the dice of luck say now, the same player gives up the same card.
    for (const luck of [1, 2, 3, 4]) {
      let again = applyAction(back, 'p0', { type: 'move-robber', hexId: late.robber }, seeded(luck), TEST_NOW + 61_000);
      if (again.phase === 'steal')
        again = applyAction(again, 'p0', { type: 'steal', playerId: steal.victimId }, seeded(luck), TEST_NOW + 61_000);
      const second = again.log.filter(e => e.event?.kind === 'steal').at(-1)!.event;
      expect(second).toMatchObject({ victimId: steal.victimId, resource: steal.resource });
      expect(conserved(again)).toBe(true);
      // Chosen by a person this time: final.
      expect(canUndo(again, 'p0')).toBe(false);
    }
    expect(JSON.stringify(getView(late, 'p1'))).not.toContain('stealDraws');
  });

  it('a turn that ran out comes back with time on its clock, until the next roll', () => {
    const g = settled(2);
    Object.assign(g, { phase: 'build', rollDeadline: null, turnDeadline: TEST_NOW + 1000 });
    const late = advanceTime(g, TEST_NOW + 1000, seeded());
    expect(getView(late, 'p1').activePlayerId).toBe('p1');
    const back = undo(late, 'p0', 'p1', TEST_NOW + 3000);
    expect(back.phase).toBe('build');
    expect(getView(back, 'p0').activePlayerId).toBe('p0');
    expect(back.turnDeadline).toBeGreaterThanOrEqual(TEST_NOW + 3000 + 20_000);
    expect(back.turnExpired).toBe(false);
    const rolled = act(late, 'p1', { type: 'roll' });
    expect(canUndo(rolled, 'p0')).toBe(false);
  });

  it('bots wait a moment after one, so it can be taken back', () => {
    const g = settled(2);
    g.players[0]!.bot = 'beginner';
    grant(g, 'p1', { wood: 8 });
    Object.assign(g, { phase: 'discard', pendingDiscards: { p1: 4 }, discardDeadline: TEST_NOW + 1000 });
    const late = advanceTime(g, TEST_NOW + 1000, seeded());
    expect(late.phase).toBe('robber');
    expect(botDueAt(late)).toBeGreaterThanOrEqual(TEST_NOW + 1000 + UNDO_GRACE_MS);
    expect(canUndo(late, 'p1')).toBe(true);
  });

  it('history stays small enough to store', () => {
    let g = settled(4);
    g.phase = 'build';
    for (let i = 0; i < 40; i++) {
      grant(g, 'p0', { wood: 4 });
      g = act(g, 'p0', { type: 'trade', give: 'wood', receive: 'ore' });
      g.players[0]!.resources.ore--;
      g.bank.ore++;
    }
    expect(g.undoHistory.length).toBeLessThanOrEqual(16);
    expect(JSON.stringify(g.undoHistory).length).toBeLessThan(200_000);
  });
});
