import { Check, Tag } from 'lucide-react';
import './labels.css';

/** The picker's label chips: labeled boards stay hidden until one of their labels is ticked. */
export default function LabelFilter({
  labels,
  ticked,
  toggle,
}: {
  labels: string[];
  ticked: string[];
  toggle: (label: string) => void;
}) {
  if (!labels.length) return null;
  return (
    <div className="label-filter" role="group" aria-label="Show boards with these labels">
      <span className="label-filter-title">
        <Tag size={15} />
        Labels
      </span>
      {labels.map(label => {
        const on = ticked.includes(label);
        return (
          <button key={label} type="button" className="label-chip" aria-pressed={on} onClick={() => toggle(label)}>
            {on && <Check size={14} />}
            <span>{label}</span>
          </button>
        );
      })}
    </div>
  );
}

/** A board's labels on its card. */
export function LabelTags({ labels }: { labels?: string[] }) {
  if (!labels?.length) return null;
  return (
    <span className="label-tags" title="Labels">
      {labels.map(l => (
        <span key={l} className="label-tag">
          {l}
        </span>
      ))}
    </span>
  );
}
