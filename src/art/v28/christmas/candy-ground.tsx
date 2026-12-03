import type { CandyResource } from '../../types';

/** Each terrain's floor in one color family: base, a shade for the folds, a light for the crests, and marks. */
export const GROUND: Record<CandyResource, { base: string; shade: string; light: string; mark: string }> = {
  sheep: { base: '#a9d468', shade: '#98c858', light: '#b9de7c', mark: '#cfea9d' },
  wood: { base: '#2a9460', shade: '#228753', light: '#33a06b', mark: '#1f7c4c' },
  ore: { base: '#9dbccb', shade: '#8cafc0', light: '#adc9d6', mark: '#c5dae3' },
  brick: { base: '#ec7c62', shade: '#e26c53', light: '#f28a6a', mark: '#f9a88c' },
  lodestone: { base: '#b29ad0', shade: '#a48ac4', light: '#c0abda', mark: '#d8c9ea' },
  wheat: { base: '#f3d36a', shade: '#ebc452', light: '#f8de86', mark: '#fbe9a8' },
};

/** Three soft folds shared by every terrain, so only the sweets differ in shape from tile to tile. */
export function CandyGround({ terrain }: { terrain: CandyResource }) {
  const c = GROUND[terrain];
  return (
    <g data-candy-ground={terrain}>
      <path d="M-70-70H70V70H-70Z" fill={c.base} />
      <path d="M-65-4Q-28-34 4-14T65-12V65H-65Z" fill={c.shade} />
      <path d="M-65 26Q-26-4 10 18T65 16V65H-65Z" fill={c.light} />
      <path d="M-65 56Q-26 26 11 43T65 40V65H-65Z" fill={c.base} />
      <path
        d="M-50 22q9-6 18-5M20 22q16 0 28-6M-6-42q12-3 22 1M-34 50q10-5 20-3"
        fill="none"
        stroke={c.mark}
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </g>
  );
}

/** Snow at a sweet's feet, tinted toward its ground so it never competes with the real whites. */
export function FootSnow({ tint, shade, variant }: { tint: string; shade: string; variant: number }) {
  const drift =
    variant % 2
      ? 'M-22 11Q-19 6-11 8Q-3 3 5 8Q16 6 20 12Q7 17-5 14Q-15 17-22 11Z'
      : 'M-24 11Q-15 6-9 9Q-4 4 3 7Q11 4 17 10L23 13Q7 17-2 14Q-14 17-24 11Z';
  return (
    <g>
      <path d={drift} fill={shade} transform="translate(0 1.5)" />
      <path d={drift} fill={tint} />
    </g>
  );
}
