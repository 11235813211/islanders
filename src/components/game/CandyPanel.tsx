// Christmas Candy: taking cards off the loaded candy trains, laid out like the gold panel. Everyone
// with a pick coming sees it at once, greyed out until their turn, with a tab per loaded train.
import { Check } from 'lucide-react';
import { useState } from 'react';
import { candyRun, candyTrainsLeft, emptyBag, picksBefore, resourceCount } from '../../../shared/engine';
import {
  type CandyCargo,
  CLASSIC_RESOURCES,
  type ClassicResource,
  type GameAction,
  type GameView,
  type ResourceBag,
} from '../../../shared/types';
import { TRAIN_COLORS } from '../../art';
import { Chosen, Palette, Panel } from './CornerPanels';
import { tradableLabel, withItem } from './tradables';
import './candy-panel.css';

/** True while this seat has a pick coming from a loaded candy train (now or later). */
export const picksCandy = (view: GameView) =>
  view.phase === 'candy' && picksBefore(view.candyLoad, view.selfId) !== null;

/** The take-candy action for the chosen cards: the first as `resource`, the rest as `more`. */
function takeAction(bag: ResourceBag): GameAction {
  const [first, ...rest] = CLASSIC_RESOURCES.flatMap(r => Array<ClassicResource>(bag[r]).fill(r));
  if (!rest.length) return { type: 'take-candy', resource: first! };
  const more = emptyBag();
  for (const r of rest) more[r]++;
  return { type: 'take-candy', resource: first!, more };
}

/** The confirm button's text for the chosen cards. */
function takeLabel(bag: ResourceBag): string {
  const picked = resourceCount(bag);
  if (!picked) return 'Choose a card';
  if (picked > 1) return `Take ${picked} cards`;
  return `Take ${tradableLabel(CLASSIC_RESOURCES.find(r => bag[r])!)}`;
}

/** Picks made before your first one on `shown`: every pick on the trains ahead of it, then its own; null with none there. */
function picksBeforeOn(trains: CandyCargo[], shown: CandyCargo, playerId: string): number | null {
  const at = shown.picks.findIndex(p => p.playerId === playerId);
  if (at < 0) return null;
  const ahead = trains.slice(0, trains.indexOf(shown)).reduce((sum, cargo) => sum + cargo.picks.length, 0);
  return ahead + at;
}

/** The footer line while it isn't your pick yet. */
function waitLine(before: number | null): string {
  if (before === null) return 'You have no pick on this train';
  if (!before) return 'Your pick is next';
  return `${before} pick${before === 1 ? '' : 's'} before yours`;
}

/** One button per loaded train, in its color, to look at what each carries. */
function TrainTabs({ trains, shown, show }: { trains: CandyCargo[]; shown: number; show: (train: number) => void }) {
  return (
    <div className="candy-tabs" role="group" aria-label="Candy trains">
      {trains.map(cargo => (
        <button key={cargo.train} type="button" aria-pressed={cargo.train === shown} onClick={() => show(cargo.train)}>
          <span className="candy-tab-dot" style={{ background: TRAIN_COLORS[cargo.train % TRAIN_COLORS.length] }} />
          Train {cargo.train + 1}
        </button>
      ))}
    </div>
  );
}

/**
 * Pick cards from the candy train: one per pick in a row that is yours (a city's two, or the next
 * building's when no one else picks in between), confirmed together. Each card shows how many are
 * left. Before your turn the cards show greyed out, with how many picks come before yours.
 */
export default function CandyPanel({
  view,
  busy,
  send,
  secondsLeft,
}: {
  view: GameView;
  busy: boolean;
  send: (a: GameAction) => void;
  /** Seconds before a bot picks for you. */
  secondsLeft: number | null;
}) {
  const load = view.candyLoad!;
  const trains = candyTrainsLeft(load);
  // Shows the first train you pick from until you choose another tab.
  const mine = trains.find(cargo => cargo.picks.some(p => p.playerId === view.selfId)) ?? load;
  const [tab, setTab] = useState<number | null>(null);
  const shown = trains.find(cargo => cargo.train === tab) ?? mine;
  // Chosen cards belong to this train stop: once anyone picks, the choice starts over.
  const stop = `${load.train}:${load.picks.length}:${load.cards.join()}`;
  const [chosen, setChosen] = useState({ stop, bag: emptyBag() });
  const bag = chosen.stop === stop ? chosen.bag : emptyBag();
  const setBag = (next: ResourceBag) => setChosen({ stop, bag: next });
  const turn = shown === load ? candyRun(load, view.selfId) : 0;
  const run = Math.max(1, turn);
  const picked = resourceCount(bag);
  const onTrain = (r: string) => shown.cards.filter(c => c === r).length;
  // With one pick, a new card replaces the chosen one; with more, cards add up to the run.
  const left = (r: string) => onTrain(r) - (run > 1 ? bag[r as ClassicResource] : 0);
  const pick = (r: ClassicResource) => setBag(withItem(run === 1 ? emptyBag() : bag, r, 1) as ResourceBag);
  const status = turn
    ? `${picked} / ${run} chosen${secondsLeft === null ? '' : ` · ${secondsLeft}s`}`
    : waitLine(picksBeforeOn(trains, shown, view.selfId));
  return (
    <Panel
      title="Candy train"
      heading={trains.length > 1 ? <TrainTabs trains={trains} shown={shown.train} show={setTab} /> : undefined}
      status={status}
      action={
        <button
          className="button primary"
          disabled={busy || !turn || !picked}
          onClick={() => {
            send(takeAction(bag));
            setBag(emptyBag());
          }}
        >
          <Check size={18} />
          {turn ? takeLabel(bag) : 'Wait'}
        </button>
      }
    >
      <div className={turn ? undefined : 'candy-waiting'}>
        <Palette
          items={[...CLASSIC_RESOURCES]}
          label="Cards on the candy train"
          name={r => `Choose ${tradableLabel(r)} (${left(r)} on the train)`}
          disabled={r => busy || !turn || left(r) <= 0 || (run > 1 && picked >= run)}
          pressed={r => bag[r as ClassicResource] > 0}
          count={left}
          pick={r => pick(r as ClassicResource)}
        />
      </div>
      {turn > 1 && (
        <Chosen
          bag={bag}
          label="Take"
          direction="in"
          hint={`Choose up to ${run} cards`}
          remove={r => setBag(withItem(bag, r, -1) as ResourceBag)}
        />
      )}
    </Panel>
  );
}
