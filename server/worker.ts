import { isIdentifier } from '../shared/actions';
import type { AccountRoomStatus } from '../shared/types';
import type { AccountIdentity, Revoked } from './accounts';
import type { LibraryResult } from './boards';
import {
  accountStub,
  canPlaytest,
  checkLimit,
  type Env,
  failure,
  json,
  libraryStub,
  logError,
  roomStub,
  securityHeaders,
} from './env';
import {
  hashToken,
  MAX_BOARD_BYTES,
  originAllowed,
  ProtocolError,
  parseAuthorization,
  parseCredentials,
  parseLook,
  parseName,
  parseOptionalName,
  parsePassword,
  parseRecovery,
  ROOM_PATTERN,
  readBody,
  record,
  roomCode,
} from './protocol';
import { recordsStub } from './recording';

function cors(response: Response, origin: string | null): Response {
  if (response.status === 101 || !origin) return response;
  const headers = new Headers(response.headers);
  headers.set('Access-Control-Allow-Origin', origin);
  headers.set('Vary', 'Origin');
  headers.set('Access-Control-Allow-Methods', 'POST, GET, PUT, DELETE, OPTIONS');
  headers.set('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  headers.set('Access-Control-Max-Age', '86400');
  return new Response(response.body, { status: response.status, headers });
}

async function accountFor(request: Request, env: Env, required = false): Promise<AccountIdentity | null> {
  const authorization = parseAuthorization(request.headers.get('Authorization'));
  if (!authorization) {
    if (required) throw new ProtocolError('Sign in to continue.', 401);
    return null;
  }
  const current = await accountStub(env, authorization.username).current(await hashToken(authorization.token));
  if (!current) throw new ProtocolError('Your sign-in expired. Please sign in again.', 401);
  return current.identity;
}

/** End the given login sessions in every room they joined. */
async function revokeInRooms(env: Env, username: string, revoked: Revoked): Promise<void> {
  await Promise.all(
    revoked.rooms.flatMap(room => revoked.hashes.map(hash => roomStub(env, room.roomId).revoke(username, hash))),
  );
}

/** "My rooms" with live status; rooms that closed or that the player left are dropped. */
async function roomStatuses(env: Env, identity: AccountIdentity, rooms: { roomId: string; playerId: string }[]) {
  // RPC results are disposable stubs; copy them into plain objects.
  const results: (AccountRoomStatus | null)[] = await Promise.all(
    rooms.map(async room => {
      try {
        const status = await roomStub(env, room.roomId).status(room.playerId);
        return status ? { ...status, players: [...status.players] } : null;
      } catch {
        return null;
      }
    }),
  );
  const gone = rooms.filter((_, i) => !results[i]).map(room => room.roomId);
  if (gone.length) await accountStub(env, identity.username).forget(gone);
  return results.filter((status): status is AccountRoomStatus => !!status);
}

async function handleAccounts(operation: string, request: Request, env: Env, requester: string): Promise<Response> {
  const method = operation === 'me' ? 'GET' : 'POST';
  if (request.method !== method) throw new ProtocolError(`Use ${method} for this endpoint.`, 405);

  if (operation === 'register' || operation === 'login' || operation === 'recover') {
    await checkLimit(env.AUTH_LIMITER, `ip:${requester}`);
    const body = await readBody(request);
    if (operation === 'recover') {
      const input = parseRecovery(body);
      await checkLimit(env.AUTH_LIMITER, `account:${input.username}`);
      const result = await accountStub(env, input.username).recover(input.code, input.password);
      if (!result.ok) return json({ error: result.error }, result.status);
      if (result.revoked) await revokeInRooms(env, input.username, result.revoked);
      return json({ ...result.session, recoveryCode: result.recoveryCode });
    }
    const input = parseCredentials(body);
    await checkLimit(env.AUTH_LIMITER, `account:${input.username}`);
    const result = await accountStub(env, input.username).authenticate(
      input.username,
      input.displayName,
      input.password,
      operation === 'register',
    );
    if (!result.ok) return json({ error: result.error }, result.status);
    if (result.revoked) await revokeInRooms(env, input.username, result.revoked);
    return json(
      { ...result.session, ...(result.recoveryCode ? { recoveryCode: result.recoveryCode } : {}) },
      operation === 'register' ? 201 : 200,
    );
  }

  await checkLimit(env.CONNECTION_LIMITER, `account:${requester}`);
  const identity = (await accountFor(request, env, true))!;
  const stub = accountStub(env, identity.username);
  switch (operation) {
    case 'me': {
      const current = await stub.current(identity.sessionHash);
      if (!current) throw new ProtocolError('Sign in again to continue.', 401);
      return json({
        username: identity.username,
        rooms: await roomStatuses(env, identity, current.rooms),
        playtest: canPlaytest(env, identity),
        hasRecoveryCode: current.hasRecoveryCode,
        christmasLook: current.christmasLook,
        christmasOffYear: current.christmasOffYear,
      });
    }
    case 'look': {
      const look = parseLook(await readBody(request));
      if (!(await stub.setChristmasLook(identity.sessionHash, look.christmas, look.offYear)))
        throw new ProtocolError('Sign in again to continue.', 401);
      return json(look);
    }
    case 'name': {
      const displayName = parseName(await readBody(request));
      if (!(await stub.setDisplayName(identity.sessionHash, displayName)))
        throw new ProtocolError('Sign in again to continue.', 401);
      return json({ displayName });
    }
    case 'recovery-code': {
      await checkLimit(env.AUTH_LIMITER, `account:${identity.username}`);
      const result = await stub.replaceRecoveryCode(identity.sessionHash, parsePassword(await readBody(request)));
      return result.ok ? json({ recoveryCode: result.recoveryCode }) : json({ error: result.error }, result.status);
    }
    case 'delete': {
      await checkLimit(env.AUTH_LIMITER, `account:${identity.username}`);
      const result = await stub.deleteAccount(identity.sessionHash, parsePassword(await readBody(request)));
      if (!result.ok) return json({ error: result.error }, result.status);
      await revokeInRooms(env, identity.username, result);
      return json({ ok: true });
    }
    default: {
      // logout
      const removed = await stub.logout(identity.sessionHash);
      if (removed)
        await revokeInRooms(env, identity.username, { hashes: [identity.sessionHash], rooms: removed.rooms });
      return json({ ok: true });
    }
  }
}

/** Browser errors reported by the client, logged so they show up in Workers Observability. */
async function handleClientError(request: Request, env: Env, requester: string): Promise<Response> {
  await checkLimit(env.CONNECTION_LIMITER, `client-error:${requester}`);
  const body = await readBody(request);
  if (!record(body)) throw new ProtocolError('Invalid report.');
  const text = (value: unknown, max: number) => (typeof value === 'string' ? value.slice(0, max) : undefined);
  console.error(
    JSON.stringify({
      level: 'error',
      where: 'client',
      message: text(body.message, 300),
      stack: text(body.stack, 1200),
      page: text(body.page, 200),
    }),
  );
  return new Response(null, { status: 204 });
}

/**
 * The board library. Anyone may read it (the map picker), less admin-only boards; editing needs a board-editor account
 * (the same accounts that may create solo test rooms).
 */
async function handleBoards(url: URL, request: Request, env: Env): Promise<Response> {
  // Board locks are per account; see BoardLibraryStore.lock.
  const library = libraryStub(env);
  const match = /^\/api\/boards(?:\/([^/]+)(\/lock)?)?$/.exec(url.pathname);
  if (!match) throw new ProtocolError('Board not found.', 404);
  const id = match[1];
  if (request.method === 'GET' && !id) {
    // An expired sign-in still gets the public library.
    const reader = await accountFor(request, env).catch(() => null);
    return json(structuredClone(await library.library(canPlaytest(env, reader))));
  }
  const identity = await accountFor(request, env, true);
  if (!identity || !canPlaytest(env, identity))
    throw new ProtocolError('Board editing is not available on this account.', 403);
  const reply = <T>(result: LibraryResult<T>) =>
    result.ok ? json(structuredClone(result.value ?? { ok: true })) : json({ error: result.error }, result.status);
  if (request.method === 'PUT' && !id) return reply(await library.saveLayout(await readBody(request, MAX_BOARD_BYTES)));
  if (!id || !isIdentifier(id)) throw new ProtocolError('Board not found.', 404);
  // An editor holds a board while it is open: POST takes or renews the hold, DELETE lets it go.
  if (match[2]) {
    if (request.method === 'POST') return reply(await library.lock(id, identity.username));
    if (request.method === 'DELETE') return reply(await library.lock(id, identity.username, true));
    throw new ProtocolError('Use POST or DELETE for a board lock.', 405);
  }
  if (request.method === 'PUT') {
    const body = await readBody(request, MAX_BOARD_BYTES);
    if (!record(body) || body.id !== id) throw new ProtocolError('The board id does not match the address.');
    return reply(await library.saveBoard(body, identity.username));
  }
  if (request.method === 'DELETE') return reply(await library.deleteBoard(id, identity.username));
  throw new ProtocolError('Use GET, PUT, or DELETE for boards.', 405);
}

/** Saved game records (see recording.ts): the list, one record by id, or deleting one. Limited to the same accounts as the board editor. */
async function handleRecords(url: URL, request: Request, env: Env): Promise<Response> {
  const identity = await accountFor(request, env, true);
  if (!identity || !canPlaytest(env, identity))
    throw new ProtocolError('Saved games are not available on this account.', 403);
  const store = recordsStub(env);
  const id = /^\/api\/records\/([\w-]+)$/.exec(url.pathname)?.[1];
  if (request.method === 'DELETE' && id) {
    if (!(await store.remove(id))) throw new ProtocolError('Record not found.', 404);
    return json({ ok: true });
  }
  if (request.method !== 'GET') throw new ProtocolError('Use GET or DELETE for saved games.', 405);
  if (url.pathname === '/api/records') return json(structuredClone(await store.list()));
  const text = id ? await store.get(id) : null;
  if (text === null) throw new ProtocolError('Record not found.', 404);
  return new Response(text, { headers: { ...securityHeaders, 'Content-Type': 'application/json' } });
}

async function handleRooms(url: URL, request: Request, env: Env): Promise<Response> {
  if (url.pathname === '/api/rooms' && request.method === 'POST') {
    const body = await readBody(request);
    const identity = await accountFor(request, env);
    const name = identity?.displayName ?? parseOptionalName(body);
    if (!record(body)) throw new ProtocolError('Invalid room request.');
    if (body.playtest !== undefined && typeof body.playtest !== 'boolean')
      throw new ProtocolError('Invalid playtest setting.');
    if (body.playtest === true && !canPlaytest(env, identity))
      throw new ProtocolError('Solo test rooms are not available on this account.', 403);
    if (body.mapId !== undefined && !isIdentifier(body.mapId)) throw new ProtocolError('Invalid map.');
    for (let attempt = 0; attempt < 20; attempt++) {
      const code = roomCode();
      const response = await roomStub(env, code).fetch(
        new Request(`https://room.internal/create/${code}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ name, identity, playtest: body.playtest === true, mapId: body.mapId }),
        }),
      );
      if (response.status !== 409) return response;
    }
    throw new ProtocolError('Could not allocate a room. Try again.', 503);
  }
  const match = /^\/api\/rooms\/([^/]+)\/(join|socket)$/.exec(url.pathname);
  const code = match?.[1]?.toUpperCase();
  if (!match || !code || !ROOM_PATTERN.test(code))
    throw new ProtocolError('Room not found. Check the word and two-digit code.', 404);
  const operation = match[2]!;
  const method = operation === 'join' ? 'POST' : 'GET';
  if (request.method !== method) throw new ProtocolError(`Use ${method} for this endpoint.`, 405);
  const stub = roomStub(env, code);
  if (operation === 'join') {
    const body = await readBody(request);
    const identity = await accountFor(request, env);
    const name = identity?.displayName ?? parseOptionalName(body);
    return stub.fetch(
      new Request('https://room.internal/join', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          identity,
          spectate: record(body) && body.spectate === true,
          autoSpectate: record(body) && body.autoSpectate === true,
          // A guest who just signed in: their guest session's token, so the seat becomes the account's.
          claim: record(body) && typeof body.claim === 'string' ? body.claim.slice(0, 128) : undefined,
        }),
      }),
    );
  }
  const internal = new URL(request.url);
  internal.pathname = '/socket';
  internal.search = '';
  return stub.fetch(new Request(internal, request));
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(request);
    if (url.pathname === '/api/health' && request.method === 'GET')
      return json({ ok: true, service: 'islanders', protocol: 3 });
    const origin = request.headers.get('Origin');
    // Same-origin GET fetches can omit Origin; /me still requires its bearer credential, and the board list is public.
    const plainRead =
      request.method === 'GET' &&
      (['/api/accounts/me', '/api/boards'].includes(url.pathname) || url.pathname.startsWith('/api/records')) &&
      !origin;
    if (!plainRead && !originAllowed(origin, env.ALLOWED_ORIGINS || '', url.origin, env.DEV_MODE === 'true'))
      return json({ error: 'This origin is not allowed.' }, 403);
    if (request.method === 'OPTIONS') return cors(new Response(null, { status: 204 }), origin);
    const requester = request.headers.get('CF-Connecting-IP') ?? 'local-development';
    let response: Response;
    try {
      const accountMatch = /^\/api\/accounts\/(register|login|me|logout|recover|recovery-code|delete|name|look)$/.exec(
        url.pathname,
      );
      if (accountMatch) response = await handleAccounts(accountMatch[1]!, request, env, requester);
      else if (url.pathname === '/api/client-errors' && request.method === 'POST')
        response = await handleClientError(request, env, requester);
      else if (url.pathname === '/api/records' || url.pathname.startsWith('/api/records/')) {
        await checkLimit(env.CONNECTION_LIMITER, `records:${requester}`);
        response = await handleRecords(url, request, env);
      } else if (url.pathname === '/api/boards' || url.pathname.startsWith('/api/boards/')) {
        await checkLimit(env.CONNECTION_LIMITER, `boards:${requester}`);
        response = await handleBoards(url, request, env);
      } else {
        // Locally every request shares one address, so the browser suite would trip the strict room
        // limit; dev mode (never production, see wrangler.jsonc) uses the general one instead.
        const creating = url.pathname === '/api/rooms' && env.DEV_MODE !== 'true';
        await checkLimit(creating ? env.ROOM_CREATION_LIMITER : env.CONNECTION_LIMITER, `http:${requester}`);
        response = await handleRooms(url, request, env);
      }
    } catch (error) {
      response = failure(error);
    }
    if (response.status >= 500)
      logError('response', new Error(`${request.method} ${url.pathname} → ${response.status}`));
    return cors(response, origin);
  },
} satisfies ExportedHandler<Env>;
