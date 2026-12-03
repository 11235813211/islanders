import { expect, test } from '@playwright/test';
import { applyAction } from '../shared/engine';
import { BUILTIN_BOARDS } from '../shared/maps';
import { boardIndex, isLandVertex, isShipEdge } from '../shared/seafaring';
import type { GameState } from '../shared/types';
import { candyGame, seaSettled, sequence, TEST_NOW, twoTrainGame } from './fixtures';
import { expectNoSpill, mountGame } from './ui-harness';

/** A Christmas Candy game where p0 rolled the train's 4 and p1 has taken the first card: p0 picks next. */
function candyTurn(): GameState {
  let g = candyGame(true);
  Object.assign(g.settings, { pieceStyle: 'gingerbread', showBank: 'always' });
  g = applyAction(g, 'p0', { type: 'roll' }, sequence(0.01, 0.4, 0.1, 0.3, 0.5, 0.7, 0.9), TEST_NOW);
  g = applyAction(g, 'p1', { type: 'take-candy', resource: g.candyLoad![0]!.cards[0]! }, sequence(0.5), TEST_NOW);
  g.turnDeadline = Date.now() + 120_000;
  for (const cargo of g.candyLoad!) cargo.deadline = Date.now() + 120_000;
  return g;
}

test('Christmas Candy: candy cards and names, the train with its number, picking, then Santa', async ({ page }) => {
  const game = await mountGame(page, candyTurn());
  const panel = page.getByRole('dialog', { name: 'Candy train' });
  await expect(panel).toBeVisible();
  await expect(page.locator('.candy-start')).toHaveAttribute('data-number', '4');
  await expect(page.locator('.candy-start text')).toHaveText('4');
  // Candy names, faces, and bank icons in place of the usual ones.
  await expect(panel.getByText('Gum Drop')).toBeVisible();
  for (const name of ['Candy Cane', 'Twizzler', 'Cotton', 'Kiss']) await expect(panel.getByText(name)).toBeVisible();
  await expect(page.locator('[data-candy-card]').first()).toBeVisible();
  await expect(page.getByRole('group', { name: 'Cards left in the bank' }).locator('[data-candy-icon]')).toHaveCount(5);
  // Two-for-one harbors show the candy too.
  const harbors = page.locator('.board-harbor');
  await expect(harbors.locator('[data-candy-icon]')).toHaveCount(await harbors.locator('.resource-icon').count());
  await expect(harbors.locator('[data-candy-icon]').first()).toBeVisible();
  await expect(page.getByText('Take a card from the candy train')).toBeVisible();
  await expectNoSpill(panel);
  await page.screenshot({ path: 'test-results/candy-game.png' });
  // p1 picked at the start station; the train has stopped at p0's city at the end of the line.
  const front = async () => Number(await page.locator('[data-train-front]').getAttribute('data-train-front'));
  const atDepot = await front();
  // p0's city has both remaining picks in a row: choose two cards, then take them together.
  await expect(panel).toContainText('0 / 2 chosen');
  for (let pick = 0; pick < 2; pick++) await panel.locator('.trade-card:not([disabled])').first().click();
  await expect(panel).toContainText('2 / 2 chosen');
  await expect(
    panel.getByRole('group', { name: 'Cards on the candy train' }).locator('.trade-card:not([disabled])'),
  ).toHaveCount(0);
  await expectNoSpill(panel);
  await panel.getByRole('button', { name: 'Take 2 cards' }).click();
  await expect.poll(() => game.state().candyLoad).toBeNull();
  // Picked over, it drives on into the end tunnel (never backwards), then waits unseen at the start.
  await expect.poll(front).toBeGreaterThan(atDepot);
  await expect.poll(front, { timeout: 8000 }).toBeLessThan(0);
  await expect(page.locator('.candy-tunnel')).toHaveCount(2);
  // The North Pole has the same number: Santa comes once the train is done.
  await expect.poll(() => game.state().phase).toBe('santa');
  await expect(page.getByText('Pick a player’s network for Santa')).toBeVisible();
  for (let i = 0; i < 5; i++) await page.getByRole('button', { name: 'Zoom in' }).click();
  await page.locator('.candy-railway').scrollIntoViewIfNeeded();
  await page.locator('.board-svg').screenshot({ path: 'test-results/candy-train-closeup.png' });
  expect(game.errors).toEqual([]);
});

