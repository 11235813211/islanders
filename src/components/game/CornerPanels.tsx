// Panels that open in the board's corner, like the trade panel: discarding on a 7, choosing
// gold, Year of Plenty, and Monopoly. Each picks resources by tapping cards, then confirms with one button.
import { ArrowDown, ArrowUp, Check, X } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { choiceFits, choiceGroups, choiceLimit } from '../../../shared/choices';
import { emptyBag, resourceCount } from '../../../shared/engine';
import {
  type GameAction,
  type GameView,
  RESOURCES,
  type Resource,
  type Tradable,
  type TradeBag,
} from '../../../shared/types';
import { blockedReason, cardToPlay } from './DevelopmentHand';
import {
  bagHas,
  bagTotal,
  held,
  TradableIcon,
  tileResourcesIn,
  tradableLabel,
  tradableStyle,
  tradablesFor,
  withItem,
} from './tradables';

/** Header, body and footer shared by every corner panel (and the discovery purchase panel). */
export function Panel({
  title,
  heading,
  close,
  status,
  action,
  children,
}: {
  title: string;
  /** Shown in the header in place of the title (still the dialog's name), such as tabs. */
  heading?: ReactNode;
  close?: () => void;
  status: string;
  action: ReactNode;
  children: ReactNode;
}) {
  return (
    <section
      className="trade-composer"
      role="dialog"
      aria-label={title}
      onKeyDown={event => {
        if (event.key === 'Escape') close?.();
      }}
    >
      <header>
        {heading ?? <strong>{title}</strong>}
        {close && (
          <button className="icon-button" aria-label={`Close ${title}`} onClick={close}>
            <X size={18} />
          </button>
        )}
      </header>
      {children}
      <footer>
        <span>{status}</span>
        {action}
      </footer>
    </section>
  );
}

const ALL: Tradable[] = [...RESOURCES, 'discovery'];

/** A row of chosen cards; tapping one takes it back out. */
export function Chosen({
  bag,
  label,
  direction,
  hint,
  remove,
}: {
  bag: TradeBag;
  label: string;
  direction: 'in' | 'out';
  hint: string;
  remove: (item: Tradable) => void;
}) {
  return (
    <div className={`trade-selection ${direction === 'in' ? 'want' : 'give'}`} role="group" aria-label={label}>
      <span className="trade-direction">
        {direction === 'in' ? <ArrowDown size={25} /> : <ArrowUp size={25} />}
        <small>{label}</small>
      </span>
      <div className="trade-selected-cards">
        {ALL.filter(r => bagHas(bag, r) > 0).map(r => (
          <button
            key={r}
            className="trade-card"
            style={tradableStyle(r)}
            aria-label={`Put back one ${tradableLabel(r)}`}
            onClick={() => remove(r)}
          >
            <TradableIcon item={r} size={26} />
            <strong>{bagHas(bag, r)}</strong>
          </button>
        ))}
        {!bagTotal(bag) && <span className="trade-hint">{hint}</span>}
      </div>
    </div>
  );
}

/** One button per item (resources, and discoveries where allowed), as in the trade panel's "receive" row. */
export function Palette({
  items,
  label,
  name,
  disabled,
  pressed,
  count,
  pick,
}: {
  items: Tradable[];
  label: string;
  name: (item: Tradable) => string;
  disabled: (item: Tradable) => boolean;
  pressed?: (item: Tradable) => boolean;
  /** A small number on each card, such as how many the bank has left. */
  count?: (item: Tradable) => number | null;
  pick: (item: Tradable) => void;
}) {
  return (
    <div className="trade-palette" role="group" aria-label={label}>
      {items.map(r => (
        <button
          className="trade-card"
          style={tradableStyle(r)}
          key={r}
          aria-label={name(r)}
          aria-pressed={pressed?.(r)}
          disabled={disabled(r)}
          onClick={() => pick(r)}
        >
          <TradableIcon item={r} size={28} />
          {/* Lodestone and Discovery need a smaller size to fit the card. */}
          <span className={tradableLabel(r).length > 7 ? 'long-label' : undefined}>{tradableLabel(r)}</span>
          {count?.(r) != null && <strong className="bank-badge">{count(r)}</strong>}
        </button>
      ))}
    </div>
  );
}

