import { ArrowRight, Clock3, Dices, Flame, Hammer, Trophy, Undo2, X } from 'lucide-react';
import { type CSSProperties, type ReactNode, useEffect, useMemo, useState } from 'react';
import { scoutRules } from '../../shared/cartographers';
import { picksNow } from '../../shared/choices';
import { playerVars } from '../../shared/colors';
import { candyTurns, emptyBag, handSize, isHugeGame, isLargeGame, specialTradeOpen } from '../../shared/engine';
import { setupPieces } from '../../shared/maps/special';
import { candyPickers } from '../../shared/rules';
import { isBotGame } from '../../shared/settings';
import type { DevelopmentType, GameView, Tradable, TradeBag } from '../../shared/types';
import { SEA } from '../art';
import { useMedia } from '../hooks/useMedia';
import type { useRoom } from '../hooks/useRoom';
import { useTurnAlerts } from '../hooks/useTurnAlerts';
import type { BoardMode, PlaceKind, Selection } from './Board';
import BoardViewport from './BoardViewport';
import { santaSpots } from './christmas/santa';
import BoardPick, { useBoardLook } from './game/BoardPick';
import BuildBar from './game/BuildBar';
import { burnSpots } from './game/burn';
import CandyPanel, { picksCandy } from './game/CandyPanel';
import CardFlights from './game/CardFlights';
import { addDiscard, cardsOwed, DiscardPanel, GoldPanel, MonopolyPanel, PlentyPanel } from './game/CornerPanels';
import DecisionTimer from './game/DecisionTimer';
import DevelopmentDialog from './game/DevelopmentDialog';
import DevelopmentHand from './game/DevelopmentHand';
import DiscoveryPanel from './game/DiscoveryPanel';
import EndGame from './game/EndGame';
import GiveTimeButton from './game/GiveTimeButton';
import LeaveDialog from './game/LeaveDialog';
import Milestones from './game/Milestones';
import { PausedNotice, ProposalNotice, StealChooser } from './game/Overlays';
import PlayerPanel from './game/PlayerPanel';
import ResourceFlights, { useLandedView } from './game/ResourceFlights';
import { routeReminder } from './game/routeView';
import SeatDialog from './game/SeatDialog';
import SetupOrder from './game/SetupOrder';
import TablePanel, { type PanelTab } from './game/TablePanel';
import TableToolbar from './game/TableToolbar';
import { useTileTools } from './game/TileTools';
import TimedOutNotice from './game/TimedOutNotice';
import { TradeNotice } from './game/TradeNotice';
import BarbarianTrack from './knights/BarbarianTrack';
import ProgressHand from './knights/ProgressHand';
import { useKnights } from './knights/useKnights';
import NameDialog from './NameDialog';
import ResourceHand from './ResourceHand';
import TradeComposer, { addTradeResource, counterDraft, type TradeDraft } from './TradePanel';
import './game/scouting.css';
import './GameTable.css';
import './game/game.css';
import './game/trade.css';
import './game/own-turn.css';
import './game/phone.css';

/**
 * The special build button for this seat: `ask` while another player's turn is on and you haven't
 * asked yet, `waiting` once you're in line, else null.
 */
function specialBuildState(view: GameView): 'ask' | 'waiting' | null {
  if (view.role !== 'player' || !isLargeGame(view.players.length)) return null;
  if (['lobby', 'pick-board', 'finished', 'setup-settlement', 'setup-road'].includes(view.phase)) return null;
  if (view.turnPlayerId === view.selfId || view.activePlayerId === view.selfId) return null;
  if (view.specialQueue.includes(view.selfId)) return 'waiting';
  return view.specialAsked.includes(view.selfId) ? null : 'ask';
}

/** The special build button's tip: with seven or eight, one bank trade is allowed until your turn. */
const specialBuildTip = (view: GameView) =>
  isHugeGame(view.players.length)
    ? "Build after this turn, with one bank trade until your next turn. You don't have to build."
    : "Build (no trading) after this turn. You don't have to build.";

