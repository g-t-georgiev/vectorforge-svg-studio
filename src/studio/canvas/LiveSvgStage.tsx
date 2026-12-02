import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { useElementSize } from '../useElementSize';
import { SOURCE_ID_ATTR, sanitizeSvgForCanvas } from './sanitizeSvg';

export interface Viewport {
  /** Multiplier on top of the fit-to-stage size. */
  zoom: number;
  /** Offset of the drawing's center from the stage center, in CSS pixels. */
  pan: { x: number; y: number };
}

export const MIN_ZOOM = 0.1;
export const MAX_ZOOM = 32;

interface LiveSvgStageProps {
  /** Last well-formed document text. */
  svg: string;
  className: string;
  showBounds: boolean;
  viewport: Viewport;
  onViewportChange: (next: Viewport) => void;
  /** SvgElementNode.id of the selected element. */
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  /** Pointer position in the root <svg>'s user units (null when outside). */
  onPointerUserPoint?: (point: { x: number; y: number } | null) => void;
  /** Size of the selected element's box in its own user units, for the readout. */
  onSelectionBox?: (box: { width: number; height: number } | null) => void;
  /** Effective scale of one user unit in CSS pixels (fit scale x zoom). */
  onScaleChange?: (scale: number) => void;
}

/** Pointer travel (px) below which a press counts as a click, not a pan. */
const CLICK_SLOP = 3;
/** Free space kept around the drawing when fitting it to the stage. */
const FIT_PADDING = 48;

type Outline = { points: string };

function viewBoxSize(svg: SVGSVGElement): { width: number; height: number } {
  const vb = svg.viewBox.baseVal;
  if (vb && vb.width > 0 && vb.height > 0) return { width: vb.width, height: vb.height };
  const w = parseFloat(svg.getAttribute('width') ?? '');
  const h = parseFloat(svg.getAttribute('height') ?? '');
  if (w > 0 && h > 0) {
    // Without a viewBox the drawing would not scale with the element; add the implied one.
    svg.setAttribute('viewBox', `0 0 ${w} ${h}`);
    return { width: w, height: h };
  }
  svg.setAttribute('viewBox', '0 0 300 150');
  return { width: 300, height: 150 };
}

/** The element's bounding box mapped to stage coordinates, as a polygon (handles rotation). */
function outlineOf(el: Element | null, stage: DOMRect): Outline | null {
  if (!el || !(el instanceof SVGGraphicsElement)) return null;
  let box: DOMRect;
  try {
    box = el.getBBox();
  } catch {
    return null;
  }
  const ctm = el.getScreenCTM();
  if (!ctm) return null;
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x + box.width, box.y + box.height],
    [box.x, box.y + box.height],
  ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(ctm));
  const pts = corners.map((p) => ({ x: p.x - stage.left, y: p.y - stage.top }));
  return { points: pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ') };
}

/**
 * The live drawing surface: a sanitized copy of the SVG inside a shadow root, with
 * fit-to-stage sizing, wheel zoom toward the cursor, drag to pan, and click to select.
 * Selection and hover outlines are drawn on an overlay in the stage's own DOM.
 */
