import { expect, type Page, test } from '@playwright/test';
import { candyEdges } from '../shared/maps/candy-edit';
import { candyGraph } from '../shared/maps/candy-train';
import type { BoardDesign } from '../shared/maps/types';
import { expectNoSpill, openCandyEditor } from './ui-harness';

/** The board's middle tile's corners, by the keys train targets are named with. */
function middleCorners(design: BoardDesign): string[] {
  const graph = candyGraph(design.tiles);
  return [0, 1, 2, 3, 4, 5].map(c => graph.get(`0,0,${c}`)!.key);
}

/** The highlight that starts a train on the edge between two corners. */
function startTarget(page: Page, design: BoardDesign, a: string, b: string) {
  const [from, to] = candyEdges(design).find(e => e.every(p => p.key === a || p.key === b))!;
  return page.getByRole('button', { name: `Start train on ${from.key} to ${to.key}`, exact: true });
}

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const tools = (page: Page) => page.getByRole('region', { name: 'Candy train routes' });

/** The middle of a target on screen. */
async function centerOf(target: ReturnType<typeof button>) {
  const box = (await target.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

test('candy routes draw, animate, pause, undo and persist through save and reopen', { tag: '@local' }, async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  const board = await openCandyEditor(page);
  await page.getByRole('button', { name: 'Train', exact: true }).click();
  const corners = middleCorners(board.saved()).slice(0, 5);
  // One edge makes a train; it grows from both ends, and Flip direction swaps them.
  await startTarget(page, board.saved(), corners[1]!, corners[2]!).click();
  await button(page, `Extend train start to ${corners[3]}`).click();
  await button(page, `Extend train start to ${corners[4]}`).click();
  await button(page, `Extend train end to ${corners[0]}`).click();
  await button(page, 'Flip direction').click();
  await expect(page.locator('.candy-station')).toHaveCount(2);
  await expect(page.locator('.candy-train-car')).toHaveCount(6);
  const moving = page.locator('[data-train-progress]');
  await expect.poll(() => moving.getAttribute('data-train-progress')).not.toBe('0.000');
  await page.getByRole('button', { name: 'Pause train', exact: true }).click();
  const progress = await moving.getAttribute('data-train-progress');
  await page.waitForTimeout(120);
  expect(await moving.getAttribute('data-train-progress')).toBe(progress);
  await button(page, 'Train 1 track 4').click({ modifiers: ['Shift'] });
  await expect(page.getByRole('region', { name: 'Candy train routes' })).toContainText('3 edges');
  await page.getByRole('button', { name: 'Undo', exact: true }).click();
  await expect(page.getByRole('region', { name: 'Candy train routes' })).toContainText('4 edges');
  await page.getByRole('button', { name: 'Flip rail side', exact: true }).click();
  // Unset, the start sign shows the 5 or 9 each game draws; other dots show their two rolls.
  await expect(page.locator('.candy-start text')).toHaveText('5/9');
  await page.getByRole('button', { name: '3 dots (4 or 10)', exact: true }).click();
  await expect(page.locator('.candy-start text')).toHaveText('4/10');
  // Pin the exact roll, then go back to either.
  await page.getByRole('button', { name: 'Always 10', exact: true }).click();
  await expect(page.locator('.candy-start text')).toHaveText('10');
  await page.getByRole('button', { name: 'Either 4 or 10, drawn each game', exact: true }).click();
  await expect(page.locator('.candy-start text')).toHaveText('4/10');
  await page.getByRole('button', { name: 'Always 4', exact: true }).click();
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expect(page.getByRole('button', { name: 'Saved', exact: true })).toBeVisible();
  expect(board.saved().candyRoutes).toEqual([{ corners, side: 1, dots: 3, roll: 4 }]);
  await page.reload();
  await page.getByRole('button', { name: 'Edit Candy test', exact: true }).click();
  await expect(page.locator('.candy-station')).toHaveCount(2);
  await page.getByRole('button', { name: 'Preview', exact: true }).click();
  await expect(page.getByRole('dialog', { name: 'Preview', exact: true }).locator('.candy-station')).toHaveCount(2);
  await page.getByRole('button', { name: 'Close preview', exact: true }).click();
  await page.getByRole('button', { name: 'Train', exact: true }).click();
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: width === 390 ? 844 : 1000 });
    await expectNoSpill(page.locator('.editor-bar'));
    await expectNoSpill(page.locator('.candy-train-tools'));
    await page.screenshot({ path: `test-results/candy-train-${width}.png` });
  }
  expect(errors).toEqual([]);
});

