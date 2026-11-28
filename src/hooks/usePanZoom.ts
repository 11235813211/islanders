import { type MouseEvent as ReactMouseEvent, type PointerEvent as ReactPointerEvent, useEffect, useRef } from 'react';
import type { Frame } from '../art/types';
import { type Camera, cameraGesture, cameraViewBox, initialCamera, type Point } from '../lib/boardCamera';

const center = (points: Point[]) => ({
  x: points.reduce((n, p) => n + p.x, 0) / points.length,
  y: points.reduce((n, p) => n + p.y, 0) / points.length,
});
const spread = (points: Point[]) =>
  points.length < 2 ? 1 : Math.max(1, Math.hypot(points[0]!.x - points[1]!.x, points[0]!.y - points[1]!.y));
/** Pixels a single finger or mouse may wander before a press counts as a drag rather than a tap. */
export const TAP_SLOP = 6;

/**
 * Drag, pinch, wheel and button zoom for a map drawn in one SVG. The camera is drawn for real (the
 * SVG's viewBox) on the next animation frame after each move, never by moving a picture of the old
 * drawing: a moved picture shows blank where the old drawing ended and makes the browser build a
 * layer before the first move shows. React does not re-render while the map moves.
 */
export function usePanZoom({
  frame,
  svg,
  maxZoom = 4,
  ignored = () => false,
}: {
  frame: Frame;
  /** The SVG whose viewBox shows the camera. */
  svg: () => SVGSVGElement | null;
  maxZoom?: number;
  /** Presses on these targets (buttons, notices) neither pan nor are blocked. */
  ignored?: (target: EventTarget | null) => boolean;
}) {
  const root = useRef<HTMLDivElement>(null);
  /** The camera shown; the SVG catches up on the next frame. */
  const camera = useRef<Camera>(initialCamera);
  const frameRef = useRef(frame);
  frameRef.current = frame;
  const options = useRef({ svg, maxZoom, ignored });
  options.current = { svg, maxZoom, ignored };
  const animationFrame = useRef(0);
  const pointers = useRef(new Map<number, Point>());
  const baseline = useRef({ camera: initialCamera, points: [] as Point[] });
  const dragged = useRef(false);
  const suppressClick = useRef(false);

  const draw = () => {
    cancelAnimationFrame(animationFrame.current);
    animationFrame.current = 0;
    options.current.svg()?.setAttribute('viewBox', cameraViewBox(camera.current, frameRef.current));
    root.current?.setAttribute('data-zoom', camera.current.zoom.toFixed(2));
  };
  /** Show `next` on the next frame (moves come faster than frames). */
  const show = (next: Camera) => {
    camera.current = next;
    if (!animationFrame.current) animationFrame.current = requestAnimationFrame(draw);
  };
  /** Show `next` now (buttons). */
  const jump = (next: Camera) => {
    camera.current = next;
    draw();
    rebase();
  };
  const rebase = () => {
    baseline.current = { camera: camera.current, points: [...pointers.current.values()] };
  };
  const gesture = (from: Point, to: Point, factor: number, start = camera.current) =>
    cameraGesture(
      start,
      from,
      to,
      factor,
      root.current!.getBoundingClientRect(),
      frameRef.current,
      options.current.maxZoom,
    );
  /** Animations hold still while the map moves, so each frame only redraws the map. */
  const moving = (on: boolean) => root.current?.classList.toggle('pan-moving', on);

  // biome-ignore lint/correctness/useExhaustiveDependencies: handlers read refs, so they are bound once.
  useEffect(() => {
    const element = root.current!;
    let settle: ReturnType<typeof setTimeout> | undefined;
    const wheel = (event: WheelEvent) => {
      if (options.current.ignored(event.target)) return;
      event.preventDefault();
      const point = { x: event.clientX, y: event.clientY };
      // Trackpad pinches arrive as small Ctrl-scrolls.
      show(gesture(point, point, Math.exp(-event.deltaY * (event.ctrlKey ? 0.01 : 0.002))));
      rebase();
      moving(true);
      clearTimeout(settle);
      settle = setTimeout(() => moving(false), 150);
    };
    const move = (event: PointerEvent) => {
      if (!pointers.current.has(event.pointerId)) return;
      pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
      const points = [...pointers.current.values()];
      const base = baseline.current;
      const from = center(base.points);
      const to = center(points);
      if (!dragged.current && points.length === 1 && Math.hypot(to.x - from.x, to.y - from.y) <= TAP_SLOP) return;
      dragged.current = true;
      suppressClick.current = true;
      moving(true);
      if (event.cancelable) event.preventDefault();
      show(gesture(from, to, spread(points) / spread(base.points), base.camera));
    };
    // Listen on window rather than capturing pointers: touch input is already captured by the
    // element under the finger, and taking that capture away fires lostpointercapture mid-pinch.
    const up = (event: PointerEvent) => {
      if (!pointers.current.delete(event.pointerId)) return;
      rebase();
      if (pointers.current.size) return;
      dragged.current = false;
      moving(false);
    };
    const cancelAll = () => {
      pointers.current.clear();
      dragged.current = false;
      suppressClick.current = false;
      rebase();
      moving(false);
    };
    // iOS Safari zooms the whole page on its own gesture events unless they are cancelled.
    const stopPageZoom = (event: Event) => event.preventDefault();
    element.addEventListener('wheel', wheel, { passive: false });
    document.addEventListener('gesturestart', stopPageZoom);
    document.addEventListener('gesturechange', stopPageZoom);
    window.addEventListener('pointermove', move, { passive: false });
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    window.addEventListener('blur', cancelAll);
    return () => {
      cancelAnimationFrame(animationFrame.current);
      clearTimeout(settle);
      element.removeEventListener('wheel', wheel);
      document.removeEventListener('gesturestart', stopPageZoom);
      document.removeEventListener('gesturechange', stopPageZoom);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      window.removeEventListener('blur', cancelAll);
    };
  }, []);

  const onPointerDown = (event: ReactPointerEvent) => {
    suppressClick.current = false;
    if (
      options.current.ignored(event.target) ||
      (event.pointerType === 'mouse' && event.button !== 0) ||
      pointers.current.size >= 2
    )
      return;
    if (!pointers.current.size) dragged.current = false;
    pointers.current.set(event.pointerId, { x: event.clientX, y: event.clientY });
    // A second finger turns any press into a pinch, so the first finger's tap must not fire.
    if (pointers.current.size > 1) suppressClick.current = dragged.current = true;
    rebase();
  };
  /** A press that panned or pinched is not also a click on whatever is under it. */
  const onClickCapture = (event: ReactMouseEvent) => {
    if (suppressClick.current && !options.current.ignored(event.target)) {
      event.stopPropagation();
      event.preventDefault();
    }
    suppressClick.current = false;
  };
  const zoom = (factor: number) => {
    const rect = root.current!.getBoundingClientRect();
    const point = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    jump(gesture(point, point, factor));
  };
  return { root, camera, onPointerDown, onClickCapture, zoom, reset: () => jump(initialCamera) };
}
