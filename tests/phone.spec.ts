import { expect, test } from '@playwright/test';
import { BUILTIN_BOARDS } from '../shared/maps';
import { grant, knightsTable, richGame, seaSettled, settled } from './fixtures';
import { expectNoSpill, mountGame, openCandyEditor } from './ui-harness';

// Runs in the "iphone" project (WebKit, touch, 390×664 viewport). See playwright.config.ts.

test('the game screen fits a phone: no sideways scroll, header hidden, controls reachable by touch', async ({
  page,
}) => {
  const game = await mountGame(page, richGame());
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expect(page.locator('.site-header')).toBeHidden();
  await expect(page.getByRole('button', { name: 'Home' })).toBeVisible();
  for (const name of ['Build road', 'Build settlement', 'Build city', 'End turn']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.height, `${name} is tall enough to tap`).toBeGreaterThanOrEqual(36);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  // Tap a card to start a trade, then tap a resource to request.
  await page.getByRole('button', { name: /^Trade Lumber/ }).tap();
  const trade = page.getByRole('dialog', { name: 'Trade resources' });
  await trade.getByRole('button', { name: 'Request one more Ore' }).tap();
  await expect(trade.getByRole('button', { name: 'Offer to players' })).toBeInViewport();
  await trade.getByRole('button', { name: 'Close trade' }).tap();
  expect(game.errors).toEqual([]);
});

test('a guest can sign in from the game toolbar on a phone, and the toolbar still fits', async ({ page }) => {
  const g = richGame();
  // Not a solo test room: a guest at a real table, who is also the host (names become buttons).
  g.testMode = false;
  await mountGame(page, g);
  const toolbar = page.locator('.table-toolbar');
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 664 });
    await expectNoSpill(toolbar);
  }
  await expectNoSpill(page.locator('.player-table tbody'));
  await page.getByRole('button', { name: 'Sign in' }).tap();
  await expect(page.getByRole('dialog', { name: /Sign in/ })).toBeVisible();
  await page.screenshot({ path: 'test-results/phone-toolbar-guest.png' });
});

test('the help button opens touch-worded help that fits a phone', { tag: '@local' }, async ({ page }) => {
  const game = await mountGame(page, richGame());
  await page.getByRole('button', { name: 'How to play here' }).tap();
  const help = page.getByRole('dialog', { name: 'How to play here' });
  await expect(help.getByRole('heading', { name: 'Right now' })).toBeVisible();
  await expect(help).toContainText('tap a card in your hand');
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/phone-help.png' });
  for (const tab of ['Base', 'Seafarers', 'Tropics', 'Cartographers']) {
    await help.getByRole('tab', { name: tab }).tap();
    await expect(help.getByRole('tab', { name: tab })).toHaveAttribute('aria-selected', 'true');
    await expectNoSpill(help.getByRole('tablist'));
    await expectNoSpill(help.getByRole('tabpanel'));
    await page.screenshot({ path: `test-results/phone-help-${tab.toLowerCase()}.png` });
  }
  await expect(help).toContainText('harbor’s edge');
  // Piece names come with a red piece icon, whatever the reader's seat color.
  await expect(help.locator('.piece-icon').first()).toBeVisible();
  await help.getByRole('button', { name: 'Close dialog' }).tap();
  await expect(help).toBeHidden();
  expect(game.errors).toEqual([]);
});

test('typing in chat does not trigger iOS zoom (fields are at least 16px)', async ({ page }) => {
  await mountGame(page, richGame());
  await page.getByRole('button', { name: 'Open chat' }).tap();
  const size = await page.getByLabel('Chat message').evaluate(el => Number.parseFloat(getComputedStyle(el).fontSize));
  expect(size).toBeGreaterThanOrEqual(16);
});

