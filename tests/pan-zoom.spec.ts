import { type CDPSession, expect, type Locator, type Page, test } from '@playwright/test';
import sharp from 'sharp';
import { richGame } from './fixtures';
import { mountGame, openCandyEditor } from './ui-harness';

/**
 * Moving a map (the game board, map previews, the board editor) must show the real drawing on the
 * very next frames: no picture of the old drawing moved by a CSS transform, which on phones and iPads
 * goes blank where the old drawing ended and is slow to start while the browser builds a layer.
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
