import type { BoardDesign, SetupPiece } from '../../../shared/maps';
import { SPECIAL_LIMITS } from '../../../shared/maps/special';
import { setSetupPieces, setupOf } from '../../../shared/maps/special-edit';
import CountStepper from './CountStepper';
import MilestoneSettings from './MilestoneSettings';
import RouteSettings, { type RouteControls } from './RouteSettings';
import './special.css';

export type Edit = (change: (design: BoardDesign) => BoardDesign, group?: string) => void;

const PIECES: { piece: SetupPiece; label: string }[] = [
  { piece: 'settlement', label: 'Settlement' },
  { piece: 'city', label: 'City' },
];

/** Setup: how many rounds, and whether each round places a settlement or a city. */
function SetupRounds({ design, edit }: { design: BoardDesign; edit: Edit }) {
  const pieces = setupOf(design);
  const { min, max } = SPECIAL_LIMITS.setupRounds;
  const setRounds = (n: number) =>
    edit(d => {
      const now = setupOf(d);
      const next = Array.from({ length: n }, (_, i) => now[i] ?? 'settlement');
      return setSetupPieces(d, next);
    });
  return (
    <div className="special-block">
      <div className="special-line">
        <span className="special-name">Setup rounds</span>
        <CountStepper label="setup rounds" value={pieces.length} min={min} max={max} set={setRounds} />
      </div>
      {pieces.map((piece, round) => (
        <div key={round} className="special-line" role="radiogroup" aria-label={`Round ${round + 1} piece`}>
          <span className="special-name">Round {round + 1}</span>
          <span className="chip-row">
            {PIECES.map(p => (
              <button
                key={p.piece}
                type="button"
                role="radio"
                aria-checked={piece === p.piece}
                onClick={() =>
                  edit(d =>
                    setSetupPieces(
                      d,
                      setupOf(d).map((x, i) => (i === round ? p.piece : x)),
                    ),
                  )
                }
              >
                {p.label}
              </button>
            ))}
          </span>
        </div>
      ))}
      {pieces.length > 2 && (
        <p className="inspector-hint">
          Rounds go first to last, then last to first, then last to first, then first to last.
        </p>
      )}
    </div>
  );
}

/**
 * The board's special rules: setup rounds and pieces, extra pieces at some points, and routes.
 * The map picker explains each to players (shared/maps/special.ts specialRules).
 */
export default function SpecialSettings({
  design,
  edit,
  routes,
}: {
  design: BoardDesign;
  edit: Edit;
  routes: RouteControls;
}) {
  return (
    <section className="inspector-section special-settings" aria-label="Special rules">
      <h3>Special rules</h3>
      <SetupRounds design={design} edit={edit} />
      <MilestoneSettings design={design} edit={edit} />
      <RouteSettings design={design} edit={edit} controls={routes} />
    </section>
  );
}
