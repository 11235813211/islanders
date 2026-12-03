import { expect, type Page, test } from '@playwright/test';
import { hexCenter } from '../shared/board';
import { applyAction, getActivePlayerId, getView } from '../shared/engine';
import { type BoardDesign, BUILTIN_BOARDS, tileKey } from '../shared/maps';
import { setupSites } from '../shared/maps/special';
import type { GameState } from '../shared/types';
import { grant, inSeatOrder, seaLobby, seeded, settled, TEST_NOW } from './fixtures';
import { server, signIn } from './server-helpers';
import { expectNoSpill, mountGame } from './ui-harness';

/** Map special rules in the picker, on the board during and after setup, and in the editor. */

const WIDTHS = [
  [1600, 900],
  [1280, 800],
  [1024, 768],
  [820, 1000],
  [390, 844],
] as const;

/** Outer Isles with three setup rounds (the last a city), extra pieces, and a route needed to win. */
function rulesBoard(id = 'rules-test'): BoardDesign {
  const base = structuredClone(BUILTIN_BOARDS.find(b => b.id === 'outer-isles')!);
  const land = base.tiles.filter(t => t.kind !== 'sea' && t.kind !== 'iceberg' && t.kind !== 'fog');
  const keys = land.map(t => tileKey(t.q, t.r));
  return {
    ...base,
    id,
    name: 'Rules test',
    victoryPoints: 16,
    setupPieces: ['settlement', 'settlement', 'city'],
    pieceRewards: [{ points: 8, settlements: 1, cities: 2, roads: 3 }],
    routes: [{ start: keys.slice(0, 2), next: keys.slice(0, 6), finish: keys.slice(-2) }],
    routeGoal: { required: true, points: 2 },
  };
}

test('the map picker tags a board with special rules and explains each, with its route areas drawn', async ({
  page,
}) => {
  const headers = await signIn(page);
  const design = rulesBoard();
  expect((await page.request.put(`${server}/api/boards/${design.id}`, { headers, data: design })).ok()).toBe(true);
  try {
    await page.goto('/');
    await page.getByRole('button', { name: 'Create room' }).click();
    await page.getByRole('button', { name: 'Choose map' }).click();
    const picker = page.getByRole('dialog', { name: 'Maps' });
    const card = picker.locator('.map-card', { hasText: 'Rules test' });
    await expect(card.locator('.special-tag')).toHaveText(['Setup', 'Extra pieces', 'Route']);
    await picker.getByRole('button', { name: 'View Rules test' }).click();
    const rules = picker.getByRole('region', { name: 'Special rules' });
    await expect(rules.locator('.special-rule h5')).toHaveText([
      'Start with 3 pieces',
      'Extra pieces',
      'Route to finish',
    ]);
    await expect(rules).toContainText('Round 1: settlement, round 2: settlement, round 3: city.');
    await expect(rules).toContainText('At 8 points: +1 settlement, +2 cities, +3 roads, +3 ships.');
    await expect(rules).toContainText('To win, you also need a settlement or city in your Finish area.');
    await expect(picker.locator('.map-preview .route-zone-label')).toHaveText(['Second', 'Start', 'Finish']);
    for (const [width, height] of WIDTHS) {
      await page.setViewportSize({ width, height });
      await expectNoSpill(picker.locator('.map-info'));
      await page.screenshot({ path: `test-results/special-picker-${width}.png` });
    }
  } finally {
    await page.request.delete(`${server}/api/boards/${design.id}`, { headers });
  }
});

/** A three-seat game on the rules board, in setup with p0 to place. */
function setupGame(): GameState {
  return inSeatOrder(applyAction(seaLobby(rulesBoard(), 3), 'p0', { type: 'start' }, seeded(), TEST_NOW));
}

/** The same game past setup, each seat taking its first legal corner. */
function afterSetup(game: GameState): GameState {
  while (game.phase.startsWith('setup')) {
    const id = getActivePlayerId(game)!;
    const legal = getView(game, id).legal;
    game = applyAction(
      game,
      id,
      game.phase === 'setup-settlement'
        ? { type: 'place-settlement', vertexId: setupSites(legal)[0]! }
        : legal.ships.length
          ? { type: 'place-ship', edgeId: legal.ships[0]! }
          : { type: 'place-road', edgeId: legal.roads[0]! },
      seeded(),
      TEST_NOW,
    );
  }
  return game;
}

