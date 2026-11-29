import { ArrowDown, ArrowUp, Check, Repeat2, X } from 'lucide-react';
import type { CSSProperties, ReactNode } from 'react';
import { playerVars } from '../../../shared/colors';
import {
  type GameAction,
  type GameView,
  RESOURCES,
  type Tradable,
  type TradeBag,
  type TradeCounter,
  type TradeOffer,
} from '../../../shared/types';
import { bagHas, held, TradableIcon, tradableLabel, tradableStyle } from './tradables';

const ITEMS: Tradable[] = [...RESOURCES, 'discovery'];

/** The cards on one side of a trade, outlined green (you get them) or red (you give them). */
export function Bundle({ bag, side }: { bag: TradeBag; side: 'get' | 'give' }) {
  return (
    <span className="trade-bundle">
      {ITEMS.filter(r => bagHas(bag, r) > 0).map(r => (
        <span
          className={`trade-chip ${side}`}
          style={tradableStyle(r)}
          key={r}
          role="img"
          aria-label={`${bagHas(bag, r)} ${tradableLabel(r)}`}
        >
          <TradableIcon item={r} size={22} />
          <strong>{bagHas(bag, r)}</strong>
        </span>
      ))}
    </span>
  );
}

/** What you get (green, arrow down) or give (red, arrow up), from the viewer's side of the trade. */
function Side({ bag, side }: { bag: TradeBag; side: 'get' | 'give' }) {
  return (
    <span className={`offer-side ${side}`} aria-label={side === 'get' ? 'You get' : 'You give'}>
      <span className="offer-arrow" aria-hidden="true">
        {side === 'get' ? <ArrowDown size={17} /> : <ArrowUp size={17} />}
      </span>
      <Bundle bag={bag} side={side} />
    </span>
  );
}

type Answer = 'yes' | 'no' | 'counter' | 'waiting';
function answerOf(offer: TradeOffer, id: string): Answer {
  if (offer.acceptedBy.includes(id)) return 'yes';
  if (offer.declinedBy.includes(id)) return 'no';
  if (offer.counters.some(c => c.fromId === id)) return 'counter';
  return 'waiting';
}
const ANSWER_ICON: Record<Answer, ReactNode> = {
  yes: <Check size={15} strokeWidth={3} />,
  no: <X size={15} strokeWidth={3} />,
  counter: <Repeat2 size={15} strokeWidth={2.5} />,
  waiting: <span className="answer-wait">?</span>,
};
const ANSWER_TEXT: Record<Answer, string> = {
  yes: 'accepted',
  no: 'declined',
  counter: 'countered',
  waiting: 'has not answered',
};

/**
 * One small chip per recipient in their seat color with ?, ✓, ✗, or a counter (names only in the
 * label and tooltip, to keep the notice compact). The offering player taps a ✓ to trade.
 */
function Answers({
  view,
  offer,
  canConfirm,
  send,
}: {
  view: GameView;
  offer: TradeOffer;
  canConfirm: boolean;
  send: (a: GameAction) => void;
}) {
  return (
    <fieldset className="offer-answers" aria-label="Answers">
      {offer.to.map(id => {
        const player = view.players.find(p => p.id === id);
        if (!player) return null;
        const answer = answerOf(offer, id);
        const style = playerVars(player.color) as CSSProperties;
        const label = `${player.name} ${ANSWER_TEXT[answer]}`;
        return canConfirm && answer === 'yes' ? (
          <button
            key={id}
            type="button"
            className={`offer-answer ${answer} confirm`}
            style={style}
            aria-label={`Trade with ${player.name}`}
            data-tip={`Trade with ${player.name}`}
            onClick={() => send({ type: 'confirm-trade', offerId: offer.id, playerId: id })}
          >
            {ANSWER_ICON[answer]}
          </button>
        ) : (
          <span
            key={id}
            className={`offer-answer ${answer}`}
            style={style}
            role="img"
            aria-label={label}
            data-tip={label}
          >
            {ANSWER_ICON[answer]}
          </span>
        );
      })}
    </fieldset>
  );
}

