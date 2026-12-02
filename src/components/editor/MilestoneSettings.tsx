import { ArrowDown, ArrowUp, Flame, PackagePlus, Trash2 } from 'lucide-react';
import {
  type BoardDesign,
  BURNS,
  type BurnKind,
  type Catastrophe,
  canBurnRoads,
  designContext,
  isCatastrophe,
  type Milestone,
  type PIECE_KINDS,
  type PieceReward,
  playerRanges,
  rewardCount,
  SPECIAL_LIMITS,
  shownKinds,
} from '../../../shared/maps';
import { moveMilestone, nextCatastrophe, nextReward, setRewards } from '../../../shared/maps/special-edit';
import { rewardMax, VICTORY_POINT_RANGE } from '../../../shared/settings';
import MilestoneSymbols, { MilestonePiece } from '../MilestoneSymbols';
import CountStepper from './CountStepper';
import type { Edit } from './SpecialSettings';
import './milestone-settings.css';

const LABELS: Record<(typeof PIECE_KINDS)[number], string> = {
  settlements: 'Settlements',
  cities: 'Cities',
  roads: 'Roads',
  ships: 'Ships',
  relays: 'Relays',
  walls: 'Walls',
  knights: 'Knights',
};

/** Every player count the board is made for. */
function playerCounts(design: BoardDesign): number[] {
  const counts = new Set<number>();
  for (const { min, max } of playerRanges(design)) for (let n = min; n <= max; n++) counts.add(n);
  return [...counts].sort((a, b) => a - b);
}

/** Chips for the player counts a milestone is for; all of them is stored as none. */
function PlayerChips({ counts, value, set }: { counts: number[]; value?: number[]; set: (value?: number[]) => void }) {
  const on = counts.filter(n => !value || value.includes(n));
  const toggle = (n: number) => {
    const next = on.includes(n) ? on.filter(x => x !== n) : [...on, n].sort((a, b) => a - b);
    if (next.length) set(next.length === counts.length ? undefined : next);
  };
  return (
    <div className="special-line">
      <span className="special-name">Players</span>
      <span className="chip-row" role="group" aria-label="Player counts">
        {counts.map(n => (
          <button key={n} type="button" aria-pressed={on.includes(n)} onClick={() => toggle(n)}>
            {n}
          </button>
        ))}
      </span>
    </div>
  );
}

/** How many of each piece, for the pieces the board's expansions use. */
function RewardPieces({
  design,
  reward,
  set,
}: {
  design: BoardDesign;
  reward: PieceReward;
  set: (next: PieceReward) => void;
}) {
  return (
    <div className="reward-pieces">
      {shownKinds(designContext(design)).map(kind => (
        <div key={kind} className="reward-piece">
          <span>
            <MilestonePiece kind={kind} /> {LABELS[kind]}
          </span>
          <CountStepper
            label={LABELS[kind].toLowerCase()}
            value={rewardCount(reward, kind)}
            min={0}
            max={rewardMax(kind)}
            // Older rewards give as many ships as roads: keep that count when another piece changes.
            set={n => set({ ...reward, ships: rewardCount(reward, 'ships'), [kind]: n })}
          />
        </div>
      ))}
    </div>
  );
}

/** What burns, and whether its roads go too. */
function BurnChoice({ event, set }: { event: Catastrophe; set: (next: Catastrophe) => void }) {
  const choose = (burn: BurnKind) => {
    const { roads, ...rest } = event;
    set({ ...rest, burn, ...(roads && canBurnRoads(burn) ? { roads } : {}) });
  };
  const toggleRoads = () => {
    const { roads, ...rest } = event;
    set(roads ? rest : { ...rest, roads: true });
  };
  return (
    <>
      <select aria-label="What burns" value={event.burn} onChange={e => choose(e.target.value as BurnKind)}>
        {(Object.keys(BURNS) as BurnKind[]).map(burn => (
          <option key={burn} value={burn}>
            {BURNS[burn].label}
          </option>
        ))}
      </select>
      {canBurnRoads(event.burn) && (
        <span className="chip-row">
          <button type="button" aria-pressed={!!event.roads} onClick={toggleRoads}>
            Burn the roads touching it
          </button>
        </span>
      )}
    </>
  );
}

