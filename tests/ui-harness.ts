import { expect, type Locator, type Page } from '@playwright/test';
import { PLAYER_COLORS } from '../shared/colors';
import { applyAction, getView, peekBoard } from '../shared/engine';
import type { BoardDesign } from '../shared/maps';
import { BUILTIN_BOARDS } from '../shared/maps/builtin';
import { newDesign } from '../shared/maps/edit';
import { parseDesign } from '../shared/maps/validate';
import type { ClientMessage, GameState, PlayerColor, ServerMessage } from '../shared/types';
import { seeded } from './fixtures';
import { signIn } from './server-helpers';
/**
 * Deterministic UI scenarios use the real rules engine, without production debug routes. A lobby
 * has no board, so it waits for the settings instead.
 */
export async function mountGame(page: Page, initial: GameState, viewer = initial.players[0].id) {
  let game = structuredClone(initial),
    selfId = viewer;
  const errors: string[] = [];
  /** Sends the latest view over the open socket (set once the page connects). */
  let push = () => {};
  page.on('pageerror', error => errors.push(error.message));
  await page.route('**/api/rooms', route =>
    route.fulfill({
      status: 201,
      contentType: 'application/json',
      body: JSON.stringify({ roomId: game.roomId, playerId: selfId, token: 'a'.repeat(64) }),
    }),
  );
  await page.routeWebSocket(/\/api\/rooms\/.+\/socket$/, socket => {
    const send = (message: ServerMessage) => socket.send(JSON.stringify(message));
    push = () => send({ type: 'state', state: getView(game, selfId), online: game.players.map(p => p.id) });
    socket.onMessage(raw => {
      if (raw === 'ping') {
        socket.send('pong');
        return;
      }
      const message = JSON.parse(String(raw)) as ClientMessage;
      try {
        if (message.type === 'peek-board') {
          send({ type: 'board-peek', board: message.board, peek: peekBoard(game, message.board) });
          return;
        }
        if (message.type === 'view-as') selfId = message.playerId;
        if (message.type === 'set-code') game = { ...game, inviteCode: message.code };
        if (message.type === 'action') {
          // As the server does, a map choice or proposal comes with its design (built-in maps here).
          const { action } = message;
          const mapId = action.type === 'choose-map' || action.type === 'propose-map' ? action.mapId : null;
          const design = BUILTIN_BOARDS.find(b => b.id === mapId);
          game = applyAction(game, selfId, action, seeded(), Date.now(), { design });
        }
        send({
          type: 'state',
          state: getView(game, selfId),
          online: game.players.map(p => p.id),
          ...(message.type === 'action' ? { acknowledgedId: message.id } : {}),
        });
      } catch (error) {
        send({
          type: 'error',
          message: (error as Error).message,
          ...(message.type === 'action' ? { id: message.id } : {}),
        });
      }
    });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Create solo test room' }).click();
  await page
    .locator(initial.phase === 'lobby' ? '.setting-group' : '.board-svg')
    .first()
    .waitFor();
  // Let hand cards finish arriving (an empty hand, as in setup, has nothing to wait for).
  await page
    .locator('.cards-physical')
    .evaluateAll(async elements =>
      Promise.all(elements.flatMap(element => element.getAnimations().map(animation => animation.finished))),
    );
  return {
    state: () => game,
    errors,
    /** Change the game outside the rules (as a test setup step) and show it on the page. */
    update(change: (game: GameState) => void) {
      game = structuredClone(game);
      change(game);
      game.version++;
      push();
    },
  };
}
/** A seat color's CSS value as the browser reports it, e.g. accent('blue') → 'rgb(31, 79, 214)'. */
export function seatRgb(color: PlayerColor, tone: 'fill' | 'accent' = 'accent'): string {
  const hex = PLAYER_COLORS[color][tone].slice(1);
  return `rgb(${[0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16)).join(', ')})`;
}

/**
 * Fails when anything inside `container` spills past its left or right edge, when text runs out
 * of the control holding it, or when a clipping box (overflow hidden or scrolling) hides part of
 * its content. Text meant to shorten with an ellipsis is allowed. Run it at every width you check.
 */
export async function expectNoSpill(container: Locator): Promise<void> {
  const problems = await container.evaluate(root => {
    const box = root.getBoundingClientRect();
    const outside = (r: DOMRect, b: DOMRect) => r.right > b.right + 1 || r.left < b.left - 1;
    const name = (el: Element) =>
      `${el.tagName.toLowerCase()}.${[...el.classList].join('.')} "${(el.textContent ?? '').trim().slice(0, 30)}"`;
    const found: string[] = [];
    for (const el of root.querySelectorAll<HTMLElement>('*')) {
      const r = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (!r.width || !r.height || style.visibility === 'hidden') continue;
      if (outside(r, box)) found.push(`spills: ${name(el)}`);
      for (const node of el.childNodes) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent?.trim() || style.textOverflow === 'ellipsis')
          continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        if (outside(range.getBoundingClientRect(), r)) found.push(`text runs out of: ${name(el)}`);
      }
      // Tooltips are ::after boxes that widen scrollWidth, so only boxes that clip are checked this way.
      const clips =
        style.overflowX !== 'visible' && style.textOverflow !== 'ellipsis' && !el.querySelector('[data-tip]');
      if (clips && el.scrollWidth > el.clientWidth + 1)
        found.push(`hides content: ${name(el)} (${el.scrollWidth} > ${el.clientWidth})`);
    }
    return found;
  });
  expect(problems).toEqual([]);
}

