import { type BoardDesign, type BoardVersion, VERSION_FIELDS } from '../../../shared/maps';
import { MAX_PLAYERS } from '../../../shared/settings';

/**
 * A board's versions for other player counts. The editor shows one at a time as a whole design:
 * the version's own layout (tiles, harbors, starts, players, points, extra pieces) on the shared settings.
 */

/** The design as the editor shows it for `version` (null: the main layout). */
export function showVersion(design: BoardDesign, version: number | null): BoardDesign {
  const own = version === null ? undefined : design.versions?.[version];
  return own ? { ...design, ...own, candyRoutes: own.candyRoutes ?? [] } : design;
}

const layoutOf = (shown: BoardDesign): BoardVersion =>
  ({
    ...Object.fromEntries(VERSION_FIELDS.map(k => [k, shown[k]]).filter(([, v]) => v !== undefined)),
    // Always stored, so a version with none doesn't fall back to the main layout's.
    pieceRewards: shown.pieceRewards ?? [],
  }) as BoardVersion;

/** Versions saved before each had its own extra pieces take a copy of the main layout's, before those change. */
const ownRewards = (design: BoardDesign): BoardDesign['versions'] =>
  design.versions?.map(v => ({ ...v, pieceRewards: v.pieceRewards ?? design.pieceRewards ?? [] }));

/** Put an edited view back: layout fields into the version, everything else into the shared design. */
export function mergeShown(design: BoardDesign, version: number | null, shown: BoardDesign): BoardDesign {
  if (version === null || !design.versions?.[version]) {
    const changed = shown.pieceRewards !== design.pieceRewards;
    return { ...shown, versions: changed ? ownRewards(design) : design.versions };
  }
  const shared = { ...shown };
  for (const k of VERSION_FIELDS) (shared as Record<string, unknown>)[k] = design[k];
  const versions = design.versions.map((v, i) => (i === version ? layoutOf(shown) : v));
  return { ...shared, versions };
}

/** Apply an edit to the version being shown. */
export function editVersion(
  design: BoardDesign,
  version: number | null,
  change: (shown: BoardDesign) => BoardDesign,
): BoardDesign {
  return mergeShown(design, version, change(showVersion(design, version)));
}

/** A new version copied from the one shown, for the next two player counts up (5–6, then 7–8). */
export function addVersion(design: BoardDesign, from: BoardDesign): BoardDesign {
  const taken = Math.max(design.players.max, ...(design.versions ?? []).map(v => v.players.max));
  const min = Math.min(MAX_PLAYERS, taken + 1);
  const copy = structuredClone(layoutOf(from));
  copy.players = { min, max: Math.min(MAX_PLAYERS, min + 1) };
  return { ...design, versions: [...(design.versions ?? []), copy] };
}

/** The version that takes over as the main layout when the main one is deleted: the one for the fewest players. */
function nextMain(versions: BoardVersion[]): number {
  const fewest = Math.min(...versions.map(v => v.players.min));
  return versions.findIndex(v => v.players.min === fewest);
}

/**
 * Drop one layout (null: the main one, whose place another version takes). The last one stays.
 */
export function removeVersion(design: BoardDesign, version: number | null): BoardDesign {
  const { versions = [], ...main } = design;
  if (!versions.length) return design;
  const gone = version ?? nextMain(versions);
  // What versions took from the old main layout becomes their own before it goes.
  const kept = version === null ? versions.map((_, i) => layoutOf(showVersion(design, i))) : versions;
  const base = version === null ? ({ ...main, ...kept[gone] } as BoardDesign) : main;
  const rest = kept.filter((_, i) => i !== gone);
  return rest.length ? { ...base, versions: rest } : base;
}
