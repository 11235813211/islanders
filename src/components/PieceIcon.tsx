import type { ReactElement } from 'react';
import { playerColor } from '../../shared/colors';
import type { PieceStyle, PlayerColor } from '../../shared/types';
import {
  BuildingPiece,
  CARTOGRAPHERS,
  Lookout,
  MegacityPiece,
  Path,
  ROAD_INSET,
  Road,
  SEA,
  type StationProps,
  Watchtower,
} from '../art';
import type { PlaceKind } from './Board';

/** Pieces with their own drawing: every kind placed on the board, and Variant 1's look for a relay station. */
export type DrawnKind = PlaceKind | 'lookout';

/** Edge pieces that stand on a road, at icon size. */
const STATIONS: Record<'relay' | 'lookout' | 'watchtower' | 'path', (props: StationProps) => ReactElement> = {
  relay: CARTOGRAPHERS.Relay,
  lookout: Lookout,
  watchtower: Watchtower,
  path: Path,
};
const isStation = (kind: DrawnKind): kind is keyof typeof STATIONS => kind in STATIONS;

/** A piece as the board draws it, small, centered a little left of the origin (the confirm card's check sits right). */
export function PieceArt({ kind, color, style }: { kind: DrawnKind; color: string; style?: PieceStyle }) {
  if (kind === 'road') return <Road from={{ x: -26, y: 10 }} to={{ x: 4, y: -14 }} color={color} />;
  if (isStation(kind)) {
    const Station = STATIONS[kind];
    return (
      <Station from={{ x: -28, y: 10 }} to={{ x: 6, y: -12 }} color={color} inset={ROAD_INSET / 2} style={style} />
    );
  }
  if (kind === 'ship')
    return (
      <g transform="translate(-10 0) scale(.8)">
        <SEA.Ship from={{ x: -18, y: 8 }} to={{ x: 18, y: 8 }} color={color} />
      </g>
    );
  if (kind === 'megacity')
    return (
      <g transform="translate(-11 -1) scale(.6)">
        <MegacityPiece color={color} style={style} />
      </g>
    );
  return (
    <g transform="translate(-11 -1) scale(.75)">
      <BuildingPiece color={color} city={kind === 'city'} style={style} />
    </g>
  );
}

/** Each piece's own frame around PieceArt, so small icons fill their box. */
const FRAMES: Record<DrawnKind, string> = {
  settlement: '-25 -20 28 28',
  city: '-27 -22 32 32',
  megacity: '-30 -24 38 38',
  road: '-30 -18 38 32',
  relay: '-31 -16 40 30',
  lookout: '-31 -28 40 42',
  watchtower: '-33 -40 46 54',
  path: '-30 -18 38 32',
  ship: '-24 -12 28 28',
};

/**
 * A piece in a seat's color as an inline icon beside its name (lobby extra pieces, the editor's
 * pieces menu, the how-to). Red when no seat is given.
 */
export default function PieceIcon({
  kind,
  color,
  size = 22,
  style,
}: {
  kind: DrawnKind;
  color?: PlayerColor;
  size?: number;
  style?: PieceStyle;
}) {
  return (
    <svg className="piece-icon" width={size} height={size} viewBox={FRAMES[kind]} overflow="visible" aria-hidden="true">
      <PieceArt kind={kind} color={playerColor(color).fill} style={style} />
    </svg>
  );
}