/** From the lobby: Start game, then Play on the first board drawn. */
export async function startGame(page: Page): Promise<void> {
  await page.getByRole('button', { name: 'Start game', exact: true }).click();
  await page.getByRole('region', { name: 'Choose the board' }).getByRole('button', { name: 'Play' }).click();
}

/**
 * Fails when a decoration drawn as a ::before or ::after box (Christmas holly and garlands) covers
 * any text or control on the page. Rotation is ignored, so the box checked is the unrotated one.
 */
export async function expectDecorClear(page: Page, selectors: string): Promise<void> {
  const problems = await page.evaluate(selectors => {
    const hit = (a: DOMRect, b: DOMRect) =>
      a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1;
    const decor: { name: string; box: DOMRect }[] = [];
    for (const el of document.querySelectorAll<HTMLElement>(selectors)) {
      const host = el.getBoundingClientRect();
      for (const pseudo of ['::before', '::after']) {
        const s = getComputedStyle(el, pseudo);
        if (s.content === 'none' || s.display === 'none' || s.position !== 'absolute') continue;
        const left = host.left + el.clientLeft + parseFloat(s.left);
        const top = host.top + el.clientTop + parseFloat(s.top);
        const box = new DOMRect(left, top, parseFloat(s.width), parseFloat(s.height));
        if (box.width && box.height) decor.push({ name: `${el.className.split(' ')[0]}${pseudo}`, box });
      }
    }
    const found: string[] = [];
    const controls = document.querySelectorAll('button, input, select, textarea, a, [role="button"]');
    for (const el of controls) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || getComputedStyle(el).visibility === 'hidden') continue;
      for (const d of decor)
        if (hit(d.box, r))
          found.push(`${d.name} covers ${el.tagName.toLowerCase()} "${(el.textContent ?? '').trim().slice(0, 20)}"`);
    }
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim()) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      for (const r of range.getClientRects())
        for (const d of decor)
          if (hit(d.box, r)) found.push(`${d.name} covers text "${node.textContent.trim().slice(0, 20)}"`);
    }
    return [...new Set(found)];
  }, selectors);
  expect(problems).toEqual([]);
}

/** A small fixed board keeps the preview readable and saves confined to this test. */
export async function openCandyEditor(page: Page) {
  const board = newDesign('base', 'candy-editor-test', 'candy', 'Candy test');
  const kinds = ['wood', 'brick', 'sheep', 'wheat', 'ore'] as const;
  board.tiles = board.tiles.map((t, i) => (t.kind === 'land' ? { ...t, kind: kinds[i % 5]!, number: 8 } : t));
  await page.addInitScript(() => {
    if (!localStorage.getItem('islanders.candy-art'))
      localStorage.setItem('islanders.candy-art', JSON.stringify({ look: 'candy', votes: {} }));
  });
  return openEditorWith(page, board, ['candy']);
}

/** Signs in and opens `board` in the board editor, with the board library and its saves faked. */
export async function openEditorWith(page: Page, initial: BoardDesign, categoryIds = [initial.categoryId]) {
  await signIn(page);
  let board = initial;
  const categories = categoryIds.map(id => ({ id, name: `${id} tests`, color: '#448866' }));
  await page.route('**/api/boards', route => route.fulfill({ json: { categories, boards: [board] } }));
  await page.route(`**/api/boards/${board.id}/lock`, route => route.fulfill({ json: { ok: true } }));
  await page.route(`**/api/boards/${board.id}`, async route => {
    if (route.request().method() === 'PUT')
      board = { ...parseDesign(route.request().postDataJSON(), categoryIds), updatedAt: Date.now() };
    await route.fulfill({ json: board });
  });
  await page.goto('/');
  await page.getByRole('button', { name: 'Board editor', exact: true }).click();
  await page.getByRole('button', { name: `Edit ${board.name}`, exact: true }).click();
  return { saved: () => board };
}
