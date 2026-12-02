import { trainCorners } from '../../../shared/maps/candy-board';
import type { Board, CandyLoad } from '../../../shared/types';
import { CandyRailways, type RailRoad, type RailTrack } from '../../art';

/**
 * Where a loaded train stands: the train being picked from at its next picker's building, a train
 * loaded for later just out of its start tunnel, showing its cards.
 */
function stopFor(board: Board, load: CandyLoad | null, train: number): Pick<RailTrack, 'cargo' | 'stop'> {
  if (!load) return { cargo: [] };
  if (load.train === train)
    return {
      cargo: load.cards,
      ...(load.picks[0] ? { stop: trainCorners(board.trains?.[train]).indexOf(load.picks[0].vertexId) } : {}),
    };
  const later = load.later.find(cargo => cargo.train === train);
  return later ? { cargo: later.cards, stop: 0 } : { cargo: [] };
}

/** The board's trains as tracks to draw; a loaded train carries what is left on it. */
export function boardTracks(board: Board, load: CandyLoad | null): RailTrack[] {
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
}: {
  tracks: RailTrack[];
  roads?: RailRoad[];
  layer: 'rails' | 'cars';
}) {
  if (!tracks.length) return null;
  return <CandyRailways tracks={tracks} parked roads={roads} layer={layer} />;
}
