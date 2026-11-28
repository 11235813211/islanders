import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { BUILTIN_BOARDS } from '../shared/maps/builtin';
import { richGame } from './fixtures';
import { mountGame, openCandyEditor, openEditorWith } from './ui-harness';

/**
 * Moving a map (the game board, map previews, the board editor) must show the real drawing on the
 * very next frames: no picture of the old drawing moved by a CSS transform, which on phones and iPads
 * goes blank where the old drawing ended and is slow to start while the browser builds a layer.
 * And nothing inside a map may get a compositing layer of its own (a translucent group, an opacity
 * animation): Chrome then splits the tiles drawn over it into many layers, which blink in and out
 * while the map zooms.
 */

type Touch = { x: number; y: number; id: number };

/** Chrome's touch emulation (CDP), so real touch events reach the page. */
async function touchscreen(page: Page) {
  const cdp: CDPSession = await page.context().newCDPSession(page);
  await cdp.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 2 });
  return (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Touch[]) =>
    cdp.send('Input.dispatchTouchEvent', { type, touchPoints });
}

/** Resolves after the page has drawn `n` more frames. */
const frames = (page: Page, n = 2) =>
  page.evaluate(
    n => new Promise<void>(done => [...Array(n)].reduce(next => () => requestAnimationFrame(next), done)()),
    n,
  );

/** The map's SVG shows the camera itself: no transform, and no layer of its own. */
async function expectDrawnForReal(svg: Locator) {
  const style = await svg.evaluate(element => {
    const css = getComputedStyle(element);
    return { transform: css.transform, willChange: css.willChange };
  });
  expect(style).toEqual({ transform: 'none', willChange: 'auto' });
}

/** Compositing layers Chrome made for anything inside the element `selector` (0: the map is drawn whole). */
async function layersInside(page: Page, selector: string): Promise<string[]> {
  const cdp = await page.context().newCDPSession(page);
  await cdp.send('DOM.enable');
  await cdp.send('LayerTree.enable');
  let layers: { layerId: string; backendNodeId?: number; width: number; height: number }[] = [];
  cdp.on('LayerTree.layerTreeDidChange', event => {
    if (event.layers) layers = event.layers;
  });
  // One-off animations (a piece dropping in) may hold a layer while they play; endless ones may not.
  await page.waitForFunction(
    selector => {
      const map = document.querySelector(selector);
      return document.getAnimations().every(a => {
        const target = (a.effect as KeyframeEffect | null)?.target;
        const inMap = !!target && !!map?.contains(target);
        return !inMap || a.playState !== 'running' || a.effect?.getComputedTiming().endTime === Infinity;
      });
      // An endless fade restarted every frame never ends: fail rather than wait out the test.
    },
    selector,
    { timeout: 5000 },
  );
  // A change to the map makes Chrome send its current layers.
  await page.locator(selector).evaluate(element => element.setAttribute('data-layer-check', String(Math.random())));
  await expect.poll(() => layers.length).toBeGreaterThan(0);
  await frames(page, 3);
  const inside: string[] = [];
  for (const layer of layers) {
    if (!layer.backendNodeId) continue;
    const node = await cdp.send('DOM.resolveNode', { backendNodeId: layer.backendNodeId }).catch(() => null);
    if (!node?.object.objectId) continue;
    const found = await cdp.send('Runtime.callFunctionOn', {
      objectId: node.object.objectId,
      functionDeclaration: `function (selector) {
        const map = document.querySelector(selector);
        return map && map.contains(this) ? (this.nodeName + ' ' + (this.getAttribute?.('class') ?? '')) : '';
      }`,
      arguments: [{ value: selector }],
      returnByValue: true,
    });
    if (!found.result.value) continue;
    // Why Chrome made the layer, so a failure says what to change.
    const why = await cdp
      .send('LayerTree.compositingReasons', { layerId: layer.layerId })
      .then(r => r.compositingReasonIds ?? [])
      .catch(() => []);
    inside.push(`${found.result.value} ${layer.width}×${layer.height} ${why.join(',')}`);
  }
  await cdp.detach();
  return inside;
}

/** Share of pixels that differ clearly between two screenshots of the same size. */
async function difference(a: Buffer, b: Buffer): Promise<number> {
  const [x, y] = await Promise.all([a, b].map(image => sharp(image).raw().toBuffer({ resolveWithObject: true })));
  let differing = 0;
  const { channels } = x!.info;
  for (let i = 0; i < x!.data.length; i += channels) {
    const delta = Math.max(...[0, 1, 2].map(c => Math.abs(x!.data[i + c]! - y!.data[i + c]!)));
    if (delta > 24) differing++;
  }
  return differing / (x!.data.length / channels);
}