/** The phone layouts (see phone.css): portrait phones, and landscape screens with little height. */
/** Landscape phones: the turn button moves into the turn line so the build bar keeps its room. */
/** How long before the setup clock runs out a tapped but unconfirmed spot is sent. */
const SETUP_SEND_EARLY_MS = 1200;
const LANDSCAPE_PHONE = '(orientation: landscape) and (max-height: 600px)';
const PHONE_LAYOUT = '(max-width: 720px) and (orientation: portrait), (orientation: landscape) and (max-height: 600px)';

/** Whole seconds until a deadline (never below 0), or null when there is none. */
/** Cards you may hold on a 7: the room's limit, plus 2 for each of your city walls (Cities & Knights). */
const handLimit = (view: GameView) =>
  view.settings.discardLimit +
  2 * (view.ck?.walls.filter(v => view.buildings[v]?.playerId === view.selfId).length ?? 0);

const secondsUntil = (deadline: number | null, clock: number) =>
  deadline === null ? null : Math.max(0, Math.ceil((deadline - clock) / 1000));

/** " · 12s" after an instruction, or nothing without a deadline. */
const countdown = (seconds: number | null) => (seconds === null ? '' : ` · ${seconds}s`);

/** What the current setup step places: a settlement, or a city on maps that start with cities. */
const setupPieceNow = (view: GameView) =>
  setupPieces(view.board.rules)[Math.floor(view.setupIndex / Math.max(1, view.players.length))] ?? 'settlement';

/** Solo test rooms: the seat to show for the candy trains, staying on this one while it has a pick. */
function nextCandySeat(view: GameView): string | undefined {
  const people = candyPickers(view.candyLoad).filter(id => !view.players.find(p => p.id === id)?.bot);
  return people.includes(view.selfId) ? view.selfId : people[0];
}

/** The candy train's line: your pick, or whose it is. */
function candyInstruction(view: GameView, clock: number): string {
  const [mine] = candyTurns(view.candyLoad, view.selfId);
  if (mine) return `Take a card from the candy train${countdown(secondsUntil(mine.deadline, clock))}`;
  const pickers = candyPickers(view.candyLoad);
  const names = pickers.map(id => view.players.find(p => p.id === id)?.name ?? 'Someone');
  if (pickers.length > 1) return `${names.join(', ')} are picking from the candy trains`;
  return `${names[0]} is picking from the candy train${countdown(secondsUntil(view.candyLoad?.[0]?.deadline ?? null, clock))}`;
}

