// The island's soft drop shadow, drawn as a few widening layers instead of an SVG blur filter: a
// blur is recomputed on every repaint, which makes panning and zooming stutter on iPads and phones.
// Each layer is one path with a translucent fill, not a translucent group: Chrome gives a group with
// opacity a layer of its own and then splits every tile drawn over it into more layers, which blink
// in and out while the map zooms.

const COLOR = '#193e47';
/** Extra stroke width of each layer, widest (faintest edge) first; together they read as a blur. */
const SPREAD = [26, 16, 7];
/** Each layer's opacity; three stacked give about the old shadow's 0.3 at the center. */
const LAYER_OPACITY = 0.11;
const DROP = 7;
const HEX_RADIUS = 60;

/**
 * A hex of radius 60 at x, y grown by `grow` on every side with rounded corners: the area a filled
 * hex with a round-joined stroke `2 × grow` wide covers.
 */
function grownHex(x: number, y: number, grow: number): string {
  const at = (degrees: number, radius: number, from = { x, y }) => ({
    x: from.x + Math.cos((degrees * Math.PI) / 180) * radius,
    y: from.y + Math.sin((degrees * Math.PI) / 180) * radius,
  });
  const fixed = (n: number) => n.toFixed(2);
  const parts: string[] = [];
  for (let k = 0; k < 6; k++) {
    const corner = at(60 * k - 30, HEX_RADIUS);
    const start = at(60 * k - 60, grow, corner);
    const end = at(60 * k, grow, corner);
    parts.push(
      `${k ? 'L' : 'M'}${fixed(start.x)} ${fixed(start.y)}A${grow} ${grow} 0 0 1 ${fixed(end.x)} ${fixed(end.y)}`,
    );
  }
  return `${parts.join('')}Z`;
}

/** A soft shadow under hexes drawn with `strokeWidth`-wide rims, offset downward. */
export function IslandShadow({ hexes, strokeWidth }: { hexes: { x: number; y: number }[]; strokeWidth: number }) {
  return (
    <g transform={`translate(0 ${DROP})`} aria-hidden="true">
      {SPREAD.map(extra => (
        // One path per layer: hexes that overlap fill once, so they don't darken where they meet.
        <path
          key={extra}
          d={hexes.map(hex => grownHex(hex.x, hex.y, (strokeWidth + extra) / 2)).join('')}
          fill={COLOR}
          fillOpacity={LAYER_OPACITY}
        />
      ))}
    </g>
  );
}
