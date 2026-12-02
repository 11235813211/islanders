import { ArrowLeftRight, Eraser, FlipHorizontal2, Pause, Play, Plus, Trash2 } from 'lucide-react';
import type { ReactNode } from 'react';
import type { BoardDesign } from '../../../shared/maps';
import { canFlipRail, deleteCandyRoute, replaceCandyRoute, reverseCandyRoute } from '../../../shared/maps/candy-edit';
import { CANDY_LIMITS, DEFAULT_TRAIN_DOTS, numbersWithDots, TRAIN_DOTS } from '../../../shared/maps/candy-train';
import type { CandyRoute } from '../../../shared/maps/types';
import './candy.css';

export interface CandyTrainControls {
  /** The train being edited; past the last one while a new train waits for its first edge. */
  route: number;
  select: (route: number) => void;
  /** Taps remove track (as Shift does). */
  erasing: boolean;
  erase: (on: boolean) => void;
  paused: boolean;
  pause: () => void;
}

/** A square icon button whose name shows as its tooltip. */
function IconButton({
  label,
  disabled,
  pressed,
  onClick,
  children,
}: {
  label: string;
  disabled?: boolean;
  pressed?: boolean;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className="candy-icon"
      aria-label={label}
      data-tip={label}
      aria-pressed={pressed}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** What the hint line says about the selected route. */
function routeHint(route: CandyRoute | undefined, { route: index, erasing }: CandyTrainControls): string {
  if (erasing) return 'Tap or drag along track to remove it.';
  if (!route || route.corners.length < 2) return 'Tap an edge to start a train.';
  const edges = route.corners.length - 1;
  return `Train ${index + 1} · ${edges} edge${edges === 1 ? '' : 's'}. Tap or drag on from either end; Shift-click removes track; tap another train to edit it.`;
}

/** Either roll with the route's dots (drawn each game), or one exact roll. */
function RollChoice({
  route,
  dots,
  update,
}: {
  route: CandyRoute | undefined;
  dots: number;
  update: (change: (r: CandyRoute) => CandyRoute) => void;
}) {
  const [low, high] = numbersWithDots(dots);
  const choices: { roll: number | undefined; label: string; name: string }[] = [
    { roll: undefined, label: `${low}/${high}`, name: `Either ${low} or ${high}, drawn each game` },
    ...(low === high ? [] : [low, high].map(n => ({ roll: n, label: String(n), name: `Always ${n}` }))),
  ];
  return (
    <fieldset className="dot-limit candy-roll" aria-label="Train number" disabled={!route}>
      {choices.map(choice => (
        <button
          key={choice.label}
          type="button"
          aria-pressed={route ? route.roll === choice.roll : false}
          aria-label={choice.name}
          data-tip={choice.name}
          className={dots === 5 ? 'hot' : ''}
          onClick={() =>
            update(({ roll: _old, ...r }) => (choice.roll === undefined ? r : { ...r, roll: choice.roll }))
          }
        >
          {choice.label}
        </button>
      ))}
    </fieldset>
  );
}

/** Route editing controls stay in the toolbar so phone users can draw without a settings drawer. */
export default function CandyTrainTools({
  design,
  edit,
  controls,
}: {
  design: BoardDesign;
  edit: (change: (d: BoardDesign) => BoardDesign) => void;
  controls: CandyTrainControls;
}) {
  const routes = design.candyRoutes ?? [];
  const route = routes[controls.route];
  const update = (change: (r: NonNullable<typeof route>) => NonNullable<typeof route>) =>
    edit(d => replaceCandyRoute(d, controls.route, change(d.candyRoutes![controls.route]!)));
  const dots = route?.dots ?? DEFAULT_TRAIN_DOTS;
  return (
    <section className="candy-train-tools" aria-label="Candy train routes">
      <div className="candy-train-row">
        <select
          aria-label="Candy train route"
          value={route ? controls.route : ''}
          onChange={e => controls.select(Number(e.target.value))}
          disabled={!routes.length}
        >
          {!route && <option value="">{routes.length ? 'New train' : 'No train'}</option>}
          {routes.map((_, i) => (
            <option key={i} value={i}>
              Train {i + 1}
            </option>
          ))}
        </select>
        <IconButton
          label="New train"
          disabled={!route || routes.length >= CANDY_LIMITS.routes}
          onClick={() => {
            controls.select(routes.length);
            controls.erase(false);
          }}
        >
          <Plus size={18} />
        </IconButton>
        <IconButton
          label="Delete train"
          disabled={!route}
          onClick={() => {
            edit(d => deleteCandyRoute(d, controls.route));
            controls.select(Math.max(0, controls.route - 1));
          }}
        >
          <Trash2 size={18} />
        </IconButton>
        <fieldset className="dot-limit candy-dots" aria-label="Train number dots" disabled={!route}>
          {TRAIN_DOTS.map(n => (
            <button
              key={n}
              type="button"
              aria-pressed={route ? dots === n : false}
              aria-label={`${n} dot${n === 1 ? '' : 's'} (${numbersWithDots(n).join(' or ')})`}
              data-tip={numbersWithDots(n).join(' or ')}
              className={n === 5 ? 'hot' : ''}
              onClick={() =>
                update(({ dots: _old, roll: _roll, ...r }) => (n === DEFAULT_TRAIN_DOTS ? r : { ...r, dots: n }))
              }
            >
              {'•'.repeat(n)}
            </button>
          ))}
        </fieldset>
        <RollChoice route={route} dots={dots} update={update} />
        <IconButton
          label="Erase track"
          disabled={!routes.length}
          pressed={controls.erasing}
          onClick={() => controls.erase(!controls.erasing)}
        >
          <Eraser size={18} />
        </IconButton>
        <IconButton
          label="Flip rail side"
          disabled={!canFlipRail(design, controls.route)}
          onClick={() => update(r => ({ ...r, side: r.side === 1 ? -1 : 1 }))}
        >
          <FlipHorizontal2 size={18} />
        </IconButton>
        <IconButton
          label="Flip direction"
          disabled={!route || route.corners.length < 2}
          onClick={() => update(reverseCandyRoute)}
        >
          <ArrowLeftRight size={18} />
        </IconButton>
        <IconButton
          label={controls.paused ? 'Play train' : 'Pause train'}
          pressed={controls.paused}
          onClick={controls.pause}
        >
          {controls.paused ? <Play size={18} /> : <Pause size={18} />}
        </IconButton>
      </div>
      <p>{routeHint(route, controls)}</p>
    </section>
  );
}