/** Yes (its pie shows the time left), no, and (not on a counter-offer) counter. */
function AnswerButtons({
  view,
  offer,
  progress,
  disabled,
  send,
  counter,
  what = 'trade',
}: {
  view: GameView;
  offer: TradeOffer;
  progress: number;
  disabled: boolean;
  send: (a: GameAction) => void;
  counter: (offer: TradeOffer) => void;
  /** Names the offer in the buttons' labels, e.g. "Player 1's counter-offer". */
  what?: string;
}) {
  const answer = answerOf(offer, view.selfId);
  const affordable = ITEMS.every(r => held(view, r) >= bagHas(offer.want, r));
  return (
    <div className="offer-actions">
      <button
        type="button"
        className="answer-button yes"
        style={{ '--progress': `${progress * 360}deg` } as CSSProperties}
        aria-label={`Accept ${what}`}
        aria-pressed={answer === 'yes'}
        data-tip={affordable ? 'Accept' : 'Not enough cards'}
        disabled={disabled || !affordable}
        onClick={() => send({ type: 'accept-trade', offerId: offer.id })}
      >
        <Check size={19} strokeWidth={3} />
      </button>
      <button
        type="button"
        className="answer-button no"
        aria-label={`Decline ${what}`}
        aria-pressed={answer === 'no'}
        data-tip="Decline"
        disabled={disabled}
        onClick={() => send({ type: 'decline-trade', offerId: offer.id })}
      >
        <X size={19} strokeWidth={3} />
      </button>
      {/* A counter-offer takes only a yes or a no. */}
      {!offer.counterOf && (
        <button
          type="button"
          className="answer-button counter tip-end"
          aria-label="Counter-offer"
          aria-pressed={answer === 'counter'}
          data-tip="Propose different terms"
          disabled={disabled}
          onClick={() => counter(offer)}
        >
          <Repeat2 size={19} strokeWidth={2.5} />
        </button>
      )}
    </div>
  );
}

/**
 * A counter-offer, shown once, under the offer it answers. Its author sees it from their side and
 * confirms with whoever said yes; the original offerer accepts it with one button; anyone else it
 * went to answers yes or no right here. Everyone sees everyone's answers.
 */
function CounterRow({
  view,
  offer,
  counter,
  open,
  now,
  disabled,
  send,
}: {
  view: GameView;
  offer: TradeOffer;
  counter: TradeCounter;
  /** The counter as an offer of its own to the other players, while it is open. */
  open: TradeOffer | undefined;
  now: number;
  disabled: boolean;
  send: (a: GameAction) => void;
}) {
  const name = playerName(view, counter.fromId);
  const mine = offer.fromId === view.selfId;
  const own = counter.fromId === view.selfId;
  const asked = !!open && open.to.includes(view.selfId) && view.role !== 'spectator';
  return (
    <div className="offer-counter">
      <div className="offer-content">
        <div className="offer-head">
          <span className="offer-from">{own ? 'Your counter' : `${name} counters`}</span>
          {open && <Answers view={view} offer={open} canConfirm={own && !disabled} send={send} />}
        </div>
        <div className="offer-exchange">
          {mine || own || asked ? (
            <>
              <Side bag={own ? counter.want : counter.give} side="get" />
              <Side bag={own ? counter.give : counter.want} side="give" />
            </>
          ) : (
            <NeutralTerms give={counter.give} want={counter.want} />
          )}
        </div>
      </div>
      {mine ? (
        <div className="offer-actions">
          <button
            type="button"
            className="answer-button yes tip-end"
            aria-label={`Accept ${name}'s counter-offer`}
            data-tip="Accept this counter-offer"
            disabled={disabled}
            onClick={() => send({ type: 'accept-counter', offerId: offer.id, counterId: counter.id })}
          >
            <Check size={19} strokeWidth={3} />
          </button>
        </div>
      ) : asked ? (
        <AnswerButtons
          view={view}
          offer={open}
          progress={timeLeft(view, open, now)}
          disabled={disabled}
          send={send}
          counter={() => {}}
          what={`${name}'s counter-offer`}
        />
      ) : own && open ? (
        <div className="offer-actions">
          <button
            type="button"
            className="answer-button no tip-end"
            aria-label="Withdraw counter-offer"
            data-tip="Withdraw"
            disabled={disabled}
            onClick={() => send({ type: 'cancel-trade', offerId: open.id })}
          >
            <X size={19} strokeWidth={3} />
          </button>
        </div>
      ) : null}
    </div>
  );
}

const playerName = (view: GameView, id: string) => view.players.find(p => p.id === id)?.name ?? 'Someone';

/** The share of an offer's time still left, 0 to 1 (frozen while the game is paused). */
function timeLeft(view: GameView, offer: TradeOffer, now: number): number {
  const clock = view.pausedAt ?? now;
  return Math.max(0, Math.min(1, (offer.expiresAt - clock) / (offer.expiresAt - offer.createdAt)));
}

/** Terms between two other players: what the proposer gives, then what they ask for. */
function NeutralTerms({ give, want }: { give: TradeBag; want: TradeBag }) {
  return (
    <>
      <Bundle bag={give} side="give" />
      <span className="offer-for">for</span>
      <Bundle bag={want} side="get" />
    </>
  );
}