test('the home screen and lobby fit a phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create room', exact: true }).tap();
  await expect(page.getByRole('heading', { name: 'Game settings' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // The map card's Choose map button stays inside the card.
  const card = (await page.locator('.mode-card').boundingBox())!;
  const maps = (await page.locator('.mode-card').getByRole('button', { name: 'Choose map' }).boundingBox())!;
  expect(maps.x + maps.width).toBeLessThanOrEqual(card.x + card.width);
  await page.locator('.mode-card').screenshot({ path: 'test-results/phone-map-card.png' });
  // Every seat color wraps inside the picker.
  const colors = page.getByRole('radiogroup', { name: 'Your color' });
  await expectNoSpill(colors);
  await colors.screenshot({ path: 'test-results/phone-colors.png' });
  await page.screenshot({ path: 'test-results/iphone-lobby.png', fullPage: true });
});

test('the map picker and a map’s large view fit a phone', async ({ page }) => {
  await page.goto('/');
  await page.getByRole('button', { name: 'Create room', exact: true }).tap();
  await page.getByRole('button', { name: 'Choose map' }).tap();
  const picker = page.getByRole('dialog', { name: 'Maps' });
  await expect(picker.getByRole('heading', { name: 'Seafaring' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  // The host's View, Propose, and Use share one row inside each card, even reading "Proposed".
  await picker.locator('.map-card-actions .button').evaluateAll(buttons => {
    for (const button of buttons) if (button.textContent === 'Propose') button.lastChild!.textContent = 'Proposed';
  });
  for (const card of await picker.locator('.map-card').all()) {
    await expectNoSpill(card);
    const tops = await card
      .locator('.map-card-actions > *')
      .evaluateAll(els =>
        els.map(e => Math.round(e.getBoundingClientRect().top + e.getBoundingClientRect().height / 2)),
      );
    expect(new Set(tops).size).toBe(1);
  }
  await page.screenshot({ path: 'test-results/phone-map-picker.png' });
  await picker.getByRole('button', { name: 'View Small Isles' }).tap();
  await expect(picker.getByRole('img', { name: 'Small Isles map' })).toBeVisible();
  await picker.getByRole('button', { name: 'Use this map' }).scrollIntoViewIfNeeded();
  await page.screenshot({ path: 'test-results/phone-map-detail.png' });
  await picker.getByRole('button', { name: 'Use this map' }).tap();
  await expect(page.locator('.mode-card h3')).toHaveText('Small Isles');
});

test('the board editor fits a phone, with its settings as a drawer', async ({ page }) => {
  // The #editor address opens the editor directly (local dev allows editing for everyone).
  await page.goto('/#editor');
  await page.getByRole('dialog', { name: 'Boards' }).getByRole('button', { name: 'Edit Outer Isles' }).tap();
  await expect(page.getByRole('img', { name: 'Board being edited' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await page.screenshot({ path: 'test-results/phone-editor.png' });
  // The fills sit in the top bar; the drawer holds the land mix.
  await expect(page.getByRole('button', { name: 'Fill land', exact: true })).toBeInViewport();
  await page.getByRole('button', { name: 'Show settings' }).tap();
  await expect(page.getByRole('heading', { name: 'Random land mix' })).toBeInViewport();
});

test('tapping a number token in the editor raises it on a phone', async ({ page }) => {
  await page.goto('/#editor');
  await page.getByRole('dialog', { name: 'Boards' }).getByRole('button', { name: 'Edit Fire and Ice' }).tap();
  const tokens = page.locator('.editor-token');
  await expect(tokens.first()).toBeVisible();
  for (let i = 0; i < 3; i++) await page.getByRole('button', { name: 'Zoom in' }).tap();
  const viewport = page.viewportSize()!;
  // A token in view and clear of the zoom buttons on the left.
  const boxes = await tokens.evaluateAll(els => els.map(e => e.getBoundingClientRect().toJSON() as DOMRect));
  const spot = boxes
    .map(b => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 }))
    .find(p => p.x > 90 && p.x < viewport.width - 20 && p.y > 0 && p.y < viewport.height - 20);
  expect(spot, 'a number token is in view').toBeTruthy();
  const labels = () => tokens.evaluateAll(els => els.map(e => e.getAttribute('aria-label')));
  const before = await labels();
  await page.touchscreen.tap(spot!.x, spot!.y);
  await expect.poll(labels, { message: 'the number changes on tap' }).not.toEqual(before);
});

test('the bank strip fits under the scoreboard on a phone, and the controls still fit', async ({ page }) => {
  const g = richGame();
  g.settings.showBank = 'always';
  await mountGame(page, g);
  await expect(page.getByRole('group', { name: 'Cards left in the bank' })).toBeInViewport();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  const end = (await page.getByRole('button', { name: 'End turn', exact: true }).boundingBox())!;
  expect(end.y + end.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  await page.screenshot({ path: 'test-results/phone-bank.png' });
});

test('portrait phone: the turn line sits beside the hand, chat covers the scoreboard, and the scoreboard folds', async ({
  page,
}) => {
  const game = await mountGame(page, richGame());
  const hand = (await page.locator('.table-hand').boundingBox())!;
  const turn = (await page.locator('.table-turn').boundingBox())!;
  expect(turn.x).toBeGreaterThanOrEqual(hand.x + hand.width - 1);
  expect(Math.abs(turn.y - hand.y)).toBeLessThan(2);
  await page.screenshot({ path: 'test-results/phone-portrait-hand.png' });

  // Chat opens over the scoreboard, starting where it starts.
  await page.getByRole('button', { name: 'Open chat' }).tap();
  const chat = (await page.locator('.chat-panel').boundingBox())!;
  const scores = (await page.locator('.player-panel').boundingBox())!;
  expect(Math.abs(chat.y - scores.y)).toBeLessThan(2);
  await page.screenshot({ path: 'test-results/phone-portrait-chat.png' });
  await page.getByRole('button', { name: 'Open chat' }).tap();

  // Fold the scoreboard: one line of points, and the board grows into the space.
  const board = (await page.locator('.board-viewport').boundingBox())!;
  await page.getByRole('button', { name: 'Fold the scoreboard' }).tap();
  await expect(page.getByRole('list', { name: 'Points' })).toBeVisible();
  await expect(page.locator('.player-table')).toBeHidden();
  const taller = (await page.locator('.board-viewport').boundingBox())!;
  expect(taller.height).toBeGreaterThan(board.height + 60);
  await page.screenshot({ path: 'test-results/phone-portrait-folded.png' });
  // Remembered in this browser; unfolds again.
  expect(await page.evaluate(() => localStorage.getItem('islanders:scoreboard-folded'))).toBe('1');
  await page.getByRole('button', { name: 'Show the scoreboard' }).tap();
  await expect(page.locator('.player-table')).toBeVisible();
  expect(game.errors).toEqual([]);
});

test('landscape phone: chat, activity, and dice open over the right column with room to use them', async ({ page }) => {
  await page.setViewportSize({ width: 844, height: 390 });
  const g = richGame();
  for (let i = 4; i < 6; i++) g.players.push({ ...structuredClone(g.players[1]!), id: `p${i}`, name: `Player ${i}` });
  const game = await mountGame(page, g);
  const panel = page.getByRole('region', { name: 'Room conversation' });
  // Closed at first, so the scoreboard and hand show; opening it covers the right column.
  await expect(page.getByLabel('Chat message')).toBeHidden();
  await page.getByRole('button', { name: 'Open chat' }).tap();
  expect((await panel.boundingBox())!.height).toBeGreaterThan(250);
  await expect(page.getByLabel('Chat message')).toBeInViewport();
  await panel.getByRole('button', { name: /activity/i }).tap();
  await expect(panel.locator('.activity-list')).toBeVisible();
  await panel.getByRole('button', { name: /dice/i }).tap();
  await expect(panel.getByRole('img', { name: 'Dice results histogram' })).toBeVisible();
  await page.screenshot({ path: 'test-results/phone-landscape-chat.png' });
  expect(game.errors).toEqual([]);
});

test('the scoreboard fold button sits in the header row, clear of the first name', async ({ page }) => {
  await mountGame(page, richGame());
  const fold = (await page.getByRole('button', { name: 'Fold the scoreboard' }).boundingBox())!;
  const firstName = (await page.locator('.player-table tbody .player-name').first().boundingBox())!;
  expect(fold.y + fold.height).toBeLessThanOrEqual(firstName.y);
  await page.locator('.player-panel').screenshot({ path: 'test-results/phone-scoreboard.png' });
});

test('a Cartographers game: the build bar fits its buttons, each easy to tap', async ({ page }) => {
  const g = seaSettled(BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!, 3);
  g.testMode = true;
  g.settings.cartographersVariant = 2;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  grant(g, 'p0', { lodestone: 4, wood: 2, sheep: 2, wheat: 1 });
  const room = await mountGame(page, g);
  const bar = page.locator('.table-actions');
  await expectNoSpill(bar);
  const names = ['Build relay station', 'Build road', 'Buy development card'];
  for (const name of [...names, /^Chart a tile/, /^Split a tile/]) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.width, String(name)).toBeGreaterThanOrEqual(40);
    expect(box.height, String(name)).toBeGreaterThanOrEqual(36);
  }
  // Two rows of buttons, none on top of another (squeezed buttons overlap without spilling out),
  // and End turn beside both rows.
  const boxes = await bar
    .locator('.build-compact')
    .evaluateAll(items => items.map(item => item.getBoundingClientRect().toJSON() as DOMRect));
  for (const [i, a] of boxes.entries())
    for (const b of boxes.slice(i + 1)) {
      const overlap = a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
      expect(overlap).toBe(false);
    }
  expect(new Set(boxes.map(b => Math.round(b.top))).size).toBe(2);
  const end = (await bar.locator('.turn-action').boundingBox())!;
  for (const b of boxes) expect(b.right).toBeLessThanOrEqual(end.x + 1);
  await page.screenshot({ path: 'test-results/phone-cartographers.png' });
  await bar.screenshot({ path: 'test-results/phone-cartographers-bar.png' });
  expect(room.errors).toEqual([]);
});

test('the split panel fits a phone and its buttons are reachable', async ({ page }) => {
  const g = seaSettled(BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!, 3);
  g.testMode = true;
  g.settings.cartographersVariant = 2;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  grant(g, 'p0', { lodestone: 3, ore: 1, wood: 1 });
  const room = await mountGame(page, g);
  await page.getByRole('button', { name: /^Split a tile/ }).click();
  await page
    .getByRole('button', { name: /^Split a tile: / })
    .first()
    .click();
  const panel = page.getByRole('dialog', { name: 'Split a tile' });
  // Whatever the first tile is, it offers some other resource.
  await panel.getByRole('button', { name: /^Add /, disabled: false }).first().click();
  await expectNoSpill(panel);
  await expect(panel.getByRole('button', { name: 'Split', exact: true })).toBeInViewport();
  await page.screenshot({ path: 'test-results/phone-split.png' });
  expect(room.errors).toEqual([]);
});

test('Cartographers with fog: the Peek button fits the bar, and peeked tiles show through the fog', async ({
  page,
}) => {
  const g = seaSettled(BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!, 3);
  g.testMode = true;
  g.settings.cartographersVariant = 2;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  g.board = structuredClone(g.board);
  const sea = g.board.hexes.filter(h => h.terrain === 'sea' && h.vertexIds.some(v => g.buildings[v]));
  for (const [i, hex] of sea.slice(0, 2).entries()) {
    hex.terrain = 'fog';
    g.fog[hex.id] = i ? { terrain: 'ore', number: 5 } : { terrain: 'wheat', number: 9 };
  }
  g.fogPeeks = { p0: [sea[0]!.id] };
  grant(g, 'p0', { lodestone: 4, wood: 2, sheep: 2, wheat: 1 });
  const room = await mountGame(page, g);
  const bar = page.locator('.table-actions');
  await expectNoSpill(bar);
  const boxes = await bar.locator(':scope > *').evaluateAll(items => items.map(item => item.getBoundingClientRect()));
  for (let i = 1; i < boxes.length; i++) expect(boxes[i]!.left).toBeGreaterThanOrEqual(boxes[i - 1]!.right - 1);
  await expect(page.locator('.peeked-fog')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/phone-peek.png' });
  await page.getByRole('button', { name: /^Peek at a fog tile/ }).tap();
  await page.getByRole('button', { name: `Peek at the fog tile ${sea[1]!.id}` }).tap();
  await page.getByRole('button', { name: 'Confirm peek' }).tap();
  await expect.poll(() => room.state().fogPeeks.p0?.length).toBe(2);
  await expect(page.locator('.peeked-fog')).toHaveCount(2);
  expect(room.errors).toEqual([]);
});

test('portrait phone: giving time and leaving the special build line fit the turn controls', async ({ page }) => {
  const g = settled(6);
  g.phase = 'build';
  g.turnIndex = 1;
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 60_000;
  g.specialQueue = ['p0'];
  g.specialAsked = ['p0'];
  const game = await mountGame(page, g);
  await expect(page.getByRole('button', { name: /^Give Player 1/ })).toBeVisible();
  await expect(page.getByRole('button', { name: /^Cancel special build/ })).toBeVisible();
  await expectNoSpill(page.locator('.table-turn'));
  await expectNoSpill(page.locator('.table-actions'));
  await page.screenshot({ path: 'test-results/phone-give-time.png' });
  await page.getByRole('button', { name: /^Cancel special build/ }).tap();
  await expect.poll(() => game.state().specialQueue).toEqual([]);
  expect(game.errors).toEqual([]);
});

test('Cities & Knights fits a phone: build bar, knight menu, and city panel, all tappable', async ({ page }) => {
  const game = await mountGame(page, knightsTable());
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(0);
  await expectNoSpill(page.locator('.table-actions'));
  for (const name of ['Build road', 'Build a city wall: keep 2 more cards on a 7', 'End turn']) {
    const box = (await page.getByRole('button', { name, exact: true }).boundingBox())!;
    expect(box.height, `${name} is tall enough to tap`).toBeGreaterThanOrEqual(30);
    expect(box.y + box.height).toBeLessThanOrEqual(page.viewportSize()!.height);
  }
  await page.getByRole('button', { name: /City improvements/ }).tap();
  const city = page.getByRole('dialog', { name: 'City improvements' });
  await expectNoSpill(city);
  await page.getByRole('button', { name: /Raise Trade to level 2/ }).tap();
  await expect.poll(() => game.state().ck!.improvements.p0!.trade).toBe(2);
  await page.getByRole('button', { name: 'Close City improvements' }).tap();
  await page
    .getByRole('button', { name: /inactive. Choose what it does/ })
    .first()
    .tap();
  await expectNoSpill(page.getByRole('dialog', { name: 'Basic knight' }));
  await page.screenshot({ path: 'test-results/phone-knights.png' });
  expect(game.errors).toEqual([]);
});

test('eight players fit a phone: the scoreboard and turn controls', async ({ page }) => {
  const g = settled(8);
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 60_000;
  const game = await mountGame(page, g);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
  await expectNoSpill(page.locator('.table-turn'));
  await expectNoSpill(page.locator('.table-actions'));
  await page.screenshot({ path: 'test-results/phone-eight-players.png' });
  expect(game.errors).toEqual([]);
});

test('signed in on a phone: the account button shows, My rooms fits, and the account brings its Christmas look', async ({
  page,
}) => {
  const session = { username: 'pat', displayName: 'Pat', token: 'a'.repeat(64), expiresAt: Date.now() + 3600_000 };
  await page.addInitScript(value => localStorage.setItem('islanders-account', value), JSON.stringify(session));
  const room = (code: string, players: string[]) => ({
    roomId: code.toLowerCase(),
    playerId: 'p0',
    inviteCode: code,
    phase: 'build',
    players,
    yourTurn: code === 'HARBOR42',
    winner: null,
  });
  await page.route('**/api/accounts/me', route =>
    route.fulfill({
      json: {
        username: 'pat',
        rooms: [
          room('HARBOR42', ['Pat', 'Alexandria Montgomery', 'Bartholomew', 'Christopher Columbus']),
          room('TIDE7', ['Pat', 'Sam']),
        ],
        playtest: false,
        hasRecoveryCode: true,
        christmasLook: true,
      },
    }),
  );
  await page.goto('/');
  for (const width of [390, 360]) {
    await page.setViewportSize({ width, height: 664 });
    const account = page.getByRole('button', { name: 'Account settings' });
    await expect(account).toBeVisible();
    expect((await account.boundingBox())!.width).toBeGreaterThan(20);
    await expectNoSpill(page.locator('.recent-rooms'));
  }
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  await page.locator('.recent-rooms').screenshot({ path: 'test-results/phone-home-rooms.png' });
  await page.getByRole('button', { name: 'Account settings' }).tap();
  await expect(page.getByRole('button', { name: /Christmas look on/ })).toBeVisible();
});

test('Christmas Candy: preview the tiles and draw a train route by touch', async ({ page }) => {
  await openCandyEditor(page);
  await page.getByRole('button', { name: 'Candy art', exact: true }).tap();
  const dialog = page.getByRole('dialog', { name: 'Christmas Candy art' });
  await expect(dialog.locator('[data-candy-terrain]')).toHaveCount(5);
  await expectNoSpill(dialog);
  await dialog.getByRole('button', { name: 'Close candy art' }).tap();
  await page.getByRole('button', { name: 'Train', exact: true }).tap();
  await page
    .getByRole('button', { name: /^Start train on/ })
    .first()
    .tap();
  await expect(page.locator('.candy-station')).toHaveCount(2);
  await page
    .getByRole('button', { name: /^Extend train start/ })
    .first()
    .tap();
  const tools = page.getByRole('region', { name: 'Candy train routes' });
  await expect(tools).toContainText('2 edges');
  await page.getByRole('button', { name: 'Erase track', exact: true }).tap();
  await page.getByRole('button', { name: 'Train 1 track 1', exact: true }).tap();
  await page.getByRole('button', { name: 'Train 1 track 1', exact: true }).tap();
  await expect(page.locator('.candy-station')).toHaveCount(0);
  await page
    .getByRole('button', { name: /^Start train on/ })
    .first()
    .tap();
  await expectNoSpill(page.locator('.editor-bar'));
  expect((await page.locator('.editor-canvas').boundingBox())!.height).toBeGreaterThan(220);
  await page.screenshot({ path: 'test-results/phone-candy-train.png' });
});

test('Christmas Candy: game tiles switch without changing pure Christmas', async ({ page }) => {
  const game = richGame();
  Object.assign(game.settings, { christmas: true, christmasCandy: true, pieceStyle: 'gingerbread' });
  const mounted = await mountGame(page, game);
  await expect(page.locator('[data-candy-terrain="wood"]').first()).toBeVisible();
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  await page.screenshot({ path: 'test-results/phone-christmas-candy.png' });
  mounted.update(state => {
    state.settings.christmasCandy = false;
  });
  await expect(page.locator('[data-candy-terrain]')).toHaveCount(0);
  await expect(page.locator('html')).toHaveClass(/theme-christmas/);
  expect(mounted.errors).toEqual([]);
});

test('a busy hand with both awards keeps every badge apart', async ({ page }) => {
  const g = richGame();
  const kinds = ['knight', 'knight', 'road-building', 'year-of-plenty', 'monopoly', 'victory-point', 'victory-point'];
  g.players[0]!.development = kinds.map((kind, i) => ({ id: `dev-${i}`, kind, boughtTurn: 0 }) as never);
  g.players[0]!.knights = 3;
  g.players[1]!.knights = 1;
  g.longestRoadId = 'p0';
  g.largestArmyId = 'p0';
  const game = await mountGame(page, g);
  await page.screenshot({ path: 'test-results/phone-busy-hand.png' });
  await expectNoSpill(page.locator('.table-toolbar'));
  const solo = (await page.locator('.solo-compact').boundingBox())!;
  const tools = (await page.locator('.table-tools').boundingBox())!;
  expect(solo.x + solo.width).toBeLessThanOrEqual(tools.x);
  await page.getByRole('button', { name: /^Road Building/ }).tap();
  await page.screenshot({ path: 'test-results/phone-busy-dev.png' });
  await page.keyboard.press('Escape');
  await page.getByRole('button', { name: 'Fold the scoreboard' }).tap();
  await page.screenshot({ path: 'test-results/phone-busy-collapsed.png' });
  await page.setViewportSize({ width: 844, height: 390 });
  await page.screenshot({ path: 'test-results/phone-busy-landscape.png' });
  // No count badge touches another, in either orientation.
  for (const size of [
    { width: 844, height: 390 },
    { width: 390, height: 844 },
  ]) {
    await page.setViewportSize(size);
    const boxes = await page
      .locator('.table-hand .cards-count')
      .evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON() as DOMRect));
    const overlap = (a: DOMRect, b: DOMRect) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    for (const [i, a] of boxes.entries()) for (const b of boxes.slice(i + 1)) expect(overlap(a, b)).toBe(false);
  }
  expect(game.errors).toEqual([]);
});

test('a hand of one or two cards keeps card-shaped cards, not stretched across the row', async ({ page }) => {
  const g = richGame();
  g.players[0]!.resources = { ...g.players[0]!.resources, wood: 2, brick: 0, sheep: 0, wheat: 0, ore: 1 };
  g.players[0]!.development = [];
  const game = await mountGame(page, g);
  for (const size of [
    { width: 390, height: 844 },
    { width: 844, height: 390 },
  ]) {
    await page.setViewportSize(size);
    await page.screenshot({ path: `test-results/phone-two-cards-${size.width}.png` });
    const cards = await page
      .locator('.table-hand .cards-stack')
      .evaluateAll(els => els.map(el => el.getBoundingClientRect().toJSON() as DOMRect));
    expect(cards).toHaveLength(2);
    // Taller than wide, like a card.
    for (const card of cards) expect(card.width, `${size.width}px wide`).toBeLessThan(card.height);
  }
  expect(game.errors).toEqual([]);
});
