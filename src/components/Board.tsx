import { type CSSProperties, type ReactElement, useEffect, useId, useState } from 'react';
import { isPath, scoutRules } from '../../shared/cartographers';
import { playerColor } from '../../shared/colors';
import { allPieces } from '../../shared/crossings';
import { setupSites } from '../../shared/maps/special';
import type { GameLog, GameView } from '../../shared/types';
import {
  ArtDefs,
  BuildingPiece,
  CARTOGRAPHERS,
  Lookout,
  MegacityPiece,
  Path,
  ROAD_INSET,
  Road,
  SEA,
  SeaDecorations,
  type StationProps,
  TERRAIN,
  trainInFront,
  Watchtower,
} from '../art';
import { sinceLatestRoll, useFreshLog } from '../hooks/useFreshLog';
import { boardFrame, cameraViewBox } from '../lib/boardCamera';
import { hexPoints } from '../lib/geometry';
import BoardScene, { type Drift, SceneFigures } from './BoardScene';
import { paidTiles } from './christmas/paidTiles';
import { ConfirmCard, HexConfirm, keyboardActivate } from './game/BoardConfirm';
import BoardDice from './game/BoardDice';
import BoardEffects, { risingSettlements, volcanoRumbles } from './game/BoardEffects';
import CandyTrains, { boardTracks } from './game/CandyTrains';
import { GroupGlow, type GroupPick, GroupTargets } from './game/GroupTargets';
import { viewerZones } from './game/routeView';
import ShipPieces from './game/ShipPieces';
import { pieceEnds } from './game/sharedEdges';
import { CornerMark, EdgeMark } from './game/TargetMarks';
import TileTargets, { ChartTaps, type TilePicking } from './game/TileTargets';
import { KnightPieces, KnightWalls, type SpotPicking, SpotTargets } from './knights/KnightPieces';
import RouteZones from './RouteZones';
import './Board.css';

export type PlaceKind = 'road' | 'ship' | 'settlement' | 'city' | 'relay' | 'megacity' | 'path' | 'watchtower';
export type BoardMode = PlaceKind | 'robber' | 'move-ship' | 'peek' | 'chart' | 'split' | 'knights' | null;
/** What a tap on a corner places. */
export function vertexPiece(view: GameView, vertexId: string): 'settlement' | 'city' | 'megacity' {
  if (view.legal.megacities.includes(vertexId)) return 'megacity';
  return view.legal.cities.includes(vertexId) ? 'city' : 'settlement';
}
/** Pieces that go on an edge. */
export const isEdgeKind = (kind: PlaceKind) => kind !== 'settlement' && kind !== 'city' && kind !== 'megacity';
/** A picked spot waiting for confirmation. `choices` lists both pieces when a coastal edge takes either. */
export interface Selection {
  kind: PlaceKind;
  id: string;
  choices?: PlaceKind[];
}

export interface BoardProps {
  view: GameView;
  mode: BoardMode;
  onVertex: (id: string) => void;
  onEdge: (id: string) => void;
  onHex: (id: string) => void;
  disabled?: boolean;
  camera?: { x: number; y: number; zoom: number };
  selected?: Selection | null;
  onConfirm?: (kind: PlaceKind) => void;
  /** While moving a ship: that ship, once picked. */
  moveFrom?: string | null;
  /** The tile the robber or pirate was just moved to, or a fog tile to peek at, waiting for confirm or cancel. */
  hexPick?: string | null;
  onHexConfirm?: (confirm: boolean) => void;
  /** Cartographers: tiles the chart or split tool can pick, and the one picked. */
  tiles?: TilePicking | null;
  /** With no tool picked: a tap on a tile you can chart starts charting it. */
  onChart?: (hexId: string) => void;
  /** Cities & Knights: corners and edges a move or card is picking (mode 'knights'). */
  spots?: SpotPicking | null;
  /** Cities & Knights: a tap on one of your knights that can act. */
  onKnight?: (vertexId: string) => void;
}

