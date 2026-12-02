import { type APIRequestContext, type APIResponse, expect, type Page } from '@playwright/test';
import WebSocket from 'ws';
import { chooseBotAction } from '../shared/bots';
import { TUNING } from '../shared/default-settings';
import { type GameAction, type GameView, RESOURCES, type ServerMessage, type Session } from '../shared/types';

// DEV_API_PORT / DEV_WEB_PORT: servers started on other ports (see vite.config.ts).
export const server = `http://127.0.0.1:${process.env.DEV_API_PORT ?? 8787}`;
export const origin = `http://127.0.0.1:${process.env.DEV_WEB_PORT ?? 5173}`;

/** Register an account and store it in the browser, as signing in would. */
export async function signIn(page: Page) {
  const username = `editor_${Date.now().toString(36)}`;
  const response = await page.request.post(`${server}/api/accounts/register`, {
    headers: { Origin: origin },
    data: { username, password: 'Testing-only-password-492!' },
  });
  expect(response.status()).toBe(201);
  const session = await response.json();
  await page.addInitScript(value => localStorage.setItem('islanders-account', value), JSON.stringify(session));
  return { Origin: origin, Authorization: `Bearer ${username}:${session.token}` };
}

export class PlayerConnection {
  readonly socket: WebSocket;
  readonly messages: ServerMessage[] = [];
  closeCode: number | undefined;
  error: Error | undefined;
  pongs = 0;

  constructor(roomId: string) {
    this.socket = new WebSocket(`${server.replace('http:', 'ws:')}/api/rooms/${roomId}/socket`, { origin });
    this.socket.on('message', data => {
      if (data.toString() === 'pong') this.pongs++;
      else this.messages.push(JSON.parse(data.toString()) as ServerMessage);
    });
    // Ping like the real client does (useRoom.ts), or the room drops the socket as gone.
    const heartbeat = setInterval(() => {
      if (this.socket.readyState === WebSocket.OPEN) this.socket.send('ping');
    }, TUNING.pingSeconds * 1000);
    this.socket.on('close', code => {
      clearInterval(heartbeat);
      this.closeCode = code;
    });
    this.socket.on('error', error => {
      this.error = error;
    });
  }

  async open() {
    await expect.poll(() => (this.error ? 'error' : this.socket.readyState), { timeout: 10_000 }).toBe(WebSocket.OPEN);
  }

  async authenticate(session: Session) {
    await this.open();
    this.socket.send(JSON.stringify({ type: 'auth', token: session.token }));
    return this.waitState();
  }

  get state(): GameView {
    const message = [...this.messages].reverse().find(item => item.type === 'state');
    if (message?.type !== 'state') throw new Error('No state received.');
    return message.state;
  }

  async waitMessage(predicate: (message: ServerMessage) => boolean, after = 0): Promise<ServerMessage> {
    let found: ServerMessage | undefined;
    await expect
      .poll(
        () => {
          found = this.messages.slice(after).find(predicate);
          return !!found;
        },
        { timeout: 10_000 },
      )
      .toBe(true);
    return found!;
  }

  async waitState(version?: number): Promise<GameView> {
    const message = await this.waitMessage(
      item => item.type === 'state' && (version === undefined || item.state.version >= version),
    );
    if (message.type !== 'state') throw new Error('Expected a state message.');
    return message.state;
  }

  send(action: GameAction, version = this.state.version, id = crypto.randomUUID()) {
    const after = this.messages.length;
    this.socket.send(JSON.stringify({ type: 'action', id, version, action }));
    return { id, after };
  }

  async action(action: GameAction): Promise<GameView> {
    const { id, after } = this.send(action);
    const message = await this.waitMessage(item => item.type === 'state' && item.acknowledgedId === id, after);
    if (message.type !== 'state') throw new Error('Expected an action acknowledgement.');
    return message.state;
  }

