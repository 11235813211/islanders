import { useEffect, useState } from 'react';
import type { GameView } from '../../../shared/types';

const STORAGE_KEY = 'islanders.christmasLook';
/** The year whose December look was turned off on this device. */
const OFF_KEY = 'islanders.christmasOffYear';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage may be blocked; the look just isn't remembered.
  }
}

/** The account's copy of the look, kept on the server for every device: null until loaded, 'unset' if never kept. */
interface AccountLook {
  christmasLook: boolean | 'unset' | null;
  christmasOffYear: number | null;
  setChristmasLook: (on: boolean, offYear?: number | null) => Promise<void>;
}

/**
 * Whether the page wears the Christmas look (`page`: colors, garland, snowfall), and whether tiles
 * and cards draw their winter art (`art`).
 *
 * In December the page wears it for everyone, whatever game is on, until the account dialog's
 * switch turns it off for that December. A game in play draws its own room's art, and its page
 * follows the room the rest of the year. Everywhere else (home, a room's lobby) the look also
 * follows the last game this player played, remembered on this device and on the account, until a
 * game without it or the switch turns it off.
 * `chosen` and `choose` are that switch.
 */
export function useChristmasLook(
  view: GameView | null | undefined,
  account: AccountLook,
): {
  page: boolean;
  art: boolean;
  chosen: boolean;
  december: boolean;
  choose: (on: boolean) => void;
} {
  const [sticky, setStickyState] = useState(() => read(STORAGE_KEY) === '1');
  const [offYear, setOffYearState] = useState(() => Number(read(OFF_KEY)) || null);
  const remember = (next: boolean) => {
    setStickyState(next);
    write(STORAGE_KEY, next ? '1' : '0');
  };
  const rememberOff = (year: number | null) => {
    setOffYearState(year);
    write(OFF_KEY, year === null ? null : String(year));
  };
  const keep = (next: boolean, year?: number | null) => {
    remember(next);
    if (year !== undefined) rememberOff(year);
    account.setChristmasLook(next, year).catch(() => {
      // Offline: this device still remembers it, and the next change tries again.
    });
  };
  // Signing in (or loading the account) brings the account's look to this device; an account that
  // never kept one takes this device's.
  // biome-ignore lint/correctness/useExhaustiveDependencies: these only write storage, state, and the account.
  useEffect(() => {
    if (account.christmasLook === null) return;
    if (account.christmasLook === 'unset') return keep(sticky, offYear ?? undefined);
    remember(account.christmasLook);
    rememberOff(account.christmasOffYear);
  }, [account.christmasLook, account.christmasOffYear]);
  const played = view && view.phase !== 'lobby' ? view.settings.christmas : undefined;
  // biome-ignore lint/correctness/useExhaustiveDependencies: keep only writes storage, state, and the account.
  useEffect(() => {
    if (played !== undefined && played !== sticky) keep(played);
  }, [played]);

  const now = new Date();
  const december = now.getMonth() === 11;
  const chosen = december ? offYear !== now.getFullYear() : sticky;
  // A game in play shows its own setting; a lobby (or no room) also keeps the remembered look.
  const art = played ?? (!!view?.settings.christmas || chosen);
  return {
    page: art || (december && chosen),
    art,
    chosen,
    december,
    choose: next => (december ? keep(next, next ? null : now.getFullYear()) : keep(next)),
  };
}