export function LiveSvgStage({
  svg,
  className,
  showBounds,
  viewport,
  onViewportChange,
  selectedId,
  onSelect,
  onPointerUserPoint,
  onSelectionBox,
  onScaleChange,
}: LiveSvgStageProps) {
  const stageRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const shadowRef = useRef<ShadowRoot | null>(null);
  const rootSvgRef = useRef<SVGSVGElement | null>(null);
  const stageSize = useElementSize(stageRef);
  const [drawingSize, setDrawingSize] = useState<{ width: number; height: number } | null>(null);
  const [renderTick, setRenderTick] = useState(0);
  const [hoverId, setHoverId] = useState<string | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [outlines, setOutlines] = useState<{ hover: Outline | null; selected: Outline | null }>({
    hover: null,
    selected: null,
  });
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    pan: { x: number; y: number };
    panning: boolean;
  } | null>(null);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  // Render: rebuild the sanitized copy whenever the document text changes.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const shadow = shadowRef.current ?? host.attachShadow({ mode: 'open' });
    shadowRef.current = shadow;
    const copy = sanitizeSvgForCanvas(svg);
    if (!copy) {
      shadow.replaceChildren();
      rootSvgRef.current = null;
      setDrawingSize(null);
      return;
    }
    const size = viewBoxSize(copy);
    copy.removeAttribute('width');
    copy.removeAttribute('height');
    copy.style.display = 'block';
    copy.style.width = '100%';
    copy.style.height = '100%';
    const style = document.createElement('style');
    style.textContent = ':host { display: block; }';
    shadow.replaceChildren(style, copy);
    rootSvgRef.current = copy;
    setDrawingSize((prev) =>
      prev && prev.width === size.width && prev.height === size.height ? prev : size,
    );
    setRenderTick((t) => t + 1);
  }, [svg]);

  const fitScale =
    drawingSize && stageSize.width > 0
      ? Math.max(
          0.01,
          Math.min(
            (stageSize.width - FIT_PADDING) / drawingSize.width,
            (stageSize.height - FIT_PADDING) / drawingSize.height,
          ),
        )
      : 1;
  const baseWidth = drawingSize ? drawingSize.width * fitScale : 0;
  const baseHeight = drawingSize ? drawingSize.height * fitScale : 0;

  useEffect(() => {
    onScaleChange?.(fitScale * viewport.zoom);
  }, [onScaleChange, fitScale, viewport.zoom]);

  // Outlines follow selection, hover, re-renders, zoom/pan and stage resizes.
  useLayoutEffect(() => {
    const stage = stageRef.current;
    const shadow = shadowRef.current;
    if (!stage || !shadow) return;
    const rect = stage.getBoundingClientRect();
    const find = (id: string | null) =>
      id ? shadow.querySelector(`[${SOURCE_ID_ATTR}="${CSS.escape(id)}"]`) : null;
    const selectedEl = find(selectedId);
    setOutlines({
      hover: hoverId && hoverId !== selectedId ? outlineOf(find(hoverId), rect) : null,
      selected: outlineOf(selectedEl, rect),
    });
    if (onSelectionBox) {
      let box: { width: number; height: number } | null = null;
      if (selectedEl instanceof SVGGraphicsElement) {
        try {
          const b = selectedEl.getBBox();
          box = { width: b.width, height: b.height };
        } catch {
          box = null;
        }
      }
      onSelectionBox(box);
    }
  }, [
    selectedId,
    hoverId,
    renderTick,
    viewport,
    stageSize.width,
    stageSize.height,
    baseWidth,
    onSelectionBox,
  ]);

  /** The innermost selectable source element under the event, if any. */
  const hitTest = (e: { nativeEvent: Event }): string | null => {
    for (const node of e.nativeEvent.composedPath()) {
      if (!(node instanceof Element)) continue;
      if (node === hostRef.current) break;
      const id = node.getAttribute(SOURCE_ID_ATTR);
      // The root <svg> is the canvas itself: clicking its empty area deselects.
      if (id && id !== '0') return id;
    }
    return null;
  };

  const userPoint = (clientX: number, clientY: number) => {
    const ctm = rootSvgRef.current?.getScreenCTM();
    if (!ctm) return null;
    const p = new DOMPoint(clientX, clientY).matrixTransform(ctm.inverse());
    return { x: p.x, y: p.y };
  };

  // Wheel zooms toward the cursor. React's wheel listeners are passive, so attach natively.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const { zoom, pan } = viewportRef.current;
      const factor = Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.0015));
      const nextZoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom * factor));
      const rect = stage.getBoundingClientRect();
      // Cursor relative to the stage center, where the drawing's transform origin sits.
      const cx = e.clientX - rect.left - rect.width / 2;
      const cy = e.clientY - rect.top - rect.height / 2;
      const k = nextZoom / zoom;
      onViewportChange({
        zoom: nextZoom,
        pan: { x: cx - (cx - pan.x) * k, y: cy - (cy - pan.y) * k },
      });
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [onViewportChange]);

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured; dragging still works.
    }
    e.currentTarget.focus();
    dragRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      pan: viewport.pan,
      // Middle button always pans.
      panning: e.button === 1,
    };
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerUserPoint?.(userPoint(e.clientX, e.clientY));
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== e.pointerId) {
      setHoverId(hitTest(e));
      return;
    }
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    if (!drag.panning && Math.hypot(dx, dy) > CLICK_SLOP) drag.panning = true;
    if (drag.panning && !isPanning) setIsPanning(true);
    if (drag.panning) {
      onViewportChange({ zoom: viewport.zoom, pan: { x: drag.pan.x + dx, y: drag.pan.y + dy } });
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current;
    dragRef.current = null;
    setIsPanning(false);
    if (!drag || drag.pointerId !== e.pointerId) return;
    if (!drag.panning) onSelect(hitTest(e));
  };

  const onPointerLeave = () => {
    setHoverId(null);
    onPointerUserPoint?.(null);
  };

  const onKeyDown = useCallback(
    (e: ReactKeyboardEvent) => {
      if (e.key === 'Escape') onSelect(null);
    },
    [onSelect],
  );

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      role="application"
      aria-label="SVG canvas. Click an element to select it, drag to pan, scroll to zoom."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        dragRef.current = null;
        setIsPanning(false);
      }}
      onPointerLeave={onPointerLeave}
      onKeyDown={onKeyDown}
      className={`relative flex-1 min-h-0 overflow-hidden flex items-center justify-center select-none touch-none focus:outline-none ${className} ${
        isPanning ? 'cursor-grabbing' : hoverId ? 'cursor-pointer' : 'cursor-default'
      }`}
    >
      <div
        style={{
          width: baseWidth || undefined,
          height: baseHeight || undefined,
          transform: `translate(${viewport.pan.x}px, ${viewport.pan.y}px) scale(${viewport.zoom})`,
        }}
        className={`shrink-0 ${showBounds ? 'outline-1 outline-dashed outline-vf-accent-text/60' : ''}`}
      >
        <div ref={hostRef} className="w-full h-full" />
      </div>

      {/* Selection and hover outlines, in stage pixels */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        aria-hidden="true"
      >
        {outlines.hover && (
          <polygon
            points={outlines.hover.points}
            fill="none"
            stroke="var(--vf-accent-text)"
            strokeOpacity={0.6}
            strokeWidth={1}
            strokeDasharray="3 2"
          />
        )}
        {outlines.selected && (
          <polygon
            points={outlines.selected.points}
            fill="color-mix(in srgb, var(--vf-accent) 6%, transparent)"
            stroke="var(--vf-accent-text)"
            strokeWidth={1.5}
          />
        )}
      </svg>
    </div>
  );
}