test('setup shows the order of every round and where your route must start; then only your green finish', async ({
  page,
}) => {
  const game = setupGame();
  const table = await mountGame(page, game);
  const order = page.getByRole('region', { name: 'Setup order' });
  await expect(order.locator('.setup-round')).toHaveCount(3);
  await expect(order.locator('.setup-step')).toHaveCount(9);
  await expect(order.locator('.setup-step.now')).toHaveCount(1);
  await expect(order.locator('.setup-round-label small')).toHaveText(['Settle', 'Settle', 'City']);
  await expect(page.locator('.board-svg .route-zone-label')).toHaveText(['Second', 'Start', 'Finish']);
  for (const [width, height] of [
    [1280, 800],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSpill(order);
    await page.screenshot({ path: `test-results/special-setup-${width}.png` });
  }

  table.update(g => Object.assign(g, afterSetup(game)));
  await expect(order).toBeHidden();
  await expect(page.locator('.board-svg .route-zone')).toHaveCount(1);
  await expect(page.locator('.board-svg .zone-finish')).toHaveCount(1);
  await expect(page.locator('.player-panel .route-mark')).toHaveCount(3);
  await page.screenshot({ path: 'test-results/special-finish-390.png' });
  expect(table.errors).toEqual([]);
});

test('shared edges on a map with crossing routes draw both pieces side by side', async ({ page }) => {
  const lobby = await mountGame(page, afterSetup(setupGame()));
  const [edgeId, owner] = Object.entries(lobby.state().roads)[0]!;
  const other = owner === 'p0' ? 'p1' : 'p0';
  lobby.update(g => {
    g.crossings = { [edgeId]: { [other]: 'road' } };
  });
  const roads = page.locator('.board-svg .board-road');
  await expect(roads).toHaveCount(Object.keys(lobby.state().roads).length + 1);
  const shared = page.locator(`.board-svg .board-road[aria-label$="road"]`);
  const boxes = await Promise.all(
    [owner, other].map(async id => {
      const name = lobby.state().players.find(p => p.id === id)!.name;
      const all = await shared.filter({ has: page.locator('title', { hasText: `${name}'s road` }) }).all();
      return Promise.all(all.map(r => r.boundingBox()));
    }),
  );
  // The two pieces on the shared edge sit apart, so neither hides the other.
  const centers = (list: ({ x: number; y: number; width: number; height: number } | null)[]) =>
    list.map(b => `${Math.round(b!.x + b!.width / 2)},${Math.round(b!.y + b!.height / 2)}`);
  expect(new Set([...centers(boxes[0]!), ...centers(boxes[1]!)]).size).toBe(boxes[0]!.length + boxes[1]!.length);
  await page.screenshot({ path: 'test-results/special-crossing.png' });
  expect(lobby.errors).toEqual([]);
});

/** Click the middle of tile (q, r) on the editor canvas, below its number token. */
async function clickTile(page: Page, q: number, r: number) {
  const svg = page.locator('.editor-canvas > svg');
  const [vx, vy, vw, vh] = (await svg.getAttribute('viewBox'))!.split(' ').map(Number) as [
    number,
    number,
    number,
    number,
  ];
  const box = (await svg.boundingBox())!;
  const c = hexCenter(q, r);
  await page.mouse.click(box.x + ((c.x - vx) / vw) * box.width, box.y + ((c.y + 32 - vy) / vh) * box.height);
}

test('the editor sets setup rounds, extra pieces, and paints routes; the panel fits at every width', async ({
  page,
}) => {
  await signIn(page);
  // Nothing is saved, so don't hold the board's real lock: editor.spec.ts opens the same board.
  await page.route('**/api/boards/outer-isles/lock', route => route.fulfill({ json: { ok: true } }));
  await page.goto('/#editor');
  await page.getByRole('dialog', { name: 'Boards' }).getByRole('button', { name: 'Edit Outer Isles' }).click();
  const panel = page.getByRole('complementary', { name: 'Settings' });
  const special = panel.getByRole('region', { name: 'Special rules' });
  await special.getByRole('button', { name: 'More setup rounds' }).click();
  await expect(special.getByRole('radiogroup', { name: 'Round 3 piece' })).toBeVisible();
  await special.getByRole('radiogroup', { name: 'Round 2 piece' }).getByRole('radio', { name: 'City' }).click();
  await expect(
    special.getByRole('radiogroup', { name: 'Round 2 piece' }).getByRole('radio', { name: 'City' }),
  ).toHaveAttribute('aria-checked', 'true');
  await special.getByRole('button', { name: 'Add extra pieces' }).click();
  await expect(special.locator('.reward-row')).toHaveCount(1);

  await special.getByRole('button', { name: 'Add route' }).click();
  await expect(page.getByRole('button', { name: /^Route/, pressed: true })).toBeVisible();
  const land = BUILTIN_BOARDS.find(b => b.id === 'outer-isles')!.tiles.filter(t => t.kind === 'land');
  await clickTile(page, land[0]!.q, land[0]!.r);
  await expect(special.getByRole('button', { name: 'Start 1' })).toBeVisible();
  await page.locator('.editor-route-target').getByRole('radio', { name: 'Finish' }).click();
  await clickTile(page, land.at(-1)!.q, land.at(-1)!.r);
  await expect(special.getByRole('button', { name: 'Finish 1' })).toBeVisible();
  await expect(page.locator('.editor-canvas .zone-finish')).toHaveCount(1);
  await expect(special.getByRole('note')).toContainText('needs Second tiles');
  // Crossing other routes only means something with two or more routes.
  const cross = special.getByRole('button', { name: 'Cross other routes' });
  await expect(cross).toBeHidden();
  await special.getByRole('button', { name: 'Add route' }).click();
  await cross.click();
  await expect(cross).toHaveAttribute('aria-pressed', 'true');

  for (const [width, height] of WIDTHS) {
    await page.setViewportSize({ width, height });
    // Narrow screens keep the settings in a drawer, opened from the toolbar.
    const drawer = page.getByRole('button', { name: 'Show settings' });
    const narrow = await drawer.isVisible();
    if (narrow) await drawer.click();
    await panel.evaluate(el => Promise.all(el.getAnimations().map(a => a.finished)));
    await expectNoSpill(page.locator('.editor-tools'));
    await special.scrollIntoViewIfNeeded();
    await expectNoSpill(special);
    // Nothing on the page scrolls sideways to show the panel.
    const scrolled = await page.evaluate(() =>
      [document.scrollingElement!, ...document.querySelectorAll('main, main *')]
        .filter(e => e.scrollLeft > 0)
        .map(e => e.className),
    );
    expect(scrolled).toEqual([]);
    await page.screenshot({ path: `test-results/special-editor-page-${width}.png` });
    const routes = special.locator('.special-block').last();
    await routes.scrollIntoViewIfNeeded();
    await routes.screenshot({ path: `test-results/special-routes-${width}.png` });
    if (narrow) await drawer.click();
  }
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Home', exact: true }).click();
});

/** p0 to build at 2 points, a city away from 3, with milestones at 3, 4, and 6. */
function milestoneGame() {
  const g = settled(3);
  g.testMode = true;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  const extra = { settlements: 1, cities: 1, roads: 3, ships: 0 };
  g.board = {
    ...structuredClone(g.board),
    rules: {
      rewards: [
        { points: 3, burn: 'either', roads: true },
        { points: 3, ...extra },
        { points: 4, ...extra, cities: 0 },
        { points: 6, burn: 'city', roads: true },
      ],
    },
  };
  for (const p of g.players) g.peakPoints[p.id] = 2;
  grant(g, 'p0', { wheat: 2, ore: 3 });
  return g;
}

test('badges show the milestones coming up, and a catastrophe is picked on the board', async ({ page }) => {
  const room = await mountGame(page, milestoneGame());
  const badges = page.locator('.milestones');
  await expect(badges.getByRole('button')).toHaveText(['3', '4', '6']);
  const both = badges.getByRole('button', { name: /^At 3 points/ });
  await expect(both).toHaveAccessibleName(/Catastrophe: .*, then \+1 settlement, \+1 city, \+3 roads$/);
  await expect(both).toHaveClass(/burns-first/);
  await both.click();
  await expect(badges.locator('.milestone.open .milestone-chip')).toHaveCount(2);
  await page.screenshot({ path: 'test-results/milestones-badges-1280.png' });
  const [city] = Object.entries(room.state().buildings).find(([, b]) => b.playerId === 'p0')!;
  await page.getByRole('button', { name: 'Build city', exact: true }).click();
  await page.getByRole('button', { name: `Upgrade to city at ${city}` }).click();
  await expect(page.locator('.turn-instruction', { hasText: 'Choose what burns' })).toBeVisible();
  await page.screenshot({ path: 'test-results/milestones-choose.png' });
  await page.getByRole('button', { name: `Burn the city at ${city}` }).press('Enter');
  await page.getByRole('button', { name: 'Confirm burn' }).click();
  await expect.poll(() => room.state().buildings[city]?.kind).toBe('settlement');
  await expect(badges.getByRole('button')).toHaveText(['4', '6']);
  expect(room.errors).toEqual([]);
});

test('milestone badges fit a phone', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const room = await mountGame(page, milestoneGame());
  await page.getByRole('button', { name: /^At 6 points/ }).click();
  const detail = page.locator('.milestone.open .milestone-detail');
  await expect(detail).toBeVisible();
  await expectNoSpill(page.locator('.board-notices'));
  await page.screenshot({ path: 'test-results/milestones-badges-390.png' });
  expect(room.errors).toEqual([]);
});