function instructionFor(view: GameView, ownTurn: boolean, clock: number): string {
  const rollIn = secondsUntil(view.rollDeadline, clock);
  const active = view.players.find(p => p.id === view.activePlayerId);
  if (view.pausedAt !== null) return 'Game paused';
  switch (view.phase) {
    case 'finished': {
      const winner = view.players.find(p => p.id === view.winnerId);
      return winner ? `${winner.name} wins!` : 'Game over';
    }
    case 'pick-board':
      return 'Choosing the board…';
    case 'setup-settlement':
      return `Placing ${setupPieceNow(view)}…`;
    case 'setup-road':
      return view.pendingGold[view.selfId] ? 'Choose your starting resources' : 'Placing road…';
    case 'free-roads':
      return view.seafaring ? 'Placing free roads or ships…' : 'Placing free roads…';
    case 'roll':
      return `Roll dice${rollIn === null ? '' : ` · auto ${rollIn}s`}`;
    case 'robber':
      return ownTurn
        ? `Move the robber${view.seafaring ? ' or pirate' : ''}${countdown(secondsUntil(view.robberDeadline, clock))}`
        : `Moving robber${countdown(secondsUntil(view.robberDeadline, clock))}`;
    case 'steal':
      return ownTurn
        ? `Choose whom to steal from${countdown(secondsUntil(view.robberDeadline, clock))}`
        : `Choosing a player${countdown(secondsUntil(view.robberDeadline, clock))}`;
    case 'gift':
      return view.ck?.gifts[view.selfId]
        ? `Choose your Wedding gift${countdown(secondsUntil(view.discardDeadline, clock))}`
        : `Wedding gifts${countdown(secondsUntil(view.discardDeadline, clock))}`;
    case 'place-knight':
      return ownTurn ? 'Place the deserting knight' : 'Placing a knight…';
    case 'discard':
      return view.pendingDiscards[view.selfId]
        ? `Discard${countdown(secondsUntil(view.discardDeadline, clock))}`
        : `Discarding${countdown(secondsUntil(view.discardDeadline, clock))}`;
    case 'gold':
      return view.pendingGold[view.selfId]
        ? `Choose your gold${countdown(secondsUntil(view.goldDeadline, clock))}`
        : `Choosing gold${countdown(secondsUntil(view.goldDeadline, clock))}`;
    case 'eruption':
      return ownTurn ? 'Roll the volcano dice' : `${active?.name} rolls for the volcanoes…`;
    case 'catastrophe': {
      const id = view.pendingBurns[0]?.playerId;
      const who = view.players.find(p => p.id === id)?.name ?? 'Someone';
      const text = id === view.selfId ? 'Choose what burns' : `${who} is choosing what burns`;
      return `${text}${countdown(secondsUntil(view.discardDeadline, clock))}`;
    }
    case 'santa':
      return ownTurn
        ? `Pick a player’s network for Santa${countdown(secondsUntil(view.robberDeadline, clock))}`
        : `${active?.name} is sending Santa${countdown(secondsUntil(view.robberDeadline, clock))}`;
    case 'candy':
      return candyInstruction(view, clock);
    case 'special-build':
      if (!ownTurn) return `${active?.name} is building…`;
      if (!isHugeGame(view.players.length)) return 'Special build: no trading';
      return specialTradeOpen(view, view.activePlayerId, view.selfId)
        ? 'Special build: one bank trade'
        : 'Special build';
    default:
      return ownTurn ? (routeReminder(view) ?? 'Build or trade') : `${active?.name}’s turn`;
  }
}

/** The turn spot's undo button label, when the viewer's latest move is one it offers to take back. */
function undoLabel(view: GameView, ownTurn: boolean, spectator: boolean): string | null {
  const undo = view.undoAvailable;
  if (spectator || !undo || undo.actorId !== view.selfId) return null;
  if (ownTurn && view.phase === 'setup-road') return 'Undo settlement';
  if (ownTurn || !undo.endsTurn) return null;
  return view.phase.startsWith('setup') ? 'Undo placement' : 'Undo end turn';
}

