import { Bot, ChevronDown, ChevronUp, Flag, Hourglass, Route, WifiOff } from 'lucide-react';
import { type CSSProperties, useState } from 'react';
import { playerVars } from '../../../shared/colors';
import { activeStrength, type KnightsView, TRACK_INFO, TRACKS } from '../../../shared/knights';
import { DISCOVERY_RULES, shownDiscardLimit } from '../../../shared/settings';
import { COMMODITIES, type Commodity, type GameView, type Resource } from '../../../shared/types';
import { KNIGHTS, ResourceIcon, SEA } from '../../art';
import { cardStyle, RESOURCE_LABELS } from '../ResourceHand';
import { CardCount, KnightIcon } from './icons';
import { canHandSeat } from './SeatDialog';
import { resourcesIn, tradableStyle } from './tradables';
import '../knights/knights.css';

const FOLDED_KEY = 'islanders:scoreboard-folded';

/** Whether this viewer folded the scoreboard (portrait phones), remembered in this browser. */
function useFolded(): [boolean, (folded: boolean) => void] {
  const [folded, setFolded] = useState(() => {
    try {
      return localStorage.getItem(FOLDED_KEY) === '1';
    } catch {
      return false;
    }
  });
  const set = (next: boolean) => {
    setFolded(next);
    try {
      localStorage.setItem(FOLDED_KEY, next ? '1' : '0');
    } catch {
      /* Storage may be disabled. */
    }
  };
  return [folded, set];
}

/**
 * Scoreboard: one row per seat, its name on a block of the seat's color. On a portrait phone it
 * folds (button at its top left) to one line of seat colors and points, giving the board the room.
 * The host can tap another person's name to hand their seat to a bot (`pickSeat`); your own name
 * opens the name dialog (`rename`). The seat whose turn it is shows yellow; someone special
 * building meanwhile shows green.
 */
