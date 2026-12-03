# Art versions

All board and card illustrations live here, one folder per version. Components
import from `src/art` and never draw art themselves.
- The folders kept are the major steps; the versions between them are in git history. A kept
  version holds everything up to it (v13 includes v8 to v12, and so on).
  - `v1/` is the original art. v2 to v5 reworked the flat pieces and added the mountain chalet style
    (room setting `pieceStyle`).
  - `v6/` models settlements and cities in 3D and draws them in perspective (`projection.ts` is the
    camera, `solids.tsx` the shapes); roads are flat.
  - `v7/` adds sea maps in `sea/`: one file per tile with its colors at the top, plus ships, the
    pirate, and markers, and joins each city into one building. Older versions borrow its sea art.
  - `v13/` (v8 to v13) redraws the jungle, gold gorge, and volcano (its crater stays above the number
    token), adds the fog tile (older versions borrow it), and separates forest, wheat, and clay
    features from their ground. The home-screen icon is drawn from it, so keep it.
  - `v18/` (v14 to v18) adds Cartographers (`cartographers.tsx`: the lodestone moor, relay stations,
    charted numbers, split seams), one design per building style in `pieces/` (add one to `DESIGNS`),
    the Korean style (`korean.ts`, `roofs.ts`, `timber.ts`), and Cities & Knights (`knights.tsx`).
    Older versions borrow its Cartographers and Cities & Knights art. Survey ships left the game on
    2026-11-18 ([archive](../../docs/archive/survey-ships.md)); their drawings stay.
  - `v20/` (v19, v20) adds the megacity (`pieces/megacity.ts`) and Christmas (`christmas/`: winter
    tiles, the North Pole, gingerbread buildings). Older versions borrow both.
  - `v23/` (v21 to v23) adds Christmas Candy: candy tiles and cards, and candy trains
    (`christmas/train.tsx`, `rail-geometry.ts`, `track-bed.tsx`, `junctions.tsx`).
  - `v31/` (v24 to v31, active) calms the candy (one color family a tile, snow only when it pays;
    `christmas/color-lines.ts` centers each train's line), and adds the Cartographers Variant 1
    pieces: lookouts and watchtowers in every piece style (`pieces/stations.ts`: Korean ones are a
    jeongja and a gongsimdon, chalet ones a rescue shelter with a bell and a hut with a lantern,
    gingerbread ones stand on candy canes) and dashed paths (`lookouts.tsx`), charted numbers with
    dots beside the token, a winter moor (`christmas/lodestone.tsx`), and rock candy
    (`christmas/rock-candy.tsx`). The board draws towers among the buildings, so trains pass in front
    of or behind them.
- Review the candy hexes (v31 above v23) with the train beside roads and buildings:
  `npx playwright test tests/candy-art.spec.ts` writes `test-results/christmas-candy-review.png`.
  `tests/candy-editor.spec.ts` checks authoring, save/reload, votes, animation, and five widths;
  the Christmas Candy cases in `tests/phone.spec.ts` exercise actual touch input.
- Review the sea art large: `npx playwright test tests/sea-art.spec.ts` writes `test-results/sea-art.png`.
  It also writes `sea-art-details.png` and `sea-art-phone.png` with forest comparisons and number tokens.
- Review Cartographers art: `npx playwright test tests/cartographers-art.spec.ts` writes
  `test-results/cartographers-art.png` and `cartographers-art-phone.png`.
- Compare piece art side by side: `npx playwright test tests/art-compare.spec.ts` writes
  `test-results/art-compare.png` (edit the list at the top of that file).
- `index.ts` picks the active version. That one import line is the only thing to change.
- `types.ts` is the contract every version implements (`satisfies ArtPack`), so an old
  version still type-checks and can be switched back on at any time. One that was deleted comes back with
  `git checkout <commit> -- src/art/vN`.

## Make a new version

```sh
npm run art:new        # copies the active version to the next vN and switches to it
```

Edit the new folder, keeping older folders untouched. Small tweaks to the active version (a color, a dot)
don't need one: edit it in place, and make a new version for a real redesign or a new set of art.
When versions pile up, keep the major steps and delete the rest (check `index.ts`, `app-icons/`, and
`tests/` for imports first).

## Roll back

Change the import in `index.ts` from `./vN` to an older folder, then run `npm run check`.

The home-screen icons and favicon are composed separately, one folder per version in `app-icons/vN/`
(`v1/` also keeps the icons it rendered), using the active art version's real tiles and pieces.
`app-icon.tsx` picks the active icon version, like `index.ts` does for the art. Run `npm run icons` to regenerate `public/icons/*.png` and
`public/favicon.svg`; `tests/install.spec.ts` reviews them at home-screen sizes and with launcher crops.
The saved `app-icons/v1/` includes the previous source, favicon, and all four PNGs. The active `v2/`
uses a tighter crop, upright terrain from v13, wheat in front, and a reflection matched to the sun's
width at the horizon. To restore the saved design, point `app-icon.tsx` at `./app-icons/v1` and regenerate.
