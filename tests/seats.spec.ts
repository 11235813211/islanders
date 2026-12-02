import { expect, test } from '@playwright/test';
import { applyAction } from '../shared/engine';
import { makeLobby, seaLobby, seeded, settled, TEST_NOW, testDesign } from './fixtures';
import { expectNoSpill, mountGame } from './ui-harness';

test('a player who is not the host steps through the drawn boards without changing the host’s', async ({ page }) => {
  let lobby = makeLobby(3);
  lobby = applyAction(lobby, 'p0', { type: 'new-board' }, seeded(1), TEST_NOW);
  lobby = applyAction(lobby, 'p0', { type: 'new-board' }, seeded(2), TEST_NOW);
  // This page plays p0; make p1 the host.
  lobby.hostId = 'p1';
  const game = await mountGame(page, lobby);
  const pick = page.getByRole('region', { name: 'Drawn boards' });
  await expect(pick.getByRole('status')).toHaveAccessibleName('Board 2 of 2');
  await expect(pick.getByRole('button', { name: 'New board' })).toHaveCount(0);
  const tiles = () => page.locator('.board-svg').first().innerHTML();
  const second = await tiles();
  await pick.getByRole('button', { name: 'Previous board' }).click();
  await expect(pick.getByRole('status')).toHaveAccessibleName('Board 1 of 2');
  await expect(pick).toContainText('The host is on board 2');
  await expect.poll(tiles).not.toBe(second);
  expect(game.state().boardShown).toBe(1);
  // Play asks the host to play the board on this screen.
  await pick.getByRole('button', { name: 'Ask the host to play this board' }).click();
  await expect(pick).toContainText('You want to play this board');
  expect(game.state().boardWants).toEqual([{ playerId: 'p0', seed: game.state().boardSeeds[0] }]);
  await pick.getByRole('button', { name: 'Next board' }).click();
  await expect(pick).toContainText('The host is choosing');
  await expect.poll(tiles).toBe(second);
  await expect(pick).toContainText('You want to play board 1');
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSpill(pick);
  }
  await pick.getByRole('button', { name: 'Look' }).click();
  await expect(pick.getByRole('status')).toHaveAccessibleName('Board 1 of 2');
  await pick.getByRole('button', { name: 'Take back asking to play this board' }).click();
  await expect.poll(() => game.state().boardWants).toEqual([]);
  expect(game.errors).toEqual([]);
});

test('the host sees who asks to play which board and can go to it', async ({ page }) => {
  let lobby = makeLobby(4);
  lobby = applyAction(lobby, 'p0', { type: 'new-board' }, seeded(1), TEST_NOW);
  lobby = applyAction(lobby, 'p0', { type: 'new-board' }, seeded(2), TEST_NOW);
  lobby = applyAction(lobby, 'p1', { type: 'want-board', board: 2 }, seeded(), TEST_NOW);
  lobby = applyAction(lobby, 'p2', { type: 'want-board', board: 2 }, seeded(), TEST_NOW);
  lobby = applyAction(lobby, 'p3', { type: 'want-board', board: 1 }, seeded(), TEST_NOW);
  const [, b, c, d] = lobby.players.map(p => p.name);
  const game = await mountGame(page, lobby);
  const pick = page.getByRole('region', { name: 'Choose the board' });
  await expect(pick).toContainText(`${b} and ${c} want to play this board`);
  await expect(pick).toContainText(`${d} wants to play board 1`);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSpill(pick);
    await page.screenshot({ path: `test-results/board-pick-asks-${width}.png`, fullPage: true });
  }
  await pick.getByRole('button', { name: 'Show' }).click();
  await expect.poll(() => game.state().boardShown).toBe(0);
  await expect(pick).toContainText(`${d} wants to play this board`);
  await expect(pick).toContainText(`${b} and ${c} want to play board 2`);
  expect(game.errors).toEqual([]);
});

test('the host goes back from choosing the board to the lobby', async ({ page }) => {
  // Twelve boards drawn, so the board count is at its widest.
  let lobby = makeLobby(3);
  for (let i = 0; i < 12; i++) lobby = applyAction(lobby, 'p0', { type: 'new-board' }, seeded(i), TEST_NOW);
  const game = await mountGame(page, lobby);
  const pick = page.getByRole('region', { name: 'Choose the board' });
  for (const width of [1600, 1280, 1024, 820, 390, 360]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSpill(pick);
    for (const name of ['Back to the lobby', 'Play']) {
      const button = pick.getByRole('button', { name });
      // Short desktop windows scroll to the controls; on phones they are always on screen.
      if (width > 720) await button.scrollIntoViewIfNeeded();
      await expect(button).toBeInViewport({ ratio: 1 });
    }
    await page.screenshot({ path: `test-results/board-pick-back-${width}.png` });
  }
  await pick.getByRole('button', { name: 'Back to the lobby' }).click();
  await expect.poll(() => game.state().phase).toBe('lobby');
  await page.getByRole('button', { name: 'Start game' }).click();
  await expect(pick).toBeVisible();
  expect(game.errors).toEqual([]);
});

