import { test } from '@playwright/test';
import { createElement as h, type ReactElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { PLAYER_COLORS } from '../shared/colors';
import type { PieceStyle, BaseTerrain as Terrain } from '../shared/types';
import type { ArtPack } from '../src/art/types';
import { art as v23 } from '../src/art/v23';

// Side-by-side piece art for choosing between versions: writes test-results/art-compare.png.
// Add or remove packs here to compare others. Run: npx playwright test tests/art-compare.spec.ts
const PACKS: [string, ArtPack, PieceStyle][] = [
  ['v23 classic', v23, 'classic'],
  ['v23 gingerbread', v23, 'gingerbread'],
];
const TERRAINS: Terrain[] = ['wood', 'wheat', 'sheep', 'ore', 'brick', 'desert', 'wood', 'wheat', 'sheep', 'ore'];
const CELL = 120;
/** The seat color drawn on every terrain in its own row, for checking a new color against the tiles. */
const CHECK_COLOR = PLAYER_COLORS.yellow;
const BASE_TERRAINS: Terrain[] = ['wood', 'wheat', 'sheep', 'ore', 'brick', 'desert'];

/** The pack's megacity, if it draws one. */
const mega = (pack: ArtPack, color: string, style: PieceStyle) =>
  pack.MegacityPiece ? h(pack.MegacityPiece, { color, style }) : null;

/** One row: every seat color on a tile, with a settlement, a city, and a road; a megacity below. */
function row(pack: ArtPack, style: PieceStyle, uid: string): ReactElement {
  const colors = Object.values(PLAYER_COLORS);
  return h(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `0 -70 ${colors.length * CELL} 200`,
      width: colors.length * CELL * 2,
    },
    h('defs', null, h(pack.ArtDefs, { uid })),
    ...colors.map((color, i) => {
      const x = i * CELL + CELL / 2;
      return h(
        'g',
        { key: color.label },
        h('g', { transform: `translate(${x} 0)` }, h(pack.HexTile, { uid, terrain: TERRAINS[i % TERRAINS.length]! })),
        h(pack.Road, { from: { x: x - 30, y: 38 }, to: { x: x + 30, y: 38 }, color: color.fill }),
        h(
          'g',
          { transform: `translate(${x - 24} -14)` },
          h(pack.BuildingPiece, { color: color.fill, city: false, style }),
        ),
        h(
          'g',
          { transform: `translate(${x + 22} -10)` },
          h(pack.BuildingPiece, { color: color.fill, city: true, style }),
        ),
        h('g', { transform: `translate(${x} 100)` }, mega(pack, color.fill, style)),
      );
    }),
  );
}

/** Close-up of a settlement, a city, and a megacity in three colors, for judging edges and details. */
function closeUp(pack: ArtPack, style: PieceStyle): ReactElement {
  const colors = [PLAYER_COLORS.red, PLAYER_COLORS.blue, PLAYER_COLORS.white];
  return h(
    'svg',
    { xmlns: 'http://www.w3.org/2000/svg', viewBox: `0 -36 ${colors.length * 200} 56`, width: 8 * CELL * 2 },
    h('rect', { x: 0, y: -36, width: colors.length * 200, height: 56, fill: '#9acb49' }),
    ...colors.map((color, i) =>
      h(
        'g',
        { key: color.label },
        h(
          'g',
          { transform: `translate(${i * 200 + 24} 0)` },
          h(pack.BuildingPiece, { color: color.fill, city: false, style }),
        ),
        h(
          'g',
          { transform: `translate(${i * 200 + 70} 0)` },
          h(pack.BuildingPiece, { color: color.fill, city: true, style }),
        ),
        h('g', { transform: `translate(${i * 200 + 146} 0)` }, mega(pack, color.fill, style)),
      ),
    ),
  );
}

/** CHECK_COLOR's settlement, city, and road on each terrain. */
function colorRow(pack: ArtPack, style: PieceStyle, uid: string): ReactElement {
  const color = CHECK_COLOR.fill;
  return h(
    'svg',
    {
      xmlns: 'http://www.w3.org/2000/svg',
      viewBox: `0 -70 ${BASE_TERRAINS.length * CELL} 140`,
      width: BASE_TERRAINS.length * CELL * 2,
    },
    h('defs', null, h(pack.ArtDefs, { uid })),
    ...BASE_TERRAINS.map((terrain, i) => {
      const x = i * CELL + CELL / 2;
      return h(
        'g',
        { key: terrain },
        h('g', { transform: `translate(${x} 0)` }, h(pack.HexTile, { uid, terrain })),
        h(pack.Road, { from: { x: x - 30, y: 38 }, to: { x: x + 30, y: 38 }, color }),
        h('g', { transform: `translate(${x - 24} -14)` }, h(pack.BuildingPiece, { color, city: false, style })),
        h('g', { transform: `translate(${x + 22} -10)` }, h(pack.BuildingPiece, { color, city: true, style })),
      );
    }),
  );
}

test('render piece art for comparison', async ({ page }) => {
  const rows = PACKS.map(
    ([label, pack, style], i) =>
      `<h2>${label}</h2>${renderToStaticMarkup(row(pack, style, `cmp${i}`))}${renderToStaticMarkup(closeUp(pack, style))}${renderToStaticMarkup(colorRow(pack, style, `col${i}`))}`,
  ).join('');
  await page.setViewportSize({ width: Object.keys(PLAYER_COLORS).length * CELL * 2 + 40, height: 2400 });
  await page.setContent(
    `<style>body{margin:16px;background:#139fc2;font:600 18px sans-serif;color:#fff}h2{margin:8px 0}svg{display:block}</style>${rows}`,
  );
  await page.screenshot({ path: 'test-results/art-compare.png', fullPage: true });
});