/** Phases where pieces can be bought: your turn, or your slot in the special build phase. */
const buildingPhase = (view: GameView) => view.phase === 'build' || view.phase === 'special-build';

/** Icebergs that drifted on the latest roll (see sinceLatestRoll). */
function icebergDrifts(rolled: GameLog[]): Drift[] {
  const drifts: Drift[] = [];
  for (const entry of rolled) {
    const event = entry.event;
    if (event?.kind !== 'iceberg') continue;
    drifts.push({ id: entry.id, from: event.hexId, to: event.toHexId ?? event.hexId, die: event.die });
  }
  return drifts;
}

type StationArt = (props: StationProps & { turn?: number }) => ReactElement;
/** Art of the pieces a road edge can hold besides a plain road. */
const STATION_ART = { 'relay station': CARTOGRAPHERS.Relay, lookout: Lookout, watchtower: Watchtower, path: Path };

/** What a player's road edge holds. */
function roadKind(view: GameView, edgeId: string, owner: string): keyof typeof STATION_ART | 'road' {
  if (isPath(view, owner, edgeId)) return 'path';
  if (view.roads[edgeId] !== owner) return 'road';
  if (view.watchtowers.includes(edgeId)) return 'watchtower';
  return view.relays.includes(edgeId) ? stationName(view) : 'road';
}

/** Edges to highlight for the current phase and mode. */
function edgeTargetsFor(view: GameView, mode: BoardMode, moveFrom: string | null | undefined): string[] {
  const { legal } = view;
  if (mode === 'move-ship') return moveFrom ? (legal.shipMoves[moveFrom] ?? []) : Object.keys(legal.shipMoves);
  if (mode === 'road') return legal.roads;
  if (mode === 'ship') return legal.ships;
  if (mode === 'relay') return legal.relays;
  if (mode === 'path') return legal.paths;
  if (mode === 'watchtower') return legal.watchtowers;
  const linking = view.phase === 'setup-road' || view.phase === 'free-roads';
  // Relay station and path spots are road spots too, so a tap there asks which to build.
  if (mode === null && (linking || buildingPhase(view)))
    return [...legal.roads, ...legal.ships, ...legal.relays, ...legal.paths, ...legal.watchtowers];
  return [];
}

/** What a tap on a corner target builds, for its label. */
function vertexAction(view: GameView, vertexId: string): string {
  const piece = vertexPiece(view, vertexId);
  return piece === 'city' && view.buildings[vertexId] ? 'Upgrade to city' : `Build ${piece}`;
}

/** What this room calls the relay station piece. */
const stationName = (view: GameView) => (scoutRules(view) ? 'lookout' : 'relay station');

function hintFor(
  view: GameView,
  mode: BoardMode,
  hexes: number,
  edges: number,
  moveFrom: string | null | undefined,
): string {
  if (mode === 'chart') return 'Choose a tile to chart';
  if (mode === 'split') return 'Choose a tile to split';
  if (mode === 'peek') return 'Choose a fog tile to peek at';
  if (hexes) return view.seafaring ? 'Choose a tile for the robber or the pirate' : 'Choose a tile for the robber';
  if (mode === 'move-ship') return moveFrom ? 'Choose where the ship goes' : 'Choose a ship to move';
  if (mode === 'relay') return `Place your ${stationName(view)}`;
  if (mode === 'path') return 'Place your path';
  if (mode === 'watchtower') return 'Choose a lookout to upgrade';
  if (edges) return mode === 'ship' ? 'Place your ship' : 'Place your road';
  if (mode === 'megacity') return 'Choose a city to make a megacity';
  return mode === 'city' && view.phase !== 'setup-settlement'
    ? 'Choose a settlement to upgrade'
    : 'Choose a highlighted corner';
}