test('a starting city is a city in its confirm card, label, and undo', async ({ page }) => {
  const game = setupGame();
  game.board = {
    ...structuredClone(game.board),
    rules: { ...game.board.rules, setup: ['city', 'settlement'], routes: undefined },
  };
  const room = await mountGame(page, game);
  await expect(page.getByRole('button', { name: 'Build settlement', exact: true })).toBeDisabled();
  await page.locator('[aria-label^="Build city at"]').first().press('Enter');
  await page.getByRole('button', { name: 'Confirm city' }).press('Enter');
  await expect.poll(() => Object.values(room.state().buildings).map(b => b.kind)).toEqual(['city']);
  await expect(page.getByRole('button', { name: 'Undo city' })).toBeVisible();
  expect(room.errors).toEqual([]);
});

test('the editor adds ships and catastrophes, and their order', async ({ page }) => {
  await signIn(page);
  await page.route('**/api/boards/outer-isles/lock', route => route.fulfill({ json: { ok: true } }));
  await page.goto('/#editor');
  await page.getByRole('dialog', { name: 'Boards' }).getByRole('button', { name: 'Edit Outer Isles' }).click();
  const panel = page.getByRole('complementary', { name: 'Settings' });
  const special = panel.getByRole('region', { name: 'Special rules' });
  await special.getByRole('button', { name: 'Add extra pieces' }).click();
  const rows = special.locator('.reward-row');
  // Outer Isles needs Seafarers: ships, but no Cartographers or Cities & Knights pieces.
  await expect(rows.first().getByRole('group', { name: 'ships' })).toBeVisible();
  await expect(rows.first().getByRole('group', { name: /relays|walls|knights/ })).toHaveCount(0);
  await special.getByRole('button', { name: 'Add catastrophe' }).click();
  await expect(rows).toHaveCount(2);
  const fire = special.locator('.reward-row.burns');
  await fire.getByLabel('What burns').selectOption('city');
  await fire.getByRole('button', { name: 'Burn the roads touching it' }).click();
  await fire.getByRole('button', { name: /^Happens earlier/ }).click();
  await expect(rows.first()).toHaveClass(/burns/);
  await expect(special.getByRole('group', { name: 'Player counts' })).toHaveCount(0);
  await special.scrollIntoViewIfNeeded();
  await expectNoSpill(special);
  await special.screenshot({ path: 'test-results/milestones-editor.png' });
  // A new version starts with a copy, and changing it leaves the first layout's alone.
  const versions = page.getByRole('tablist', { name: 'Versions by player count' });
  await page.getByRole('button', { name: 'Add a version for other player counts' }).click();
  await expect(rows).toHaveCount(2);
  await special.getByRole('button', { name: /^Remove the catastrophe/ }).click();
  await expect(rows).toHaveCount(1);
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoSpill(page.locator('.editor-bar'));
    await page.screenshot({ path: `test-results/versions-${width}.png` });
  }
  await page.setViewportSize({ width: 1440, height: 1000 });
  await versions.getByRole('tab').first().click();
  await expect(rows).toHaveCount(2);
  // Deleting the main layout leaves the version in its place, and the last one can't be deleted.
  page.once('dialog', dialog => void dialog.accept());
  await versions
    .getByRole('button', { name: /^Delete the/ })
    .first()
    .click();
  await expect(versions.getByRole('tab')).toHaveCount(1);
  await expect(rows).toHaveCount(1);
  await expect(versions.getByRole('button', { name: /^Delete the/ })).toHaveCount(0);
  page.once('dialog', dialog => void dialog.accept());
  await page.getByRole('button', { name: 'Home', exact: true }).click();
});
