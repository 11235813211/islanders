import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { scoutRules, stationHexes } from '../../../shared/cartographers';
import { emptyBag } from '../../../shared/engine';
import { payingNumbers } from '../../../shared/rules';
import { paysChoice } from '../../../shared/seafaring';
import { type GameLog, type GameView, type Hex, RESOURCES, type Resource } from '../../../shared/types';
import { useFreshLog } from '../../hooks/useFreshLog';
import { FlyingCard, onScreen, playerSpot, ResourceFace } from './flights';

interface Flight {
  id: string;
  playerId: string;
  resource: Resource;
  from: { x: number; y: number };
  to: { x: number; y: number };
  delay: number;
}

/** Seconds before cards leave a rolled tile, so the dice land first. */
const AFTER_DICE = 1.1;

/** Tiles that paid this player on a roll of `total` (resource tiles of `resource`, or gold and volcanoes). */
function sources(view: GameView, playerId: string, total: number | null, pays: (hex: Hex) => boolean): Hex[] {
  const towers = stationHexes(view, playerId);
  return view.board.hexes.filter(
    hex =>
      total !== null &&
      payingNumbers(hex, hex.id === view.robber, scoutRules(view)).includes(total) &&
      pays(hex) &&
      (hex.vertexIds.some(v => view.buildings[v]?.playerId === playerId) || towers.has(hex.id)),
  );
}

/** One flight per card gained from a roll or a gold choice in this log entry. */
function flightsFor(entry: GameLog, view: GameView): Flight[] {
  const event = entry.event;
  const flights: Flight[] = [];
  const add = (
    playerId: string,
    resource: Resource,
    count: number,
    from: { x: number; y: number }[],
    delay: number,
  ) => {
    const to = playerSpot(view, playerId);
    for (let i = 0; i < count; i++) {
      const hex = from[i % Math.max(1, from.length)];
      const start = hex ? onScreen(hex.x, hex.y) : null;
      if (!start) continue;
      flights.push({
        id: `${entry.id}-${playerId}-${resource}-${i}`,
        playerId,
        resource,
        from: start,
        to,
        delay: delay + i * 0.12,
      });
    }
  };
  if (event?.kind === 'roll') {
    const total = event.dice[0] + event.dice[1];
    let n = 0;
    for (const [playerId, bag] of Object.entries(event.gains))
      for (const r of RESOURCES)
        if (bag[r])
          add(
            playerId,
            r,
            bag[r],
            sources(view, playerId, total, h => h.terrain === r),
            AFTER_DICE + n++ * 0.1,
          );
  }
  if (event?.kind === 'gold') {
    const total = view.dice ? view.dice[0] + view.dice[1] : null;
    const from = sources(view, event.playerId, total, h => paysChoice(h.terrain));
    for (const r of RESOURCES) if (event.resources[r]) add(event.playerId, r, event.resources[r], from, 0);
  }
  // A candy card leaves the train from the picker's building on the track.
  if (event?.kind === 'candy') {
    const at = view.board.vertices.find(v => v.id === event.vertexId);
    add(event.playerId, event.resource, 1, at ? [at] : [], 0);
  }
  return flights;
}

/** Seconds into its flight when a card reaches the hand (see the resource-flight animation). */
const LANDS = 1.15;

/** A card still in the air: its owner's hand and card count don't show it yet. */
export type Airborne = Pick<Flight, 'id' | 'playerId' | 'resource'>;

/** Every card a roll or gold choice in this entry paid out, whether or not it gets a flight. */
function cardsIn(entry: GameLog): Airborne[] {
  const event = entry.event;
  const bags =
    event?.kind === 'roll'
      ? Object.entries(event.gains)
      : event?.kind === 'gold'
        ? [[event.playerId, event.resources] as const]
        : event?.kind === 'candy'
          ? [[event.playerId, { ...emptyBag(), [event.resource]: 1 }] as const]
          : [];
  return bags.flatMap(([playerId, bag]) =>
    RESOURCES.flatMap(resource =>
      Array.from({ length: bag[resource] }, (_, i) => ({
        id: `${entry.id}-${playerId}-${resource}-${i}`,
        playerId,
        resource,
      })),
    ),
  );
}

/** The view as hands should show it: cards still flying to a player aren't counted until they land. */
function landed(view: GameView, airborne: Airborne[]): GameView {
  if (!airborne.length) return view;
  const hand = { ...view.hand };
  for (const card of airborne)
    if (card.playerId === view.selfId) hand[card.resource] = Math.max(0, hand[card.resource] - 1);
  const players = view.players.map(p => ({
    ...p,
    resourceCount: Math.max(0, p.resourceCount - airborne.filter(a => a.playerId === p.id).length),
  }));
  return { ...view, hand, players };
}

/**
 * The view for hands and the scoreboard, plus the props ResourceFlights needs. Cards from log
 * entries ResourceFlights hasn't launched yet already count as airborne, so a new card never shows
 * in the hand for a frame and then vanishes when its flight starts.
 */
export function useLandedView(view: GameView): { shown: GameView; flights: FlightProps } {
  const [airborne, setAirborne] = useState<Airborne[]>([]);
  const [launched, setLaunched] = useState(() => view.log.at(-1)?.id ?? 0);
  const waiting = view.log.filter(entry => entry.id > launched).flatMap(cardsIn);
  return { shown: landed(view, [...airborne, ...waiting]), flights: { setAirborne, setLaunched } };
}

interface FlightProps {
  setAirborne: (update: (airborne: Airborne[]) => Airborne[]) => void;
  /** The newest log entry whose flights have started. */
  setLaunched: (id: number) => void;
}

/**
 * Resource cards flying from the tiles that paid them to whoever received them, so everyone sees
 * who got what. `setAirborne` hears which cards are still in the air, so hands count them on landing.
 */
export default function ResourceFlights({ view, setAirborne, setLaunched }: { view: GameView } & FlightProps) {
  const fresh = useFreshLog(view.log);
  const [flights, setFlights] = useState<Flight[]>([]);
  const played = useRef(new Set<number>());
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const latest = view.log.at(-1)?.id ?? 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: new log entries are what start flights.
  useLayoutEffect(() => {
    const next: Flight[] = [];
    for (const entry of fresh) {
      if (played.current.has(entry.id)) continue;
      played.current.add(entry.id);
      next.push(...flightsFor(entry, view));
    }
    // In the same render as the flights: cards that got no flight (tile off screen) show at once.
    setLaunched(latest);
    if (!next.length) return;
    const ids = new Set(next.map(f => f.id));
    setFlights(current => [...current, ...next]);
    setAirborne(current => [...current, ...next.map(({ id, playerId, resource }) => ({ id, playerId, resource }))]);
    for (const f of next)
      timers.current.push(
        setTimeout(() => setAirborne(current => current.filter(a => a.id !== f.id)), (f.delay + LANDS) * 1000),
      );
    timers.current.push(setTimeout(() => setFlights(current => current.filter(f => !ids.has(f.id))), 4000));
  }, [latest]);
  useEffect(() => () => timers.current.forEach(clearTimeout), []);
  if (!flights.length) return null;
  return createPortal(
    <div className="resource-flights" aria-hidden="true">
      {flights.map(f => (
        <FlyingCard key={f.id} from={f.from} to={f.to} delay={f.delay}>
          <ResourceFace resource={f.resource} />
        </FlyingCard>
      ))}
    </div>,
    document.body,
  );
}