/** Interactive board: art comes from BoardScene and src/art; this file owns targets, clicks, and the camera. */
export default function Board({
  view,
  mode,
  onVertex,
  onEdge,
  onHex,
  disabled = false,
  camera = { x: 0, y: 0, zoom: 1 },
  selected,
  onConfirm,
  moveFrom,
  hexPick = null,
  onHexConfirm,
  tiles = null,
  onChart,
  spots = null,
  onKnight,
}: BoardProps) {
  const uid = useId().replace(/:/g, '');
  // A tapped network (Santa's pick) waiting for its confirm; any new phase drops it.
  const [groupPick, setGroupPick] = useState<GroupPick | null>(null);
  // biome-ignore lint/correctness/useExhaustiveDependencies: the phase is the trigger, not a value read.
  useEffect(() => setGroupPick(null), [view.phase]);
  const groups = spots?.groups && !disabled ? spots.groups : null;
  const picked = hexPick ? view.board.hexes.find(h => h.id === hexPick) : undefined;
  // A tile picked by a tool that confirms on the board (the chart tool) gets its card above it.
  const tileConfirm = tiles?.confirm && tiles.picked ? view.board.hexes.find(h => h.id === tiles.picked) : undefined;
  // A fog tile picked to peek at moves no piece.
  const pickedPiece = !picked
    ? null
    : picked.terrain === 'fog'
      ? 'peek'
      : picked.terrain === 'sea'
        ? 'pirate'
        : 'robber';
  const frame = boardFrame(view.board.hexes);
  const fresh = useFreshLog(view.log);
  const rolled = sinceLatestRoll(fresh);
  const rising = risingSettlements(rolled);
  const vertices = new Map(view.board.vertices.map(vertex => [vertex.id, vertex]));
  const edges = new Map(view.board.edges.map(edge => [edge.id, edge]));
  const mega = (vertexId: string) => view.megacities.includes(vertexId);
  const playerName = (id: string) => view.players.find(player => player.id === id)?.name;
  const color = (playerId: string) => playerColor(view.players.find(player => player.id === playerId)?.color).fill;
  const selfColor = view.players.find(player => player.id === view.selfId)?.color;
  const settingUp = view.phase === 'setup-settlement';
  const direct = mode === null && buildingPhase(view);
  const robberMode = view.phase === 'robber' || mode === 'robber';
  // With no tool picked, fog tiles you can peek at are tappable too.
  const peeking = mode === 'peek' || (direct && !robberMode);
  const vertexTargets = new Set(
    disabled
      ? []
      : direct
        ? [...view.legal.cities, ...view.legal.settlements, ...view.legal.megacities]
        : mode === 'city'
          ? view.legal.cities
          : mode === 'megacity'
            ? view.legal.megacities
            : mode === 'settlement'
              ? view.legal.settlements
              : settingUp
                ? setupSites(view.legal)
                : [],
  );
  const edgeTargets = new Set(disabled ? [] : edgeTargetsFor(view, mode, moveFrom));
  const hexTargets = new Set(disabled ? [] : peeking ? view.legal.peekHexes : robberMode ? view.legal.robberHexes : []);
  const edgeEnds = (edgeId: string) => {
    const edge = edges.get(edgeId)!;
    return [vertices.get(edge.a)!, vertices.get(edge.b)!] as const;
  };
  /** Roads the candy rails cross get a level crossing. */
  const trainRoads = () =>
    allPieces(view, 'road').map(([edgeId, owner]) => {
      const [from, to] = edgeEnds(edgeId);
      return { from, to, color: color(owner) };
    });
  const edgeLabel = (edgeId: string) => {
    if (mode === 'move-ship') return moveFrom ? `Move ship to ${edgeId}` : `Move the ship at ${edgeId}`;
    if (mode === 'path') return `Build path at ${edgeId}`;
    if (view.legal.watchtowers.includes(edgeId)) return `Upgrade to watchtower at ${edgeId}`;
    if (mode === 'relay') return `Build ${stationName(view)} at ${edgeId}`;
    if (!mode && view.legal.relays.includes(edgeId)) return `Build ${stationName(view)} at ${edgeId}`;
    const road = view.legal.roads.includes(edgeId) && mode !== 'ship';
    const ship = view.legal.ships.includes(edgeId) && mode !== 'road';
    return `${road && ship ? 'Build road or ship' : ship ? 'Build ship' : 'Build road'} at ${edgeId}`;
  };
  const middle = (edgeId: string) => {
    const [a, b] = edgeEnds(edgeId);
    return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
  };
  const selectedPoint = selected ? (isEdgeKind(selected.kind) ? middle(selected.id) : vertices.get(selected.id)) : null;
  const choices = selected?.choices ?? (selected ? [selected.kind] : []);
  const pickable =
    (tiles?.hexes.length ?? 0) + (spots ? spots.vertices.length + spots.edges.length + (spots.groups?.length ?? 0) : 0);
  const hasTargets = vertexTargets.size + edgeTargets.size + hexTargets.size + pickable > 0;
  const showHint = hasTargets && (!direct || mode === 'move-ship') && !selected && !tiles?.picked;
  const tracks = boardTracks(view.board, view.candyLoad);
  // Buildings sorted back to front; the candy cars pass in front of those whose rails run below them.
  // Towers stand among them at the middle of their road.
  /** Every ship, or the ones on one edge. */
  const ships = (only?: string) => (
    <ShipPieces
      key={only}
      view={view}
      mode={mode}
      disabled={disabled}
      picked={moveFrom}
      ends={edgeEnds}
      color={color}
      playerName={playerName}
      onShip={onEdge}
      only={only}
      through={edgeTargets}
    />
  );
  // With trains, ships stand among the pieces too: a tunnel at the coast is behind a ship below it.
  const shipEdges = tracks.length ? [...new Set(allPieces(view, 'ship').map(([id]) => id))] : [];
  const standing: [string, { x: number; y: number }][] = [
    ...shipEdges.map((id): [string, { x: number; y: number }] => [id, middle(id)]),
    ...Object.keys(view.buildings).map((id): [string, { x: number; y: number }] => [id, vertices.get(id)!]),
    ...view.relays.map((id): [string, { x: number; y: number }] => [id, middle(id)]),
  ].sort(([, a], [, b]) => a.y - b.y);
  const behindTrain = standing.filter(([, at]) => tracks.length > 0 && trainInFront(tracks, at));
  const inFront = standing.filter(entry => !behindTrain.includes(entry));
  /** One building at its corner, or one tower on its road. */
  const renderStanding = ([id]: [string, unknown]) =>
    view.buildings[id]
      ? renderBuilding([id, view.buildings[id]])
      : view.relays.includes(id)
        ? renderTower(id)
        : ships(id);
  /** A lookout, watchtower, or relay station, over its road (drawn with the roads, under the rails). */
  const renderTower = (edgeId: string) => {
    const owner = view.roads[edgeId]!;
    const kind = roadKind(view, edgeId, owner);
    if (kind === 'road') return null;
    const [a, b] = edgeEnds(edgeId);
    const Station: StationArt = STATION_ART[kind];
    return (
      <g key={edgeId} className="board-road" aria-hidden="true">
        <title>{`${playerName(owner)}'s ${kind}`}</title>
        <Station
          from={a}
          to={b}
          color={color(owner)}
          inset={ROAD_INSET}
          style={view.settings.pieceStyle}
          part="tower"
        />
      </g>
    );
  };
  /** One settlement, city, or megacity at its corner. */
  const renderBuilding = ([vertexId, building]: [string, GameView['buildings'][string]]) => {
    const vertex = vertices.get(vertexId)!;
    const rise = rising.get(vertexId);
    return (
      <g
        key={vertexId}
        transform={`translate(${vertex.x} ${vertex.y - 3})`}
        className={rise === undefined ? undefined : 'eruption-rise'}
        style={rise === undefined ? undefined : { animationDelay: `${rise}s` }}
      >
        <title>
          {playerName(building.playerId)}&apos;s {mega(vertexId) ? 'megacity' : building.kind}
        </title>
        {mega(vertexId) ? (
          <MegacityPiece color={color(building.playerId)} style={view.settings.pieceStyle} />
        ) : (
          <BuildingPiece
            color={color(building.playerId)}
            city={building.kind === 'city'}
            style={view.settings.pieceStyle}
          />
        )}
      </g>
    );
  };
  return (
    <div className={`board-frame${hasTargets ? ' board-has-targets' : ''}`}>
      <svg
        className={`board-svg${selfColor === 'white' ? ' board-light-seat' : ''}`}
        style={{ '--target-color': color(view.selfId) } as CSSProperties}
        viewBox={cameraViewBox(camera, frame)}
        data-frame={`${frame.x} ${frame.y} ${frame.width} ${frame.height}`}
        role="group"
        aria-label="Island game board. Highlighted locations are legal moves."
      >
        <title>Islanders board</title>
        <defs>
          <ArtDefs uid={uid} />
          <SEA.Defs uid={uid} />
          <clipPath id={`${uid}-sea-clip`}>
            <rect x={frame.x} y={frame.y} width={frame.width} height={frame.height} rx="18" />
          </clipPath>
        </defs>
        <g clipPath={`url(#${uid}-sea-clip)`}>
          <BoardScene
            uid={uid}
            board={view.board}
            frame={frame}
            robber={pickedPiece === 'robber' ? picked!.id : view.robber}
            pirate={pickedPiece === 'pirate' ? picked!.id : view.pirate}
            showClosed={view.phase === 'setup-settlement'}
            drifts={icebergDrifts(rolled)}
            rumbles={volcanoRumbles(view, rolled)}
            northPole={view.northPole}
            paid={paidTiles(view, rolled)}
            peeks={view.fogPeeks}
            figuresLater
          />
          <RouteZones zones={viewerZones(view)} />
          {groups && (
            <GroupGlow view={view} groups={groups} picked={groupPick} vertices={vertices} edgeEnds={edgeEnds} />
          )}
          {allPieces(view, 'road').map(([edgeId, owner]) => {
            const kind = roadKind(view, edgeId, owner);
            // Paths share the middle of an edge, dash by dash; other crossing pieces sit side by side.
            const [a, b] = kind === 'path' ? edgeEnds(edgeId) : pieceEnds(view, edgeId, owner, edgeEnds(edgeId));
            const sharers = view.paths[edgeId];
            const turn = sharers && sharers.length > 1 ? sharers.indexOf(owner) : undefined;
            const Station: StationArt | null = kind === 'road' ? null : STATION_ART[kind];
            const name = `${playerName(owner)}'s ${kind}`;
            return (
              <g key={`${edgeId}:${owner}`} className="board-road" aria-label={name}>
                <title>{name}</title>
                {Station ? (
                  <Station from={a} to={b} color={color(owner)} inset={ROAD_INSET} turn={turn} part="bar" />
                ) : (
                  <Road from={a} to={b} color={color(owner)} />
                )}
              </g>
            );
          })}
          {direct && !disabled && onChart && <ChartTaps view={view} onChart={onChart} />}
          {!tracks.length && ships()}
          <CandyTrains tracks={tracks} roads={trainRoads()} layer="rails" />
          {view.board.hexes
            .filter(hex => hexTargets.has(hex.id))
            .map(hex => {
              const pirate = hex.terrain === 'sea';
              return (
                <g
                  key={hex.id}
                  className={`board-target board-hex-target${pirate ? ' board-sea-target' : ''}${hexPick === hex.id ? ' board-target-selected' : ''}`}
                  role="button"
                  tabIndex={0}
                  aria-label={
                    peeking
                      ? `Peek at the fog tile ${hex.id}`
                      : `Move ${pirate ? 'pirate' : 'robber'} to ${TERRAIN[hex.terrain].name}${hex.number ? `, number ${hex.number}` : ''}`
                  }
                  onClick={() => onHex(hex.id)}
                  onKeyDown={event => keyboardActivate(event, () => onHex(hex.id))}
                  transform={`translate(${hex.x} ${hex.y})`}
                >
                  <polygon
                    points={hexPoints(52)}
                    fill="transparent"
                    stroke="#fff5d7"
                    strokeWidth="2.5"
                    strokeDasharray={pirate ? '2 5' : '5 4'}
                  />
                </g>
              );
            })}
          {[...edgeTargets].map(edgeId => {
            const [a, b] = edgeEnds(edgeId);
            const seaOnly = !view.legal.roads.includes(edgeId) && mode !== 'road';
            return (
              <g
                key={edgeId}
                className={`board-target board-road-target${selected?.id === edgeId ? ' board-target-selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={edgeLabel(edgeId)}
                onClick={() => onEdge(edgeId)}
                onKeyDown={event => keyboardActivate(event, () => onEdge(edgeId))}
              >
                <EdgeMark a={a} b={b} dash={seaOnly ? '1 6' : '2 5'} still={selected?.id === edgeId} />
              </g>
            );
          })}
          <KnightWalls view={view} vertices={vertices} color={color} />
          {behindTrain.map(renderStanding)}
          <CandyTrains tracks={tracks} layer="cars" pieces={standing.map(([, at]) => at)} />
          {inFront.map(renderStanding)}
          <KnightPieces
            view={view}
            vertices={vertices}
            color={color}
            playerName={playerName}
            onKnight={mode === null ? onKnight : undefined}
            disabled={disabled}
          />
          <SceneFigures
            board={view.board}
            robber={pickedPiece === 'robber' ? picked!.id : view.robber}
            northPole={view.northPole}
          />
          {tiles && <TileTargets view={view} tiles={tiles} />}
          {spots && !disabled && <SpotTargets spots={spots} vertices={vertices} edgeEnds={edgeEnds} />}
          {spots && groups && (
            <GroupTargets
              spots={spots}
              groups={groups}
              picked={groupPick}
              onPicked={setGroupPick}
              vertices={vertices}
              edgeEnds={edgeEnds}
            />
          )}
          <BoardEffects view={view} rolled={rolled} vertices={vertices} frame={frame} uid={uid} playerColor={color} />
          {[...vertexTargets].map(vertexId => {
            const vertex = vertices.get(vertexId)!;
            return (
              <g
                key={vertexId}
                className={`board-target board-vertex-target${selected?.id === vertexId ? ' board-target-selected' : ''}`}
                role="button"
                tabIndex={0}
                aria-label={`${vertexAction(view, vertexId)} at ${vertexId}`}
                onClick={() => onVertex(vertexId)}
                onKeyDown={event => keyboardActivate(event, () => onVertex(vertexId))}
                transform={`translate(${vertex.x} ${vertex.y})`}
              >
                <circle r="17" fill="transparent" className="board-hit-area" />
                {/* Pieces that can be upgraded stay clickable but unmarked: the piece itself is the target. */}
                {!view.buildings[vertexId] && <CornerMark />}
              </g>
            );
          })}
          <SeaDecorations frame={frame} />
        </g>
        {/* Outside the sea clip, so a card by the board's edge is never cut off. */}
        {picked && pickedPiece && onHexConfirm && (
          <HexConfirm at={picked} piece={pickedPiece} onConfirm={onHexConfirm} />
        )}
        {tileConfirm && tiles?.confirm && (
          <HexConfirm at={tileConfirm} piece="chart" text={tiles.confirm.text} onConfirm={tiles.confirm.onConfirm} />
        )}
        {selected && selectedPoint && (
          <ConfirmCard
            at={selectedPoint}
            choices={choices}
            view={view}
            color={color(view.selfId)}
            onConfirm={onConfirm}
          />
        )}
      </svg>
      <BoardDice view={view} />
      {showHint && (
        <div className="board-placement-hint" role="status">
          <span />
          {spots?.hint ?? hintFor(view, mode, hexTargets.size, edgeTargets.size, moveFrom)}
        </div>
      )}
    </div>
  );
}
