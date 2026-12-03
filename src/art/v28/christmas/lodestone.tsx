// The lodestone moor in winter: snow drifted over the heather and settled on the black crystals.
// When the tile pays out, the crystals glint.
import { hexPoints } from '../../../lib/geometry';
import { CRYSTALS, Crystal, HEATHER, Heather, LODE } from '../cartographers';
import { playFor, StillFlakes } from './effects';
import { CHRISTMAS } from './tuning';

const SNOW = CHRISTMAS.snow;

/** A cap of snow on one crystal's shoulders. */
function CrystalSnow({ x, y, scale, angle }: { x: number; y: number; scale: number; angle: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale})`}>
      <path d="M0-12.6 5-4.5Q3.2-3 1.8-4.8 0-2.6-1.7-4.6-3.2-2.8-5-4.5Z" fill={SNOW.light} />
      <path d="M0-12.6 5-4.5Q3.2-3 1.8-4.8L.4-6Z" fill={SNOW.shade} />
    </g>
  );
}

/** A four-pointed glint on a crystal's tip. */
function Glint({ x, y, scale, i }: { x: number; y: number; scale: number; i: number }) {
  return (
    <g transform={`translate(${x + 3 * scale} ${y - 5 * scale})`}>
      <path
        className="xmas-bauble"
        style={playFor('bauble', CHRISTMAS.motion.bauble, i * 0.09, true)}
        d="M0-4 .9-.9 4 0 .9.9 0 4-.9.9-4 0-.9-.9Z"
        fill="#f0e6ff"
      />
    </g>
  );
}

/** The whole tile, frame included, centered at the origin. */
export function WinterLodestoneTile({ uid, seed = 0, paid }: { uid: string; seed?: number; paid?: number }) {
  return (
    <>
      <polygon points={hexPoints(59)} fill="#e8d9b3" stroke="#cfbe96" strokeWidth="1.5" />
      <g clipPath={`url(#${uid}-tile)`} className="terrain-art terrain-lodestone">
        <g key={paid ?? 'still'} className={paid === undefined ? undefined : 'xmas-active'}>
          <polygon points={hexPoints(58)} fill={LODE.ground} />
          <path d="M-70-5Q-28-41 2-14T70-10V65H-70Z" fill={LODE.groundDusk} />
          <path d="M-70 24Q-24-12 14 11T70 7V65H-70Z" fill="#a08fae" />
          <path d="M-70 51Q-17 10 21 35T70 32V65H-70Z" fill="#8c7d99" />
          {/* Drifts along each fold's crest; the heather's purple shows between them. */}
          <path d="M-70-5Q-28-41 2-14T70-10V-2Q34 2 4-5-26-24-70 6Z" fill={SNOW.light} />
          <path d="M-70 24Q-24-12 14 11T70 7V16Q36 24 14 21-20 4-70 36Z" fill={SNOW.shade} />
          <path d="M-70 51Q-17 10 21 35T70 32V43Q40 46 19 45-14 26-70 62Z" fill={SNOW.light} />
          {HEATHER.map(([x, y, s], i) => (
            <g key={i}>
              <Heather x={x} y={y} scale={s} />
              <path
                d="M-6-3Q-4-7 0-7.5 4-7 6-3 3-4.2 0-3.6-3-4.2-6-3Z"
                transform={`translate(${x} ${y}) scale(${s})`}
                fill={SNOW.light}
              />
            </g>
          ))}
          <path d="M-32-20Q-8-38 32-22-4-8-32-20Z" fill={SNOW.blue} opacity=".7" />
          {CRYSTALS.map(([x, y, s, a], i) => (
            <g key={i}>
              <Crystal x={x} y={y} scale={s} angle={a} />
              <CrystalSnow x={x} y={y} scale={s} angle={a} />
              {i % 2 === 0 && <Glint x={x} y={y} scale={s} i={i} />}
            </g>
          ))}
          <StillFlakes count={2} seed={seed} />
        </g>
        <polygon points={hexPoints(56.5)} fill="none" stroke="#fff5d8" strokeOpacity=".18" strokeWidth="1.2" />
      </g>
    </>
  );
}