test('the candy preview fits and the editor keeps the plain art', { tag: '@local' }, async ({ page }) => {
  await openCandyEditor(page);
  await expect(page.locator('.editor-canvas [data-candy-terrain]')).toHaveCount(0);
  await expect(page.locator('html')).not.toHaveClass(/theme-christmas/);
  await page.getByRole('button', { name: 'Candy art', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Christmas Candy art' });
  await expect(dialog.locator('[data-candy-terrain]')).toHaveCount(5);
  for (const width of [1600, 1280, 1024, 820, 390]) {
    await page.setViewportSize({ width, height: 1000 });
    await expectNoSpill(dialog);
    await dialog.screenshot({ path: `test-results/candy-options-${width}.png` });
  }
});

test('reduced motion parks the candy train', { tag: '@local' }, async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await openCandyEditor(page);
  await page.getByRole('button', { name: 'Train', exact: true }).click();
  await page
    .getByRole('button', { name: /^Start train on/ })
    .first()
    .click();
  await expect(page.locator('[data-train-progress]')).toHaveAttribute('data-train-progress', '0.000');
});

test('a drag lays a train the way it goes, in one undo step, and Shift-drag takes it up', async ({ page }) => {
  const board = await openCandyEditor(page);
  await button(page, 'Train').click();
  const keys = middleCorners(board.saved());
  const path = [];
  for (const i of [0, 1, 2]) path.push(await centerOf(startTarget(page, board.saved(), keys[i]!, keys[i + 1]!)));
  // Start on the middle of an edge and go along the next two, past their middles.
  await page.mouse.move(path[0]!.x, path[0]!.y);
  await page.mouse.down();
  for (const p of path.slice(1)) await page.mouse.move(p.x, p.y, { steps: 12 });
  await page.mouse.move(2 * path[2]!.x - path[1]!.x, path[2]!.y, { steps: 1 });
  await page.mouse.up();
  await expect(tools(page)).toContainText('3 edges');
  await button(page, 'Undo').click();
  await expect(tools(page)).toContainText('Tap an edge to start a train.');
  await button(page, 'Redo').click();
  await page.keyboard.down('Shift');
  await page.mouse.move(path[2]!.x, path[2]!.y);
  await page.mouse.down();
  await page.mouse.move(path[1]!.x, path[1]!.y, { steps: 12 });
  await page.mouse.move(path[0]!.x, path[0]!.y, { steps: 12 });
  await page.mouse.up();
  await page.keyboard.up('Shift');
  await expect(tools(page)).toContainText('Tap an edge to start a train.');
  // The land under it is untouched.
  await button(page, 'Undo').click();
  await expect(tools(page)).toContainText('3 edges');
});

test('a click on a train selects it, and dragging empty board moves the view', async ({ page }) => {
  const board = await openCandyEditor(page);
  await button(page, 'Train').click();
  const keys = middleCorners(board.saved());
  await startTarget(page, board.saved(), keys[0]!, keys[1]!).click();
  await button(page, 'New train').click();
  await startTarget(page, board.saved(), keys[3]!, keys[4]!).click();
  await expect(tools(page)).toContainText('Train 2 · 1 edge.');
  await button(page, 'Train 1 track 1').click();
  await expect(tools(page)).toContainText('Train 1 · 1 edge.');
  const track = button(page, 'Train 1 track 1');
  const before = await centerOf(track);
  const canvas = (await page.locator('.editor-canvas').boundingBox())!;
  await page.mouse.move(canvas.x + 20, canvas.y + 20);
  await page.mouse.down();
  await page.mouse.move(canvas.x + 80, canvas.y + 60, { steps: 4 });
  await page.mouse.up();
  expect((await centerOf(track)).x - before.x).toBeGreaterThan(40);
  await expect(page.locator('.candy-station')).toHaveCount(4);
});
