import { expect, test } from '@playwright/test';
import { applyAction, emptyBag } from '../shared/engine';
import type { GameState } from '../shared/types';
import { grant, seeded, settled } from './fixtures';
import { expectNoSpill, mountGame } from './ui-harness';

/** Four players in p0's build phase: p0 offers 1 lumber for 1 ore, and p1 counters asking 2 lumber. */
function countered(): GameState {
  let g = settled(4);
  g.testMode = true;
  g.phase = 'build';
  g.rollDeadline = null;
  g.turnDeadline = Date.now() + 120_000;
  for (const id of ['p0', 'p1', 'p2', 'p3']) grant(g, id, { wood: 3, ore: 2, wheat: 1 });
  const act = (id: string, action: Parameters<typeof applyAction>[2]) =>
    (g = applyAction(g, id, action, seeded(), Date.now()));
  const zero = emptyBag();
  act('p0', { type: 'offer-trade', give: { ...zero, wood: 1 }, want: { ...zero, ore: 1 } });
  const offerId = g.tradeOffers[0]!.id;
  act('p1', { type: 'counter-trade', offerId, give: { ...zero, ore: 1 }, want: { ...zero, wood: 2 } });
  act('p2', { type: 'accept-trade', offerId });
  return g;
}

for (const viewer of ['p0', 'p1', 'p3'] as const)
  test(`a counter-offer shows once, inside the offer it answers (as ${viewer})`, async ({ page }) => {
    const game = await mountGame(page, countered(), viewer);
    const notices = page.locator('.trade-notice');
    await expect(notices).toHaveCount(1);
    await expect(page.locator('.offer-counter')).toHaveCount(1);
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: width === 390 ? 844 : 900 });
      await expectNoSpill(notices);
      await notices.screenshot({ path: `test-results/trade-counter-${viewer}-${width}.png` });
    }
    expect(game.errors).toEqual([]);
  });

test('another player takes a counter-offer from its row', async ({ page }) => {
  const game = await mountGame(page, countered(), 'p3');
  await page.getByRole('button', { name: "Accept Player 1's counter-offer" }).click();
  await expect.poll(() => game.state().tradeOffers.find(o => o.counterOf)?.acceptedBy).toEqual(['p3']);
  await expect(page.getByRole('button', { name: "Accept Player 1's counter-offer" })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  expect(game.errors).toEqual([]);
});