const without = (bag: TradeBag, r: Tradable): TradeBag => withItem(bag, r, -1);

/** Cards you must hand over now: a discard on a 7 (or Saboteur), or a Wedding gift. */
export function cardsOwed(view: GameView): number {
  if (view.phase === 'gift') return view.ck?.gifts[view.selfId] ?? 0;
  return view.phase === 'discard' ? (view.pendingDiscards[view.selfId] ?? 0) : 0;
}

/** Add one card (or discovery, where it counts) from your hand to a discard, within what you hold and owe. */
export function addDiscard(bag: TradeBag, item: Tradable, view: GameView): TradeBag {
  const owed = cardsOwed(view);
  if (!tradablesFor(view, 'discard').includes(item)) return bag;
  if (bagHas(bag, item) >= held(view, item) || bagTotal(bag) >= owed) return bag;
  return withItem(bag, item, 1);
}

/** On a 7: tap cards in your hand to set them aside, tap them here to keep them. */
export function DiscardPanel({
  view,
  bag,
  setBag,
  busy,
  send,
}: {
  view: GameView;
  bag: TradeBag;
  setBag: (bag: TradeBag) => void;
  busy: boolean;
  send: (a: GameAction) => void;
}) {
  const owed = cardsOwed(view);
  const count = bagTotal(bag);
  // A Wedding gift is chosen the same way, but goes to the player who played the card.
  const gift = view.phase === 'gift';
  const to = view.players.find(p => p.id === view.turnPlayerId)?.name;
  return (
    <Panel
      title={gift ? `Wedding gift for ${to}` : 'Discard resources'}
      status={`${count} / ${owed} chosen`}
      action={
        <button
          className="button primary"
          disabled={busy || count !== owed}
          onClick={() => send(gift ? { type: 'give-cards', resources: bag } : { type: 'discard', resources: bag })}
        >
          <Check size={18} />
          {gift ? `Give ${owed}` : `Discard ${owed}`}
        </button>
      }
    >
      <Chosen
        bag={bag}
        label={gift ? 'Give' : 'Discard'}
        direction="out"
        hint={`Tap ${owed} cards in your hand`}
        remove={r => setBag(without(bag, r))}
      />
    </Panel>
  );
}

/** Year of Plenty: pick up to two cards the bank still has. */
export function PlentyPanel({
  view,
  busy,
  send,
  close,
}: {
  view: GameView;
  busy: boolean;
  send: (a: GameAction) => void;
  close: () => void;
}) {
  const [bag, setBag] = useState<TradeBag>(emptyBag);
  const picked = bagTotal(bag);
  const reason = blockedReason(view, 'year-of-plenty');
  return (
    <Panel
      title="Year of Plenty"
      close={close}
      status={reason ?? 'Take any two from the bank'}
      action={
        <button
          className="button primary"
          disabled={busy || reason !== null || picked < 1}
          onClick={() => {
            send({ type: 'play-plenty', cardId: cardToPlay(view, 'year-of-plenty'), resources: bag });
            close();
          }}
        >
          <Check size={18} />
          Take {picked === 1 ? '1 resource' : `${picked} resources`}
        </button>
      }
    >
      <Palette
        items={tradablesFor(view, 'take')}
        label="Choose resources to take"
        name={r => `Take one more ${tradableLabel(r)}`}
        disabled={r => busy || picked >= 2 || !(r === 'discovery' ? view.discoveryInSupply : view.bank[r])}
        count={r => (r === 'discovery' ? view.discoveryBank : (view.bankCounts?.[r] ?? null))}
        pick={r => setBag(withItem(bag, r, 1))}
      />
      <Chosen bag={bag} label="Take" direction="in" hint="Choose cards above" remove={r => setBag(without(bag, r))} />
    </Panel>
  );
}

