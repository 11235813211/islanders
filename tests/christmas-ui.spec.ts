import { expect, test } from '@playwright/test';
import { applyAction } from '../shared/engine';
import type { GameState } from '../shared/types';
import { grant, makeLobby, sequence, settled, TEST_NOW } from './fixtures';
import { expectDecorClear, expectNoSpill, mountGame, startGame } from './ui-harness';

const DECORATED = '.player-panel, .table-hand';

/** A Christmas game with the North Pole, p0 having just rolled its number. */
function santaTurn(): GameState {
  const lobby = makeLobby(4);
  lobby.settings.christmas = true;
  lobby.settings.northPole = 'auto';
  lobby.settings.pieceStyle = 'gingerbread';
  lobby.settings.diceMode = 'random';
  let g = settled(4, lobby);
  g.testMode = true;
  g.turnIndex = 0;
  g.phase = 'roll';
  g.northPole = { ...g.northPole!, number: 4 };
  grant(g, 'p0', { wood: 2, brick: 1, sheep: 3, wheat: 1, ore: 2 });
  g = applyAction(g, 'p0', { type: 'roll' }, sequence(0.01, 0.4, 0.5), TEST_NOW);
  // A spread of past rolls, so the dice chart shows bars of every height.
  g.diceCounts = { 2: 1, 3: 2, 4: 4, 5: 5, 6: 7, 7: 8, 8: 6, 9: 5, 10: 3, 11: 2, 12: 1 };
  g.turnDeadline = Date.now() + 120_000;
  g.robberDeadline = Date.now() + 120_000;
  return g;
}

test('Christmas: winter board, the North Pole, and sending Santa to a building', async ({ page }) => {
  const game = await mountGame(page, santaTurn());
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  await expect(page.getByText('Pick a player’s network for Santa')).toBeVisible();
  await page.screenshot({ path: 'test-results/christmas-table.png' });
  await expectDecorClear(page, DECORATED);
  const size = page.viewportSize()!;
  for (const width of [1600, 1280, 1024, 820]) {
    await page.setViewportSize({ width, height: 900 });
    await expectDecorClear(page, DECORATED);
  }
  await page.setViewportSize(size);
  await page.getByRole('button', { name: 'dice', exact: true }).click();
  await page.locator('.chat-panel').screenshot({ path: 'test-results/christmas-dice.png' });
  await page.locator('.site-header').screenshot({ path: 'test-results/christmas-header.png' });
  const target = page.getByRole('button', { name: /^Send Santa to Player 2/ }).first();
  await target.locator('line.board-hit-area').first().click({ force: true });
  // A tap (here on a road) asks first; Santa goes only on the check.
  await expect(page.getByRole('button', { name: 'Confirm santa' })).toBeVisible();
  expect(game.state().phase).toBe('santa');
  await page.getByRole('button', { name: 'Confirm santa' }).click();
  await expect.poll(() => game.state().phase).toBe('build');
  // Mid-flight, then the gift card everyone sees.
  await page.waitForTimeout(1300);
  await page.screenshot({ path: 'test-results/christmas-santa-flight.png' });
  await expect(page.locator('.santa-gift-name')).toHaveText('Player 2');
  await page.waitForTimeout(1800);
  await page.screenshot({ path: 'test-results/christmas-santa-gift.png' });
  expect(game.errors).toEqual([]);
});

test('Christmas fits a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 664 });
  await mountGame(page, santaTurn());
  await expectNoSpill(page.locator('.table-turn'));
  await expectDecorClear(page, DECORATED);
  await page.screenshot({ path: 'test-results/christmas-phone.png' });
});

test('after a Christmas game, the rest of the site keeps the look until switched off', { tag: '@local' }, async ({
  page,
}) => {
  await page.clock.setFixedTime(new Date(2026, 5, 10));
  await mountGame(page, santaTurn());
  await expect.poll(() => page.evaluate(() => localStorage.getItem('islanders.christmasLook'))).toBe('1');
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  // A lobby keeps it too, though the room hasn't turned Christmas on.
  await mountGame(page, makeLobby(2));
  await expect(page.locator('.room-setup')).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  await page.evaluate(() => localStorage.setItem('islanders.christmasLook', '0'));
  await page.reload();
  await expect(page.locator('html')).not.toHaveClass(/theme-christmas/);
});

test('in December the page is Christmas themed in every game until the account switch turns it off', async ({
  page,
}) => {
  const html = page.locator('html');
  await page.goto('/');
  await page.evaluate(() => localStorage.removeItem('islanders.christmasOffYear'));
  const look = async (time: Date) => {
    await page.clock.setFixedTime(time);
    await page.reload();
  };
  await page.clock.setFixedTime(new Date(2026, 11, 2));
  const plain = santaTurn();
  plain.settings = { ...plain.settings, christmas: false, christmasCandy: false };
  await mountGame(page, plain);
  await expect(html).toHaveClass(/theme-christmas/);
  await expectNoSpill(page.locator('.table-turn'));
  await page.screenshot({ path: 'test-results/december-plain-game.png' });
  // Having played a plain game doesn't turn it off.
  await page.goto('/');
  await expect(html).toHaveClass(/theme-christmas/);
  await look(new Date(2027, 0, 1));
  await expect(html).not.toHaveClass(/theme-christmas/);

  await look(new Date(2026, 11, 2));
  let saved: unknown;
  await page.route('**/api/accounts/look', route => {
    saved = route.request().postDataJSON();
    return route.fulfill({ json: {} });
  });
  await page.route('**/api/accounts/me', route =>
    route.fulfill({ json: { username: 'pat', rooms: [], hasRecoveryCode: true, christmasLook: false } }),
  );
  await page.evaluate(() =>
    localStorage.setItem(
      'islanders-account',
      JSON.stringify({ username: 'pat', displayName: 'Pat', token: 'a'.repeat(64), expiresAt: 4e12 }),
    ),
  );
  await page.reload();
  await page.getByRole('button', { name: 'Account settings' }).click();
  await page.getByRole('button', { name: /Christmas look on/ }).click();
  await expect(html).not.toHaveClass(/theme-christmas/);
  expect(saved).toEqual({ christmas: false, offYear: 2026 });
  // It is for that December only.
  await page.evaluate(() => localStorage.removeItem('islanders-account'));
  await look(new Date(2026, 11, 3));
  await expect(html).not.toHaveClass(/theme-christmas/);
  await look(new Date(2027, 11, 1));
  await expect(html).toHaveClass(/theme-christmas/);
});

test('Art style in the room settings: Christmas Candy brings Christmas and Santa, starts a candy game, and fits', async ({
  page,
}) => {
  const game = await mountGame(page, makeLobby(2));
  const look = page.getByRole('combobox', { name: 'Art style', exact: true });
  await expect(look).toHaveValue('normal');
  await look.selectOption('candy');
  await expect
    .poll(() => game.state().settings)
    .toMatchObject({
      christmas: true,
      christmasCandy: true,
      northPole: 'auto',
      pieceStyle: 'gingerbread',
    });
  await expect(look).toHaveValue('candy');
  await look.selectOption('christmas');
  await expect
    .poll(() => game.state().settings)
    .toMatchObject({ christmas: true, christmasCandy: false, northPole: 'auto' });
  await look.selectOption('candy');
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    for (const group of await page.locator('.setting-group').all()) await expectNoSpill(group);
  }
  await page.screenshot({ path: 'test-results/candy-lobby.png', fullPage: true });
  await page.setViewportSize({ width: 1280, height: 900 });
  await startGame(page);
  await expect(page.locator('[data-candy-terrain]').first()).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  expect(game.errors).toEqual([]);
});
