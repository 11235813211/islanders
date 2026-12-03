// Rock candy: lodestone in Christmas Candy rooms. Dark purple sugar crystals grown on a stick.

/** Each crystal: where it sits, its size and lean, and whether it is a lit one. */
const CRYSTALS: [number, number, number, number, boolean][] = [
  [-6, -8, 1, -24, false],
  [7, -9, 1, 22, false],
  [-7, 3, 1.05, -34, false],
  [8, 2, 1.05, 32, false],
  [0, -19, 1, 4, true],
  [-3, -2, 1.15, -8, true],
  [4, -6, 1.05, 10, false],
  [1, 6, 1.1, 2, true],
];

/** A stick of rock candy, about ±16 by −32..14. */
export function RockCandy() {
  return (
    <g>
      <path d="M0 14V-31" stroke="#8a5f34" strokeWidth="3.4" strokeLinecap="round" />
      <path d="M-.6 13V-30" stroke="#e7c48f" strokeWidth="1.5" strokeLinecap="round" />
      {CRYSTALS.map(([x, y, s, angle, lit], i) => (
        <g key={i} transform={`translate(${x} ${y}) rotate(${angle}) scale(${s})`}>
          <path
            d="M0-10 6-3 5 6 0 9-5 6-6-3Z"
            fill="#3f2759"
            stroke="#2d1a43"
            strokeWidth=".8"
            strokeLinejoin="round"
          />
          <path d="M0-10-6-3-5 6 0 9V-1Z" fill={lit ? '#8a62b5' : '#6d4897'} />
          <path d="M0-10 6-3 0-1Z" fill={lit ? '#a984d3' : '#8a62b5'} />
          <path d="M0-10-6-3 0-1Z" fill={lit ? '#d4bdf0' : '#a984d3'} />
        </g>
      ))}
      <path d="M-8-13l1 2.2 2.2 1-2.2 1-1 2.2-1-2.2-2.2-1 2.2-1Z" fill="#fff" opacity=".9" />
      <path d="M7-19l.8 1.7 1.7.8-1.7.8-.8 1.7-.8-1.7-1.7-.8 1.7-.8Z" fill="#fff" opacity=".85" />
    </g>
  );
}
