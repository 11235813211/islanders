import { DurableObject } from 'cloudflare:workers';
import { TUNING } from '../shared/default-settings';
import {
  addPlayer,
  addSpectator,
  advanceTime,
  applyAction,
  awayHostSuccessor,
  type BotThinking,
  botSeatFor,
  createGame,
  GameError,
  getActivePlayerId,
  getView,
  idlePause,
  idleResume,
  logPresence,
  MAX_PLAYERS,
  nextDueAt,
  normalizeGame,
  passHost,
  peekBoard,
  thinkAhead,
} from '../shared/engine';
import type { BoardDesign } from '../shared/maps';
import { type RecordedStep, shouldRecord, tape, withBotSeat } from '../shared/replay';
import { emptyRoomMs, guestName } from '../shared/settings';
import type {
  AccountRoomStatus,
  GameAction,
  GameState,
  RecordingStatus,
  ServerMessage,
  Session,
} from '../shared/types';
import type { AccountIdentity } from './accounts';
import { checkAdminAction } from './admin-actions';
import { rekeyPlayer, renameInLobby } from './claim';
import { accountStub, canPlaytest, checkLimit, type Env, failure, json, libraryStub, logError, roomStub } from './env';
import {
  AUTH_TIMEOUT_MS,
  hashToken,
  ProtocolError,
  parseMessage,
  parseOptionalName,
  ROOM_PATTERN,
  randomToken,
  readBody,
  secureRandom,
} from './protocol';
import { appendStep, beginRecording, discardRecording, finishRecording, type Recording } from './recording';
import { checkCodeChange, claimCode, releaseCode } from './room-code';

interface AccountBinding {
  username: string;
  sessionHash: string;
  expiresAt: number;
}
interface SavedSession {
  playerId: string;
  tokenHash: string;
  processedIds: string[];
  account?: AccountBinding;
  createdAt?: number;
}
interface RoomRecord {
  schema: 1;
  game: GameState;
  sessions: SavedSession[];
  lastActivity: number;
  /** Player id → saves games when hosting (bot training). Only the choice is kept, never names. */
  consent?: Record<string, boolean>;
  /** Player id → opted out of saved games when not hosting. */
  declined?: Record<string, boolean>;
  /** Set while this game is being recorded (see recording.ts). */
  recording?: Recording;
  /** When the last human player disconnected. The game pauses after IDLE_GRACE_MS and the room closes after EMPTY_ROOM_MS. */
  emptySince?: number;
  /** When the host disconnected. Hosting passes to someone connected after HOST_AWAY_MS. */
  hostAwaySince?: number;
}
interface Attachment {
  playerId: string | null;
  tokenHash?: string;
  controlledId?: string;
  connectedAt: number;
  /** Set when the room closed this socket for going quiet, so its late close event isn't logged twice. */
  dropped?: boolean;
  windowStart: number;
  messageCount: number;
}

const MAX_SOCKETS = 40;
const MAX_PLAYER_SOCKETS = 4;
const MAX_MESSAGES_PER_MINUTE = 90;
/** A reload or brief drop shouldn't pause the game, so wait this long first. */
const IDLE_GRACE_MS = 60_000;
/** A host gone this long (a reload is back well before) hands hosting to someone connected. */
const HOST_AWAY_MS = TUNING.hostAwaySeconds * 1000;
/**
 * A socket that sent no ping for this long is treated as gone: a closed tab or a locked phone often
 * never sends a close. Clients ping every TUNING.pingSeconds (answered without waking the room, so
 * pings cost no CPU); much shorter would drop background tabs whose timers the browser slows down.
 */
const QUIET_SOCKET_MS = TUNING.disconnectSeconds * 1000;
/** Close code the client treats as "this room is gone": it goes home and says why. */
const ROOM_GONE = 4404;
const ROOM_GONE_REASON = 'This room no longer exists.';
/**
 * A browser can't read an HTTP 404 on a socket upgrade (it looks like a dropped connection and
 * the client keeps retrying), so a gone room accepts the socket and closes it with a reason.
 */
function closedRoomSocket(): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.close(ROOM_GONE, ROOM_GONE_REASON);
  return new Response(null, { status: 101, webSocket: client });
}
/** Close code the client treats as "you're no longer in this room". */
const LEFT_ROOM = 4000;
/**
 * Moves whose meaning depends on the exact state the player saw: an undo proposal names the latest
 * move. Every other move is checked by the engine against the current state, so a bot or another
 * player acting first (a gold pick, a chat, a special build request) doesn't bounce it.
 */
const NEEDS_SEEN_STATE = new Set<GameAction['type']>(['propose']);
/** Lobby actions act for the connected person, not the solo-test seat they're viewing. */
const SELF_ACTIONS = new Set<GameAction['type']>([
  'switch-role',
  'configure',
  'start',
  'new-board',
  'back-to-lobby',
  'show-board',
  'want-board',
  'choose-color',
  'leave',
  'remove-player',
  'transfer-host',
  'seat-to-bot',
  'seat-spectator',
  'reclaim-seat',
  'add-bot',
  'set-bot-level',
  'set-bot-personality',
  'play-again',
  'choose-map',
  'propose-map',
  'decline-map',
  'set-board-players',
]);

