import { ArrowRight } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { isCatastrophe, type Milestone, milestoneText } from '../../../shared/maps';
import type { GameView } from '../../../shared/types';
import { useDismiss } from '../../hooks/useDismiss';
import { pieceContext } from '../help/helpContent';
import MilestoneSymbols from '../MilestoneSymbols';
import './milestones.css';

/** The viewer's milestones still to come (with any catastrophe waiting on them), by points, in the order they happen. */
function upcoming(view: GameView): [number, Milestone[]][] {
  const self = view.players.find(p => p.id === view.selfId);
  const peak = self?.peakPoints ?? 0;
  const waiting = view.pendingBurns.find(b => b.playerId === view.selfId)?.index ?? Infinity;
  const groups = new Map<number, Milestone[]>();
  (view.board.rules?.rewards ?? []).forEach((m, i) => {
    if (m.points > peak || i >= waiting) groups.set(m.points, [...(groups.get(m.points) ?? []), m]);
  });
  return [...groups];
}

/** Green for extra pieces, red for a catastrophe, or both colors in the order they happen. */
function badgeClass(list: Milestone[]): string {
  const burns = list.map(isCatastrophe);
  if (burns.every(Boolean)) return 'burns';
  if (!burns.some(Boolean)) return 'gives';
  return burns[0] ? 'burns-first' : 'gives-first';
}

/**
 * Badges in the board's top left: the points at which you get extra pieces or face a catastrophe.
 * Hover or tap one to see what happens, in order.
 */
export default function Milestones({ view }: { view: GameView }) {
  const [open, setOpen] = useState<number | null>(null);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(null), []);
  useDismiss(open !== null, close, root);
  const groups = view.turn > 0 && view.phase !== 'finished' ? upcoming(view) : [];
  if (!groups.length) return null;
  const context = pieceContext(view);
  const color = view.players.find(p => p.id === view.selfId)?.color;
  return (
    <div className="milestones" ref={root} role="group" aria-label="Coming up at these points">
      {groups.map(([points, list]) => (
        <span key={points} className={`milestone${open === points ? ' open' : ''}`}>
          <button
            type="button"
            className={`milestone-badge ${badgeClass(list)}`}
            aria-expanded={open === points}
            aria-label={`At ${points} points: ${list.map(m => milestoneText(m, context)).join(', then ')}`}
            onClick={() => setOpen(open === points ? null : points)}
          >
            {points}
          </button>
          <span className="milestone-detail">
            {list.map((m, i) => (
              <span key={i} className="milestone-step">
                {i > 0 && <ArrowRight size={14} aria-hidden="true" />}
                <span className={`milestone-chip ${isCatastrophe(m) ? 'burns' : 'gives'}`}>
                  <MilestoneSymbols milestone={m} context={context} color={color} />
                </span>
              </span>
            ))}
          </span>
        </span>
      ))}
    </div>
  );
}
