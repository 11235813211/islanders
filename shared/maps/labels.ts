import type { BoardDesign, BoardLabel, BoardLibrary } from './types';

/** Fills offered for new labels, in turn. */
export const LABEL_COLORS = ['#c4572b', '#1f7fa6', '#3b8442', '#8a5bb8', '#b07c12', '#c23a6b', '#2f9e8f', '#4f7684'];

/**
 * The library's labels, plus any a board carries that the list doesn't define (boards labeled
 * by name before labels had colors), so every label shows and can be recolored.
 */
export function libraryLabels(library: Pick<BoardLibrary, 'boards' | 'labels'>): BoardLabel[] {
  const labels = [...(library.labels ?? [])];
  for (const board of library.boards)
    for (const id of board.labels ?? [])
      if (!labels.some(l => l.id === id))
        labels.push({ id, name: id.slice(0, 20), color: LABEL_COLORS[labels.length % LABEL_COLORS.length]! });
  return labels;
}

/** Whether the map picker lists a board: unlabeled boards always, labeled ones while any of their labels is on. */
export function labelShown(board: Pick<BoardDesign, 'labels'>, off: readonly string[]): boolean {
  return !board.labels?.length || board.labels.some(l => !off.includes(l));
}

/** A label id that isn't taken. */
export function freshLabelId(labels: BoardLabel[]): string {
  for (let n = labels.length + 1; ; n++) if (!labels.some(l => l.id === `label-${n}`)) return `label-${n}`;
}
