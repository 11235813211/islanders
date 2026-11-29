import { Check, Tag } from 'lucide-react';
import type { CSSProperties } from 'react';
import type { BoardLabel } from '../../../shared/maps';
import './labels.css';

/** Dark or white text, whichever reads better on a label's fill. */
export function labelInk(color: string): string {
  const [r, g, b] = [1, 3, 5].map(i => Number.parseInt(color.slice(i, i + 2), 16) / 255);
  return 0.299 * r! + 0.587 * g! + 0.114 * b! > 0.62 ? '#1d2a30' : '#ffffff';
}

/** A label's colors as CSS variables (fill and text). */
export const labelStyle = (label: BoardLabel) =>
  ({ '--label': label.color, '--label-ink': labelInk(label.color) }) as CSSProperties;

const OFF_KEY = 'islanders.labels-off';

/** Labels this device last turned off in the map picker (none at first, so every board shows). */
export function savedLabelsOff(): string[] {
  try {
    const value = JSON.parse(localStorage.getItem(OFF_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch {
    return [];
  }
}

/** Remember which labels are off for the next time the picker opens. */
export function saveLabelsOff(off: string[]): void {
  try {
    localStorage.setItem(OFF_KEY, JSON.stringify(off));
  } catch {
    // Storage may be blocked; the choice then lasts only while the picker is open.
  }
}

/** The picker's label chips: every label starts on; a board hides once all of its labels are off. */
export default function LabelFilter({
  labels,
  off,
  toggle,
}: {
  labels: BoardLabel[];
  off: string[];
  toggle: (id: string) => void;
}) {
  if (!labels.length) return null;
  return (
    <div className="label-filter" role="group" aria-label="Show boards with these labels">
      <span className="label-filter-title">
        <Tag size={15} />
        Labels
      </span>
      {labels.map(label => {
        const on = !off.includes(label.id);
        return (
          <button
            key={label.id}
            type="button"
            className="label-chip"
            style={labelStyle(label)}
            aria-pressed={on}
            onClick={() => toggle(label.id)}
          >
            {on && <Check size={14} />}
            <span>{label.name}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A board's labels as filled tabs hanging from the top edge of its card. */
export function CardLabels({ ids, labels }: { ids?: string[]; labels: BoardLabel[] }) {
  const shown = (ids ?? []).map(id => labels.find(l => l.id === id)).filter((l): l is BoardLabel => !!l);
  if (!shown.length) return null;
  return (
    <span className="card-labels" aria-label={`Labels: ${shown.map(l => l.name).join(', ')}`}>
      {shown.map(l => (
        <span key={l.id} className="card-label" style={labelStyle(l)}>
          {l.name}
        </span>
      ))}
    </span>
  );
}