test('a map with nothing random offers only Play', async ({ page }) => {
  const fixed = testDesign(['~ ~ ~ ~', ' ~ w8 h6 ~', '~ o5 d@ b4 ~', ' ~ s9 s10 ~', '~ ~ ~ ~'], {
    harbors: [{ q: 0, r: 1, side: 3, kind: 'any' }],
  });
  const lobby = applyAction(seaLobby(fixed), 'p0', { type: 'new-board' }, seeded(1), TEST_NOW);
  const game = await mountGame(page, lobby);
  const pick = page.getByRole('region', { name: 'Choose the board' });
  await expect(pick.getByRole('button', { name: 'Play' })).toBeVisible();
  await expect(pick.getByRole('button', { name: 'New board' })).toHaveCount(0);
  await expect(pick.getByRole('status')).toHaveCount(0);
  await pick.getByRole('button', { name: 'Play' }).click();
  await expect.poll(() => game.state().phase).toBe('setup-settlement');
  expect(game.errors).toEqual([]);
});

test('the host moves a player to spectators, then seats them back in place of the bot', async ({ page }) => {
  const g = settled(3);
  g.phase = 'build';
  const game = await mountGame(page, g);
  const name = g.players[1]!.name;
  // Only the host gets a seat button, and only on other people's names.
  await expect(page.getByRole('button', { name: /change who plays this seat$/ })).toHaveCount(2);
  await page.getByRole('button', { name: `${name}: change who plays this seat` }).click();
  const choose = page.getByRole('dialog', { name });
  await expectNoSpill(choose);
  await choose.getByRole('button', { name: 'Move to spectators' }).click();
  const confirm = page.getByRole('dialog', { name: `Move ${name} to spectators?` });
  await expectNoSpill(confirm);
  await confirm.getByRole('button', { name: 'Move to spectators' }).click();
  await expect.poll(() => game.state().spectators.map(s => s.id)).toEqual(['p1']);
  expect(game.state().players[1]).toMatchObject({ id: 'p1.bot', bot: 'advanced' });
  // With someone watching, the bot's seat can be handed to them.
  await expect(page.getByRole('button', { name: /change who plays this seat$/ })).toHaveCount(2);
  await page.getByRole('button', { name: `${name}: change who plays this seat` }).click();
  await page
    .getByRole('dialog', { name })
    .getByRole('button', { name: `Seat ${name}` })
    .click();
  await page
    .getByRole('dialog', { name: `Seat ${name} in place of ${name}?` })
    .getByRole('button', { name: `Seat ${name}` })
    .click();
  await expect.poll(() => game.state().players[1]!.id).toBe('p1');
  expect(game.state().players[1]!.bot).toBeUndefined();
  expect(game.state().spectators).toEqual([]);
  expect(game.errors).toEqual([]);
});

test('the host gives a player double time from their name, and takes it back', async ({ page }) => {
  const g = settled(3);
  g.phase = 'build';
  const game = await mountGame(page, g);
  const name = g.players[1]!.name;
  await page.getByRole('button', { name: `${name}: change who plays this seat` }).click();
  const choose = page.getByRole('dialog', { name });
  const toggle = choose.getByRole('button', { name: 'Double time' });
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'true');
  expect(game.state().players[1]!.doubleTime).toBe(true);
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expectNoSpill(choose);
  }
  await toggle.click();
  await expect(toggle).toHaveAttribute('aria-pressed', 'false');
  expect(game.state().players[1]!.doubleTime).toBeUndefined();
  expect(game.errors).toEqual([]);
});

test('someone moved to the spectators takes their seat back from the top bar', async ({ page }) => {
  const g = settled(3);
  g.phase = 'build';
  const watched = applyAction(g, 'p0', { type: 'seat-to-bot', playerId: 'p1', watch: true }, seeded(), TEST_NOW);
  const game = await mountGame(page, watched, 'p1');
  const back = page.getByRole('button', { name: 'Take back your seat' });
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 844 });
    await expect(back).toBeVisible();
    await expectNoSpill(page.locator('.table-tools'));
  }
  await back.click();
  await expect.poll(() => game.state().players[1]!.id).toBe('p1');
  expect(game.state().players[1]!.bot).toBeUndefined();
  await expect(back).toHaveCount(0);
  expect(game.errors).toEqual([]);
});
