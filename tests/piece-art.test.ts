import { createElement as h } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DesignedPiece, type PieceDesign } from '../src/art/v31/pieces/design';
import { KOREAN_DESIGN } from '../src/art/v31/pieces/korean';
import { koreanMegacity } from '../src/art/v31/pieces/megacity';
import { pieceBounds } from './piece-bounds';

const KOREAN: PieceDesign = { ...KOREAN_DESIGN, megacity: koreanMegacity, megacityScale: 1.5 };
const SEAT = '#d42f2a';
/** The closest two buildings can stand: two board edges apart. */
const BUILDING_SPACING = 60 * Math.sqrt(3);

describe('building pieces', () => {
  it('draws the Korean pieces with finite coordinates', () => {
    for (const city of [false, true]) {
      const markup = renderToStaticMarkup(h(DesignedPiece, { design: KOREAN, color: SEAT, city }));
      expect(markup).toContain('<path');
      expect(markup).not.toContain('NaN');
    }
  });

  it('keeps the Korean city clearly larger than its settlement, and narrower than building spacing', () => {
    const [house, city] = [pieceBounds(KOREAN, false), pieceBounds(KOREAN, true)];
    expect(city.width * city.height).toBeGreaterThan(house.width * house.height * 1.5);
    expect(city.width).toBeLessThan(BUILDING_SPACING);
  });
});
