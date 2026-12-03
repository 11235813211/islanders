// The lodestone moor in winter: snow drifted over the heather and settled on the black crystals.
// When the tile pays out, snow falls on it and the crystals glint.
import { hexPoints } from '../../../lib/geometry';
import { CRYSTALS, Crystal, HEATHER, Heather, LODE } from '../cartographers';
import { FallingFlakes, playFor, StillFlakes } from './effects';
import { CHRISTMAS } from './tuning';

const SNOW = CHRISTMAS.snow;
/** Width and height of each snow cap against its full size (so about 30% of the area), shrunk toward its top at `y`. */
const CAP = 0.55;
const smaller = (y: number) => `translate(0 ${y * (1 - CAP)}) scale(${CAP})`;

/** A cap of snow on one crystal's shoulders. */
function CrystalSnow({ x, y, scale, angle }: { x: number; y: number; scale: number; angle: number }) {
  return (
    <g transform={`translate(${x} ${y}) rotate(${angle}) scale(${scale}) ${smaller(-12.6)}`}>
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
          <path d="M-70-5Q-28-41 2-14T70-10V-7.6Q32.6 9.7 2.6-11.3-27.4-35.9-70-1.7Z" fill={SNOW.light} />
          <path d="M-70 24Q-24-12 14 11T70 7V9.7Q47.2 31 14 14-22.8-7.2-70 27.6Z" fill={SNOW.shade} />
          <path d="M-70 51Q-17 10 21 35T70 32V35.3Q53.3 55.8 20.4 38-16.1 14.8-70 54.3Z" fill={SNOW.light} />
          {HEATHER.map(([x, y, s], i) => (
            <g key={i}>
              <Heather x={x} y={y} scale={s} />
              <path
                d="M-6-3Q-4-7 0-7.5 4-7 6-3 3-4.2 0-3.6-3-4.2-6-3Z"
                transform={`translate(${x} ${y}) scale(${s}) ${smaller(-7.5)}`}
                fill={SNOW.light}
              />
            </g>
          ))}
          <path d="M-32-20Q-8-38 32-22-4-8-32-20Z" fill={SNOW.blue} opacity=".21" />
          {CRYSTALS.map(([x, y, s, a], i) => (
            <g key={i}>
              <Crystal x={x} y={y} scale={s} angle={a} />
              <CrystalSnow x={x} y={y} scale={s} angle={a} />
              {i % 2 === 0 && <Glint x={x} y={y} scale={s} i={i} />}
            </g>
          ))}
          <StillFlakes count={1} seed={seed} />
          {paid !== undefined && <FallingFlakes seed={seed} />}
        </g>
        <polygon points={hexPoints(56.5)} fill="none" stroke="#fff5d8" strokeOpacity=".18" strokeWidth="1.2" />
      </g>
    </>
  );
}
