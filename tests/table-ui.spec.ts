import { expect, type Page, test } from '@playwright/test';
import { advanceTime, applyAction, getView, ownBoard } from '../shared/engine';
import { grant, richGame, seeded, settled, TEST_NOW } from './fixtures';
import { expectNoSpill, mountGame } from './ui-harness';

async function fits(page: Page) {
  const boxes = await page.evaluate(() =>
    ['.board-viewport', '.player-panel', '.table-hand', '.table-actions'].map(selector => {
      const r = document.querySelector(selector)!.getBoundingClientRect();
      return {
        selector,
        x: r.x,
        y: r.y,
        right: r.right,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        viewportHeight: innerHeight,
        viewportWidth: innerWidth,
      };
    }),
  );
  for (const b of boxes) {
    expect(b.x, b.selector).toBeGreaterThanOrEqual(0);
    expect(b.right, b.selector).toBeLessThanOrEqual(b.viewportWidth + 1);
    expect(b.bottom, b.selector).toBeLessThanOrEqual(b.viewportHeight + 1);
    expect(b.height, b.selector).toBeGreaterThan(20);
  }
  expect(
    await page.evaluate(
      () => document.documentElement.scrollHeight <= innerHeight && document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
}

test('four players, board, clumped hand and build controls fit without scrolling on desktop and phones', async ({
  page,
}) => {
  const game = await mountGame(page, richGame());
  for (const [width, height, label] of [
    [1440, 900, 'desktop'],
    [1024, 600, 'small-laptop'],
    [390, 844, 'phone'],
    [390, 667, 'small-phone'],
    [844, 390, 'landscape'],
    [667, 375, 'small-landscape'],
    [820, 1180, 'tablet'],
  ] as const) {
    await page.setViewportSize({ width, height });
    await fits(page);
    await expect(page.locator('.board-harbor')).toHaveCount(9);
    await expect(page.locator('.player-table tbody tr')).toHaveCount(4);
    await expect(page.locator('.cards-resource-groups')).toBeInViewport();
    await page.screenshot({ path: `test-results/compact-${label}.png` });
  }
  expect(game.errors).toEqual([]);
});

test('wheel, drag, buttons, reset and touch pinch change only the board camera', async ({ page }) => {
  const game = await mountGame(page, richGame());
  const board = page.locator('.board-viewport'),
    svg = page.locator('.board-svg');
  const initial = await svg.getAttribute('viewBox');
  await page.getByRole('button', { name: 'Zoom in', exact: true }).click();
  await expect(board).toHaveAttribute('data-zoom', '1.25');
  const rect = (await board.boundingBox())!;
  await page.mouse.move(rect.x + rect.width / 2, rect.y + rect.height / 2);
  await page.mouse.wheel(0, -200);
  await expect.poll(async () => Number(await board.getAttribute('data-zoom'))).toBeGreaterThan(1.25);
  const zoomed = await svg.getAttribute('viewBox');
  await page.mouse.move(rect.x + 35, rect.y + rect.height / 2);
  await page.mouse.down();
  await page.mouse.move(rect.x + 100, rect.y + rect.height / 2 + 50, { steps: 8 });
  await page.mouse.up();
  await expect(svg).not.toHaveAttribute('viewBox', zoomed!);
  await page.getByRole('button', { name: 'Reset board view' }).click();
  await expect(svg).toHaveAttribute('viewBox', initial!);
  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const y = rect.y + rect.height / 2,
    x = rect.x + rect.width / 2;
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchStart',
    touchPoints: [
      { x: x - 40, y, id: 1 },
      { x: x + 40, y, id: 2 },
    ],
  });
  await touch.send('Input.dispatchTouchEvent', {
    type: 'touchMove',
    touchPoints: [
      { x: x - 90, y, id: 1 },
      { x: x + 90, y, id: 2 },
    ],
  });
  await touch.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await touch.detach();
  await expect.poll(async () => Number(await board.getAttribute('data-zoom'))).toBeGreaterThan(1);
  expect(game.state().version).toBe(richGame().version);
  expect(game.errors).toEqual([]);
});

