import { ArrowRight, Check, ChevronLeft, ChevronRight, Shuffle, Undo2 } from 'lucide-react';
import { useState } from 'react';
import type { GameAction, GameView } from '../../../shared/types';
import type { BoardPeek } from '../../hooks/useRoom';
import './board-pick.css';

/**
 * Pick-board phase, for players who aren't the host: which drawn board they are looking at, and the
 * view to draw the table with. Looking is local; it follows the host again whenever the host shows
 * or draws another board.
 */
export function useBoardLook(view: GameView, peek: BoardPeek | null, fetch: (board: number) => void) {
  const pick = view.boardPick;
  const key = pick ? `${pick.shown}/${pick.count}` : '';
  const [choice, setChoice] = useState<{ key: string; board: number | null }>({ key, board: null });
  const looking = pick && choice.key === key ? choice.board : null;
  const look = (board: number) => {
    if (!pick) return;
    const own = board === pick.shown ? null : board;
    setChoice({ key, board: own });
    if (own !== null) fetch(own);
  };
  const ready = looking !== null && peek?.board === looking;
  return {
    /** The board number on screen (1-based), or null outside the pick-board phase. */
    board: looking ?? pick?.shown ?? null,
    look,
    view: ready ? { ...view, ...peek.peek } : view,
  };
}

type Wants = NonNullable<GameView['boardPick']>['wants'];

/**
 * Before setup: everyone can step through the drawn boards. The host's steps change the board on
 * the table; the host can also draw another, start, or go back to the lobby. Everyone else's Play asks the host to play
 * the board they are looking at. A map with nothing random has one board: just Play.
 */
export default function BoardPick({
  view,
  busy,
  send,
  looking,
  look,
}: {
  view: GameView;
  busy: boolean;
  send: (a: GameAction) => void;
  /** Board this (non-host) player is looking at; see useBoardLook. */
  looking: number | null;
  look: (board: number) => void;
}) {
  const pick = view.boardPick;
  if (!pick) return null;
  const host = view.hostId === view.selfId;
  const seated = view.players.some(p => p.id === view.selfId);
  const shown = host ? pick.shown : (looking ?? pick.shown);
  const step = host ? (board: number) => send({ type: 'show-board', board }) : look;
  const asked = pick.wants.some(w => w.playerId === view.selfId && w.board === shown);
  return (
    <section className="board-pick" aria-label={host ? 'Choose the board' : 'Drawn boards'}>
      <BoardWants view={view} wants={pick.wants} shown={shown} host={host} go={step} busy={busy} />
      <div className="board-pick-controls">
        {!pick.fixed && <BoardStepper shown={shown} count={pick.count} disabled={host && busy} step={step} />}
        {!host && (
          <p className="board-pick-wait">
            {shown === pick.shown ? 'The host is choosing' : `The host is on board ${pick.shown}`}
          </p>
        )}
        <div className="board-pick-row">
          {host && (
            <button
              type="button"
              className="button secondary"
              aria-label="Back to the lobby"
              disabled={busy}
              onClick={() => send({ type: 'back-to-lobby' })}
            >
              <Undo2 size={17} className="board-pick-icon" />
              Back
            </button>
          )}
          {host && !pick.fixed && (
            <button
              type="button"
              className="button secondary"
              aria-label="New board"
              disabled={busy}
              onClick={() => send({ type: 'new-board' })}
            >
              <Shuffle size={17} className="board-pick-icon" />
              New<span className="board-pick-word"> board</span>
            </button>
          )}
          {host && (
            <button type="button" className="button primary" disabled={busy} onClick={() => send({ type: 'start' })}>
              Play
              <ArrowRight size={17} className="board-pick-icon" />
            </button>
          )}
          {!host && seated && (
            <button
              type="button"
              className={`button ${asked ? 'secondary board-pick-asked' : 'primary'}`}
              aria-pressed={asked}
              aria-label={asked ? 'Take back asking to play this board' : 'Ask the host to play this board'}
              disabled={busy}
              onClick={() => send({ type: 'want-board', board: shown })}
            >
              {asked ? <Check size={17} /> : <ArrowRight size={17} />}
              Play
            </button>
          )}
        </div>
      </div>
    </section>
  );
}

/** "Ana", "Ana and Bo", "Ana, Bo, and Cy"; this player is "You". */
function namesOf(view: GameView, ids: string[]): string {
  const names = ids.map(id => (id === view.selfId ? 'You' : (view.players.find(p => p.id === id)?.name ?? '')));
  return new Intl.ListFormat('en', { type: 'conjunction' }).format(names);
}

/** Group the asks by board, the board on this screen first. */
function wantsByBoard(wants: Wants, shown: number): [number, string[]][] {
  const groups = new Map<number, string[]>();
  for (const { playerId, board } of wants) groups.set(board, [...(groups.get(board) ?? []), playerId]);
  return [...groups].sort(([a], [b]) => Number(b === shown) - Number(a === shown) || a - b);
}

/**
 * A bubble above the buttons: who asks to play which board, with a button to go to a board that
 * is not on this screen. It floats over the board so the buttons stay put on a phone.
 */
function BoardWants({
  view,
  wants,
  shown,
  host,
  go,
  busy,
}: {
  view: GameView;
  wants: Wants;
  shown: number;
  host: boolean;
  go: (board: number) => void;
  busy: boolean;
}) {
  if (!wants.length) return null;
  return (
    <ul className="board-pick-wants" aria-live="polite">
      {wantsByBoard(wants, shown).map(([board, ids]) => {
        const plural = ids.length > 1 || ids[0] === view.selfId;
        const here = board === shown;
        return (
          <li key={board}>
            <span className="board-pick-want">
              {namesOf(view, ids)} {plural ? 'want' : 'wants'} to play {here ? 'this board' : `board ${board}`}
            </span>
            {!here && (
              <button
                type="button"
                className="button secondary board-pick-go"
                disabled={host && busy}
                onClick={() => go(board)}
              >
                {host ? 'Show' : 'Look'}
              </button>
            )}
          </li>
        );
      })}
    </ul>
  );
}

/** Previous / "Board 2 of 5" / next. */
function BoardStepper({
  shown,
  count,
  disabled,
  step,
}: {
  shown: number;
  count: number;
  disabled: boolean;
  step: (board: number) => void;
}) {
  const label = `Board ${shown} of ${count}`;
  return (
    <div className="board-pick-row">
      <button
        type="button"
        className="button secondary board-pick-step"
        aria-label="Previous board"
        disabled={disabled || shown <= 1}
        onClick={() => step(shown - 1)}
      >
        <ChevronLeft size={18} />
      </button>
      <span className="board-pick-label" role="status" aria-label={label}>
        <span className="board-pick-word">Board </span>
        {shown} of {count}
      </span>
      <button
        type="button"
        className="button secondary board-pick-step"
        aria-label="Next board"
        disabled={disabled || shown >= count}
        onClick={() => step(shown + 1)}
      >
        <ChevronRight size={18} />
      </button>
    </div>
  );
}