/**
 * A guest already in the room under this name, so they get their seat back on another device by
 * typing the same name. Signed-in people's seats and bots are never matched.
 */
function seatNamed(room: RoomRecord, typed: string): { id: string; name: string } | undefined {
  const key = typed.trim().toLowerCase();
  const signedIn = new Set(room.sessions.filter(s => s.account).map(s => s.playerId));
  return [...room.game.players.filter(p => !p.bot), ...room.game.spectators].find(
    member => member.name.trim().toLowerCase() === key && !signedIn.has(member.id),
  );
}

/** One serialized, durable source of truth per invite code. No client owns game state. */
export class GameRoom extends DurableObject<Env> {
  private record: RoomRecord | undefined;
  /** A bot's unfinished placement. Memory is enough: if it is lost, the bot works it out again. */
  private thinking: BotThinking | null = null;
  /** Set when this object is another room's own code (see room-code.ts): the room it stands for. */
  private alias: string | undefined;
  private queue: Promise<unknown> = Promise.resolve();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    ctx.blockConcurrencyWhile(async () => {
      this.record = await ctx.storage.get<RoomRecord>('room');
      this.alias = await ctx.storage.get<string>('alias');
      if (this.record) this.record.game = normalizeGame(this.record.game, Date.now(), secureRandom);
    });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // ---- helpers ----