/**
 * Pinch the way a hand does: one finger lands (often on a tappable corner), the second
 * follows, then many small moves. Returns the board zoom after the fingers lift.
 * Uses Chrome's touch emulation, so it lives in the desktop (Chrome) project; WebKit has no CDP.
 */
async function pinch(page: Page, spread: number): Promise<number> {
  const board = page.locator('.board-viewport');
  const target = (await page.locator('.board-vertex-target').first().boundingBox())!;
  const x = target.x + target.width / 2,
    y = target.y + target.height / 2;
  const touch = await page.context().newCDPSession(page);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: { x: number; y: number; id: number }[]) =>
    touch.send('Input.dispatchTouchEvent', { type, touchPoints });
  await send('touchStart', [{ x, y, id: 1 }]);
  await send('touchStart', [
    { x, y, id: 1 },
    { x: x + 60, y: y + 10, id: 2 },
  ]);
  for (let step = 1; step <= 12; step++) {
    const offset = (spread * step) / 12;
    await send('touchMove', [
      { x: x - offset / 2, y, id: 1 },
      { x: x + 60 + offset / 2, y: y + 10, id: 2 },
    ]);
  }
  await send('touchEnd', [{ x: x - spread / 2, y, id: 1 }]);
  await send('touchEnd', []);
  await touch.send('Emulation.setTouchEmulationEnabled', { enabled: false });
  await touch.detach();
  return Number(await board.getAttribute('data-zoom'));
}

test('two-finger pinch zooms the board on a phone in portrait and landscape, even starting on a target', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const game = await mountGame(page, richGame());
  const before = await page.locator('.board-svg').getAttribute('viewBox');
  // Fingers 60px apart spreading to 180px apart is a 3x pinch.
  expect(await pinch(page, 120)).toBeGreaterThan(2.5);
  await expect(page.locator('.board-svg')).not.toHaveAttribute('viewBox', before!);
  await page.getByRole('button', { name: 'Reset board view' }).click();
  await page.setViewportSize({ width: 844, height: 390 });
  expect(await pinch(page, 60)).toBeGreaterThan(1.8);
  await expect(page.locator('.map-confirm')).toHaveCount(0);
  expect(game.state().version).toBe(richGame().version);
  expect(game.errors).toEqual([]);
});

test('map building needs confirmation, city art upgrades, and a solo room undoes at once', async ({ page }) => {
  const game = await mountGame(page, richGame());
  await page.getByLabel('Follow current turn').uncheck();
  const before = Object.keys(game.state().roads).length;
  await page
    .getByRole('button', { name: /^Build road at/ })
    .first()
    .click();
  expect(Object.keys(game.state().roads)).toHaveLength(before);
  await page.getByRole('button', { name: 'Confirm road', exact: true }).click();
  await expect.poll(() => Object.keys(game.state().roads).length).toBe(before + 1);
  // One person holds every seat in a solo room, so the undo needs no votes.
  // (Votes between real people are covered in social-server.spec.ts.)
  await page.getByRole('button', { name: 'Propose undo' }).click();
  await expect.poll(() => Object.keys(game.state().roads).length).toBe(before);
  await page
    .getByRole('button', { name: /^Upgrade to city at/ })
    .first()
    .click();
  await page.getByRole('button', { name: 'Confirm city', exact: true }).click();
  await expect.poll(() => Object.values(game.state().buildings).filter(b => b.kind === 'city').length).toBe(1);
  await page.getByRole('button', { name: 'Build settlement', exact: true }).hover();
  await expect(page.getByRole('tooltip').filter({ hasText: 'Build settlement' })).toBeVisible();
  expect(game.errors).toEqual([]);
});

