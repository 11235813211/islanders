export function CityIcon({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M3 21V7l5-5 5 5v7l4-4 5 4v7ZM3 8h10M8 12v4m9 0v5" />
    </svg>
  );
}

/** A relay station: a small station house on a road, with a pennant on its post. */
export function RelayIcon({ size = 24 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d="M2 21h20M6 21v-8l5-4 5 4v8M10 21v-4h2v4M16 12V2l5 2-5 2" />
    </svg>
  );
}

/** A tower icon in the build bar's line style. */
function TowerIcon({ size = 24, path }: { size?: number; path: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinejoin="round"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <path d={path} />
    </svg>
  );
}

/** A lookout: a platform on legs under an open roof, with a flag. */
export const LookoutIcon = ({ size }: { size?: number }) => (
  <TowerIcon size={size} path="M2 22h20M8 22v-6M16 22v-6M5 16h14M8 16v-4M16 16v-4M5 12l7-4 7 4ZM12 8V3l4 1.5L12 6" />
);

/** A watchtower: taller, with a walled cabin. */
export const WatchtowerIcon = ({ size }: { size?: number }) => (
  <TowerIcon
    size={size}
    path="M2 22h20M8 22l1-8M16 22l-1-8M8.5 18h7M6 14h12M8 14V9h8v5M5 9l7-4 7 4ZM12 5V1l4 1.3L12 3"
  />
);

export function KnightIcon({ size = 21 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path d="M7 21h14l-2-4 1-7-5-6-4-2-1 5-5 6 4 3 4-4-2 5Z" fill="currentColor" />
      <circle cx="14" cy="8" r="1.2" fill="#fff" />
    </svg>
  );
}

/** Small card-shaped count badge (resource or development cards). */
export function CardCount({
  count,
  development = false,
  over = false,
}: {
  count: number;
  development?: boolean;
  /** More cards than the discard limit: outlined red. */
  over?: boolean;
}) {
  return (
    <span className={['stat-card', development && 'stat-dev', over && 'over-limit'].filter(Boolean).join(' ')}>
      <strong>{count}</strong>
    </span>
  );
}