  /**
   * Play this seat straight away, as a quick bot would, whenever it has to act (so a test never
   * waits out the turn clock for it): roll, end the turn without building, discard, move the
   * robber, pick gold, and turn down trade offers.
   */
  autoPlay() {
    let answered = -1;
    const act = () => {
      if (this.socket.readyState !== WebSocket.OPEN) return;
      const view = this.state;
      if (view.version === answered || !mustAct(view)) return;
      answered = view.version;
      const offer = view.tradeOffers[0];
      if (offer?.to.includes(view.selfId) && !offer.declinedBy.includes(view.selfId))
        this.send({ type: 'decline-trade', offerId: offer.id });
      else this.send(chooseBotAction(view, { level: 'beginner', builds: 99, allowOffers: false }));
    };
    this.socket.on('message', () => {
      const last = this.messages.at(-1);
      if (last?.type === 'state') act();
      // A refused move (the action rate limit, or a state that changed under it) leaves the seat
      // stuck on the same version, so try again from the latest state.
      else if (last?.type === 'error') {
        answered = -1;
        setTimeout(act, 500);
      }
    });
  }

  dispose() {
    this.socket.close();
  }
}

/** Whether this seat has something to do now (its turn, a discard, gold, or an offer to answer). */
function mustAct(view: GameView): boolean {
  if (view.role !== 'player' || view.phase === 'lobby' || view.phase === 'finished') return false;
  const offer = view.tradeOffers[0];
  if (offer?.to.includes(view.selfId) && !offer.declinedBy.includes(view.selfId)) return true;
  if (view.phase === 'discard') return (view.pendingDiscards[view.selfId] ?? 0) > 0;
  if (view.phase === 'gold') return (view.pendingGold[view.selfId] ?? 0) > 0;
  return view.activePlayerId === view.selfId;
}

/** POST /api/rooms, waiting out the shared per-IP room-creation limit (12 a minute) that the whole suite shares. */
export async function postRoom(
  request: APIRequestContext,
  options: { headers?: Record<string, string>; data?: unknown },
): Promise<APIResponse> {
  let response: APIResponse;
  await expect
    .poll(
      async () => {
        response = await request.post(`${server}/api/rooms`, options);
        return response.status();
      },
      { timeout: 65_000, intervals: [1000, 2000, 5000] },
    )
    .not.toBe(429);
  return response!;
}

export async function join(request: APIRequestContext, name: string, roomId?: string): Promise<Session> {
  let response: APIResponse;
  // Suites share the real local IP limit. Retry only explicit rate rejections, never successful mutations.
  await expect
    .poll(
      async () => {
        response = await request.post(`${server}/api/rooms${roomId ? `/${roomId}/join` : ''}`, {
          headers: { Origin: origin },
          data: { name },
        });
        return response.status();
      },
      { timeout: 65_000, intervals: [1000, 2000, 5000] },
    )
    .not.toBe(429);
  expect(response!.status()).toBe(201);
  return response!.json() as Promise<Session>;
}

export function verifyPrivateView(state: GameView, playerId: string) {
  expect(state.selfId).toBe(playerId);
  expect(Object.keys(state.hand).sort()).toEqual([...RESOURCES].sort());
  expect(state.players.every(player => !('resources' in player) && !('token' in player))).toBe(true);
  expect('sessions' in state).toBe(false);
  expect('token' in state).toBe(false);
  // Exact stock counts would reveal an opponent's entire hand by subtraction in two-player rooms.
  expect(Object.values(state.bank).every(available => typeof available === 'boolean')).toBe(true);
  expect(state.players.find(player => player.id === playerId)?.resourceCount).toBe(
    Object.values(state.hand).reduce((total, count) => total + count, 0),
  );
}

/** Register a fresh account. Returns request headers that sign in as it. */
export async function registerAccount(request: APIRequestContext): Promise<Record<string, string>> {
  const username = `user_${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
  const signup = await request.post(`${server}/api/accounts/register`, {
    headers: { Origin: origin },
    data: { username, password: 'Testing-only-password-492!' },
  });
  expect(signup.status(), await signup.text()).toBe(201);
  const { token } = (await signup.json()) as { token: string };
  return { Origin: origin, Authorization: `Bearer ${username}:${token}` };
}
