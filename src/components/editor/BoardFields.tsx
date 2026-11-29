import { ChevronDown } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import {
  type BoardCategory,
  type BoardDesign,
  boardExpansions,
  EXPANSIONS,
  type Expansion,
} from '../../../shared/maps';
import { MAX_PLAYERS, VICTORY_POINT_RANGE } from '../../../shared/settings';

import { useDismiss } from '../../hooks/useDismiss';
import LabelsMenu from './LabelsMenu';
import PiecesMenu from './PiecesMenu';

/** Player counts a board can be made for. */
const PLAYER_COUNTS = Array.from({ length: MAX_PLAYERS - 1 }, (_, i) => i + 2);

type Edit = (change: (design: BoardDesign) => BoardDesign, group?: string) => void;

/** Which expansions the board needs, as a dropdown of checkboxes. */
function ExpansionsMenu({ design, set }: { design: BoardDesign; set: (patch: Partial<BoardDesign>) => void }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root);
  const needs = boardExpansions(design);
  const toggle = (e: Expansion) => set({ expansions: needs.includes(e) ? needs.filter(n => n !== e) : [...needs, e] });
  const summary = needs.length ? needs.map(e => EXPANSIONS[e]).join(', ') : 'None';
  return (
    <div className="expansions-menu" ref={root}>
      <button
        type="button"
        className="expansions-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Required expansions: ${summary}`}
        data-tip="Expansions this board needs, shown on its card in the map picker"
        onClick={() => setOpen(o => !o)}
      >
        <span>Needs</span>
        <strong>{summary}</strong>
        <ChevronDown size={14} />
      </button>
      {open && (
        <fieldset className="expansions-list" aria-label="Required expansions">
          <span className="inspector-label">Required expansions</span>
          {(Object.keys(EXPANSIONS) as Expansion[]).map(e => (
            <label key={e} className="check-row">
              <input type="checkbox" checked={needs.includes(e)} onChange={() => toggle(e)} />
              {EXPANSIONS[e]}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}

/** The board's name, in the editor's top row. */
export function BoardName({ design, edit }: { design: BoardDesign; edit: Edit }) {
  return (
    <input
      className="board-name"
      aria-label="Board name"
      value={design.name}
      maxLength={40}
      onChange={e => edit(d => ({ ...d, name: e.target.value }), 'name')}
    />
  );
}

/** The board's category, players, points to win, needed expansions, pieces and labels, in one row above the tools. */
export default function BoardFields({
  design,
  categories,
  labels,
  edit,
}: {
  design: BoardDesign;
  categories: BoardCategory[];
  /** Labels used anywhere in the library. */
  labels: string[];
  edit: Edit;
}) {
  const set = (patch: Partial<BoardDesign>) => edit(d => ({ ...d, ...patch }));
  return (
    <div className="board-fields">
      <label>
        <span>Category</span>
        <select value={design.categoryId} onChange={e => set({ categoryId: e.target.value })}>
          {categories.map(c => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </label>
      <div className="board-field" role="group" aria-label="Players">
        <span>Players</span>
        {(['min', 'max'] as const).map(end => (
          <select
            key={end}
            aria-label={end === 'min' ? 'Fewest players' : 'Most players'}
            value={design.players[end]}
            onChange={e => {
              const n = Number(e.target.value);
              const players = { ...design.players, [end]: n };
              if (players.min > players.max) players[end === 'min' ? 'max' : 'min'] = n;
              set({ players });
            }}
          >
            {PLAYER_COUNTS.map(n => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        ))}
      </div>
      <label>
        <span>Points</span>
        <input
          type="number"
          aria-label="Points to win"
          min={VICTORY_POINT_RANGE.min}
          max={VICTORY_POINT_RANGE.max}
          value={design.victoryPoints}
          onChange={e => {
            const n = Number(e.target.value);
            if (Number.isInteger(n) && n >= VICTORY_POINT_RANGE.min && n <= VICTORY_POINT_RANGE.max)
              set({ victoryPoints: n });
          }}
        />
      </label>
      <ExpansionsMenu design={design} set={set} />
      <PiecesMenu design={design} edit={edit} />
      <LabelsMenu design={design} known={labels} set={set} />
    </div>
  );
}
