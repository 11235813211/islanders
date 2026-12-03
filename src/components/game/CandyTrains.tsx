import { trainCorners } from '../../../shared/maps/candy-board';
import type { Board, CandyCargo } from '../../../shared/types';
import { CandyRailways, type RailRoad, type RailTrack } from '../../art';

/** Where a loaded train stands, with its cards: at its next picker's building (all loaded trains run at once). */
function stopFor(board: Board, load: CandyCargo[] | null, train: number): Pick<RailTrack, 'cargo' | 'stop'> {
  const cargo = load?.find(c => c.train === train);
  if (!cargo) return { cargo: [] };
  const next = cargo.picks[0]?.vertexId;
  return { cargo: cargo.cards, ...(next ? { stop: trainCorners(board.trains?.[train]).indexOf(next) } : {}) };
}

/** The board's trains as tracks to draw; a loaded train carries what is left on it. */
export function boardTracks(board: Board, load: CandyCargo[] | null): RailTrack[] {
  const vertices = new Map(board.vertices.map(v => [v.id, v]));
  return (board.trains ?? []).map((train, i) => ({
    legs: [train, ...(train.legs ?? [])].map(leg => ({
      points: leg.vertexIds.map(id => vertices.get(id)!),
      side: leg.side,
    })),
    number: train.number,
    ...stopFor(board, load, i),
  }));
}

/**
 * Christmas Candy: the trains on the game board. A loaded train comes out of its start tunnel and
 * stops at each building whose owner is picking, then drives on into the end tunnel. The board
 * draws the rails over the roads, then the cars between the buildings behind and in front.
 */
export default function CandyTrains({
  tracks,
  roads = [],
  layer,
  pieces,
}: {
  tracks: RailTrack[];
  roads?: RailRoad[];
  layer: 'rails' | 'cars';
  /** Where pieces stand, for flags and signs to keep off. */
  pieces?: { x: number; y: number }[];
}) {
  if (!tracks.length) return null;
  return <CandyRailways tracks={tracks} parked roads={roads} layer={layer} pieces={pieces} />;
}
