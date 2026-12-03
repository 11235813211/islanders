import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { seededRandom } from '../shared/board';
import { PLAYER_COLORS } from '../shared/colors';
import { applyAction } from '../shared/engine';
import { autoTrain } from '../shared/maps/auto-train';
import type { BaseTerrain, ClassicResource, GameState } from '../shared/types';
import { art as before } from '../src/art/v23';
import { CandyTile as BeforeTile } from '../src/art/v23/christmas/candy-tiles';
import { art as after } from '../src/art/v31';
import { CandyTile as AfterTile } from '../src/art/v31/christmas/candy-tiles';
import { makeLobby, richGame, sequence, settled, TEST_NOW, twoTrainGame } from './fixtures';
import { mountGame } from './ui-harness';

// Compares two Christmas Candy art versions: the same busy 5-player game drawn with the active one and the
// one before, and close-ups of both (test-results/candy-compare-*.png).
// Run: npx playwright test tests/candy-compare.spec.ts
const ACTIVE = 'v31';
const PREVIOUS = 'v23';
const TILES: BaseTerrain[] = ['sheep', 'ore', 'brick', 'wood', 'wheat', 'desert'];
const SEATS = ['red', 'blue', 'white', 'orange', 'green'] as const;

/** A mid-game 5-player island: each player's roads branch out to several settlements and cities. */
function busyGame(): GameState {
  const lobby = makeLobby(5);
  Object.assign(lobby.settings, {
    christmas: true,
    christmasCandy: true,
    northPole: 'never',
    diceMode: 'random',
    pieceStyle: 'gingerbread',
    showBank: 'always',
  });
  const g = structuredClone(settled(5, lobby));
  const random = seededRandom(11);
  g.players.forEach((p, i) => {
    p.color = SEATS[i]!;
  });
  g.buildings = {};
  g.roads = {};
  const near = (v: string) =>
    g.board.edges.filter(e => e.a === v || e.b === v).map(e => ({ id: e.id, to: e.a === v ? e.b : e.a }));
  const open = (v: string) => !g.buildings[v] && near(v).every(n => !g.buildings[n.to]);
  const pick = <T>(list: T[]): T | undefined => list[Math.floor(random() * list.length)];
  // A city and a settlement each on inland corners, then roads grown two or three edges at a time.
  for (const kind of ['city', 'settlement'] as const)
    for (const p of g.players) {
      const spot = pick(g.board.vertices.filter(v => v.hexIds.length === 3 && open(v.id)));
      if (spot) g.buildings[spot.id] = { playerId: p.id, kind };
    }
  for (let round = 0; round < 8; round++)
    for (const p of g.players) {
      const ends = new Set(Object.keys(g.buildings).filter(v => g.buildings[v]!.playerId === p.id));
      for (const e of g.board.edges) if (g.roads[e.id] === p.id) for (const v of [e.a, e.b]) ends.add(v);
      const steps = [...ends]
        .filter(v => !g.buildings[v] || g.buildings[v]!.playerId === p.id)
        .flatMap(near)
        .filter(n => !g.roads[n.id]);
      const step = pick(steps);
      if (!step) continue;
      g.roads[step.id] = p.id;
      const owned = Object.values(g.buildings).filter(b => b.playerId === p.id).length;
      if (round > 1 && owned < 4 && open(step.to))
        g.buildings[step.to] = { playerId: p.id, kind: round > 5 ? 'city' : 'settlement' };
    }
  g.board = { ...g.board, trains: autoTrain(g.board, seededRandom(5)) };
  g.turnIndex = 0;
  g.phase = 'roll';
  // Roll the train's number, so it stands loaded at its first stop.
  const n = g.board.trains![0]!.number;
  const die = (pips: number) => (pips - 0.5) / 6;
  const low = Math.max(1, n - 6);
  const rolled = applyAction(
    g,
    'p0',
    { type: 'roll' },
    sequence(die(low), die(n - low), 0.1, 0.3, 0.5, 0.7, 0.9),
    TEST_NOW,
  );
  rolled.turnDeadline = Date.now() + 120_000;
  for (const cargo of rolled.candyLoad ?? []) cargo.deadline = Date.now() + 120_000;
  return rolled;
}