test('resource click creates a compact timed offer, other seats accept, chat works and dev cards play', async ({
  page,
}) => {
  const initial = richGame();
  grant(initial, 'p1', { ore: 2 });
  initial.chat = Array.from({ length: 80 }, (_, i) => ({
    id: `history-${i}`,
    senderId: 'p1',
    name: 'Player 1',
    text: `Earlier message ${i}`,
    at: Date.now() - 90_000 + i * 1000,
    spectator: false,
  }));
  const game = await mountGame(page, initial);
  await page.getByLabel('Follow current turn').uncheck();
  await page.getByRole('button', { name: /^Trade Lumber/ }).click();
  await page.getByRole('button', { name: 'Request one more Ore' }).click();
  await page.getByRole('button', { name: 'Offer to players' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await page.getByLabel('Play as', { exact: true }).selectOption('p1');
  const notice = page.getByRole('region', { name: 'Trade offer' });
  await expect(notice).toBeVisible();
  // For a recipient the time left is the pie on the accept button.
  const accept = notice.getByRole('button', { name: 'Accept trade', exact: true });
  await expect(accept).toBeVisible();
  expect(await accept.evaluate(el => (el as HTMLElement).style.getPropertyValue('--progress'))).toMatch(/deg$/);
  const banner = (await notice.boundingBox())!,
    board = (await page.locator('.board-viewport').boundingBox())!;
  expect(banner.y).toBeGreaterThanOrEqual(board.y);
  expect(banner.x + banner.width).toBeLessThanOrEqual(board.x + board.width + 1);
  // Offers sit in the top-right corner of the board.
  expect(board.x + board.width - (banner.x + banner.width)).toBeLessThan(24);
  const wood = game.state().players[1].resources.wood;
  await page.getByRole('button', { name: 'Accept trade', exact: true }).click();
  await expect.poll(() => game.state().tradeOffers[0]?.acceptedBy).toEqual(['p1']);
  // The offer stays up for p1; p0 sees p1's check and taps it to trade.
  await expect(notice.getByText(/Waiting for/)).toBeVisible();
  await page.getByLabel('Play as', { exact: true }).selectOption('p0');
  await page.getByRole('button', { name: 'Trade with Player 1' }).click();
  await expect.poll(() => game.state().tradeOffers[0]).toBeUndefined();
  expect(game.state().players[1].resources.wood).toBe(wood + 1);
  await page.getByLabel('Play as', { exact: true }).selectOption('p1');
  await page.getByLabel('Chat message').fill('Trading works!');
  await page.getByRole('button', { name: 'Send message' }).click();
  await expect(page.getByText('Trading works!', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Chat message')).toHaveValue('');
  await page.getByRole('button', { name: 'Collapse chat panel' }).click();
  await expect(page.getByLabel('Chat message')).toHaveCount(0);
  await page.getByRole('button', { name: 'Expand chat panel' }).click();
  await page.getByLabel('Play as', { exact: true }).selectOption('p0');
  await page.getByRole('button', { name: 'Knight (1), ready to play' }).click();
  await page.getByRole('dialog', { name: 'Knight' }).getByRole('button', { name: 'Play Knight' }).click();
  await expect.poll(() => game.state().phase).toBe('robber');
  expect(game.state().players[0].knights).toBe(1);
  expect(game.errors).toEqual([]);
});

test('a pause or resume takes one other person agreeing', async ({ page }) => {
  const game = await mountGame(page, richGame());
  await page.getByLabel('Follow current turn').uncheck();
  await page.getByRole('button', { name: 'Propose pause', exact: true }).click();
  expect(game.state().pausedAt).toBeNull();
  expect(game.state().proposal!.required).toHaveLength(4);
  await page.getByLabel('Play as', { exact: true }).selectOption('p1');
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect.poll(() => game.state().pausedAt).not.toBeNull();
  await expect(page.getByText('Paused · clocks are stopped')).toBeVisible();
  await page.getByRole('button', { name: 'Propose resume', exact: true }).click();
  await page.getByLabel('Play as', { exact: true }).selectOption('p2');
  await page.getByRole('button', { name: 'Approve proposal' }).click();
  await expect.poll(() => game.state().pausedAt).toBeNull();
  expect(game.errors).toEqual([]);
});

test('discard choices leave pause controls accessible, and holding a build button shows its recipe', async ({
  page,
}) => {
  const initial = richGame();
  initial.phase = 'discard';
  initial.pendingDiscards = { p0: 14 };
  await mountGame(page, initial);
  // The discard panel sits in the board corner and blocks nothing else.
  await expect(page.getByRole('dialog', { name: 'Discard resources' })).toBeVisible();
  await expect(page.locator('dialog[open]')).toHaveCount(0);
  await page.getByRole('button', { name: 'Propose pause', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Game proposal' })).toBeVisible();
  const recipe = page.locator('.recipe-control').first();
  await page.clock.install();
  await recipe.dispatchEvent('pointerdown', { pointerType: 'touch', pointerId: 1 });
  await page.clock.runFor(450);
  await expect(recipe.getByRole('tooltip')).toBeVisible();
  await recipe.dispatchEvent('pointerup', { pointerType: 'touch', pointerId: 1 });
});

test('discarding picks cards by tapping the hand and puts them back by tapping the panel', async ({ page }) => {
  const initial = richGame();
  initial.phase = 'discard';
  initial.pendingDiscards = { p0: 3 };
  const game = await mountGame(page, initial);
  const panel = page.getByRole('dialog', { name: 'Discard resources' });
  const discard = panel.getByRole('button', { name: 'Discard 3' });
  await expect(panel.locator('..')).toHaveClass(/board-corner/);
  await expect(page.locator('.stepper')).toHaveCount(0);
  for (const card of ['Trade Lumber', 'Trade Lumber', 'Trade Ore', 'Trade Ore'])
    await page.getByRole('button', { name: new RegExp(`^${card}`) }).click();
  // Only three are owed, so the fourth tap is ignored.
  await expect(panel).toContainText('3 / 3 chosen');
  await panel.getByRole('button', { name: 'Put back one Lumber' }).click();
  await expect(panel).toContainText('2 / 3 chosen');
  await expect(discard).toBeDisabled();
  await page.getByRole('button', { name: /^Trade Grain/ }).click();
  await discard.click();
  await expect.poll(() => game.state().pendingDiscards.p0 ?? 0).toBe(0);
  const p0 = game.state().players[0]!.resources;
  expect([p0.wood, p0.ore, p0.wheat]).toEqual([
    initial.players[0]!.resources.wood - 1,
    initial.players[0]!.resources.ore - 1,
    initial.players[0]!.resources.wheat - 1,
  ]);
  expect(game.errors).toEqual([]);
});

test('cards from a roll fly into the hand without first popping in and out', async ({ page }) => {
  const g = settled();
  g.testMode = true;
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  // The harness rolls with seeded(): put that total on a resource tile beside one of p0's settlements.
  const preview = applyAction(g, 'p0', { type: 'roll' }, seeded(), TEST_NOW);
  const total = preview.dice![0] + preview.dice![1];
  test.skip(total === 7, 'This seed rolls a seven');
  const home = Object.keys(g.buildings).find(v => g.buildings[v]!.playerId === 'p0')!;
  // Boards are shared between states and frozen once viewed: edit a copy.
  ownBoard(g);
  const hex = g.board.hexes.find(h => h.vertexIds.includes(home) && h.terrain !== 'desert' && h.id !== g.robber)!;
  hex.number = total;
  await mountGame(page, g);
  // Watch every frame: a card that pops in and out would show up as a spent (leaving) card.
  await page.evaluate(() => {
    const seen = { spent: 0, most: 0 };
    (window as unknown as { seen: typeof seen }).seen = seen;
    const sample = () => {
      seen.spent += document.querySelectorAll('.table-hand .cards-spent').length;
      seen.most = Math.max(seen.most, document.querySelectorAll('.table-hand .cards-physical').length);
      requestAnimationFrame(sample);
    };
    requestAnimationFrame(sample);
  });
  const before = await page.locator('.table-hand .cards-physical').count();
  await page.getByRole('button', { name: 'Roll dice' }).click();
  await expect(page.locator('.resource-flight').first()).toBeAttached();
  await expect
    .poll(() => page.locator('.table-hand .cards-physical').count(), { timeout: 5000 })
    .toBeGreaterThan(before);
  const seen = await page.evaluate(() => (window as unknown as { seen: { spent: number } }).seen);
  expect(seen.spent).toBe(0);
});

test('a knight considered before rolling holds the auto-roll, and the robber flies to its new tile', async ({
  page,
}) => {
  const g = richGame();
  g.phase = 'roll';
  g.rollDeadline = Date.now() + 60_000;
  const game = await mountGame(page, g);
  const knight = page.getByRole('button', { name: 'Knight (1), ready to play' });
  await knight.click();
  await expect.poll(() => game.state().rollDeadline).toBeNull();
  await page.getByRole('dialog', { name: 'Knight' }).getByRole('button', { name: 'Cancel' }).click();
  await expect.poll(() => game.state().rollDeadline).not.toBeNull();
  const robber = page.locator('.flying-piece');
  await expect(robber).toHaveCount(1);
  game.update(next => {
    next.robber = next.board.hexes.find(h => h.terrain !== 'desert' && h.id !== next.robber)!.id;
  });
  await expect.poll(() => robber.evaluate(el => el.getAnimations().length)).toBeGreaterThan(0);
  expect(game.errors).toEqual([]);
});

test('without Seafarers the robber hint names only the robber', async ({ page }) => {
  const g = richGame();
  g.phase = 'robber';
  g.robberDeadline = Date.now() + 15_000;
  await mountGame(page, g);
  const hint = page.locator('.board-placement-hint');
  await expect(hint).toHaveText('Choose a tile for the robber');
  await expect(page.getByText(/pirate/)).toHaveCount(0);
});

test('when the room shows the bank, everyone sees its cards under the scoreboard', async ({ page }) => {
  const g = richGame();
  g.settings.showBank = 'always';
  await mountGame(page, g);
  const bank = page.locator('.player-panel').getByRole('group', { name: 'Cards left in the bank' });
  await expect(bank).toBeVisible();
  await expect(bank.getByRole('img', { name: `${g.bank.ore} Ore` })).toBeVisible();
  await page.locator('.player-panel').screenshot({ path: 'test-results/bank-desktop.png' });
});

test('without the bank shown, there is no bank strip', async ({ page }) => {
  const g = richGame();
  g.settings.showBank = 'never';
  await mountGame(page, g);
  await expect(page.getByRole('group', { name: 'Cards left in the bank' })).toHaveCount(0);
});

test('spending flies the cards to the bank, and a bought development card flies to its buyer', async ({ page }) => {
  const g = richGame();
  g.settings.showBank = 'always';
  const game = await mountGame(page, g);
  await page.getByLabel('Follow current turn').uncheck();
  const devCards = game.state().players[0]!.development.length;
  await page.getByRole('button', { name: 'Buy development card' }).click();
  // It asks first, just above the button; nothing is bought until confirmed.
  const ask = page.getByRole('dialog', { name: 'Buy a development card?' });
  const askBox = (await ask.boundingBox())!;
  const buttonBox = (await page.getByRole('button', { name: 'Buy development card' }).boundingBox())!;
  expect(askBox.y + askBox.height).toBeLessThanOrEqual(buttonBox.y);
  expect(game.state().players[0]!.development.length).toBe(devCards);
  await ask.getByRole('button', { name: 'Confirm buy' }).click();
  await expect.poll(() => game.state().players[0]!.development.length).toBe(devCards + 1);
  // Sheep, wheat, and ore go to the bank; a card back comes back to the hand.
  await expect(page.locator('.card-flights .resource-flight')).toHaveCount(4);
  await expect(page.locator('.card-flights .flight-development')).toHaveCount(1);
  const bank = (await page.locator('.bank-counts').boundingBox())!;
  const hand = (await page.locator('.table-hand').boundingBox())!;
  const paidTarget = await page
    .locator('.card-flights .resource-flight')
    .first()
    .evaluate(e => {
      const style = getComputedStyle(e);
      return {
        x: parseFloat(style.left) + parseFloat(style.getPropertyValue('--fx')),
        y: parseFloat(style.top) + parseFloat(style.getPropertyValue('--fy')),
      };
    });
  expect(Math.abs(paidTarget.x - (bank.x + bank.width / 2))).toBeLessThan(2);
  expect(paidTarget.y).toBeLessThan(hand.y);
  await page.waitForTimeout(400);
  await page.screenshot({ path: 'test-results/bank-flights.png' });
  // The flights clear away.
  await expect(page.locator('.card-flights')).toHaveCount(0, { timeout: 5000 });
  expect(game.errors).toEqual([]);
});

test('a built road’s cards fly into the road, not the bank', async ({ page }) => {
  const g = richGame();
  g.settings.showBank = 'always';
  await mountGame(page, g);
  await page.getByLabel('Follow current turn').uncheck();
  const target = page.getByRole('button', { name: /^Build road at/ }).first();
  const road = (await target.boundingBox())!;
  await target.click();
  await page.getByRole('button', { name: 'Confirm road', exact: true }).click();
  await expect(page.locator('.card-flights .resource-flight')).toHaveCount(2);
  const landing = await page
    .locator('.card-flights .resource-flight')
    .first()
    .evaluate(e => {
      const style = getComputedStyle(e);
      return {
        x: parseFloat(style.left) + parseFloat(style.getPropertyValue('--fx')),
        y: parseFloat(style.top) + parseFloat(style.getPropertyValue('--fy')),
      };
    });
  expect(Math.abs(landing.x - (road.x + road.width / 2))).toBeLessThan(6);
  expect(Math.abs(landing.y - (road.y + road.height / 2))).toBeLessThan(6);
});

test('on a wide screen the scoreboard has no fold button', async ({ page }) => {
  await mountGame(page, richGame());
  await expect(page.locator('.player-table')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Fold the scoreboard' })).toBeHidden();
});

test('an off-turn offer to five players shows every answer, the counter, and the off-turn note at every width', async ({
  page,
}) => {
  const game = settled(6);
  game.testMode = true;
  game.phase = 'build';
  game.rollDeadline = null;
  game.turnDeadline = Date.now() + 120_000;
  grant(game, 'p2', { wood: 3 });
  grant(game, 'p3', { ore: 2 });
  const bag = (wood: number, ore: number) => ({
    wood,
    brick: 0,
    sheep: 0,
    wheat: 0,
    ore,
    lodestone: 0,
    paper: 0,
    cloth: 0,
    coin: 0,
  });
  game.tradeOffers = [
    {
      id: 'trade-wide',
      fromId: 'p2',
      give: bag(2, 0),
      want: bag(0, 1),
      to: ['p0', 'p1', 'p3', 'p4', 'p5'],
      acceptedBy: ['p3'],
      declinedBy: ['p1', 'p4'],
      counters: [{ id: 'counter-wide', fromId: 'p5', give: bag(0, 1), want: bag(3, 0) }],
      createdAt: Date.now(),
      expiresAt: Date.now() + 600_000,
    },
  ];
  await mountGame(page, game);
  await page.getByLabel('Follow current turn').uncheck();
  const notice = page.getByRole('region', { name: 'Trade offer' });
  for (const seat of ['p2', 'p0']) {
    await page.getByLabel('Play as', { exact: true }).selectOption(seat);
    await expect(notice.getByRole('img', { name: /declined$/ })).toHaveCount(2);
    await expect(notice.getByText(/counters$/)).toBeVisible();
    await expect(notice.getByText(/next turn of either player/)).toHaveCount(seat === 'p0' ? 0 : 1);
    for (const width of [1600, 1280, 1024, 820, 390]) {
      await page.setViewportSize({ width, height: width > 500 ? 800 : 844 });
      await expectNoSpill(notice);
      await notice.screenshot({ path: `test-results/trade-offturn-${seat}-${width}.png` });
    }
  }
});

test('the hand turns red once a 7 would make you discard', async ({ page }) => {
  const g = richGame();
  // Browser tests use the live defaults; pin the limit so 8 cards is over it.
  g.settings.discardLimit = 7;
  g.players[0]!.resources = {
    wood: 2,
    brick: 2,
    sheep: 2,
    wheat: 1,
    ore: 0,
    lodestone: 0,
    paper: 0,
    cloth: 0,
    coin: 0,
  };
  const game = await mountGame(page, g);
  const hand = page.locator('.table-hand');
  await expect(hand).not.toHaveClass(/over-limit/);
  game.update(next => {
    next.players[0]!.resources.ore = 1;
  });
  await expect(hand).toHaveClass(/over-limit/);
  await hand.screenshot({ path: 'test-results/hand-over-limit.png' });
  expect(game.errors).toEqual([]);
});

test('after winning, View board lets the winner keep building; others only look', async ({ page }) => {
  const g = settled(3);
  g.phase = 'finished';
  g.winnerId = 'p0';
  g.turnDeadline = null;
  g.rollDeadline = null;
  grant(g, 'p0', { wood: 5, brick: 1 });
  const room = await mountGame(page, g);
  await page.getByRole('button', { name: 'View board' }).click();
  await expect(page.getByText('You won. Keep building if you like')).toBeVisible();
  await expect(page.getByRole('button', { name: 'End turn' })).toHaveCount(0);
  const road = getView(g, 'p0').legal.roads[0]!;
  await page.getByRole('button', { name: 'Build road', exact: true }).click();
  await page.getByRole('button', { name: `Build road at ${road}` }).click();
  await expect.poll(() => room.state().roads[road]).toBe('p0');
  expect(room.state().phase).toBe('finished');
  // Cards still trade with the bank, not with players.
  await page.locator('.table-hand .cards-wood').first().click();
  await expect(page.getByRole('button', { name: 'Offer to players' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/after-win.png' });
  await page.getByRole('button', { name: 'Results' }).click();
  await expect(page.getByRole('dialog', { name: 'Game over' })).toBeVisible();
  expect(room.errors).toEqual([]);
});

test('running out of time on a discard shows what was chosen, with Undo', async ({ page }) => {
  const g = settled(3);
  g.testMode = true;
  grant(g, 'p0', { wood: 9 });
  Object.assign(g, { phase: 'discard', pendingDiscards: { p0: 4 }, rollDeadline: null, discardDeadline: Date.now() });
  const late = advanceTime(g, Date.now() + 10, seeded());
  const room = await mountGame(page, late);
  const notice = page.locator('.timed-out-notice');
  await expect(notice).toContainText('You ran out of time.');
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSpill(notice);
    // The robber's countdown is up too: neither covers the other.
    const [n, t] = [(await notice.boundingBox())!, (await page.locator('.decision-timer').boundingBox())!];
    expect(t.x + t.width <= n.x || t.y + t.height <= n.y).toBe(true);
    await page.screenshot({ path: `test-results/timed-out-${width}.png` });
  }
  await notice.getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => room.state().phase).toBe('discard');
  expect(room.state().pendingDiscards).toEqual({ p0: 4 });
  await expect(notice).toHaveCount(0);
  expect(room.errors).toEqual([]);
});
