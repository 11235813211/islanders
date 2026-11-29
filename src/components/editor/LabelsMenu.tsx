import { ChevronDown, Plus, Tag } from 'lucide-react';
import { useCallback, useRef, useState } from 'react';
import { type BoardDesign, DESIGN_LIMITS } from '../../../shared/maps';
import { useDismiss } from '../../hooks/useDismiss';

/** The board's custom labels: tick ones the library already uses, or add a new one. */
export default function LabelsMenu({
  design,
  known,
  set,
}: {
  design: BoardDesign;
  /** Labels on any board in the library. */
  known: string[];
  set: (patch: Partial<BoardDesign>) => void;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const root = useRef<HTMLDivElement>(null);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, root);
  const labels = design.labels ?? [];
  const full = labels.length >= DESIGN_LIMITS.labels;
  const save = (next: string[]) => set({ labels: next.length ? next : undefined });
  const toggle = (l: string) => save(labels.includes(l) ? labels.filter(x => x !== l) : [...labels, l]);
  const add = () => {
    const l = draft.trim();
    if (l && !labels.includes(l) && !full) save([...labels, l]);
    setDraft('');
  };
  const options = [...new Set([...known, ...labels])];
  return (
    <div className="expansions-menu labels-menu" ref={root}>
      <button
        type="button"
        className="expansions-button"
        aria-haspopup="true"
        aria-expanded={open}
        aria-label={`Labels: ${labels.join(', ') || 'none'}`}
        data-tip="A labeled board shows in the map picker only when its label is ticked"
        onClick={() => setOpen(o => !o)}
      >
        <Tag size={14} />
        <span>Labels</span>
        <strong>{labels.join(', ') || 'None'}</strong>
        <ChevronDown size={14} />
      </button>
      {open && (
        <fieldset className="expansions-list" aria-label="Labels">
          <span className="inspector-label">Labels</span>
          {options.map(l => (
            <label key={l} className="check-row">
              <input
                type="checkbox"
                checked={labels.includes(l)}
                disabled={full && !labels.includes(l)}
                onChange={() => toggle(l)}
              />
              {l}
            </label>
          ))}
          <form
            className="label-add"
            onSubmit={e => {
              e.preventDefault();
              add();
            }}
          >
            <input
              aria-label="New label"
              placeholder="New label"
              maxLength={20}
              value={draft}
              disabled={full}
              onChange={e => setDraft(e.target.value)}
            />
            <button type="submit" className="icon-button" aria-label="Add label" disabled={full || !draft.trim()}>
              <Plus size={16} />
            </button>
          </form>
        </fieldset>
      )}
    </div>
  );
}