/** Serve the previous version in place of the active art, in this page only. */
async function servePrevious(page: Page) {
  // Vite's ?t= stamps differ between importers; left on, some of its modules would load twice.
  const stamps = new RegExp(`(/art/${PREVIOUS}/[^"?]+)\\?t=\\d+`, 'g');
  await page.route(new RegExp(`/src/art/(index\\.ts|${PREVIOUS}/)`), async route => {
    const text = await (await route.fetch()).text();
    // The towers are newer than the previous version, so it borrows the active one's, as in the app.
    const active = new RegExp(`/art/${ACTIVE}/(?!lookouts)`, 'g');
    const body = text.replace(active, `/art/${PREVIOUS}/`).replace(stamps, '$1');
    await route.fulfill({ contentType: 'text/javascript', body });
  });
}

for (const version of [ACTIVE, PREVIOUS])
  test(`a busy 5-player candy game in ${version}`, async ({ page }) => {
    await page.setViewportSize({ width: 1600, height: 1150 });
    await page.emulateMedia({ reducedMotion: 'reduce' });
    if (version === PREVIOUS) await servePrevious(page);
    await mountGame(page, busyGame());
    await page.waitForTimeout(800);
    await page.screenshot({ path: `test-results/candy-compare-game-${version}.png` });
    // The board alone, at twice the size, without the panels lying over it.
    await page.addStyleTag({
      content: '[role=dialog], .board-frame ~ *, .board-frame button { visibility: hidden !important }',
    });
    const svg = page.locator('.board-svg');
    const box = (await svg.boundingBox())!;
    const viewBox = (await svg.getAttribute('viewBox'))!;
    const markup = await svg.evaluate(el => {
      const s = el as SVGSVGElement;
      s.querySelectorAll('.board-target').forEach(t => {
        t.remove();
      });
      return s.outerHTML;
    });
    await page.evaluate(html => {
      document.getElementById('root')!.remove(); // its gradients and clips share ids with the copy
      document.body.insertAdjacentHTML('beforeend', `<div id="solo">${html}</div>`);
    }, markup);
    await page.addStyleTag({
      content: `#solo, #solo svg { position: fixed; inset: 0; width: 100vw; height: 100vh; z-index: 9999; background: #139fc2 }`,
    });
    await page.setViewportSize({ width: 1800, height: Math.round((1800 * box.height) / box.width) });
    await page.screenshot({ path: `test-results/candy-compare-board-${version}.png` });
    // Close in on the train among roads and buildings, then the whole board small, as on a phone.
    await page.evaluate(() => document.querySelector('#solo svg')!.setAttribute('viewBox', '-20 15 240 160'));
    await page.screenshot({ path: `test-results/candy-compare-train-${version}.png` });
    await page.evaluate(v => document.querySelector('#solo svg')!.setAttribute('viewBox', v), viewBox);
    await page.setViewportSize({ width: 520, height: Math.round((520 * box.height) / box.width) });
    await page.screenshot({ path: `test-results/candy-compare-small-${version}.png` });
  });

const svg = (viewBox: string, width: number, pack: typeof after, uid: string, ...children: ReactElement[]) =>
  renderToStaticMarkup(h('svg', { viewBox, width }, h('defs', null, h(pack.ArtDefs, { uid })), ...children));

/** Six tiles, three a row, each with a number token. */
function tiles(pack: typeof after, Tile: typeof AfterTile, uid: string) {
  return svg(
    '-60 -66 360 262',
    1500,
    pack,
    uid,
    ...TILES.map((terrain, i) =>
      h(
        'g',
        { key: terrain, transform: `translate(${(i % 3) * 120} ${Math.floor(i / 3) * 130})` },
        h(Tile, { uid, terrain }),
        ...(terrain === 'desert' ? [] : [h(pack.NumberToken, { key: 'n', uid, number: 8 })]),
      ),
    ),
  );
}