test('the game board follows a finger and a pinch on the next frame, drawn for real', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const game = await mountGame(page, richGame());
  const board = page.locator('.board-viewport');
  const svg = page.locator('.board-svg');
  const box = (await board.boundingBox())!;
  const x = box.x + box.width / 2,
    y = box.y + box.height / 2;
  const send = await touchscreen(page);

  // Drag: the first move past a tap's slop shows within two frames, and every move after it too.
  await send('touchStart', [{ x, y, id: 1 }]);
  let shown = await svg.getAttribute('viewBox');
  for (let step = 1; step <= 6; step++) {
    await send('touchMove', [{ x: x - step * 12, y: y + step * 8, id: 1 }]);
    await frames(page);
    const now = await svg.getAttribute('viewBox');
    expect(now, `drag step ${step}`).not.toBe(shown);
    shown = now;
    await expectDrawnForReal(svg);
  }
  await send('touchEnd', []);

  // Pinch apart, and hold the fingers still: what shows now is the finished drawing, not a stretched
  // or partial one, so lifting the fingers changes nothing on screen.
  await send('touchStart', [
    { x: x - 40, y, id: 1 },
    { x: x + 40, y: y + 10, id: 2 },
  ]);
  for (let step = 1; step <= 8; step++) {
    await send('touchMove', [
      { x: x - 40 - step * 10, y, id: 1 },
      { x: x + 40 + step * 10, y: y + 10, id: 2 },
    ]);
    await frames(page);
    const now = await svg.getAttribute('viewBox');
    expect(now, `pinch step ${step}`).not.toBe(shown);
    shown = now;
  }
  expect(Number(await board.getAttribute('data-zoom'))).toBeGreaterThan(1.5);
  await expectDrawnForReal(svg);
  const held = await board.screenshot({ animations: 'disabled' });
  await send('touchEnd', []);
  await frames(page, 3);
  await expect(svg).toHaveAttribute('viewBox', shown!);
  expect(await layersInside(page, '.board-svg')).toEqual([]);
  const lifted = await board.screenshot({ animations: 'disabled' });
  expect(await difference(held, lifted)).toBeLessThan(0.01);
  expect(game.state().version).toBe(richGame().version);
  expect(game.errors).toEqual([]);
});

test('map previews and the board editor zoom and pan on the next frame, drawn for real', async ({ page }) => {
  await openCandyEditor(page);
  // The editor canvas: a drag with the select tool pans.
  const canvas = page.locator('.editor-canvas');
  const canvasSvg = canvas.locator(':scope > svg');
  const area = (await canvas.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  await page.mouse.wheel(0, -240);
  await frames(page);
  let shown = await canvasSvg.getAttribute('viewBox');
  // Pressed on open sea: number tokens take their own clicks.
  await page.mouse.move(area.x + 30, area.y + area.height - 30);
  await page.mouse.down();
  for (let step = 1; step <= 4; step++) {
    await page.mouse.move(area.x + 30 + step * 15, area.y + area.height - 30 - step * 10);
    await frames(page);
    const now = await canvasSvg.getAttribute('viewBox');
    expect(now, `editor pan step ${step}`).not.toBe(shown);
    shown = now;
  }
  await page.mouse.up();

  // The preview: each wheel tick and drag step shows on the next frames, with no transform.
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = page.locator('.pan-zoom');
  const svg = preview.locator(':scope > svg');
  const box = (await preview.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  shown = await svg.getAttribute('viewBox');
  for (const delta of [-150, -150, -150, 120, 120]) {
    await page.mouse.wheel(0, delta);
    await frames(page);
    const now = await svg.getAttribute('viewBox');
    expect(now, `wheel ${delta}`).not.toBe(shown);
    shown = now;
    await expectDrawnForReal(svg);
  }
  await page.mouse.down();
  for (let step = 1; step <= 4; step++) {
    await page.mouse.move(box.x + box.width / 2 - step * 20, box.y + box.height / 2 - step * 12);
    await frames(page);
    const now = await svg.getAttribute('viewBox');
    expect(now, `preview drag step ${step}`).not.toBe(shown);
    shown = now;
  }
  const held = await preview.screenshot({ animations: 'disabled' });
  await page.mouse.up();
  await page.waitForTimeout(200);
  expect(await difference(held, await preview.screenshot({ animations: 'disabled' }))).toBeLessThan(0.01);
});

test('a big map with gold stays one layer in the editor and its preview while it zooms', async ({ page }) => {
  // The largest built-in map: the island shadow under many tiles, and gold sparkles that twinkle.
  const big = [...BUILTIN_BOARDS].sort((a, b) => b.tiles.length - a.tiles.length)[0]!;
  expect(big.tiles.some(t => t.kind === 'gold')).toBe(true);
  await openEditorWith(page, { ...big, id: 'big-layer-test', name: 'Big layer test' });
  const canvas = page.locator('.editor-canvas');
  const area = (await canvas.boundingBox())!;
  await page.mouse.move(area.x + area.width / 2, area.y + area.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -150);
  expect(await layersInside(page, '.editor-canvas > svg')).toEqual([]);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  const preview = page.locator('.pan-zoom');
  const box = (await preview.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  for (let i = 0; i < 4; i++) await page.mouse.wheel(0, -150);
  expect(await layersInside(page, '.pan-zoom > svg')).toEqual([]);
});
