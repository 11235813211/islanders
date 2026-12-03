import { expect, test } from '@playwright/test';
import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PLAYER_COLORS } from '../shared/colors';
import { getView } from '../shared/engine';
import { BUILTIN_BOARDS } from '../shared/maps';
import { hexNumbers } from '../shared/rules';
import { type GameEvent, type GameState, PIECE_STYLES } from '../shared/types';
import { Lookout, ROAD_INSET, Watchtower } from '../src/art';
import { grant, seaLobby, seaSettled } from './fixtures';
import { expectNoSpill, mountGame } from './ui-harness';

const COMPASS_SEA = BUILTIN_BOARDS.find(b => b.id === 'compass-sea')!;

/** A Cartographers game in p0's build phase, with cards for every Cartographers piece. */
function game(): GameState {
  const g = seaSettled(COMPASS_SEA, 3);
  g.testMode = true;
  g.settings.cartographersVariant = 2;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  grant(g, 'p0', { lodestone: 6, wood: 2, sheep: 2, wheat: 1, ore: 2 });
  return g;
}

test('a relay station is built from the bar and drawn on its road', async ({ page }) => {
  const initial = game();
  const relays = getView(initial, 'p0').legal.relays;
  test.skip(!relays.length, 'No relay station spot on this seed');
  const room = await mountGame(page, initial);
  await expect(page.getByRole('button', { name: 'Lodestone' }).or(page.locator('.cards-lodestone'))).toBeVisible();
  await page.getByRole('button', { name: 'Build relay station', exact: true }).click();
  await page.getByRole('button', { name: `Build relay station at ${relays[0]}` }).click();
  await expect(page.locator('.board-relay')).toHaveCount(1);
  expect(room.state().relays).toEqual([relays[0]]);
  await page.screenshot({ path: 'test-results/cartographers-relay.png' });
  expect(room.errors).toEqual([]);
});

