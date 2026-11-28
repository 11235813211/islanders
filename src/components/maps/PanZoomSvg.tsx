import { Maximize, Minus, Plus } from 'lucide-react';
import type { ReactNode } from 'react';
import type { Frame } from '../../art';
import { usePanZoom } from '../../hooks/usePanZoom';
import { cameraViewBox } from '../../lib/boardCamera';

const ignored = (target: EventTarget | null) => target instanceof Element && !!target.closest('button');

/** An SVG you can pan (drag), zoom (wheel, pinch, buttons), and reset, for looking closely at a map. */
export default function PanZoomSvg({
  frame,
  label,
  defs,
  children,
}: {
  frame: Frame;
  label: string;
  defs?: ReactNode;
  children: ReactNode;
}) {
  const pan = usePanZoom({
    frame,
    maxZoom: 6,
    ignored,
    svg: () => pan.root.current?.querySelector<SVGSVGElement>(':scope > svg') ?? null,
  });
  return (
    <div ref={pan.root} className="pan-zoom" onPointerDown={pan.onPointerDown} onClickCapture={pan.onClickCapture}>
      <svg viewBox={cameraViewBox(pan.camera.current, frame)} role="img" aria-label={label}>
        {defs && <defs>{defs}</defs>}
        {children}
      </svg>
      <div className="zoom-controls" aria-label="Map navigation">
        <button type="button" aria-label="Zoom in" onClick={() => pan.zoom(1.3)}>
          <Plus size={18} />
        </button>
        <button type="button" aria-label="Zoom out" onClick={() => pan.zoom(0.77)}>
          <Minus size={18} />
        </button>
        <button type="button" aria-label="Reset map view" onClick={pan.reset}>
          <Maximize size={17} />
        </button>
      </div>
    </div>
  );
}