test('Christmas Candy: the train panel fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await mountGame(page, candyTurn());
  const panel = page.getByRole('dialog', { name: 'Candy train' });
  await expect(panel).toBeVisible();
  await panel.locator('.trade-card:not([disabled])').first().click();
  await expectNoSpill(panel);
  await expectNoSpill(page.locator('.table-turn'));
  await page.screenshot({ path: 'test-results/phone-candy-game.png' });
});

/** Two trains on 4 sharing a start station, rolled: both are loaded and picked from at once. */
function twoTrainsRolled(): GameState {
  let g = twoTrainGame();
  Object.assign(g.settings, { pieceStyle: 'gingerbread' });
  g = applyAction(
    g,
    'p0',
    { type: 'roll' },
    sequence(0.01, 0.4, 0.1, 0.3, 0.5, 0.7, 0.9, 0.2, 0.4, 0.6, 0.8),
    TEST_NOW,
  );
  g.turnDeadline = Date.now() + 120_000;
  for (const cargo of g.candyLoad!) cargo.deadline = Date.now() + 120_000;
  return g;
}

test.describe('two trains', () => {
  // Sharp enough to review the junction in the screenshot.
  test.use({ deviceScaleFactor: 3 });

  test('Christmas Candy: two trains share a track and a tunnel, each marked, with their exact loads', async ({
    page,
  }) => {
    const rolled = twoTrainsRolled();
    expect(rolled.candyLoad).toHaveLength(2);
    const game = await mountGame(page, rolled, 'p0');
    // One color line per train between the rails, a switch where they part, and one shared start tunnel with two flags.
    await expect(page.locator('.candy-train-line')).toHaveCount(2);
    await expect(page.locator('.candy-switch')).toHaveCount(1);
    await expect(page.locator('.candy-tunnel')).toHaveCount(3);
    const flags = await page
      .locator('.candy-tunnel')
      .evaluateAll(els => els.map(el => el.querySelectorAll('.candy-flag').length));
    expect(flags.sort()).toEqual([1, 1, 2]);
    // Each train's flatcars carry every card on it, one car per kind.
    const load = rolled.candyLoad!;
    const carried = await page
      .locator('.candy-train-car[data-count]')
      .evaluateAll(els => els.reduce((sum, el) => sum + Number(el.getAttribute('data-count')), 0));
    expect(carried).toBe(load.reduce((sum, cargo) => sum + cargo.cards.length, 0));
    // p0 picks after p1 on train 1: the panel shows, greyed out, with a tab per train.
    const panel = page.getByRole('dialog', { name: 'Candy train' });
    await expect(panel).toBeVisible();
    await expect(panel).toContainText('1 pick before yours');
    await expect(panel.locator('.trade-card:not([disabled])')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Wait' })).toBeDisabled();
    const tabs = panel.getByRole('group', { name: 'Candy trains' });
    await expect(tabs.getByRole('button')).toHaveText(['Train 1', 'Train 2']);
    await tabs.getByRole('button', { name: 'Train 2' }).click();
    await expect(tabs.getByRole('button', { name: 'Train 2' })).toHaveAttribute('aria-pressed', 'true');
    // The branch passes only p1's settlement: p0 can see its cards but has no pick there.
    await expect(panel).toContainText('You have no pick on this train');
    await expectNoSpill(panel);
    const at = (await page.locator('.candy-switch').boundingBox())!;
    await page.screenshot({
      path: 'test-results/candy-two-trains.png',
      clip: { x: Math.max(0, at.x - 160), y: Math.max(0, at.y - 120), width: 320, height: 240 },
    });
    await page.screenshot({ path: 'test-results/candy-two-trains-panel.png' });
    expect(game.errors).toEqual([]);
  });

  test('Christmas Candy: a player whose pick it is on both trains takes from either first', async ({ page }) => {
    const game = await mountGame(page, twoTrainsRolled(), 'p1');
    await expect(page.locator('[data-train-front]')).toHaveCount(2);
    const panel = page.getByRole('dialog', { name: 'Candy train' });
    const tab = panel.getByRole('group', { name: 'Candy trains' }).getByRole('button', { name: 'Train 2' });
    await tab.click();
    await expect(panel).toContainText('0 / 1 chosen');
    await panel.locator('.trade-card:not([disabled])').first().click();
    await panel.getByRole('button', { name: /^Take / }).click();
    // Train 2 is done; train 1 still waits for p1, in the panel without tabs.
    await expect.poll(() => game.state().candyLoad!.map(cargo => cargo.train)).toEqual([0]);
    await expect(tab).toHaveCount(0);
    await expect(panel).toContainText('0 / 1 chosen');
    await expectNoSpill(panel);
    expect(game.errors).toEqual([]);
  });
});

test('a tunnel at the coast: the ship below it is drawn in front, and its flag flies clear of the house', async ({
  page,
}) => {
  const g = candyCoast();
  const room = await mountGame(page, g);
  await expect(page.locator('.board-ship-piece')).toHaveCount(1);
  // Ships stand after (over) the tunnels they are in front of.
  const order = await page.evaluate(() => {
    const all = [...document.querySelectorAll('.board-svg *')];
    const ship = document.querySelector('.board-ship-piece')!;
    const tunnels = [...document.querySelectorAll('.candy-tunnel')];
    return { ship: all.indexOf(ship), tunnels: Math.max(...tunnels.map(t => all.indexOf(t))) };
  });
  expect(order.ship).toBeGreaterThan(order.tunnels);
  // No pennant lies over the house at the end of the line.
  const house = (await page.locator('.board-piece').first().boundingBox())!;
  for (const flag of await page.locator('.candy-flag').all()) {
    const f = (await flag.boundingBox())!;
    const wide = Math.min(f.x + f.width, house.x + house.width) - Math.max(f.x, house.x);
    const high = Math.min(f.y + f.height, house.y + house.height) - Math.max(f.y, house.y);
    expect(Math.max(0, wide) * Math.max(0, high)).toBeLessThan(0.15 * house.width * house.height);
  }
  await page.locator('.board-svg').screenshot({ path: 'test-results/candy-coast.png' });
  expect(room.errors).toEqual([]);
});

/** A track ending at a coast corner with p0's house on it and p0's ship on the edge below. */
function candyCoast(): GameState {
  const base = seaSettled(BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!, 3);
  const index = boardIndex(base.board);
  const coast = (id: string) => index.edgeHexes.get(id)!.some(h => h.terrain === 'sea');
  const at = (id: string) => index.vertex.get(id)!;
  for (const end of base.board.vertices) {
    const below = end.edgeIds.find(id => {
      const e = index.edge.get(id)!;
      const other = at(e.a === end.id ? e.b : e.a);
      return coast(id) && isShipEdge(base.board, id) && Math.abs(other.x - end.x) < 1 && other.y > end.y;
    });
    const before = end.edgeIds
      .map(id => index.edge.get(id)!)
      .map(e => (e.a === end.id ? e.b : e.a))
      .find(
        v => at(v).x < end.x - 20 && at(v).y < end.y && at(v).hexIds.some(h => index.hex.get(h)!.terrain !== 'sea'),
      );
    if (!below || !before) continue;
    const start = at(before)
      .edgeIds.map(id => index.edge.get(id)!)
      .map(e => (e.a === before ? e.b : e.a))
      .find(v => v !== end.id && isLandVertex(base.board, v));
    if (!start) continue;
    const g = structuredClone(base);
    Object.assign(g, { testMode: true, phase: 'build', rollDeadline: null, turnDeadline: Date.now() + 120_000 });
    Object.assign(g.settings, { christmas: true, christmasCandy: true, pieceStyle: 'gingerbread' });
    g.buildings = { [end.id]: { playerId: 'p0', kind: 'settlement' } };
    g.roads = {};
    g.ships = { [below]: 'p0' };
    for (const side of [1, -1] as const) {
      const trains = [{ vertexIds: [start, before, end.id], number: 5, side }];
      if (side === 1 || !railSideIsLandAt(g, trains[0]!.vertexIds, 1)) g.board = { ...g.board, trains };
    }
    return g;
  }
  throw new Error('No coast corner fits.');
}

/** Whether rails on this side of the last edge run over land. */
function railSideIsLandAt(g: GameState, corners: string[], side: 1 | -1): boolean {
  const index = boardIndex(g.board);
  const [a, b] = corners.slice(-2).map(id => index.vertex.get(id)!);
  const spot = { x: (a!.x + b!.x) / 2 - (b!.y - a!.y) * 0.3 * side, y: (a!.y + b!.y) / 2 + (b!.x - a!.x) * 0.3 * side };
  const near = [...g.board.hexes].sort(
    (p, q) => Math.hypot(p.x - spot.x, p.y - spot.y) - Math.hypot(q.x - spot.x, q.y - spot.y),
  )[0]!;
  return near.terrain !== 'sea';
}
