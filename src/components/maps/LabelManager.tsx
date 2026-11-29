import { Plus, Tag, Trash2 } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import {
  type BoardDesign,
  type BoardLabel,
  type BoardLibrary,
  DESIGN_LIMITS,
  freshLabelId,
  LABEL_COLORS,
  libraryLabels,
} from '../../../shared/maps';
import { useDismiss } from '../../hooks/useDismiss';
import { labelStyle } from './LabelFilter';
import './label-manager.css';

/** The board library's labels in the editor: add, rename, recolor, or delete one. */
export function LabelManager({ library, layout }: { library: BoardLibrary; layout: (next: BoardLibrary) => void }) {
  const labels = libraryLabels(library);
  const update = (id: string, patch: Partial<BoardLabel>) =>
    layout({ ...library, labels: labels.map(l => (l.id === id ? { ...l, ...patch } : l)) });
  const remove = (id: string) =>
    layout({
      ...library,
      labels: labels.filter(l => l.id !== id),
      boards: library.boards.map(b =>
        b.labels?.includes(id)
          ? withLabels(
              b,
              b.labels.filter(x => x !== id),
            )
          : b,
      ),
    });
  const add = () =>
    layout({
      ...library,
      labels: [
        ...labels,
        { id: freshLabelId(labels), name: 'New label', color: LABEL_COLORS[labels.length % LABEL_COLORS.length]! },
      ],
    });
  return (
    <section className="label-manager" aria-label="Labels">
      <h3>
        <Tag size={16} />
        Labels
      </h3>
      <p className="muted">A labeled board shows in the map picker only when its label is ticked.</p>
      <div className="label-rows">
        {labels.map(label => (
          <div key={label.id} className="label-row" style={labelStyle(label)}>
            <input
              type="color"
              aria-label={`${label.name} color`}
              value={label.color}
              onChange={e => update(label.id, { color: e.target.value })}
            />
            <input
              className="label-name"
              aria-label="Label name"
              defaultValue={label.name}
              key={label.name}
              maxLength={20}
              onBlur={e => {
                const name = e.target.value.trim();
                if (name && name !== label.name) update(label.id, { name });
                else e.target.value = label.name;
              }}
              onKeyDown={e => {
                if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              }}
            />
            <button
              type="button"
              className="icon-button"
              aria-label={`Delete ${label.name}`}
              onClick={() => remove(label.id)}
            >
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        <button
          type="button"
          className="text-button"
          disabled={labels.length >= DESIGN_LIMITS.libraryLabels}
          onClick={add}
        >
          <Plus size={16} />
          Add label
        </button>
      </div>
    </section>
  );
}

/** A board with these labels (none: the field goes). */
function withLabels(board: BoardDesign, ids: string[]): BoardDesign {
  const { labels: _old, ...rest } = board;
  return ids.length ? { ...rest, labels: ids } : rest;
}

/** A card's tag button in the editor: tick which labels the board carries. */
export function BoardLabelPicker({
  board,
  library,
  layout,
}: {
  board: BoardDesign;
  library: BoardLibrary;
  layout: (next: BoardLibrary) => void;
}) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root);
  const labels = libraryLabels(library);
  const ids = board.labels ?? [];
  const toggle = (id: string) =>
    layout({
      ...library,
      labels,
      boards: library.boards.map(b =>
        b.id === board.id ? withLabels(b, ids.includes(id) ? ids.filter(x => x !== id) : [...ids, id]) : b,
      ),
    });
  return (
    <div className="board-label-picker" ref={root}>
      <button
        type="button"
        className="icon-button"
        aria-label={`Labels for ${board.name}`}
        aria-expanded={open}
        onClick={() => setOpen(o => !o)}
      >
        <Tag size={16} />
      </button>
      {open && (
        <fieldset className="board-label-list" aria-label={`Labels for ${board.name}`}>
          {!labels.length && <p className="muted">Add a label above first.</p>}
          {labels.map(label => (
            <label key={label.id} className="check-row" style={labelStyle(label)}>
              <input
                type="checkbox"
                checked={ids.includes(label.id)}
                disabled={!ids.includes(label.id) && ids.length >= DESIGN_LIMITS.labels}
                onChange={() => toggle(label.id)}
              />
              <span className="label-swatch" />
              <span className="label-text">{label.name}</span>
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
