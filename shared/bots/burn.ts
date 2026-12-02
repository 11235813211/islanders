import { boardIndex } from '../seafaring';
import type { GameAction, GameView } from '../types';
import { hexPips } from './analysis';

/** What a bot burns in a catastrophe: the building that earns least. */
export function burnChoice(view: GameView): GameAction {
  const index = boardIndex(view.board);
  const pips = (v: string) => index.vertex.get(v)!.hexIds.reduce((n, id) => n + hexPips(index.hex.get(id)!), 0);
  const [worst] = [...view.legal.burns].sort((a, b) => pips(a) - pips(b));
  return { type: 'burn', vertexId: worst! };
}