/** Monopoly: name one resource; every opponent hands over all of it. */
export function MonopolyPanel({
  view,
  busy,
  send,
  close,
}: {
  view: GameView;
  busy: boolean;
  send: (a: GameAction) => void;
  close: () => void;
}) {
  const [choice, setChoice] = useState<Tradable | null>(null);
  const reason = blockedReason(view, 'monopoly');
  return (
    <Panel
      title="Monopoly"
      close={close}
      status={reason ?? 'Every opponent gives you all of it'}
      action={
        <button
          className="button primary"
          disabled={busy || reason !== null || !choice}
          onClick={() => {
            if (!choice) return;
            send({ type: 'play-monopoly', cardId: cardToPlay(view, 'monopoly'), resource: choice });
            close();
          }}
        >
          <Check size={18} />
          {choice ? `Take all ${tradableLabel(choice)}` : 'Choose a resource'}
        </button>
      }
    >
      <Palette
        items={tradablesFor(view, 'take')}
        label="Choose a resource"
        name={tradableLabel}
        disabled={() => busy}
        pressed={r => choice === r}
        pick={setChoice}
      />
    </Panel>
  );
}

/** The pick panel's title: a starting pick in setup, a split tile's choice, or gold. */
function goldTitle(view: GameView, split: boolean): string {
  if (view.phase === 'setup-road') return 'Starting resources';
  return split ? 'Choose resources' : 'Gold';
}

/** Gold fields and volcanoes: pick the resources you are owed (everyone owed picks at once). */
export function GoldPanel({
  view,
  busy,
  send,
  secondsLeft,
}: {
  view: GameView;
  busy: boolean;
  send: (a: GameAction) => void;
  /** Seconds before an Advanced bot picks for you. */
  secondsLeft: number | null;
}) {
  const [bag, setBag] = useState(emptyBag);
  const total = view.pendingGold[view.selfId] ?? 0;
  const splits = view.pendingSplit[view.selfId] ?? [];
  const groups = choiceGroups(total, splits);
  // The engine pays no more than the bank holds (exact counts are known only when the room shows them).
  const stock = view.bankCounts;
  const known = Object.fromEntries(RESOURCES.map(r => [r, stock ? stock[r] : view.bank[r] ? total : 0]));
  const owed = Math.min(total, choiceLimit(groups, known as Record<Resource, number>));
  const picked = resourceCount(bag);
  const outOf = (r: Resource) => (stock ? bag[r] >= stock[r] : !view.bank[r]);
  // A split tile pays one of its two: a card that wouldn't fit any owed pick stays off.
  const fits = (r: Resource) => choiceFits(withItem(bag, r, 1), groups);
  return (
    <Panel
      title={goldTitle(view, splits.length > 0)}
      status={`${picked} / ${owed} chosen${secondsLeft === null ? '' : ` · ${secondsLeft}s`}`}
      action={
        <button
          className="button primary"
          disabled={busy || picked !== owed}
          onClick={() => send({ type: 'choose-gold', resources: bag })}
        >
          <Check size={18} />
          Take {owed === 1 ? '1 resource' : `${owed} resources`}
        </button>
      }
    >
      {splits.map(split => (
        <p key={split.options.join()} className="trade-hint">
          Split tile: {split.options.map(tradableLabel).join(' or ')} × {split.count}
        </p>
      ))}
      <Palette
        items={tileResourcesIn(view)}
        label="Choose resources from gold"
        name={r => `Take one more ${tradableLabel(r)}`}
        disabled={r => busy || picked >= owed || r === 'discovery' || outOf(r) || !fits(r)}
        count={r => (r === 'discovery' ? null : (view.bankCounts?.[r] ?? null))}
        pick={r => setBag(withItem(bag, r, 1))}
      />
      <Chosen bag={bag} label="Take" direction="in" hint="Choose cards above" remove={r => setBag(without(bag, r))} />
    </Panel>
  );
}
