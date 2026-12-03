import { Undo2 } from 'lucide-react';
import type { GameAction, GameView } from '../../../shared/types';
import './timed-out-notice.css';

/** The clock made your last move: what it did, and a button asking to take it back while that is possible. */
export default function TimedOutNotice({
  view,
  busy,
  send,
}: {
  view: GameView;
  busy: boolean;
  send: (action: GameAction) => void;
}) {
  const undo = view.undoAvailable;
  if (view.role !== 'player' || !undo?.timedOut || undo.actorId !== view.selfId || view.pausedAt !== null) return null;
  if (view.proposal && !view.proposal.rejected.length) return null;
  return (
    <div className="timed-out-notice" role="status">
      <span>
        <strong>You ran out of time.</strong> {undo.description}
      </span>
      <button
        type="button"
        className="button secondary"
        disabled={busy}
        onClick={() => send({ type: 'propose', kind: 'undo' })}
      >
        <Undo2 size={16} />
        Undo
      </button>
    </div>
  );
}
