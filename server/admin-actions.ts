import type { GameAction, GameState } from '../shared/types';
import { ProtocolError } from './protocol';

/**
 * Lobby choices only admins may make: the Cartographers variant and bot personalities. Settings are
 * sent whole, so a host who isn't an admin may still send the variant the room already has.
 */
export function checkAdminAction(admin: boolean, game: GameState, action: GameAction): void {
  const variant = action.type === 'configure' ? action.settings.cartographersVariant : undefined;
  const changesVariant = variant !== undefined && variant !== game.settings.cartographersVariant;
  if ((changesVariant || action.type === 'set-bot-personality') && !admin)
    throw new ProtocolError('Only an admin can change that.', 403);
}
