import { Info } from 'lucide-react';
import { useState } from 'react';
import { RESOURCES, type Resource } from '../../../shared/types';
import { ResourceIcon } from '../../art';
import { useMedia } from '../../hooks/useMedia';
import PieceIcon from '../PieceIcon';
import { RESOURCE_LABELS } from '../ResourceHand';
import { GameDialog } from '../TradePanel';
import { HELP_TABS, type HelpSection, type HelpTab } from './helpContent';
import PieceWords from './PieceWords';
import './help.css';

/** Touch screens get "tap" wording; a mouse gets "click". */
const TOUCH = '(pointer: coarse)';

/** A section's cost as cards, then its short facts as chips. */
function SectionFacts({ section }: { section: HelpSection }) {
  const cards = RESOURCES.flatMap(r => Array<Resource>(section.cost?.[r] ?? 0).fill(r));
  const label = RESOURCES.filter(r => section.cost?.[r])
    .map(r => `${section.cost![r]} ${RESOURCE_LABELS[r].toLowerCase()}`)
    .join(', ');
  return (
    <div className="help-facts">
      {cards.length > 0 && (
        <span className="help-cost" role="img" aria-label={`Cost: ${label}`} title={label}>
          {cards.map((r, i) => (
            <ResourceIcon key={i} resource={r} size={20} />
          ))}
        </span>
      )}
      {section.facts?.map(fact => (
        <span key={fact} className="help-fact">
          {fact}
        </span>
      ))}
    </div>
  );
}

/**
 * The (i) button: help for people who know the board game but not this site. Tabs split how to
 * play here from the rules of the base game and each expansion, each tab in its own color.
 * `sections` gets whether the screen is a touch screen, so the wording matches the device.
 */
export default function HelpButton({ sections }: { sections: (touch: boolean) => HelpSection[] }) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<HelpTab>('ui');
  const touch = useMedia(TOUCH);
  const all = open ? sections(touch) : [];
  const shown = all.filter(section => (section.tab ?? 'ui') === tab);
  return (
    <>
      <button
        type="button"
        className="icon-button"
        aria-label="How to play here"
        title="How to play here"
        onClick={() => setOpen(true)}
      >
        <Info size={19} />
      </button>
      {open && (
        <GameDialog title="How to play here" close={() => setOpen(false)}>
          <div className="help-tabs" role="tablist" aria-label="Help topics">
            {HELP_TABS.filter(t => all.some(s => (s.tab ?? 'ui') === t.id)).map(t => (
              <button
                key={t.id}
                type="button"
                role="tab"
                className={`help-tab help-${t.id}`}
                aria-selected={tab === t.id}
                onClick={() => setTab(t.id)}
              >
                {t.label}
              </button>
            ))}
          </div>
          <div className={`help-sections help-${tab}`} role="tabpanel">
            {shown.map(section => (
              <section key={section.title}>
                <h3>
                  {section.piece && <PieceIcon kind={section.piece} size={30} style={section.style} />}
                  {section.title}
                </h3>
                {(section.cost || section.facts) && <SectionFacts section={section} />}
                <ul>
                  {section.lines.map(line => (
                    <li key={line}>
                      <PieceWords text={line} />
                    </li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
        </GameDialog>
      )}
    </>
  );
}
