import { ArrowRight, Castle, Flame, Shield } from 'lucide-react';
import type { ReactNode } from 'react';
import {
  type BurnKind,
  canBurnRoads,
  isCatastrophe,
  type Milestone,
  milestoneText,
  type PIECE_KINDS,
  type PieceContext,
  rewardCount,
  shownKinds,
} from '../../shared/maps';
import type { PlayerColor } from '../../shared/types';
import PieceIcon, { type DrawnKind } from './PieceIcon';
import './milestone-symbols.css';

type Kind = (typeof PIECE_KINDS)[number];
const ICONS: Partial<Record<Kind, DrawnKind>> = {
  settlements: 'settlement',
  cities: 'city',
  roads: 'road',
  ships: 'ship',
};

/** One kind of extra piece as a small picture. */
export function MilestonePiece({ kind, color, lookouts }: { kind: Kind; color?: PlayerColor; lookouts?: boolean }) {
  if (kind === 'walls') return <Castle size={18} aria-hidden="true" />;
  if (kind === 'knights') return <Shield size={18} aria-hidden="true" />;
  const icon = kind === 'relays' ? (lookouts ? 'lookout' : 'relay') : ICONS[kind]!;
  return <PieceIcon kind={icon} color={color} size={20} />;
}

/** What a catastrophe burns, drawn: city → settlement, city → flame, and so on. */
function Burn({ burn, roads, color }: { burn: BurnKind; roads: boolean; color?: PlayerColor }) {
  const settlement = <PieceIcon kind="settlement" color={color} size={20} />;
  const city = <PieceIcon kind="city" color={color} size={20} />;
  const gone = (piece: ReactNode) => (
    <span className="milestone-step">
      {piece}
      {roads && <PieceIcon kind="road" color={color} size={18} />}
      <ArrowRight size={12} />
      <Flame className="milestone-flame" size={17} />
    </span>
  );
  const down = (
    <span className="milestone-step">
      {city}
      <ArrowRight size={12} />
      {settlement}
    </span>
  );
  if (burn === 'downgrade') return down;
  if (burn === 'city') return gone(city);
  if (burn === 'settlement') return gone(settlement);
  return (
    <>
      {gone(settlement)}
      <span>/</span>
      {down}
    </>
  );
}

/** A milestone in symbols: "+ settlement, city, 3 road", or what burns. Its words are its label. */
export default function MilestoneSymbols({
  milestone,
  context,
  color,
}: {
  milestone: Milestone;
  context: PieceContext;
  color?: PlayerColor;
}) {
  if (isCatastrophe(milestone))
    return (
      <span className="milestone-symbols" role="img" aria-label={milestoneText(milestone, context)}>
        <Burn burn={milestone.burn} roads={!!milestone.roads && canBurnRoads(milestone.burn)} color={color} />
      </span>
    );
  const kinds = shownKinds(context).filter(kind => rewardCount(milestone, kind));
  return (
    <span className="milestone-symbols" role="img" aria-label={milestoneText(milestone, context)}>
      <span>+</span>
      {kinds.map(kind => (
        <span key={kind} className="milestone-step">
          {rewardCount(milestone, kind) > 1 && rewardCount(milestone, kind)}
          <MilestonePiece kind={kind} color={color} lookouts={context.lookouts} />
        </span>
      ))}
    </span>
  );
}
