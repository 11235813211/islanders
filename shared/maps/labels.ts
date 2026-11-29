import type { BoardDesign, BoardLibrary } from './types';

/** Every label used in the library, in first-seen order (the map picker's filter row). */
export function libraryLabels(library: BoardLibrary): string[] {
  return [...new Set(library.boards.flatMap(b => b.labels ?? []))];
}

/** Whether the map picker lists a board: unlabeled boards always, labeled ones once a label is ticked. */
export function labelShown(board: Pick<BoardDesign, 'labels'>, ticked: readonly string[]): boolean {
  return !board.labels?.length || board.labels.some(l => ticked.includes(l));
}