/** The in-game screen. Layout is CSS grid (GameTable.css); pieces live in ./game. */
export default function GameTable({
  room,
  invite,
  home,
  leaving,
  setLeaving,
  signedIn,
  signIn,
  saveName,
}: {
  room: ReturnType<typeof useRoom>;
  invite: () => void;
  home: () => void;
  /** The leave dialog is open. Held by App so the site header's Home button can open it too. */
  leaving: boolean;
  setLeaving: (open: boolean) => void;
  signedIn: boolean;
  /** Open the sign-in dialog; signing in keeps this seat (see afterSignIn in App). */
  signIn: () => void;
  /** Change your name in this room (and on your account, if signed in). */
  saveName: (name: string) => void;
}) {
  const live = room.view!;
  const send = room.send;
  const [mode, setModeState] = useState<BoardMode>(null);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [moveFrom, setMoveFrom] = useState<string | null>(null);
  const [trade, setTrade] = useState<TradeDraft | null>(null);
  const [devKind, setDevKind] = useState<DevelopmentType | null>(null);
  const [discard, setDiscard] = useState<TradeBag>(emptyBag);
  const [endHidden, setEndHidden] = useState(false);
  // The winner may go on building after the game: with the results put away, their table works as on their turn.
  const playingOn = live.phase === 'finished' && live.winnerId === live.selfId && live.role === 'player' && endHidden;
  const view = useMemo<GameView>(
    () => (playingOn ? { ...live, phase: 'build', activePlayerId: live.selfId } : live),
    [live, playingOn],
  );
  const [buying, setBuying] = useState(false);
  /** Host: the seat whose hand-to-bot dialog is open. */
  const [seatPick, setSeatPick] = useState<string | null>(null);
  const [renaming, setRenaming] = useState(false);
  /** Hands and counts without the cards still flying to their owners. */
  const { shown, flights } = useLandedView(view);
  /** Before setup, players other than the host may look at another drawn board. */
  const boardLook = useBoardLook(view, room.boardPeek, room.peekBoard);
  /** Where the robber or pirate was just put, before confirming. */
  const [hexPick, setHexPick] = useState<string | null>(null);
  const [follow, setFollow] = useState(true);
  const [now, setNow] = useState(Date.now());
  // Players on phones start with the chat closed; spectators always have it open (it stands in for a hand).
  const [panel, setPanel] = useState<PanelTab | null>(() =>
    view.role === 'spectator' || !matchMedia(PHONE_LAYOUT).matches ? 'chat' : null,
  );
  const busy = room.pending || room.connection !== 'online';
  const ownTurn = view.activePlayerId === view.selfId;
  const spectator = view.role === 'spectator';
  const paused = view.pausedAt !== null;
  const finished = live.phase === 'finished';
  const self = view.players.find(p => p.id === view.selfId);
  // A 7 would make you discard: the hand's background turns red.
  const overLimit =
    !!self && handSize(shown, { resources: shown.hand, discoveries: self.discoveries }) > handLimit(shown);
  const active = view.players.find(p => p.id === view.activePlayerId);
  const blocked = busy || paused || spectator || !ownTurn;
  // Your seat color marks the table while it waits on you.
  const myMove = ownTurn && !spectator && !finished && view.phase !== 'pick-board';
  useTurnAlerts(live);
  const landscapePhone = useMedia(LANDSCAPE_PHONE);

  const setMode = (next: BoardMode) => {
    setModeState(next);
    setSelected(null);
    setMoveFrom(null);
  };
  const tiles = useTileTools(view, mode, setMode, send, busy);
  const knights = useKnights(view, send, blocked);
  // A knight or wall pick and a build mode replace each other.
  const knightButtons = {
    ...knights.buttons,
    knight: () => {
      setMode(null);
      knights.buttons.knight();
    },
    wall: () => {
      setMode(null);
      knights.buttons.wall();
    },
  };
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, []);
  // biome-ignore lint/correctness/useExhaustiveDependencies: re-checked when someone becomes a spectator.
  useEffect(() => {
    const phone = matchMedia(PHONE_LAYOUT);
    const collapse = () => {
      if (phone.matches && !spectator) setPanel(null);
    };
    collapse();
    phone.addEventListener('change', collapse);
    return () => phone.removeEventListener('change', collapse);
  }, [spectator]);
  // Solo test rooms: switch to whichever seat needs to act.
  useEffect(() => {
    if (!view.testMode || spectator || !follow || busy || view.proposal || view.tradeOffers.length || paused) return;
    const next =
      view.phase === 'discard'
        ? Object.keys(view.pendingDiscards).find(id => (view.pendingDiscards[id] ?? 0) > 0)
        : view.phase === 'catastrophe'
          ? view.pendingBurns[0]?.playerId
          : view.phase === 'gold'
            ? Object.keys(view.pendingGold)[0]
            : view.phase === 'candy'
              ? nextCandySeat(view)
              : view.activePlayerId;
    if (next && next !== view.selfId && !view.players.find(p => p.id === next)?.bot) room.viewAs(next);
  }, [view, follow, busy, room.viewAs, spectator, paused]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset local choices when the seat or phase changes.
  useEffect(() => {
    setModeState(null);
    setSelected(null);
    setMoveFrom(null);
    setDevKind(null);
    setBuying(false);
    setHexPick(null);
    setDiscard(emptyBag());
  }, [view.selfId, view.phase]);
  // A trade draft stays open through rolls and turns, so you can plan one; only a seat change clears it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: reset when the seat changes.
  useEffect(() => setTrade(null), [view.selfId]);
  // A counter draft closes with its offer.
  useEffect(() => {
    if (trade?.counterOf && !view.tradeOffers.some(o => o.id === trade.counterOf)) setTrade(null);
  }, [trade, view.tradeOffers]);
  useEffect(() => {
    if (!finished) setEndHidden(false);
  }, [finished]);
  useEffect(() => {
    if (!selected) return;
    const legal = {
      road: view.legal.roads,
      ship: view.legal.ships,
      city: view.legal.cities,
      settlement: view.legal.settlements,
      relay: view.legal.relays,
      megacity: view.legal.megacities,
      path: view.legal.paths,
      watchtower: view.legal.watchtowers,
    };
    if (!(selected.choices ?? [selected.kind]).some(kind => legal[kind].includes(selected.id))) setSelected(null);
  }, [view.legal, selected]);
  useEffect(() => {
    if (!selected) return;
    const cancel = (event: PointerEvent) => {
      if (!(event.target instanceof Element) || !event.target.closest('.map-confirm, .board-target')) setSelected(null);
    };
    const onEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setSelected(null);
    };
    document.addEventListener('pointerdown', cancel);
    document.addEventListener('keydown', onEscape);
    return () => {
      document.removeEventListener('pointerdown', cancel);
      document.removeEventListener('keydown', onEscape);
    };
  }, [selected]);

  const clock = view.pausedAt ?? now;
  // While others discard or pick gold the turn clock holds, so it shows the time left when it stopped.
  const turnClock = view.turnHeldAt ?? clock;
  const remaining = view.turnDeadline === null ? 0 : Math.max(0, Math.ceil((view.turnDeadline - turnClock) / 1000));

  function place(kind: PlaceKind, id: string) {
    if (blocked) return;
    const setup = view.phase === 'setup-road';
    if (kind === 'road') send({ type: setup ? 'place-road' : 'build-road', edgeId: id });
    else if (kind === 'ship') send({ type: setup ? 'place-ship' : 'build-ship', edgeId: id });
    else if (kind === 'relay') send({ type: 'build-relay', edgeId: id });
    else if (kind === 'path') send({ type: 'build-path', edgeId: id });
    else if (kind === 'watchtower') send({ type: 'build-watchtower', edgeId: id });
    else if (kind === 'megacity') send({ type: 'build-megacity', vertexId: id });
    else
      send({
        type:
          view.phase === 'setup-settlement' ? 'place-settlement' : kind === 'city' ? 'build-city' : 'build-settlement',
        vertexId: id,
      });
    setMode(null);
  }
  function pickVertex(id: string) {
    const kind = view.legal.megacities.includes(id)
      ? 'megacity'
      : view.legal.cities.includes(id)
        ? 'city'
        : 'settlement';
    if (mode) place(kind, id);
    else setSelected({ kind, id });
  }
  /** An edge: a ship to move (or where it goes), or a road or ship, asking which when a coast takes both. */
  function pickEdge(id: string) {
    if (mode === 'move-ship') {
      if (!moveFrom) return setMoveFrom(id);
      send({ type: 'move-ship', from: moveFrom, to: id });
      return setMode(null);
    }
    if (mode === 'relay' || mode === 'path' || mode === 'watchtower') return place(mode, id);
    // Tapping one of your movable ships picks it up, as the Move button would.
    if (view.legal.shipMoves[id]) {
      setSelected(null);
      setModeState('move-ship');
      return setMoveFrom(id);
    }
    const choices: PlaceKind[] = [];
    if (mode !== 'ship' && view.legal.roads.includes(id)) choices.push('road');
    if (mode !== 'road' && view.legal.ships.includes(id)) choices.push('ship');
    if (!mode && view.legal.relays.includes(id)) choices.push('relay');
    if (!mode && view.legal.paths.includes(id)) choices.push('path');
    if (!mode && view.legal.watchtowers.includes(id)) choices.push('watchtower');
    if (!choices.length) return;
    if (mode && choices.length === 1) return place(choices[0]!, id);
    setSelected({ kind: choices[0]!, id, ...(choices.length > 1 ? { choices } : {}) });
  }
  // A setup spot tapped but not confirmed is placed just before the clock runs out, so a bot doesn't pick another.
  const setup = view.phase === 'setup-settlement' || view.phase === 'setup-road';
  const lastMoment = view.turnDeadline !== null && view.turnDeadline - clock < SETUP_SEND_EARLY_MS;
  // biome-ignore lint/correctness/useExhaustiveDependencies: place reads the same view this checks.
  useEffect(() => {
    if (setup && lastMoment && selected && !blocked) place(selected.kind, selected.id);
  }, [setup, lastMoment, selected, blocked]);

  const discarding = cardsOwed(view) > 0 && !paused;
  const choosingGold = picksNow(view, view.selfId) && !paused;
  const inCorner = (kind: DevelopmentType | null) => kind === 'year-of-plenty' || kind === 'monopoly';
  /** A card in your hand: set aside for a discard on a 7, otherwise added to a trade. */
  function tapCard(resource: Tradable) {
    if (discarding) return setDiscard(bag => addDiscard(bag, resource, view));
    // Building only, except one bank trade between turns with seven or eight players.
    if (view.phase === 'special-build' && !specialTradeOpen(view, view.activePlayerId, view.selfId)) return;
    setDevKind(kind => (inCorner(kind) ? null : kind));
    setTrade(previous => addTradeResource(previous, resource, view));
  }
  /** A development stack: corner panels replace an open trade; the rest open a confirm popup. */
  function openCard(kind: DevelopmentType) {
    if (inCorner(kind)) setTrade(null);
    setDevKind(kind);
  }
  /** The board's corner holds one panel: a discard first, then a card being played, then a trade. */
  function cornerPanel(): ReactNode {
    const close = () => setDevKind(null);
    if (discarding)
      return <DiscardPanel key={view.selfId} view={view} bag={discard} setBag={setDiscard} busy={busy} send={send} />;
    if (tiles.panel) return tiles.panel;
    if (knights.panel) return knights.panel;
    if (picksCandy(view) && !paused)
      return <CandyPanel key={view.selfId} view={view} busy={busy} send={send} clock={clock} />;
    if (choosingGold)
      return (
        <GoldPanel
          key={view.selfId}
          view={view}
          busy={busy}
          send={send}
          secondsLeft={secondsUntil(view.goldDeadline, clock)}
        />
      );
    if (buying && self)
      return (
        <DiscoveryPanel
          view={view}
          discoveries={self.discoveries}
          busy={busy}
          send={send}
          close={() => setBuying(false)}
        />
      );
    if (devKind === 'year-of-plenty') return <PlentyPanel view={view} busy={busy} send={send} close={close} />;
    if (devKind === 'monopoly') return <MonopolyPanel view={view} busy={busy} send={send} close={close} />;
    if (!trade) return null;
    return (
      <TradeComposer
        view={view}
        bankOnly={playingOn}
        draft={trade}
        setDraft={setTrade}
        busy={busy}
        send={send}
        close={() => setTrade(null)}
      />
    );
  }

  let turnAction: ReactNode = null;
  if (ownTurn && view.phase === 'roll')
    turnAction = (
      <button className="button primary turn-action" disabled={blocked} onClick={() => send({ type: 'roll' })}>
        <Dices size={19} />
        <span>Roll dice</span>
      </button>
    );
  if (ownTurn && view.phase === 'build' && !playingOn)
    turnAction = (
      <button className="button primary turn-action" disabled={blocked} onClick={() => send({ type: 'end-turn' })}>
        <span>End turn</span>
        <ArrowRight size={18} />
      </button>
    );
  if (ownTurn && view.phase === 'eruption')
    turnAction = (
      <button
        className="button turn-action volcano-roll"
        disabled={blocked}
        onClick={() => send({ type: 'roll-volcanoes' })}
      >
        <Flame size={19} />
        <span>Roll volcanoes</span>
      </button>
    );
  if (ownTurn && view.phase === 'special-build')
    turnAction = (
      <button className="button primary turn-action" disabled={blocked} onClick={() => send({ type: 'end-turn' })}>
        <span>Done building</span>
        <ArrowRight size={18} />
      </button>
    );
  if (ownTurn && view.phase === 'free-roads')
    turnAction = (
      <button
        className="button secondary turn-action"
        disabled={blocked}
        onClick={() => send({ type: 'finish-free-roads' })}
      >
        Finish roads
      </button>
    );
  // Five or more players: during someone else's turn, ask to build when it ends (once per turn).
  const special = specialBuildState(view);
  if (!ownTurn && special === 'ask')
    turnAction = (
      <button
        className="button secondary turn-action"
        disabled={busy || paused}
        data-tip={specialBuildTip(view)}
        onClick={() => send({ type: 'request-special-build' })}
      >
        <Hammer size={18} />
        <span>Special build</span>
      </button>
    );
  if (!ownTurn && special === 'waiting')
    turnAction = (
      <button
        className="button secondary turn-action"
        disabled={busy || paused}
        aria-label={`Cancel special build, number ${view.specialQueue.indexOf(view.selfId) + 1} in line`}
        onClick={() => send({ type: 'cancel-special-build' })}
      >
        <X size={18} />
        <span>In line ({view.specialQueue.indexOf(view.selfId) + 1}) · Cancel</span>
      </button>
    );
  // Right after ending your turn or a setup step, or with a starting settlement down, the same spot
  // offers to take it back (one other person agrees, as for any undo).
  const label = undoLabel(view, ownTurn, spectator);
  if (label)
    turnAction = (
      <button
        className="button secondary turn-action"
        disabled={busy || paused || (!!view.proposal && !view.proposal.rejected.length)}
        onClick={() => send({ type: 'propose', kind: 'undo' })}
      >
        <Undo2 size={18} />
        <span>{label}</span>
      </button>
    );
  if (finished && endHidden)
    turnAction = (
      <button className="button primary turn-action" onClick={() => setEndHidden(false)}>
        <Trophy size={18} />
        <span>Results</span>
      </button>
    );

  return (
    <main
      className={`game-table${spectator ? ' spectating' : ''}${myMove ? ' own-turn' : ''}`}
      style={playerVars(self?.color, 'self') as CSSProperties}
    >
      <TableToolbar
        view={view}
        connection={room.connection}
        busy={busy}
        follow={follow}
        setFollow={setFollow}
        viewAs={room.viewAs}
        send={send}
        toggleChat={() => setPanel(panel ? null : 'chat')}
        invite={invite}
        leave={() => setLeaving(true)}
        home={() => (!spectator && isBotGame(view) ? setLeaving(true) : home())}
        signIn={signedIn || view.testMode ? undefined : signIn}
      />
      <PlayerPanel view={shown} online={room.online} pickSeat={setSeatPick} rename={() => setRenaming(true)} />
      <ResourceFlights view={view} {...flights} />
      <CardFlights view={view} />
      <BoardViewport
        view={boardLook.view}
        mode={view.phase === 'robber' ? 'robber' : (knights.mode ?? mode)}
        disabled={blocked}
        selected={selected}
        moveFrom={moveFrom}
        onConfirm={kind => selected && place(kind, selected.id)}
        onVertex={pickVertex}
        onEdge={pickEdge}
        corner={cornerPanel()}
        onHex={setHexPick}
        hexPick={hexPick}
        tiles={busy ? null : (knights.tiles ?? tiles.picking)}
        spots={busy ? null : (knights.spots ?? burnSpots(view, send) ?? santaSpots(view, send))}
        onKnight={knights.onKnight}
        onChart={tiles.startChart}
        onHexConfirm={confirm => {
          // A fog tile you can peek at is a peek; anything else is where the robber or pirate goes.
          const peek = !!hexPick && view.legal.peekHexes.includes(hexPick) && view.phase !== 'robber';
          if (confirm && hexPick)
            send(peek ? { type: 'peek-fog', hexId: hexPick } : { type: 'move-robber', hexId: hexPick });
          if (peek) setMode(null);
          setHexPick(null);
        }}
      >
        <DecisionTimer view={view} now={clock} />
        <BarbarianTrack view={view} />
        <TimedOutNotice view={live} busy={busy} send={send} />
        <ProposalNotice view={view} busy={busy} send={send} />
        <SetupOrder view={view} />
        <Milestones view={live} />
        {view.phase === 'eruption' && (
          <div className="eruption-banner" role="alert">
            <Flame size={20} />
            Volcano eruption
          </div>
        )}
        {!trade?.counterOf && (
          <TradeNotice view={view} busy={busy} now={now} send={send} counter={offer => setTrade(counterDraft(offer))} />
        )}
        {paused && !view.proposal && <PausedNotice />}
        {view.phase === 'steal' && ownTurn && <StealChooser view={view} blocked={blocked} send={send} />}
        {finished && !endHidden && (
          <EndGame view={view} busy={busy} send={send} leave={() => setLeaving(true)} hide={() => setEndHidden(true)} />
        )}
      </BoardViewport>
      <div className="table-turn">
        <span
          className={`turn-owner${active && !spectator ? ' has-color' : ''}`}
          style={active ? (playerVars(active.color) as CSSProperties) : undefined}
        >
          {spectator ? 'Spectating' : playingOn ? 'Game over' : ownTurn ? 'Your turn' : active?.name}
        </span>
        <span className="turn-instruction" role="status">
          {playingOn ? 'You won. Keep building if you like' : instructionFor(view, ownTurn, clock)}
        </span>
        <span
          className={`turn-clock ${view.turnExpired ? 'expired' : ''}`}
          role="timer"
          aria-label={`Turn time remaining ${remaining} seconds`}
        >
          <Clock3 size={15} />
          {Math.floor(remaining / 60)}:{String(remaining % 60).padStart(2, '0')}
        </span>
        <GiveTimeButton view={view} busy={busy} send={send} />
        {landscapePhone && turnAction}
      </div>
      {/* Spectators have no hand: the chat takes its place (see .spectating). */}
      {!spectator && (
        <section
          className={`table-hand${overLimit ? ' over-limit' : ''}`}
          aria-label="Your hand"
          title={overLimit ? `Over ${view.settings.discardLimit} cards: a 7 makes you discard half` : undefined}
        >
          <ResourceHand hand={shown.hand} playerName={self?.name} compact onSelect={tapCard} disabled={busy || paused}>
            {view.development.length > 0 && <DevelopmentHand view={view} open={openCard} />}
            {!!view.ck?.hand.length && <ProgressHand view={view} open={knights.openCard} />}
            {!!self?.discoveries && (
              <button
                type="button"
                className="discovery-count"
                aria-label={`${self.discoveries} discoveries`}
                data-tip="Discoveries from jungles. Each pays one resource of a development card. Tap to trade or discard one, where the room allows it."
                disabled={busy || paused}
                onClick={() => tapCard('discovery')}
              >
                <SEA.DiscoveryIcon size={22} />
                {self.discoveries}
              </button>
            )}
          </ResourceHand>
        </section>
      )}
      <div
        className={`table-actions${view.seafaring ? ' sea' : ''}${view.cartographers ? ' cartographers' : ''}${view.cartographers && scoutRules(view) ? ' scouting' : ''}${view.ck ? ' knights' : ''}`}
      >
        <BoardPick view={view} busy={busy} send={send} looking={boardLook.board} look={boardLook.look} />
        {!spectator && self && !view.boardPick && (
          <div className="build-buttons">
            <BuildBar
              view={view}
              self={self}
              blocked={blocked}
              mode={mode}
              setMode={setMode}
              send={send}
              buyWithDiscoveries={() => {
                setTrade(null);
                setBuying(true);
              }}
              knights={knightButtons}
            />
          </div>
        )}
        {!landscapePhone && turnAction}
      </div>
      <TablePanel view={view} busy={busy} send={send} panel={panel} setPanel={setPanel} />
      {(devKind === 'knight' || devKind === 'road-building' || devKind === 'victory-point') && (
        <DevelopmentDialog view={view} kind={devKind} busy={busy} send={send} close={() => setDevKind(null)} />
      )}
      {seatPick && (
        <SeatDialog view={view} playerId={seatPick} busy={busy} send={send} close={() => setSeatPick(null)} />
      )}
      {renaming && <NameDialog view={view} busy={busy} save={saveName} close={() => setRenaming(false)} />}
      {leaving && (
        <LeaveDialog
          view={live}
          busy={busy}
          signedIn={signedIn}
          close={() => setLeaving(false)}
          saveForLater={home}
          leave={() => {
            setLeaving(false);
            send({ type: 'leave' });
          }}
        />
      )}
    </main>
  );
}
