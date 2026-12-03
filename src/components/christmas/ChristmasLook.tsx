import { type ReactNode, useEffect } from 'react';
import { ChristmasTheme } from '../../art';
import { CandyTheme } from '../../art/candy-options';
import { setCandyNames } from '../ResourceHand';
import './christmas-theme.css';

/**
 * The Christmas look. `art`: winter tiles and festive cards (through the art's ChristmasTheme), with
 * candy tiles, cards, and names for `candy`. `page`: the page's colors (the `theme-christmas` class
 * on the document) and snow falling behind it.
 */
export default function ChristmasLook({
  page,
  art,
  candy = false,
  children,
}: {
  page: boolean;
  art: boolean;
  candy?: boolean;
  children: ReactNode;
}) {
  useEffect(() => {
    document.documentElement.classList.toggle('theme-christmas', page);
    return () => document.documentElement.classList.remove('theme-christmas');
  }, [page]);
  setCandyNames(art && candy);
  return (
    <ChristmasTheme.Provider value={art}>
      {page && (
        <div className="xmas-snowfall" aria-hidden="true">
          <i />
          <i />
          <i />
        </div>
      )}
      <CandyTheme.Provider value={art && candy}>{children}</CandyTheme.Provider>
    </ChristmasTheme.Provider>
  );
}