/** Every seat's settlement, city, and road on grass. */
function pieces(pack: typeof after, uid: string) {
  return svg(
    '-40 -40 660 70',
    1500,
    pack,
    uid,
    h('rect', { x: -40, y: -40, width: 660, height: 70, fill: '#a9d468' }),
    ...SEATS.map((seat, i) => {
      const color = PLAYER_COLORS[seat].fill;
      const at = (x: number) => `translate(${i * 125 + x} 0)`;
      return h(
        'g',
        { key: seat },
        h(pack.Road, { from: { x: i * 125 - 25, y: 20 }, to: { x: i * 125 + 80, y: 20 }, color }),
        h('g', { transform: at(0) }, h(pack.BuildingPiece, { color, city: false, style: 'gingerbread' })),
        h('g', { transform: at(48) }, h(pack.BuildingPiece, { color, city: true, style: 'gingerbread' })),
      );
    }),
  );
}

/** Candy card faces and small icons. */
function cards(pack: typeof after) {
  const { CandyCardArt, CandyIcon } = pack.christmas!;
  return (['wood', 'brick', 'sheep', 'wheat', 'ore'] as ClassicResource[])
    .map(
      resource =>
        `<div class="card" style="background:${pack.cardColors[resource].light};border-color:${pack.cardColors[resource].base}">${renderToStaticMarkup(h(CandyCardArt!, { resource }))}${renderToStaticMarkup(h(CandyIcon!, { resource, size: 44 }))}</div>`,
    )
    .join('');
}

for (const [version, pack, Tile] of [
  [PREVIOUS, before as unknown as typeof after, BeforeTile as typeof AfterTile],
  [ACTIVE, after, AfterTile],
] as const)
  test(`close-ups in ${version}`, async ({ page }) => {
    await page.setViewportSize({ width: 1540, height: 1200 });
    await page.setContent(
      `<style>body{margin:20px;background:#139fc2;font:600 22px sans-serif;color:#fff}svg{display:block}.row{display:flex;gap:16px;margin-top:16px}.card{width:200px;border:8px solid;border-radius:14px;padding:8px}.card svg{width:100%}.card svg.resource-icon{width:44px}</style>${tiles(pack, Tile, `t${version}`)}${pieces(pack, `p${version}`)}<div class="row">${cards(pack)}</div>`,
    );
    await page.screenshot({ path: `test-results/candy-compare-close-${version}.png`, fullPage: true });
  });

test('the hand on a phone, next to the computer, in both orientations', async ({ browser }) => {
  for (const [width, height] of [
    [390, 844],
    [844, 390],
    [1440, 900],
  ] as const) {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 3 });
    const g = richGame();
    Object.assign(g.settings, { christmas: true, christmasCandy: true, pieceStyle: 'gingerbread' });
    await mountGame(page, g);
    await page.screenshot({ path: `test-results/candy-compare-hand-page-${width}.png` });
    await page.locator('.table-hand').screenshot({ path: `test-results/candy-compare-hand-${width}.png` });
    await page.close();
  }
});

test('a paying candy tile snows', async ({ page }) => {
  const tile = (terrain: BaseTerrain, i: number) =>
    h('g', { key: terrain, transform: `translate(${i * 120} 0)` }, h(AfterTile, { uid: 'pay', terrain, paid: 1 }));
  await page.setContent(svg('-60 -66 600 132', 1500, after, 'pay', ...TILES.slice(0, 5).map(tile)));
  const css = readFileSync('src/art/v31/christmas/christmas.css', 'utf8');
  await page.addStyleTag({ content: css });
  expect(await page.locator('.xmas-active .xmas-flake').count()).toBe(180);
  // Partway through the motion, which starts as the dice settle.
  await page.evaluate(() => {
    for (const a of document.getAnimations()) {
      a.pause();
      a.currentTime = 2800;
    }
  });
  await page.screenshot({
    path: 'test-results/candy-compare-snow.png',
    clip: { x: 0, y: 0, width: 1440, height: 345 },
  });
});

test('color lines: centered, easing aside where two trains share track', async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1150 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await mountGame(page, twoTrainGame());
  await page.evaluate(() => {
    const railway = document.querySelector<SVGGElement>('.candy-railway')!;
    const box = railway.getBBox();
    const svg = document.querySelector('.board-svg')!;
    svg.setAttribute('viewBox', `${box.x - 12} ${box.y - 12} ${box.width + 24} ${box.height + 24}`);
  });
  await page.locator('.board-svg').screenshot({ path: 'test-results/candy-compare-lines.png' });
});