export default function PlayerPanel({
  view,
  online,
  pickSeat,
  rename,
}: {
  view: GameView;
  online: string[];
  pickSeat: (playerId: string) => void;
  rename: () => void;
}) {
  const ck = view.ck;
  const [folded, setFolded] = useFolded();
  return (
    <section className={`player-panel${folded ? ' folded' : ''}`} aria-label="Player scoreboard">
      <button
        type="button"
        className="players-fold icon-button"
        aria-expanded={!folded}
        aria-label={folded ? 'Show the scoreboard' : 'Fold the scoreboard'}
        onClick={() => setFolded(!folded)}
      >
        {folded ? <ChevronDown size={16} /> : <ChevronUp size={16} />}
      </button>
      <FoldedScores view={view} />
      <table className="player-table">
        <thead>
          <tr>
            <th>Players</th>
            <th title="Resource cards">
              <span className="mini-card" />
              <span className="sr-only">Resources</span>
            </th>
            <th title={ck ? 'Progress cards' : 'Development cards'}>
              <span className="mini-card dev" />
              <span className="sr-only">{ck ? 'Progress cards' : 'Development cards'}</span>
            </th>
            <th title="Longest road length">
              <Route size={16} />
              <span className="sr-only">Road</span>
            </th>
            <th title={ck ? 'Active knight strength' : 'Knights played'}>
              <KnightIcon />
              <span className="sr-only">Knights</span>
            </th>
            <th className="points-goal" title={`Victory points (${view.settings.victoryPoints} to win)`}>
              VP: {view.settings.victoryPoints}
            </th>
          </tr>
        </thead>
        <tbody>
          {view.players.map(p => {
            const offline = !view.testMode && !p.bot && !online.includes(p.id);
            return (
              <tr
                className={[turnMark(view, p.id), offline && 'offline'].filter(Boolean).join(' ')}
                key={p.id}
                data-player-id={p.id}
                style={playerVars(p.color) as CSSProperties}
                aria-label={`${p.name}${view.selfId === p.id ? ', you' : ''}`}
              >
                <th className="player-cell">
                  <span
                    className="player-name"
                    title={`${p.name}${p.bot ? ` · ${p.bot} bot` : ''}${offline ? ' · disconnected' : ''}. ${p.settlementsLeft} settlements, ${p.citiesLeft} cities, ${p.roadsLeft} roads${view.seafaring ? ` and ${p.shipsLeft} ships` : ''} remaining.`}
                  >
                    <NameText view={view} player={p} offline={offline} pickSeat={pickSeat} rename={rename} />
                    {p.id === view.selfId && <small>you</small>}
                    {ck && <ImprovementLevels ck={ck} playerId={p.id} />}
                  </span>
                </th>
                <td
                  aria-label={`${p.resourceCount} resource cards`}
                  title={overLimit(view, p) ? `Over ${shownDiscardLimit(view)}: discards on a 7` : undefined}
                >
                  <CardCount count={p.resourceCount} over={overLimit(view, p)} />
                </td>
                {ck ? (
                  <td aria-label={`${ck.handCounts[p.id] ?? 0} progress cards`}>
                    {!!ck.handCounts[p.id] && <CardCount count={ck.handCounts[p.id]!} development />}
                  </td>
                ) : (
                  <td aria-label={`${p.developmentCount} development cards`}>
                    {p.developmentCount > 0 && <CardCount count={p.developmentCount} development />}
                  </td>
                )}
                <td
                  className={view.longestRoadId === p.id ? 'award' : ''}
                  title={view.longestRoadId === p.id ? 'Longest Road · 2 points' : 'Longest road length'}
                >
                  {p.longestRoad}
                </td>
                {ck ? (
                  <td title={`Active knight strength · improvements: ${improvementText(ck, p.id)}`}>
                    {activeStrength(ck, p.id)}
                  </td>
                ) : (
                  <td
                    className={view.largestArmyId === p.id ? 'award' : ''}
                    title={view.largestArmyId === p.id ? 'Largest Army · 2 points' : 'Knights played'}
                  >
                    {p.knights}
                  </td>
                )}
                <td
                  className="points"
                  title={
                    (p.strandedPoints ? `${p.strandedPoints} more not counted: only the best 2 networks do · ` : '') +
                    (p.points !== p.publicPoints
                      ? `${p.publicPoints} public points · ${p.points} including victory cards`
                      : `${p.points} public points`)
                  }
                >
                  {p.publicPoints}
                  <Stranded points={p.strandedPoints} />
                  {p.points !== p.publicPoints && <span className="private-points"> ({p.points})</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <BankCounts view={view} />
    </section>
  );
}

/** The highlight for a seat: `active` for the turn's player, `special-building` for who builds after it. */
function turnMark(view: GameView, playerId: string): string | undefined {
  const special = view.phase === 'special-build';
  if (special && view.activePlayerId === playerId) return 'special-building';
  return (special ? view.turnPlayerId : view.activePlayerId) === playerId ? 'active' : undefined;
}

/** A seat holds more cards than the discard limit, counting discoveries where they count. */
const overLimit = (view: GameView, player: GameView['players'][number]) =>
  player.resourceCount + (DISCOVERY_RULES[view.settings.discoveries].inHand ? player.discoveries : 0) >
  shownDiscardLimit(view);

/** A seat's name with its marks; a button for your own name, and for the host's hand-to-bot dialog. */
function NameText({
  view,
  player,
  offline,
  pickSeat,
  rename,
}: {
  view: GameView;
  player: GameView['players'][number];
  offline: boolean;
  pickSeat: (playerId: string) => void;
  rename: () => void;
}) {
  const marks = (
    <>
      {offline && <WifiOff className="offline-mark" size={14} aria-label="Disconnected" />}
      {player.bot && <Bot size={13} aria-label="Bot" />}
      {player.doubleTime && !player.bot && <Hourglass size={13} aria-label="Double time" />}
      {player.name}
      <RouteMark view={view} player={player} />
    </>
  );
  if (player.id === view.selfId && view.role === 'player')
    return (
      <button
        type="button"
        className="player-name-text player-name-button"
        aria-label="Change your name"
        onClick={rename}
      >
        {marks}
      </button>
    );
  if (!canHandSeat(view, player)) return <span className="player-name-text">{marks}</span>;
  return (
    <button
      type="button"
      className="player-name-text player-name-button"
      aria-label={`${player.name}: change who plays this seat`}
      onClick={() => pickSeat(player.id)}
    >
      {marks}
    </button>
  );
}

/** A flag on maps with routes: green once this player has built in their Finish area. */
function RouteMark({ view, player }: { view: GameView; player: GameView['players'][number] }) {
  const goal = view.board.rules?.routeGoal;
  if (!goal || player.route === null) return null;
  const needed = goal.required ? ' (needed to win)' : goal.points ? ` (${goal.points} points)` : '';
  const label = player.routeDone ? 'Route finished' : `Route not finished${needed}`;
  return (
    <span className={`route-mark${player.routeDone ? ' done' : ''}`} title={label} role="img" aria-label={label}>
      <Flag size={13} />
    </span>
  );
}

/** Points that don't count (Cartographers: on a third network or beyond), as "+2" after the ones that do. */
function Stranded({ points }: { points: number }) {
  return points ? <span className="stranded-points">+{points}</span> : null;
}

/** The folded scoreboard: each seat's color with its points; the seat whose turn it is is ringed. */
function FoldedScores({ view }: { view: GameView }) {
  return (
    <ol className="players-strip" aria-label="Points">
      {view.players.map(p => (
        <li
          key={p.id}
          className={turnMark(view, p.id)}
          data-player-id={p.id}
          style={playerVars(p.color) as CSSProperties}
          aria-label={`${p.name}: ${p.publicPoints} points${p.strandedPoints ? `, ${p.strandedPoints} more not counted` : ''}`}
        >
          {p.publicPoints}
          <Stranded points={p.strandedPoints} />
        </li>
      ))}
    </ol>
  );
}

const isCommodity = (r: Resource): r is Commodity => COMMODITIES.includes(r as Commodity);

/** One bank chip: a resource's icon and how many are left. */
function BankChip({ resource, count }: { resource: Resource; count: number }) {
  return (
    <span
      className="bank-count"
      style={cardStyle(resource)}
      role="img"
      aria-label={`${count} ${RESOURCE_LABELS[resource]}`}
    >
      <ResourceIcon resource={resource} size={18} />
      {count}
    </span>
  );
}

/**
 * Cards left in the bank, under the scoreboard for everyone, when the room shows them. With
 * Cities & Knights, commodities take a second row (phone.css keeps one row on phones).
 */
export function BankCounts({ view }: { view: GameView }) {
  const counts = view.bankCounts;
  if (!counts) return null;
  const shown = resourcesIn(view);
  const tiles = shown.filter(r => !isCommodity(r));
  const goods = shown.filter(isCommodity);
  return (
    <>
      <div
        className={`bank-counts${goods.length ? ' two-rows' : ''}`}
        style={{ '--bank-columns': tiles.length } as CSSProperties}
        role="group"
        aria-label="Cards left in the bank"
      >
        <span>Bank</span>
        {tiles.map(r => (
          <BankChip key={r} resource={r} count={counts[r]} />
        ))}
        {goods.length > 0 && (
          <span aria-hidden="true" className="bank-label-spacer bank-break">
            Bank
          </span>
        )}
        {goods.map(r => (
          <BankChip key={r} resource={r} count={counts[r]} />
        ))}
      </div>
      {view.discoveryBank !== null && (
        <div className="bank-counts bank-extras" role="group" aria-label="Discoveries left">
          {/* Same label width as the row above, so the chips line up under the resources. */}
          <span aria-hidden="true" className="bank-label-spacer">
            Bank
          </span>
          <span
            className="bank-count"
            style={tradableStyle('discovery')}
            role="img"
            aria-label={`${view.discoveryBank} discoveries`}
          >
            <SEA.DiscoveryIcon size={18} />
            {view.discoveryBank}
          </span>
        </div>
      )}
    </>
  );
}

/** "trade 2, politics 0, science 1" for a tooltip. */
const improvementText = (ck: KnightsView, playerId: string) =>
  TRACKS.map(t => `${TRACK_INFO[t].name.toLowerCase()} ${ck.improvements[playerId]?.[t] ?? 0}`).join(', ');

/** Cities & Knights: a seat's three improvement levels, in the tracks' colors. */
function ImprovementLevels({ ck, playerId }: { ck: KnightsView; playerId: string }) {
  return (
    <span className="ck-player-stats" role="img" aria-label={`Improvements: ${improvementText(ck, playerId)}`}>
      {TRACKS.map(t => (
        <span key={t} style={{ background: KNIGHTS.trackColors[t].base }}>
          {ck.improvements[playerId]?.[t] ?? 0}
        </span>
      ))}
    </span>
  );
}
