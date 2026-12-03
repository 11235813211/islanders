import { Fragment, type ReactElement } from 'react';
import type { BaseTerrain } from '../../../../shared/types';
import type { CandyResource } from '../../types';
import { TileFrame } from '../index';
import { Cane, Floss, Gumdrop, Kiss } from './candies';
import { CandyBells } from './candy-bells';
import { CandyGround, FootSnow } from './candy-ground';
import { FallingFlakes, LightString } from './effects';
import { RockCandy } from './rock-candy';
import { WinterTile } from './tiles';
import { TwizzlerBunch } from './twizzlers';

/** One sweet on a tile, with the details its resource uses (bunch size and lean). */
type Spot = {
  x: number;
  y: number;
  scale: number;
  count?: number;
  lean?: number;
  variant?: number;
  /** A Twizzler bunch wound with lights. */
  lit?: boolean;
  /** Widens the sweet, for the long, plump cotton-candy cloud. */
  stretch?: number;
};

// The number token covers a circle of radius ~19 around (0, 8). Sweets ring it with clear ground between
// them, and keep away from the tile's edges, where roads, rails, and buildings stand.
const SPOTS: Record<CandyResource, Spot[]> = {
  sheep: [
    { x: 4, y: -43, scale: 0.42 },
    { x: 27, y: -27, scale: 0.6 },
    { x: -23, y: -24, scale: 0.62, stretch: 1.45 },
    { x: 39, y: 6, scale: 0.44 },
    { x: -37, y: 10, scale: 0.56 },
    { x: 24, y: 37, scale: 0.6, stretch: 1.4 },
    { x: -25, y: 37, scale: 0.46 },
    { x: -1, y: 49, scale: 0.44 },
  ],
  ore: [
    { x: 18, y: -38, scale: 1.05 },
    { x: -30, y: -34, scale: 1.3 },
    { x: -4, y: -28, scale: 0.95 },
    { x: 40, y: -20, scale: 1.15 },
    // The big peak rising behind the number, up and to its left.
    { x: -12, y: -8, scale: 1.55 },
    { x: -46, y: 2, scale: 1.2 },
    { x: 38, y: 8, scale: 1.35 },
    { x: -30, y: 22, scale: 1.05 },
    { x: 20, y: 30, scale: 1.2 },
    { x: 44, y: 40, scale: 0.9 },
    { x: -12, y: 46, scale: 1.3 },
  ],
  brick: [
    { x: -25, y: -20, scale: 0.7, count: 3, lean: -6, lit: true },
    { x: 23, y: -23, scale: 0.66, count: 2, lean: 8 },
    { x: -38, y: 17, scale: 0.6, count: 3, lean: -4 },
    { x: 39, y: 15, scale: 0.6, count: 2, lean: 5 },
    { x: -17, y: 45, scale: 0.56, count: 3, lean: -2 },
    { x: 20, y: 43, scale: 0.58, count: 3, lean: 4, lit: true },
  ],
  wood: [
    { x: -22, y: -22, scale: 0.7 },
    { x: 27, y: -23, scale: 0.7, variant: 1 },
    { x: -34, y: 16, scale: 0.62, variant: 1 },
    { x: 40, y: 17, scale: 0.64 },
    { x: -14, y: 45, scale: 0.62 },
    { x: 22, y: 40, scale: 0.62, variant: 1 },
  ],
  lodestone: [
    { x: -27, y: -25, scale: 0.74 },
    { x: 2, y: -36, scale: 0.56 },
    { x: 29, y: -24, scale: 0.7 },
    { x: -40, y: 14, scale: 0.58 },
    { x: 41, y: 14, scale: 0.6 },
    { x: -17, y: 43, scale: 0.6 },
    { x: 20, y: 42, scale: 0.64 },
  ],
  wheat: [
    { x: -27, y: -23, scale: 0.66 },
    { x: -5, y: -35, scale: 0.54 },
    { x: 40, y: 10, scale: 0.6 },
    { x: -40, y: 10, scale: 0.58 },
    { x: -26, y: 37, scale: 0.62 },
    { x: 1, y: 46, scale: 0.56 },
    { x: 27, y: 36, scale: 0.62 },
  ],
};

/** Draws one spot's sweet for its resource. */
function Sweet({ terrain, spot }: { terrain: CandyResource; spot: Spot }): ReactElement {
  switch (terrain) {
    case 'sheep':
      return <Floss onGrass />;
    case 'ore':
      return <Kiss snowy />;
    case 'brick':
      return <TwizzlerBunch count={spot.count ?? 3} lean={spot.lean} />;
    case 'wood':
      return (
        <>
          <Cane paired />
          <FootSnow tint="#a5cdb2" shade="#6aa283" variant={spot.variant ?? 0} />
        </>
      );
    case 'lodestone':
      return <RockCandy />;
    case 'wheat':
      return <Gumdrop small />;
  }
}

/** A short string of warm lights wound up and across a Twizzler bunch. */
function BunchLights({ spot, seed }: { spot: Spot; seed: number }) {
  const s = spot.scale;
  const at = (u: number, v: number): [number, number] => [spot.x + u * s, spot.y + v * s];
  return <LightString posts={[at(-14, -2), at(0, -12), at(15, -22)]} sag={1.5} seed={seed + spot.x} warm />;
}

/** Contact shadows in each ground's own dark tone. */
const SHADOW: Record<CandyResource, string> = {
  sheep: '#4f8a2c',
  wood: '#0f4a2c',
  ore: '#3c5563',
  brick: '#a8452f',
  lodestone: '#5c4183',
  wheat: '#a8770f',
};

/** Each base resource as candy on a floor of its own color family, with one small accent at most; snow falls on it when it pays out. */
export function CandyTile({
  uid,
  terrain,
  seed = 0,
  paid,
}: {
  uid: string;
  terrain: BaseTerrain | 'lodestone';
  seed?: number;
  paid?: number;
}) {
  if (terrain === 'desert') return <WinterTile uid={uid} terrain={terrain} seed={seed} paid={paid} />;
  return (
    // The floor covers the frame's own ground, so lodestone borrows ore's.
    <TileFrame uid={uid} terrain={terrain === 'lodestone' ? 'ore' : terrain}>
      <g key={paid ?? 'still'} data-candy-terrain={terrain} className={paid === undefined ? undefined : 'xmas-active'}>
        <CandyGround terrain={terrain} />
        {SPOTS[terrain].map((spot, i) => (
          <Fragment key={i}>
            <g transform={`translate(${spot.x} ${spot.y}) scale(${spot.scale * (spot.stretch ?? 1)} ${spot.scale})`}>
              <ellipse cx="1" cy="11.5" rx="18" ry="4.5" fill={SHADOW[terrain]} opacity=".3" />
              <Sweet terrain={terrain} spot={spot} />
            </g>
          </Fragment>
        ))}
        {terrain === 'wheat' && (
          <g transform="translate(23 -28) scale(.8)">
            <CandyBells />
          </g>
        )}
        {SPOTS[terrain]
          .filter(spot => spot.lit)
          .map(spot => (
            <BunchLights key={spot.x} spot={spot} seed={seed} />
          ))}
        {paid !== undefined && <FallingFlakes seed={seed} />}
      </g>
    </TileFrame>
  );
}