test('a city beside a tile with two numbers becomes a megacity from the build bar', async ({ page }) => {
  const initial = game();
  initial.board = structuredClone(initial.board);
  // p0's first settlement becomes a city beside a tile charted to 6, 2.
  const [corner] = Object.entries(initial.buildings).find(([, b]) => b.playerId === 'p0')!;
  initial.buildings[corner] = { playerId: 'p0', kind: 'city' };
  const hex = initial.board.hexes.find(h => h.vertexIds.includes(corner) && h.number !== null)!;
  hex.number = 6;
  hex.extra = [2];
  grant(initial, 'p0', { brick: 1, wheat: 1 });
  const before = getView(initial, 'p0').players[0]!.points;
  const room = await mountGame(page, initial);
  await page.getByRole('button', { name: /^Megacity/ }).click();
  await page.getByRole('button', { name: `Build megacity at ${corner}` }).click();
  await expect.poll(() => room.state().megacities).toEqual([corner]);
  await expect(page.locator('title', { hasText: /megacity$/ })).toHaveCount(1);
  expect(getView(room.state(), 'p0').players[0]!.points).toBe(before + 1);
  await page.screenshot({ path: 'test-results/cartographers-megacity.png' });
  // The build bar, now with Mega, still fits at every width.
  for (const [width, height] of [
    [1600, 900],
    [1280, 800],
    [1024, 768],
    [820, 1100],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSpill(page.locator('.table-actions'));
    await page.screenshot({ path: `test-results/cartographers-bar-${width}.png` });
  }
  expect(room.errors).toEqual([]);
});

test('charting a 6 from the build bar adds a second number beside the token', async ({ page }) => {
  const room = await mountGame(page, game());
  await page.getByRole('button', { name: /^Chart a tile/ }).click();
  await page
    .getByRole('button', { name: /^Chart a tile: .* 6$/ })
    .first()
    .click();
  // The confirm card sits above the tile, not in a corner panel.
  const card = page.locator('.map-confirm');
  await expect(card).toContainText('6 → 6, 2');
  await expect(page.getByRole('dialog', { name: 'Chart a tile' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Confirm chart' }).click();
  await expect.poll(() => room.state().board.hexes.filter(h => hexNumbers(h).length === 2)).toHaveLength(1);
  await expect(page.locator('.board-charts')).toHaveCount(1);
  expect(room.errors).toEqual([]);
});

test('with lodestone in hand, a tap on a tile opens a chart card above it', async ({ page }) => {
  const initial = game();
  const hexId = getView(initial, 'p0').legal.chartHexes[0]!;
  const before = hexNumbers(initial.board.hexes.find(h => h.id === hexId)!);
  const room = await mountGame(page, initial);
  // A real tap in the middle of the tile, where its number token is drawn.
  const box = (await page.getByRole('button', { name: `Chart the tile ${hexId}` }).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const card = page.locator('.map-confirm');
  await expect(card).toContainText(`${before.join(', ')} →`);
  const above = (await card.boundingBox())!;
  expect(above.y + above.height).toBeLessThan(box.y + box.height / 2 + 4);
  expect(Math.abs(above.x + above.width / 2 - (box.x + box.width / 2))).toBeLessThan(box.width);
  await page.screenshot({ path: 'test-results/cartographers-chart-card.png' });
  await page.getByRole('button', { name: 'Confirm chart' }).click();
  await expect.poll(() => hexNumbers(room.state().board.hexes.find(h => h.id === hexId)!)).not.toEqual(before);
  // Without lodestone, tiles take no taps.
  room.update(g => {
    g.players[0]!.resources.lodestone = 0;
  });
  await expect(page.locator('.board-chart-tap')).toHaveCount(0);
  expect(room.errors).toEqual([]);
});

test('splitting a tile draws both halves, and its rolls ask for one of the two', async ({ page }) => {
  const initial = game();
  const room = await mountGame(page, initial);
  await page.getByRole('button', { name: /^Split a tile/ }).click();
  await page
    .getByRole('button', { name: /^Split a tile: Fields/ })
    .first()
    .click();
  const panel = page.getByRole('dialog', { name: 'Split a tile' });
  await expect(panel.getByRole('button', { name: 'Split', exact: true })).toBeDisabled();
  // A grain tile can't add grain.
  await expect(panel.getByRole('button', { name: 'Add Grain' })).toHaveCount(0);
  // Nor lodestone, on any tile.
  await expect(panel.getByRole('button', { name: 'Add Lodestone' })).toHaveCount(0);
  await panel.getByRole('button', { name: 'Add Ore' }).click();
  await expect(panel).toContainText('1 lodestone + 1 ore');
  await page.screenshot({ path: 'test-results/cartographers-split-panel.png' });
  await panel.getByRole('button', { name: 'Split', exact: true }).click();
  await expect(page.locator('.board-split-seam')).toHaveCount(1);
  const split = room.state().board.hexes.find(h => h.split)!;
  expect(split.split).toBe('ore');
  await page.screenshot({ path: 'test-results/cartographers-split.png' });
  // A roll on it: the gold panel offers only grain or ore.
  room.update(g => {
    g.phase = 'gold';
    g.pendingGold = { p0: 1 };
    g.pendingSplit = { p0: [{ options: ['wheat', 'ore'], count: 1 }] };
    g.goldDeadline = Date.now() + 30_000;
  });
  const gold = page.getByRole('dialog', { name: 'Choose resources' });
  await expect(gold).toContainText('Split tile: Grain or Ore × 1');
  await expect(gold.getByRole('button', { name: 'Take one more Lumber' })).toBeDisabled();
  await gold.getByRole('button', { name: 'Take one more Ore' }).click();
  await gold.getByRole('button', { name: /^Take 1 resource/ }).click();
  await expect.poll(() => room.state().phase).toBe('build');
  expect(room.errors).toEqual([]);
});

test('the tile panel never spills at any width', { tag: '@local' }, async ({ page }) => {
  await mountGame(page, game());
  await page.getByRole('button', { name: /^Split a tile/ }).click();
  await page
    .getByRole('button', { name: /^Split a tile: / })
    .first()
    .click();
  const panel = page.getByRole('dialog', { name: 'Split a tile' });
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoSpill(panel);
    await panel.screenshot({ path: `test-results/cartographers-tile-panel-${width}.png` });
  }
});

test('relay and peek start from a tap on the board, with no button first', async ({ page }) => {
  const initial = game();
  initial.board = structuredClone(initial.board);
  const fogHex = initial.board.hexes.find(h => h.terrain === 'sea' && h.vertexIds.some(v => initial.buildings[v]))!;
  fogHex.terrain = 'fog';
  initial.fog[fogHex.id] = { terrain: 'wheat', number: 9 };
  const legal = getView(initial, 'p0').legal;
  test.skip(!legal.relays.length || !legal.peekHexes.includes(fogHex.id), 'No relay or peek spot on this seed');
  const room = await mountGame(page, initial);
  // A real tap in the middle of the tile (whatever is drawn on top there gets it), then confirm.
  const fogBox = (await page.getByRole('button', { name: `Peek at the fog tile ${fogHex.id}` }).boundingBox())!;
  await page.mouse.click(fogBox.x + fogBox.width / 2, fogBox.y + fogBox.height / 2);
  await page.getByRole('button', { name: 'Confirm peek' }).click();
  await expect.poll(() => room.state().fogPeeks.p0?.length).toBe(1);
  await expect(page.locator('.peek-veil')).toHaveCount(1);
  await page.locator('.peeked-fog').screenshot({ path: 'test-results/cartographers-peek.png' });
  await page.getByRole('button', { name: `Build relay station at ${legal.relays[0]}` }).click();
  await page.getByRole('button', { name: 'Confirm relay' }).click();
  await expect.poll(() => room.state().relays).toEqual([legal.relays[0]]);
  expect(room.errors).toEqual([]);
});

test('Variant 1: paths, a lookout, and a watchtower are built from the bar', async ({ page }) => {
  const initial = game();
  initial.settings.cartographersVariant = 1;
  grant(initial, 'p0', { wheat: 3, sheep: 1, lodestone: 1 });
  const { paths, relays } = getView(initial, 'p0').legal;
  test.skip(!relays.length, 'No lookout spot on this seed');
  const room = await mountGame(page, initial);
  await expect(page.getByRole('button', { name: /^Megacity|^Split a tile/ })).toHaveCount(0);
  const path = paths.find(id => id !== relays[0])!;
  await page.getByRole('button', { name: /^Path:/ }).click();
  await page.getByRole('button', { name: `Build path at ${path}` }).click();
  await expect(page.locator('.board-path')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/scouting-path.png' });
  await page.getByRole('button', { name: 'Build lookout', exact: true }).click();
  await page.getByRole('button', { name: `Build lookout at ${relays[0]}` }).click();
  // The lookout clears the path.
  await expect(page.locator('.board-path')).toHaveCount(0);
  await expect(page.locator('.board-relay')).toHaveCount(1);
  await page.screenshot({ path: 'test-results/scouting-lookout.png' });
  await page.getByRole('button', { name: /^Watchtower:/ }).click();
  await page.getByRole('button', { name: `Upgrade to watchtower at ${relays[0]}` }).click();
  await expect.poll(() => room.state().watchtowers).toEqual([relays[0]]);
  await page.screenshot({ path: 'test-results/scouting-watchtower.png' });
  expect(room.errors).toEqual([]);
});

test('an admin picks the variant and a bot personality in the lobby', async ({ page }) => {
  const lobby = seaLobby(COMPASS_SEA, 3);
  Object.assign(lobby.players[1]!, { bot: 'advanced' });
  Object.assign(lobby.players[2]!, { bot: 'beginner' });
  const room = await mountGame(page, lobby);
  const variant = page.getByLabel('Rules variant', { exact: true });
  await expect(variant).toHaveValue('1');
  await variant.selectOption('2');
  await expect(page.getByText('Relay stations, charts that step')).toBeVisible();
  await variant.selectOption('1');
  await expect(page.getByText('Lookouts, watchtowers, and temporary paths.')).toBeVisible();
  await expect.poll(() => room.state().settings.cartographersVariant).toBe(1);
  // Only the Advanced bot has one.
  const personality = page.getByLabel(/^Personality for/);
  await expect(personality).toHaveCount(1);
  await personality.selectOption('lodestone');
  await expect.poll(() => room.state().players[1]!.personality).toBe('lodestone');
  expect(room.errors).toEqual([]);
});

test('Lookouts and watchtowers in every piece style and seat color @local', async ({ page }) => {
  const ends = { from: { x: -28, y: 14 }, to: { x: 28, y: -14 }, inset: ROAD_INSET };
  const rows = PIECE_STYLES.flatMap(style => [
    { style, Piece: Lookout },
    { style, Piece: Watchtower },
  ]);
  const cells = Object.values(PLAYER_COLORS)
    .slice(0, 6)
    .flatMap(({ fill: color }, x) =>
      rows.map(({ style, Piece }, y) =>
        h(
          'g',
          { key: `${x}${y}`, transform: `translate(${50 + x * 90} ${60 + y * 75})` },
          h(Piece, { ...ends, color, style }),
        ),
      ),
    );
  await page.setContent(
    renderToStaticMarkup(h('svg', { viewBox: '0 0 560 640', width: 1400, style: { background: '#93b45f' } }, cells)),
  );
  await page.locator('svg').screenshot({ path: 'test-results/scouting-pieces.png' });
});

test('Variant 1: shared paths alternate dashes, charts sit beside the token, and points not counted show apart', async ({
  page,
}) => {
  const initial = game();
  initial.settings.cartographersVariant = 1;
  initial.board = structuredClone(initial.board);
  initial.board.hexes
    .filter(h => h.number !== null)
    .forEach((hex, i) => {
      hex.extra = i % 2 ? [10, 12] : [6];
    });
  // Two players' paths on one edge, and one alone.
  const [shared, alone] = getView(initial, 'p0').legal.paths;
  initial.roads[shared!] = 'p0';
  initial.crossings[shared!] = { p1: 'road' };
  initial.roads[alone!] = 'p2';
  initial.paths = { [shared!]: ['p0', 'p1'], [alone!]: ['p2'] };
  // A third network for p0.
  const taken = new Set(Object.keys(initial.buildings));
  const site = initial.board.vertices.find(
    v => !taken.has(v.id) && v.hexIds.some(id => initial.board.hexes.find(h => h.id === id)!.bonus),
  )!;
  initial.buildings[site.id] = { playerId: 'p0', kind: 'city' };
  const room = await mountGame(page, initial);
  await expect(page.locator('.board-path')).toHaveCount(3);
  // Charted numbers have their dots: a 6 has five, a 10 and a 12 have three and one.
  const dots = page.locator('.board-charts').first().locator('circle[r=".8"]');
  expect([4, 5]).toContain(await dots.count());
  const row = page.locator('.stranded-points:visible').first();
  await expect(row).toHaveText('+1');
  await page.screenshot({ path: 'test-results/scouting-board.png' });
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(row).toBeVisible();
  await page.screenshot({ path: 'test-results/scouting-board-390.png' });
  expect(room.errors).toEqual([]);
});

/** Lookouts and watchtowers on both sides of a candy train's track. */
function trainGame(): GameState {
  const g = game();
  g.settings.cartographersVariant = 1;
  Object.assign(g.settings, { christmas: true, christmasCandy: true, pieceStyle: 'gingerbread' });
  const index = new Map(g.board.vertices.map(v => [v.id, v]));
  const inland = g.board.vertices.filter(v =>
    v.hexIds.every(id => !['sea', 'gold'].includes(g.board.hexes.find(h => h.id === id)!.terrain)),
  );
  const start = inland.find(v => v.edgeIds.length === 3)!;
  // A track of five corners, with a tower on its second edge and one at each corner's loose edge.
  const track = [start.id];
  while (track.length < 5) {
    const edges = index.get(track.at(-1)!)!.edgeIds.map(id => g.board.edges.find(e => e.id === id)!);
    const next = edges
      .map(e => (e.a === track.at(-1) ? e.b : e.a))
      .find(v => !track.includes(v) && inland.some(i => i.id === v));
    if (!next) break;
    track.push(next);
  }
  g.board = { ...structuredClone(g.board), trains: [{ vertexIds: track, number: 5, side: 1 }] };
  g.buildings = {};
  g.roads = {};
  const tower = (edgeId: string, high: boolean, owner: string) => {
    g.roads[edgeId] = owner;
    g.relays.push(edgeId);
    if (high) g.watchtowers.push(edgeId);
  };
  const onTrack = g.board.edges.find(e => [e.a, e.b].includes(track[1]!) && [e.a, e.b].includes(track[2]!))!;
  tower(onTrack.id, true, 'p0');
  const loose = g.board.edges.find(
    e => [e.a, e.b].includes(track[3]!) && !track.includes(e.a === track[3] ? e.b : e.a) && e.id !== onTrack.id,
  );
  if (loose) tower(loose.id, true, 'p1');
  return g;
}

test('towers beside a candy train are drawn over its rails, in order with its cars', async ({ page }) => {
  const room = await mountGame(page, trainGame());
  await expect(page.locator('.board-relay').first()).toBeVisible();
  // Every tower comes after the rails in the drawing, so the track never crosses over it.
  const order = await page.evaluate(() => {
    const all = [...document.querySelectorAll('.board-svg *')];
    const at = (selector: string) => [...document.querySelectorAll(selector)].map(el => all.indexOf(el));
    return { rails: Math.max(...at('[data-train-layer="rails"]')), towers: Math.min(...at('.board-relay')) };
  });
  expect(order.towers).toBeGreaterThan(order.rails);
  await page.screenshot({ path: 'test-results/scouting-train.png' });
  expect(room.errors).toEqual([]);
});

test('Cartographers in every look, with its rules @local', async ({ page }) => {
  for (const [name, look] of [
    ['chalet', { pieceStyle: 'chalet' }],
    ['korean', { pieceStyle: 'korean' }],
    ['christmas', { christmas: true, pieceStyle: 'gingerbread' }],
    ['candy', { christmas: true, christmasCandy: true, pieceStyle: 'gingerbread' }],
  ] as const) {
    const g = game();
    g.settings.cartographersVariant = 1;
    Object.assign(g.settings, look);
    const { relays } = getView(g, 'p0').legal;
    g.roads[relays[0]!] = 'p0';
    g.relays = [relays[0]!];
    const others = g.board.edges.filter(e => !g.roads[e.id] && e.id !== relays[0]).slice(40, 80);
    const free = others.find(e => !g.buildings[e.a] && !g.buildings[e.b] && !e.id.includes(relays[0]!))!;
    g.roads[free.id] = 'p1';
    g.relays.push(free.id);
    g.watchtowers = [free.id];
    await page.goto('about:blank');
    await mountGame(page, g);
    await page.screenshot({ path: `test-results/scouting-look-${name}.png` });
    await page.getByRole('button', { name: 'How to play here' }).click();
    await page.getByRole('tab', { name: 'Cartographers' }).click();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await expectNoSpill(page.locator('.help-sections'));
      await page.screenshot({ path: `test-results/scouting-help-${name}-${width}.png` });
    }
    await page.setViewportSize({ width: 1440, height: 1000 });
  }
});

test('Variant 1: the build bar and the admin lobby never spill @local', async ({ page }) => {
  const initial = game();
  initial.settings.cartographersVariant = 1;
  await mountGame(page, initial);
  for (const [width, height] of [
    [1600, 900],
    [1280, 800],
    [1024, 768],
    [820, 1100],
    [390, 844],
  ] as const) {
    await page.setViewportSize({ width, height });
    await expectNoSpill(page.locator('.table-actions'));
    await page.screenshot({ path: `test-results/scouting-bar-${width}.png` });
  }
  await page.setViewportSize({ width: 1280, height: 800 });
  const lobby = seaLobby(COMPASS_SEA, 3);
  lobby.settings.cartographersVariant = 1;
  Object.assign(lobby.players[1]!, { bot: 'advanced' });
  await page.goto('about:blank');
  await mountGame(page, lobby);
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await expectNoSpill(page.locator('.setup-players'));
    await expectNoSpill(page.locator('.theme-cartographers'));
    await page.screenshot({ path: `test-results/scouting-lobby-${width}.png`, fullPage: true });
  }
});

test('snow falls on a paying lodestone tile in both Christmas looks, even for a lookout alone', async ({ page }) => {
  for (const candy of [false, true]) {
    const g = game();
    g.settings.cartographersVariant = 1;
    Object.assign(g.settings, { christmas: true, christmasCandy: candy, pieceStyle: 'gingerbread' });
    const hex = g.board.hexes.find(h => h.terrain === 'lodestone' && h.number === 4)!;
    // Only a lookout collects from it.
    for (const v of hex.vertexIds) delete g.buildings[v];
    const edge = g.board.edges.find(e => hex.vertexIds.includes(e.a) && hex.vertexIds.includes(e.b) && !g.roads[e.id])!;
    g.roads[edge.id] = 'p0';
    g.relays = [edge.id];
    await page.goto('about:blank');
    const room = await mountGame(page, g);
    const tile = candy ? page.locator('[data-candy-terrain="lodestone"]') : page.locator('.terrain-lodestone > g');
    await expect(tile.first()).toBeVisible();
    await expect(page.locator('.xmas-active .xmas-flake')).toHaveCount(0);
    room.update(now => {
      const id = now.log.at(-1)!.id + 1;
      const event: GameEvent = { kind: 'roll', playerId: 'p0', dice: [1, 3], gains: {} };
      now.log.push({ id, text: 'Player 0 rolled 4.', turn: now.turn, event });
    });
    const snowing = candy
      ? page.locator('[data-candy-terrain="lodestone"].xmas-active .xmas-flake')
      : page.locator('.terrain-lodestone > .xmas-active .xmas-flake');
    await expect(snowing.first()).toBeAttached();
    const name = await snowing.first().evaluate(el => getComputedStyle(el).animationName);
    expect(name).toBe('xmas-fall');
    await page.waitForTimeout(2600);
    await page.screenshot({ path: `test-results/lodestone-snow-${candy ? 'candy' : 'winter'}.png` });
    expect(room.errors).toEqual([]);
  }
});
