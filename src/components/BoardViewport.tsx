import { Maximize, Minus, Plus } from 'lucide-react';
import { type ReactNode, useMemo, useRef } from 'react';
import { usePanZoom } from '../hooks/usePanZoom';
import { boardFrame } from '../lib/boardCamera';
import Board, { type BoardProps } from './Board';

const ignored = (target: EventTarget | null) =>
  target instanceof Element && !!target.closest('button, input, select, .board-notices, .board-corner, .map-confirm');

/**
 * Pan and zoom wrapper around the board (see usePanZoom). The board itself only re-renders when what
 * it shows changes, not on every tick of the table's clock or move of a finger, so the main thread
 * stays free for the fingers.
 */
export default function BoardViewport({
  children,
  corner,
  ...props
}: Omit<BoardProps, 'camera'> & { children?: ReactNode; corner?: ReactNode }) {
  const pan = usePanZoom({
    frame: boardFrame(props.view.board.hexes),
    svg: () => pan.root.current?.querySelector<SVGSVGElement>('.board-svg') ?? null,
    ignored,
  });
  // Callbacks are read through a ref so the table's new closures each render don't redraw the board.
  const latest = useRef(props);
  latest.current = props;
  const handlers = useMemo(
    () => ({
      onVertex: (id: string) => latest.current.onVertex(id),
      onEdge: (id: string) => latest.current.onEdge(id),
      onHex: (id: string) => latest.current.onHex(id),
      onConfirm: (kind: Parameters<NonNullable<BoardProps['onConfirm']>>[0]) => latest.current.onConfirm?.(kind),
      onHexConfirm: (confirm: boolean) => latest.current.onHexConfirm?.(confirm),
      onChart: (id: string) => latest.current.onChart?.(id),
      onKnight: (id: string) => latest.current.onKnight?.(id),
    }),
    [],
  );
  const { view, mode, disabled, selected, moveFrom, hexPick, tiles, spots } = props;
  // biome-ignore lint/correctness/useExhaustiveDependencies: the camera is a ref read at render; usePanZoom keeps the DOM in step.
  const board = useMemo(
    () => (
      <Board
        view={view}
        mode={mode}
        disabled={disabled}
        selected={selected}
        moveFrom={moveFrom}
        hexPick={hexPick}
        tiles={tiles}
        spots={spots}
        camera={pan.camera.current}
        {...handlers}
      />
    ),
    [view, mode, disabled, selected, moveFrom, hexPick, tiles, spots, handlers],
  );
  return (
    <div
      ref={pan.root}
      className="board-viewport"
      data-zoom={pan.camera.current.zoom.toFixed(2)}
      onPointerDown={pan.onPointerDown}
      onClickCapture={pan.onClickCapture}
    >
      {board}
      <div className="board-notices">{children}</div>
      {corner && <div className="board-corner">{corner}</div>}
      <div className="zoom-controls" aria-label="Board navigation">
        <button aria-label="Zoom in" onClick={() => pan.zoom(1.25)}>
          <Plus size={18} />
        </button>
        <button aria-label="Zoom out" onClick={() => pan.zoom(0.8)}>
          <Minus size={18} />
        </button>
        <button aria-label="Reset board view" onClick={pan.reset}>
          <Maximize size={17} />
        </button>
      </div>
    </div>
  );
}