/** The heading: whose offer, and to whom when it wasn't sent to everyone. */
function offerTitle(view: GameView, offer: TradeOffer, asked: boolean): string {
  const name = (id: string) => view.players.find(p => p.id === id)?.name ?? 'Someone';
  const everyone = offer.to.length === view.players.length - 1;
  const recipients = everyone || asked ? '' : ` to ${offer.to.map(name).join(', ')}`;
  if (offer.counterOf) {
    const original = view.tradeOffers.find(o => o.id === offer.counterOf);
    const whose = original ? (original.fromId === view.selfId ? ' to your offer' : ` to ${name(original.fromId)}`) : '';
    return offer.fromId === view.selfId ? `Your counter${whose}` : `${name(offer.fromId)} counters${whose}`;
  }
  return offer.fromId === view.selfId ? `Your offer${recipients}` : `${name(offer.fromId)} offers${recipients}`;
}

/** Every open offer, oldest first, one below another, each with its counters inside. */
export function TradeNotice(props: {
  view: GameView;
  busy: boolean;
  now: number;
  send: (a: GameAction) => void;
  counter: (offer: TradeOffer) => void;
}) {
  const { view, now } = props;
  const showing = (offer: TradeOffer | undefined) => !!offer && timeLeft(view, offer, now) > 0;
  // A counter shows inside the offer it answers; it gets a card of its own only once that offer closes.
  const own = view.tradeOffers.filter(
    o => showing(o) && !(o.counterOf && showing(view.tradeOffers.find(p => p.id === o.counterOf))),
  );
  return (
    <>
      {own.map(offer => (
        <OfferCard key={offer.id} {...props} offer={offer} />
      ))}
    </>
  );
}

/**
 * An open offer, as seen by everyone at the table. Its author and the players it was sent to see
 * it from their side: what you get (green, down) and what you give (red, up). Recipients keep
 * seeing it after answering, so they can change their answer until it closes. Every answer and
 * counter shows to everyone.
 */
function OfferCard({
  view,
  offer,
  busy,
  now,
  send,
  counter,
}: {
  view: GameView;
  offer: TradeOffer;
  busy: boolean;
  now: number;
  send: (a: GameAction) => void;
  counter: (offer: TradeOffer) => void;
}) {
  const mine = offer.fromId === view.selfId;
  const asked = offer.to.includes(view.selfId) && view.role !== 'spectator';
  const name = (id: string) => playerName(view, id);
  const progress = timeLeft(view, offer, now);
  const paused = view.pausedAt !== null;
  const answer = answerOf(offer, view.selfId);
  // Off-turn offers say how a deal without the player whose turn it is works (that player needn't be told).
  const offTurn = offer.fromId !== view.activePlayerId && view.selfId !== view.activePlayerId;
  return (
    <section className="trade-notice" aria-label="Trade offer">
      <div className="offer-content">
        <div className="offer-head">
          <span className="offer-from">{offerTitle(view, offer, asked)}</span>
          <Answers view={view} offer={offer} canConfirm={mine && !busy && !paused} send={send} />
        </div>
        <div className="offer-exchange">
          {mine || asked ? (
            <>
              <Side bag={mine ? offer.want : offer.give} side="get" />
              <Side bag={mine ? offer.give : offer.want} side="give" />
            </>
          ) : (
            <NeutralTerms give={offer.give} want={offer.want} />
          )}
        </div>
      </div>
      {mine ? (
        <div className="offer-actions">
          <span
            className="offer-pie"
            role="img"
            aria-label="Offer time remaining"
            style={{ '--progress': `${progress * 360}deg` } as CSSProperties}
          />
          <button
            type="button"
            className="answer-button no tip-end"
            aria-label="Withdraw offer"
            data-tip="Withdraw"
            disabled={busy || paused}
            onClick={() => send({ type: 'cancel-trade', offerId: offer.id })}
          >
            <X size={19} strokeWidth={3} />
          </button>
        </div>
      ) : asked ? (
        <AnswerButtons
          view={view}
          offer={offer}
          progress={progress}
          disabled={busy || paused}
          send={send}
          counter={counter}
        />
      ) : null}
      {offTurn && (
        <p className="offer-note">
          A trade without {name(view.activePlayerId ?? '')} happens on the next turn of either player.
        </p>
      )}
      {offer.counters.map(c => (
        <CounterRow
          key={c.id}
          view={view}
          offer={offer}
          counter={c}
          open={view.tradeOffers.find(o => o.counterOf === offer.id && o.fromId === c.fromId)}
          now={now}
          disabled={busy || paused}
          send={send}
        />
      ))}
      {!mine && answer === 'yes' && <p className="offer-note">Waiting for {name(offer.fromId)}.</p>}
    </section>
  );
}