  private serial<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.queue.then(operation);
    this.queue = result.catch(() => undefined);
    return result;
  }
  private attachment(socket: WebSocket): Attachment {
    return socket.deserializeAttachment() as Attachment;
  }
  private sockets(): WebSocket[] {
    return this.ctx.getWebSockets().filter(socket => socket.readyState === 1 && !this.attachment(socket)?.dropped);
  }
  /** Connected members (players and spectators). */
  private online(): string[] {
    return [
      ...new Set(
        this.sockets()
          .map(socket => this.attachment(socket)?.playerId)
          .filter((id): id is string => !!id),
      ),
    ];
  }
  private onlinePlayers(game: GameState): string[] {
    const online = this.online();
    return game.players.filter(p => !p.bot && online.includes(p.id)).map(p => p.id);
  }
  /** When this socket was last heard from: its latest ping (answered without waking the room) or its opening. */
  private lastHeard(socket: WebSocket): number {
    const ping = this.ctx.getWebSocketAutoResponseTimestamp(socket)?.getTime() ?? 0;
    return Math.max(ping, this.attachment(socket)?.connectedAt ?? 0);
  }
  private send(socket: WebSocket, message: ServerMessage): void {
    try {
      socket.send(JSON.stringify(message));
    } catch {
      /* Reconnection reads the durable snapshot. */
    }
  }
  private savedFor(attachment: Attachment): SavedSession | undefined {
    return this.record?.sessions.find(session =>
      attachment.tokenHash ? session.tokenHash === attachment.tokenHash : session.playerId === attachment.playerId,
    );
  }
  private actor(attachment: Attachment): string {
    return this.record?.game.testMode && attachment.playerId === this.record.game.hostId
      ? (attachment.controlledId ?? attachment.playerId)
      : attachment.playerId!;
  }
  private snapshot(socket: WebSocket, acknowledgedId?: string): void {
    const attachment = this.attachment(socket);
    if (!attachment?.playerId || !this.record) return;
    const saved = this.savedFor(attachment);
    if (!saved || (saved.account && saved.account.expiresAt <= Date.now())) {
      socket.close(4401, 'Sign in again to continue.');
      return;
    }
    let state: ReturnType<typeof getView>;
    try {
      state = getView(this.record.game, this.actor(attachment));
    } catch {
      socket.close(LEFT_ROOM, 'You are no longer in this room.');
      return;
    }
    this.send(socket, {
      type: 'state',
      state,
      online: this.online(),
      recording: this.recordingStatus(this.record, attachment.playerId),
      ...(acknowledgedId ? { acknowledgedId } : {}),
    });
  }
  private recordingStatus(room: RoomRecord, playerId: string): RecordingStatus {
    const consent = room.consent ?? {};
    const declined = room.declined ?? {};
    // Recording begins at setup, so until then it follows the host's choice and any opt-outs.
    const before = room.game.phase === 'lobby' || room.game.phase === 'pick-board';
    const on = before ? shouldRecord(room.game, consent, declined) : !!room.recording;
    return {
      mine: consent[playerId] === true,
      declined: declined[playerId] === true,
      hostSaves: consent[room.game.hostId] === true,
      on,
    };
  }
  /** Add a step to this room's recording, if there is one. */
  private async logStep(room: RoomRecord, step: RecordedStep): Promise<RoomRecord> {
    if (!room.recording) return room;
    return { ...room, recording: await appendStep(this.ctx.storage, room.recording, step) };
  }
  /** The person a bot is playing for rejoins and takes their seat back (logged like any move). */
  private async takeBackSeat(room: RoomRecord, playerId: string): Promise<RoomRecord> {
    const now = Date.now();
    const action = { type: 'reclaim-seat' } as const;
    const game = applyAction(room.game, playerId, action, secureRandom, now);
    const step: RecordedStep = { kind: 'action', actor: playerId, action, now, random: [], online: this.online() };
    return this.logStep({ ...room, game, lastActivity: now }, step);
  }
  /** When a recorded game has just ended, save it. A failure here never affects the game. */
  private async endRecording(room: RoomRecord): Promise<RoomRecord> {
    if (!room.recording || room.game.phase !== 'finished') return room;
    try {
      await finishRecording(this.env, this.ctx.storage, room.recording, room.game, Date.now());
    } catch (error) {
      logError('record', error);
    }
    return { ...room, recording: undefined };
  }
  private broadcast(acknowledgedId?: string, actor?: string): void {
    for (const socket of this.sockets())
      this.snapshot(socket, this.attachment(socket)?.playerId === actor ? acknowledgedId : undefined);
  }
  private async commit(next: RoomRecord): Promise<void> {
    await this.ctx.storage.put('room', next);
    this.record = next;
    await this.scheduleAlarm();
  }
  private async scheduleAlarm(): Promise<void> {
    const deadlines = this.sockets()
      .filter(socket => !this.attachment(socket)?.playerId)
      .map(socket => this.attachment(socket).connectedAt + AUTH_TIMEOUT_MS);
    if (this.record) {
      const game = this.record.game;
      if (!this.onlinePlayers(game).length) deadlines.push(this.closesAt(this.record));
      // Only a future pause deadline: once it passes, the alarm below has paused the game (or there was nothing to pause).
      const pauseAt = (this.record.emptySince ?? Number.NEGATIVE_INFINITY) + IDLE_GRACE_MS;
      if (pauseAt > Date.now()) deadlines.push(pauseAt);
      // The host's grace runs out, or it already has and someone is here to take over.
      const handOver = this.hostHandOverAt(this.record);
      if (handOver !== null) deadlines.push(handOver);
      // Every game deadline and bot move (gold, robber, and volcano dice included).
      const due = nextDueAt(game);
      if (due !== null) deadlines.push(due);
      for (const socket of this.sockets()) {
        const saved = this.savedFor(this.attachment(socket));
        if (saved?.account) deadlines.push(saved.account.expiresAt);
        if (this.attachment(socket)?.playerId) deadlines.push(this.lastHeard(socket) + QUIET_SOCKET_MS);
      }
    }
    if (deadlines.length) await this.ctx.storage.setAlarm(Math.max(Date.now() + 1, Math.min(...deadlines)));
    else await this.ctx.storage.deleteAlarm();
  }
  /** When hosting should pass to someone else, or null when it shouldn't (the host is here, or nobody is). */
  private hostHandOverAt(room: RoomRecord): number | null {
    if (room.hostAwaySince === undefined) return null;
    const at = room.hostAwaySince + HOST_AWAY_MS;
    if (at > Date.now()) return at;
    return awayHostSuccessor(room.game, this.online()) ? Date.now() : null;
  }
  /** Hand hosting to the first connected person once the host has been away long enough. */
  private async handOverHost(room: RoomRecord, now: number): Promise<RoomRecord> {
    if (room.hostAwaySince === undefined || now < room.hostAwaySince + HOST_AWAY_MS) return room;
    if (this.online().includes(room.game.hostId)) return { ...room, hostAwaySince: undefined };
    const successor = awayHostSuccessor(room.game, this.online());
    if (!successor) return room;
    const logged = await this.logStep(room, { kind: 'host', actor: successor, now, random: [] });
    return { ...logged, game: passHost(room.game, successor), hostAwaySince: undefined };
  }
  /** When an empty room closes (later for a game against bots). A room nobody has connected to yet counts from its last join or move. */
  private closesAt(room: RoomRecord): number {
    return (room.emptySince ?? room.lastActivity) + emptyRoomMs(room.game);
  }
  private expired(room: RoomRecord, now = Date.now()): boolean {
    return now >= this.closesAt(room) && !this.onlinePlayers(room.game).length;
  }
  private requireRoom(): RoomRecord {
    if (!this.record || this.expired(this.record))
      throw new ProtocolError('This room does not exist or has expired.', 404);
    return this.record;
  }
  private async accountValid(saved: SavedSession): Promise<boolean> {
    if (!saved.account) return true;
    const current = await accountStub(this.env, saved.account.username).current(saved.account.sessionHash);
    return current?.identity.playerId === saved.playerId;
  }
  private async issueSession(room: RoomRecord, playerId: string, identity?: AccountIdentity | null): Promise<Session> {
    const token = randomToken();
    const session: Session = { roomId: room.game.roomId, playerId, token };
    const saved: SavedSession = {
      playerId,
      tokenHash: await hashToken(token),
      processedIds: [],
      createdAt: Date.now(),
      ...(identity
        ? { account: { username: identity.username, sessionHash: identity.sessionHash, expiresAt: identity.expiresAt } }
        : {}),
    };
    const otherSessions = room.sessions.filter(candidate => candidate.playerId !== playerId);
    const ownSessions = room.sessions.filter(candidate => candidate.playerId === playerId).slice(-11);
    // A signed-in person's saved choices apply to every room they join.
    const consent = identity ? { ...room.consent, [playerId]: identity.saveGames === true } : room.consent;
    const declined = identity ? { ...room.declined, [playerId]: identity.declineGames === true } : room.declined;
    await this.commit({
      ...room,
      consent,
      declined,
      sessions: [...otherSessions, ...ownSessions, saved],
      lastActivity: Date.now(),
    });
    if (identity)
      await accountStub(this.env, identity.username).remember(identity.sessionHash, {
        roomId: session.roomId,
        playerId,
      });
    return session;
  }

  /**
   * Someone in this room as a guest signed in: their seat (and host role) becomes the account's,
   * instead of the account joining as another player. `claim` is the guest session's token.
   */
  private async claimGuestSeat(
    room: RoomRecord,
    identity: AccountIdentity | null | undefined,
    claim: string | undefined,
    name: string | null,
  ): Promise<RoomRecord> {
    if (!identity || typeof claim !== 'string') return room;
    const members = [...room.game.players, ...room.game.spectators];
    if (members.some(p => p.id === identity.playerId)) return room;
    const tokenHash = await hashToken(claim);
    const guestId = room.sessions.find(s => s.tokenHash === tokenHash && !s.account)?.playerId;
    if (!guestId || !members.some(p => p.id === guestId)) return room;
    // Sockets still open as the guest follow the seat until the client reconnects as the account.
    for (const socket of this.sockets()) {
      const attachment = this.attachment(socket);
      if (attachment?.playerId === guestId) socket.serializeAttachment({ ...attachment, playerId: identity.playerId });
    }
    const claimed = rekeyPlayer(room, guestId, identity.playerId);
    return { ...claimed, game: renameInLobby(claimed.game, identity.playerId, name) };
  }

  /** Close the room for everyone and delete its storage. */
  private async destroy(reason: string): Promise<void> {
    for (const socket of this.sockets()) socket.close(ROOM_GONE, reason);
    const game = this.record?.game;
    if (game?.inviteCode) await releaseCode(this.env, game.inviteCode, game.roomId).catch(() => undefined);
    await this.ctx.storage.deleteAll();
    this.record = undefined;
  }

  /** A person left or was removed: end their sessions, close their sockets, and forget the room on their account. */
  private async dropMember(room: RoomRecord, playerId: string, reason: string, forget = true): Promise<RoomRecord> {
    const gone = room.sessions.filter(s => s.playerId === playerId);
    for (const socket of this.sockets())
      if (this.attachment(socket)?.playerId === playerId) socket.close(LEFT_ROOM, reason);
    if (!forget) return { ...room, sessions: room.sessions.filter(s => s.playerId !== playerId) };
    await Promise.all(
      [...new Set(gone.flatMap(s => (s.account ? [s.account.username] : [])))].map(username =>
        accountStub(this.env, username).forget([room.game.roomId]),
      ),
    );
    return { ...room, sessions: room.sessions.filter(s => s.playerId !== playerId) };
  }

  /**
   * The library's design for a map id, as `username` may play it (undefined for an unknown id, an
   * admin-only board chosen by someone else, or 'base' while the base game is the random island).
   */
  private async design(mapId: string, username: string | undefined): Promise<BoardDesign | undefined> {
    const admin = canPlaytest(this.env, username ? { username } : null);
    const design = await libraryStub(this.env).board(mapId, admin);
    return design ? structuredClone(design) : undefined;
  }

  // ---- RPC ----

  async revoke(username: string, sessionHash: string): Promise<void> {
    await this.serial(async () => {
      if (!this.record) return;
      const revoked = new Set(
        this.record.sessions
          .filter(session => session.account?.username === username && session.account.sessionHash === sessionHash)
          .map(session => session.tokenHash),
      );
      await this.commit({
        ...this.record,
        sessions: this.record.sessions.filter(session => !revoked.has(session.tokenHash)),
      });
      for (const socket of this.sockets())
        if (revoked.has(this.attachment(socket)?.tokenHash ?? '')) socket.close(4401, 'Signed out on this device.');
      this.broadcast();
    });
  }

  /** Summary for "My rooms", or null if the room is gone or this player is no longer in it. */
  async status(playerId: string): Promise<AccountRoomStatus | null> {
    return this.serial(async () => {
      if (!this.record) return null;
      // Rooms saved under older, longer lifetimes close here as soon as someone's room list checks them.
      if (this.expired(this.record)) {
        await this.destroy('This room closed because no players were connected.');
        return null;
      }
      const game = this.record.game;
      const seat = game.players.find(p => p.id === playerId);
      // A seat a bot is playing for them stays listed, so they can come back and take it.
      const member = (seat && !seat.bot) || game.spectators.some(s => s.id === playerId) || botSeatFor(game, playerId);
      if (!member) return null;
      return {
        roomId: game.roomId,
        inviteCode: game.inviteCode,
        playerId,
        phase: game.phase,
        players: game.players.map(p => p.name),
        yourTurn:
          !!seat &&
          !seat.bot &&
          (getActivePlayerId(game) === playerId ||
            (game.pendingDiscards[playerId] ?? 0) > 0 ||
            (game.phase === 'catastrophe' && game.pendingBurns[0]?.playerId === playerId)),
        winner: game.players.find(p => p.id === game.winnerId)?.name ?? null,
      };
    });
  }

  // ---- HTTP (create, join, socket upgrade) ----

  async fetch(request: Request): Promise<Response> {
    return this.serial(async () => {
      try {
        const path = new URL(request.url).pathname;
        const aliased = await this.aliasRequest(path, request);
        if (aliased) return aliased;
        const create = /^\/create\/([^/]+)$/.exec(path);
        if (create && ROOM_PATTERN.test(create[1]!) && request.method === 'POST') {
          if (this.record || this.alias) throw new ProtocolError('Room already exists.', 409);
          const body = (await readBody(request)) as {
            name: string | null;
            identity?: AccountIdentity | null;
            playtest?: boolean;
            mapId?: string;
          };
          const name = parseOptionalName(body) ?? guestName([], secureRandom);
          const identity = body.identity;
          const playerId = identity?.playerId ?? crypto.randomUUID();
          let game = addPlayer(
            createGame(create[1]!, secureRandom, { testMode: body.playtest === true, now: Date.now() }),
            {
              id: playerId,
              name,
            },
          );
          if (body.playtest) {
            for (let seat = 0; seat < 2; seat++)
              game = addPlayer(game, {
                id: crypto.randomUUID(),
                name: guestName(
                  game.players.map(p => p.name),
                  secureRandom,
                ),
              });
          }
          // New rooms play the base game: an edited one from the library, when there is one.
          {
            const design = await this.design(body.mapId ?? 'base', identity?.username);
            if (design)
              game = applyAction(game, playerId, { type: 'choose-map', mapId: design.id }, secureRandom, Date.now(), {
                design,
              });
          }
          const session = await this.issueSession(
            { schema: 1, game, sessions: [], lastActivity: Date.now() },
            playerId,
            identity,
          );
          return json(session, 201);
        }
        if (path === '/join' && request.method === 'POST') {
          const body = (await readBody(request)) as {
            name: string | null;
            identity?: AccountIdentity | null;
            spectate?: boolean;
            autoSpectate?: boolean;
            claim?: string;
          };
          const room = await this.claimGuestSeat(this.requireRoom(), body.identity, body.claim, body.name);
          const typed = parseOptionalName(body);
          const name =
            typed ??
            guestName(
              [...room.game.players, ...room.game.spectators].map(p => p.name),
              secureRandom,
            );
          const identity = body.identity;
          const existing =
            (identity &&
              [...room.game.players, ...room.game.spectators].find(player => player.id === identity.playerId)) ||
            (!identity && typed ? seatNamed(room, typed) : undefined);
          // Signed in and a bot is playing their seat: coming back takes it over again.
          if (
            identity &&
            !room.game.spectators.some(s => s.id === identity.playerId) &&
            botSeatFor(room.game, identity.playerId)
          ) {
            const session = await this.issueSession(
              await this.takeBackSeat(room, identity.playerId),
              identity.playerId,
              identity,
            );
            this.broadcast();
            return json(session, 200);
          }
          if (
            body.autoSpectate &&
            (room.game.testMode || room.game.phase !== 'lobby' || room.game.players.length >= MAX_PLAYERS)
          )
            body.spectate = true;
          if (!existing && room.game.testMode && !body.spectate)
            throw new ProtocolError('This is a solo test room. Join as a spectator or create a multiplayer room.', 409);
          const playerId = existing?.id ?? identity?.playerId ?? crypto.randomUUID();
          let game = existing
            ? room.game
            : body.spectate
              ? addSpectator(room.game, { id: playerId, name })
              : addPlayer(room.game, { id: playerId, name });
          if (
            existing &&
            !body.spectate &&
            game.phase === 'lobby' &&
            !game.testMode &&
            game.spectators.some(p => p.id === playerId)
          ) {
            game = addPlayer(game, { id: playerId, name });
            game.spectators = game.spectators.filter(p => p.id !== playerId);
          }
          const session = await this.issueSession({ ...room, game }, playerId, identity);
          this.broadcast();
          return json(session, existing ? 200 : 201);
        }
        if (path === '/socket' && request.method === 'GET') {
          if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket')
            throw new ProtocolError('A WebSocket connection is required.', 426);
          if (!this.record || this.expired(this.record)) return closedRoomSocket();
          if (this.sockets().length >= MAX_SOCKETS)
            throw new ProtocolError('Too many connections. Try again shortly.', 429);
          const pair = new WebSocketPair();
          const [client, server] = Object.values(pair) as [WebSocket, WebSocket];
          this.ctx.acceptWebSocket(server);
          server.serializeAttachment({
            playerId: null,
            connectedAt: Date.now(),
            windowStart: Date.now(),
            messageCount: 0,
          } satisfies Attachment);
          await this.scheduleAlarm();
          return new Response(null, { status: 101, webSocket: client });
        }
        throw new ProtocolError('Not found.', 404);
      } catch (error) {
        return failure(error);
      }
    });
  }

  /**
   * Requests about another room's own code: taking it (`/alias`), freeing it (`/unalias`), and joins
   * or sockets under it, passed to the room it stands for. Null for an ordinary room's request.
   */
  private async aliasRequest(path: string, request: Request): Promise<Response | null> {
    if (path === '/alias' || path === '/unalias') {
      const { target } = (await request.json()) as { target: string };
      if (path === '/unalias') {
        if (this.alias === target) {
          await this.ctx.storage.deleteAll();
          this.alias = undefined;
        }
        return json({ ok: true });
      }
      if (this.record || this.alias) throw new ProtocolError('That code is taken.', 409);
      await this.ctx.storage.put('alias', target);
      this.alias = target;
      return json({ ok: true }, 201);
    }
    if (this.alias && (path === '/join' || path === '/socket')) return roomStub(this.env, this.alias).fetch(request);
    return null;
  }

  // ---- WebSocket ----

  async webSocketMessage(socket: WebSocket, raw: string | ArrayBuffer): Promise<void> {
    await this.serial(async () => {
      let actionId: string | undefined;
      try {
        const attachment = this.attachment(socket);
        if (!attachment) {
          socket.close(4401, 'Authentication required.');
          return;
        }
        if (attachment.dropped) return;
        if (Date.now() - attachment.windowStart >= 60_000) {
          attachment.windowStart = Date.now();
          attachment.messageCount = 0;
        }
        attachment.messageCount++;
        socket.serializeAttachment(attachment);
        if (attachment.messageCount > MAX_MESSAGES_PER_MINUTE) {
          socket.close(4429, 'Too many messages.');
          return;
        }
        const message = parseMessage(raw);
        let room = this.requireRoom();
        if (!attachment.playerId) {
          await this.authenticate(socket, attachment, message, room);
          return;
        }
        const saved = this.savedFor(attachment);
        if (!saved || !(await this.accountValid(saved))) {
          socket.close(4401, 'Signed out. Sign in again.');
          return;
        }
        if (message.type === 'view-as') {
          if (!room.game.testMode || attachment.playerId !== room.game.hostId)
            throw new ProtocolError('Seat switching is only available to the solo test host.', 403);
          if (!room.game.players.some(player => player.id === message.playerId))
            throw new ProtocolError('Unknown seat.');
          attachment.controlledId = message.playerId;
          socket.serializeAttachment(attachment);
          this.snapshot(socket);
          return;
        }
        if (message.type === 'consent' || message.type === 'decline') {
          await this.setRecordingChoice(room, saved, attachment.playerId, message.type, message.value);
          return;
        }
        if (message.type === 'set-code') {
          checkCodeChange(this.env, room.game, attachment.playerId, saved.account, message.code);
          if (!(await claimCode(this.env, message.code, room.game.roomId)))
            throw new ProtocolError('That code is taken. Try another.');
          const game = { ...room.game, inviteCode: message.code, version: room.game.version + 1 };
          await this.commit({ ...room, game });
          this.broadcast();
          return;
        }
        if (message.type === 'peek-board') {
          const peek = peekBoard(room.game, message.board);
          this.send(socket, { type: 'board-peek', board: message.board, peek });
          return;
        }
        if (message.type !== 'action') throw new ProtocolError('Already authenticated.');
        actionId = message.id;
        if (saved.processedIds.includes(message.id)) {
          this.snapshot(socket, message.id);
          return;
        }
        await checkLimit(this.env.CONNECTION_LIMITER, `action:${room.game.roomId}:${attachment.playerId}`);
        const timeTape = tape(secureRandom);
        const timedAt = Date.now();
        const timed = advanceTime(room.game, timedAt, timeTape.random, this.thinking);
        if (timed !== room.game) {
          const logged = await this.logStep(room, { kind: 'time', now: timedAt, random: timeTape.draws });
          await this.commit(await this.endRecording({ ...logged, game: timed, lastActivity: Date.now() }));
          this.broadcast();
          room = this.requireRoom();
        }
        if (message.version !== room.game.version && NEEDS_SEEN_STATE.has(message.action.type)) {
          this.send(socket, {
            type: 'error',
            id: message.id,
            message: 'The game changed. Your board has been refreshed; please try that move again.',
          });
          this.snapshot(socket);
          return;
        }
        const action = message.action;
        checkAdminAction(canPlaytest(this.env, saved.account), room.game, action);
        const actor = SELF_ACTIONS.has(action.type) ? attachment.playerId : this.actor(attachment);
        const design =
          action.type === 'choose-map' || action.type === 'propose-map'
            ? await this.design(action.mapId, saved.account?.username)
            : undefined;
        const actionTape = tape(secureRandom);
        const actedAt = Date.now();
        const online = room.game.testMode ? room.game.players.map(p => p.id) : this.online();
        const game = applyAction(room.game, actor, action, actionTape.random, actedAt, { online, design });
        const sessions = room.sessions.map(session =>
          session.tokenHash === saved.tokenHash
            ? { ...session, processedIds: [...session.processedIds, message.id].slice(-64) }
            : session,
        );
        let next: RoomRecord = { ...room, game, sessions, lastActivity: Date.now() };
        if (action.type === 'start' && !room.recording && shouldRecord(room.game, room.consent ?? {}, room.declined))
          next.recording = await beginRecording(this.ctx.storage, room.game);
        next = await this.logStep(next, {
          kind: 'action',
          actor,
          action,
          now: actedAt,
          random: actionTape.draws,
          online,
        });
        next = await this.endRecording(next);
        if (action.type === 'leave') next = await this.dropMember(next, attachment.playerId, 'You left the room.');
        if (action.type === 'remove-player')
          next = await this.dropMember(next, action.playerId, 'The host removed you from the room.');
        // A newcomer at the table hasn't agreed to be recorded (and isn't in the recorded lobby).
        const takesBack =
          action.type === 'seat-spectator' && botSeatFor(room.game, action.spectatorId)?.id === action.playerId;
        if (action.type === 'seat-spectator' && !takesBack && next.recording && room.game.phase !== 'lobby') {
          await discardRecording(this.ctx.storage);
          next = { ...next, recording: undefined };
        }
        if (action.type === 'seat-to-bot') {
          if (next.recording)
            next.recording = { ...next.recording, ids: withBotSeat(next.recording.ids, room.game, next.game) };
          if (!action.watch)
            next = await this.dropMember(next, action.playerId, 'The host gave your seat to a bot.', false);
        }
        if (!next.game.players.some(p => !p.bot)) {
          await this.destroy('Everyone left, so the room closed.');
          return;
        }
        await this.commit(next);
        this.broadcast(message.id, attachment.playerId);
      } catch (error) {
        const expected = error instanceof GameError || error instanceof ProtocolError;
        this.send(socket, {
          type: 'error',
          message: expected ? error.message : 'The server could not complete that move. Reconnect and try again.',
          ...(actionId ? { id: actionId } : {}),
        });
        if (error instanceof ProtocolError && error.status === 404) socket.close(ROOM_GONE, ROOM_GONE_REASON);
        else if (!this.attachment(socket)?.playerId) socket.close(4401, 'Invalid authentication.');
        if (!expected) logError('room action', error);
      }
    });
  }

  /**
   * Save a person's choice about recording: `consent` (save, as host) or `decline` (opt out, as
   * anyone else). Both are kept, so each is ready if the host changes. Only before the game starts.
   */
  private async setRecordingChoice(
    room: RoomRecord,
    saved: SavedSession,
    playerId: string,
    kind: 'consent' | 'decline',
    value: boolean,
  ): Promise<void> {
    if (room.game.phase !== 'lobby')
      throw new ProtocolError('Saving games can only be changed before the game starts.');
    const field = kind === 'consent' ? 'consent' : 'declined';
    await this.commit({ ...room, [field]: { ...room[field], [playerId]: value } });
    if (saved.account)
      await accountStub(this.env, saved.account.username).setRecordingChoice(
        saved.account.sessionHash,
        kind === 'consent' ? 'saveGames' : 'declineGames',
        value,
      );
    this.broadcast();
  }

  private async authenticate(
    socket: WebSocket,
    attachment: Attachment,
    message: ReturnType<typeof parseMessage>,
    room: RoomRecord,
  ): Promise<void> {
    if (message.type !== 'auth' || Date.now() - attachment.connectedAt > AUTH_TIMEOUT_MS) {
      socket.close(4401, 'Authenticate before sending actions.');
      return;
    }
    const tokenHash = await hashToken(message.token);
    const saved = room.sessions.find(session => session.tokenHash === tokenHash);
    if (!saved || !(await this.accountValid(saved))) {
      socket.close(4401, 'Invalid session. Sign in again.');
      return;
    }
    const previous = this.sockets()
      .filter(other => other !== socket && this.attachment(other)?.playerId === saved.playerId)
      .sort((a, b) => this.attachment(a).connectedAt - this.attachment(b).connectedAt);
    for (const old of previous.slice(0, Math.max(0, previous.length - MAX_PLAYER_SOCKETS + 1)))
      old.close(4409, 'Session opened on another device.');
    const wasOnline = this.online().includes(saved.playerId);
    attachment.playerId = saved.playerId;
    attachment.tokenHash = tokenHash;
    attachment.controlledId = saved.playerId;
    socket.serializeAttachment(attachment);
    // The host is back in time: hosting stays with them.
    if (saved.playerId === room.game.hostId && room.hostAwaySince !== undefined) {
      room = { ...room, hostAwaySince: undefined };
      await this.commit(room);
    }
    // Someone is back: cancel a pending idle pause, or resume one that already started.
    if (room.game.players.some(p => p.id === saved.playerId && !p.bot)) {
      const now = Date.now();
      let logged = room;
      let game = idleResume(room.game, now);
      if (game !== room.game) logged = await this.logStep(logged, { kind: 'idle-resume', now, random: [] });
      const announced = wasOnline ? game : logPresence(game, saved.playerId, true);
      if (announced !== game)
        logged = await this.logStep(logged, { kind: 'connected', actor: saved.playerId, now, random: [] });
      game = announced;
      if (game !== room.game || room.emptySince !== undefined)
        await this.commit({ ...logged, game, emptySince: undefined });
    }
    await this.scheduleAlarm();
    this.broadcast();
  }

  async webSocketClose(socket: WebSocket, code: number): Promise<void> {
    await this.serial(async () => {
      if (this.attachment(socket)?.dropped) return;
      await this.closeSocket(socket, code === 1005 || code === 1006 ? 1000 : code);
      this.broadcast();
      await this.scheduleAlarm();
    });
  }

  /** Close a socket and, if it was someone's last, log that they left (and start the empty-room clock). */
  private async closeSocket(socket: WebSocket, code: number, reason?: string): Promise<void> {
    try {
      socket.close(code, reason);
    } catch {
      /* Already closed. */
    }
    await this.announceLeft(socket);
    if (this.record && !this.onlinePlayers(this.record.game).length && this.record.emptySince === undefined)
      await this.commit({ ...this.record, emptySince: Date.now() });
  }

  /** Close sockets that went quiet, so everyone sees the person disconnected without waiting for TCP. */
  private async dropQuietSockets(now: number): Promise<boolean> {
    const quiet = this.sockets().filter(
      socket => this.attachment(socket)?.playerId && now - this.lastHeard(socket) >= QUIET_SOCKET_MS,
    );
    for (const socket of quiet) {
      socket.serializeAttachment({ ...this.attachment(socket), dropped: true });
      await this.closeSocket(socket, 4408, 'Connection went quiet.');
    }
    return quiet.length > 0;
  }

  /** Log that a player disconnected, once their last open socket has closed. */
  private async announceLeft(socket: WebSocket): Promise<void> {
    const playerId = this.attachment(socket)?.playerId;
    const room = this.record;
    if (!playerId || !room) return;
    const stillHere = this.sockets().some(other => other !== socket && this.attachment(other)?.playerId === playerId);
    if (stillHere) return;
    const now = Date.now();
    const hostLeft = playerId === room.game.hostId && !room.game.testMode;
    const marked = hostLeft ? { ...room, hostAwaySince: now } : room;
    const game = logPresence(room.game, playerId, false);
    if (game === room.game) {
      if (marked !== room) await this.commit(marked);
      return;
    }
    const logged = await this.logStep(marked, { kind: 'disconnected', actor: playerId, now, random: [] });
    await this.commit({ ...logged, game });
  }

  async webSocketError(socket: WebSocket): Promise<void> {
    await this.webSocketClose(socket, 1011);
  }

  async alarm(): Promise<void> {
    await this.serial(async () => {
      const now = Date.now();
      for (const socket of this.sockets()) {
        const attachment = this.attachment(socket);
        if (!attachment?.playerId && now - attachment.connectedAt >= AUTH_TIMEOUT_MS)
          socket.close(4401, 'Authentication timed out.');
        const saved = this.savedFor(attachment);
        if (saved?.account && saved.account.expiresAt <= now) socket.close(4401, 'Sign-in expired.');
      }
      if (await this.dropQuietSockets(now)) this.broadcast();
      if (this.record) {
        const handed = await this.handOverHost(this.record, now);
        if (handed !== this.record) {
          await this.commit(handed);
          this.broadcast();
        }
      }
      if (this.record && this.expired(this.record, now)) {
        await this.destroy('This room closed because no players were connected.');
        return;
      }
      if (this.record) {
        let record = this.record;
        if (
          record.emptySince !== undefined &&
          now - record.emptySince >= IDLE_GRACE_MS &&
          !this.onlinePlayers(record.game).length
        ) {
          const game = idlePause(record.game, now);
          if (game !== record.game) record = await this.logStep(record, { kind: 'idle-pause', now, random: [] });
          record = { ...record, game };
        }
        try {
          // A slow bot move is spread over several alarms: it stays due, so the alarm set below
          // fires again at once, with a fresh CPU budget.
          const thinking = thinkAhead(record.game, now, this.thinking);
          if (thinking) this.thinking = thinking;
          else {
            const timeTape = tape(secureRandom);
            const game = advanceTime(record.game, now, timeTape.random, this.thinking);
            // Bot and timer moves don't count as activity, so abandoned rooms still expire.
            if (game !== record.game) {
              this.thinking = null;
              record = await this.logStep(record, { kind: 'time', now, random: timeTape.draws });
              record = await this.endRecording({ ...record, game });
            }
          }
        } catch (error) {
          // Back off instead of retrying the same overdue deadline in a tight loop.
          logError('alarm', error);
          if (record !== this.record) await this.ctx.storage.put('room', record);
          this.record = record;
          this.broadcast();
          await this.ctx.storage.setAlarm(now + 30_000);
          return;
        }
        if (record !== this.record) {
          await this.commit(record);
          this.broadcast();
        }
      }
      await this.scheduleAlarm();
    });
  }
}