/** One milestone: its points, place among others at the same points, player counts, and what happens. */
function MilestoneRow({
  design,
  list,
  index,
  set,
  move,
}: {
  design: BoardDesign;
  list: Milestone[];
  index: number;
  set: (next: Milestone | null) => void;
  move: (to: Milestone[]) => void;
}) {
  const milestone = list[index]!;
  const burns = isCatastrophe(milestone);
  const counts = playerCounts(design);
  const name = burns ? 'catastrophe' : 'extra pieces';
  const earlier = moveMilestone(list, index, -1);
  const later = moveMilestone(list, index, 1);
  const order = (to: Milestone[] | null, label: string, Icon: typeof ArrowUp) =>
    (earlier || later) && (
      <button
        type="button"
        className="icon-button"
        aria-label={`${label} (${name} at ${milestone.points} points)`}
        disabled={!to}
        onClick={() => to && move(to)}
      >
        <Icon size={16} />
      </button>
    );
  return (
    <div className={`reward-row${burns ? ' burns' : ''}`}>
      <div className="milestone-head">
        <span className="special-name">{burns ? <Flame size={16} /> : <PackagePlus size={16} />} At</span>
        <CountStepper
          label="points"
          value={milestone.points}
          min={1}
          max={VICTORY_POINT_RANGE.max}
          set={points => set({ ...milestone, points })}
        />
        <span className="special-unit">points</span>
        <span className="milestone-actions">
          {order(earlier, 'Happens earlier', ArrowUp)}
          {order(later, 'Happens later', ArrowDown)}
          <button
            type="button"
            className="icon-button"
            aria-label={`Remove the ${name} at ${milestone.points} points`}
            onClick={() => set(null)}
          >
            <Trash2 size={16} />
          </button>
        </span>
      </div>
      {counts.length > 1 && (
        <PlayerChips
          counts={counts}
          value={milestone.players}
          set={players => {
            const { players: _p, ...rest } = milestone;
            set(players ? { ...rest, players } : rest);
          }}
        />
      )}
      {burns ? (
        <>
          <BurnChoice event={milestone} set={set} />
          <MilestoneSymbols milestone={milestone} context={designContext(design)} />
        </>
      ) : (
        <RewardPieces design={design} reward={milestone} set={set} />
      )}
    </div>
  );
}

/** Extra pieces and catastrophes at some points. Ones at the same points happen in the order listed. */
export default function MilestoneSettings({ design, edit }: { design: BoardDesign; edit: Edit }) {
  const list = design.pieceRewards ?? [];
  const replace = (i: number, next: Milestone | null) =>
    edit(
      d => {
        const now = d.pieceRewards ?? [];
        return setRewards(d, next ? now.map((m, j) => (j === i ? next : m)) : now.filter((_, j) => j !== i));
      },
      next ? `reward-${i}` : undefined,
    );
  const add = (make: (design: BoardDesign) => Milestone) =>
    edit(d => setRewards(d, [...(d.pieceRewards ?? []), make(d)]));
  return (
    <div className="special-block">
      <span className="special-name">Extra pieces and catastrophes</span>
      <p className="inspector-hint">
        Each player, the first time they reach the points. At the same points, they happen in this order.
      </p>
      {list.map((_, i) => (
        <MilestoneRow
          key={i}
          design={design}
          list={list}
          index={i}
          set={next => replace(i, next)}
          move={to => edit(d => setRewards(d, to))}
        />
      ))}
      {list.length < SPECIAL_LIMITS.rewards && (
        <span className="milestone-add">
          <button type="button" className="button secondary special-add" onClick={() => add(nextReward)}>
            <PackagePlus size={15} />
            Add extra pieces
          </button>
          <button type="button" className="button secondary special-add" onClick={() => add(nextCatastrophe)}>
            <Flame size={15} />
            Add catastrophe
          </button>
        </span>
      )}
    </div>
  );
}
