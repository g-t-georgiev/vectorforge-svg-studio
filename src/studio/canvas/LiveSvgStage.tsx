import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { isTransformableTag, type Box, type ElementGesture } from '../../shared/svgTransform';
import { useElementSize } from '../useElementSize';
import {
  applyVector,
  boxPoint,
  chooseSelection,
  drillDown,
  inverseVector,
  localBox,
  polygonPoints,
  RESIZE_HANDLES,
  resizeBox,
  snapMove,
  toLocal,
  type Guide,
  type Point,
  type Rect,
  type ResizeHandleKey,
} from './canvasGeometry';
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
  /** A finished move/resize/rotate of element `id` (one undo step). */
  onGesture: (id: string, gesture: ElementGesture) => void;
  onDelete: (id: string) => void;
  /** Pointer position in the root <svg>'s user units (null when outside). */
  onPointerUserPoint?: (point: { x: number; y: number } | null) => void;
  /** Size of the selected element's box in its own user units, for the readout. */
  onSelectionBox?: (box: { width: number; height: number } | null) => void;
  /** Effective scale of one user unit in CSS pixels (fit scale x zoom). */
  onScaleChange?: (scale: number) => void;
}

/** Pointer travel (px) below which a press counts as a click, not a drag. */
const CLICK_SLOP = 3;
/** Free space kept around the drawing when fitting it to the stage. */
const FIT_PADDING = 48;
/** Smart guides snap within this many pixels (hold Alt to move freely). */
const SNAP_PX = 6;
/** Distance of the rotation handle beyond the top edge, in pixels. */
const ROTATE_HANDLE_PX = 22;
/** Live previews older than this without a document update are rolled back. */
const PREVIEW_TIMEOUT_MS = 1500;

const HANDLE_CURSORS: Record<ResizeHandleKey, string> = {
  nw: 'nwse-resize',
  se: 'nwse-resize',
  ne: 'nesw-resize',
  sw: 'nesw-resize',
  n: 'ns-resize',
  s: 'ns-resize',
  e: 'ew-resize',
  w: 'ew-resize',
};

interface SelectionOverlay {
  points: string;
  handles: Array<{ key: ResizeHandleKey; x: number; y: number }>;
  rotate: { x: number; y: number; from: Point } | null;
}

interface Overlay {
  hover: string | null;
  selected: SelectionOverlay | null;
  guides: Guide[];
}

type Gesture =
  | { kind: 'pan'; pointerId: number; start: Point; pan: Point; moved: boolean; hit: string | null }
  | {
      kind: 'move';
      pointerId: number;
      id: string;
      el: SVGGraphicsElement;
      start: Point;
      moved: boolean;
      originalTransform: string | null;
      parentCtm: DOMMatrix;
      ctm: DOMMatrix;
      startRect: Rect;
      targets: Rect[];
      /** Screen delta of the current preview (after snapping). */
      delta: Point;
    }
  | {
      kind: 'resize';
      pointerId: number;
      id: string;
      el: SVGGraphicsElement;
      handle: ResizeHandleKey;
      originalTransform: string | null;
      ctm: DOMMatrix;
      from: Box;
      to: Box;
      keepAspect: boolean;
    }
  | {
      kind: 'rotate';
      pointerId: number;
      id: string;
      el: SVGGraphicsElement;
      originalTransform: string | null;
      ctm: DOMMatrix;
      center: Point;
      startAngle: number;
      angle: number;
    };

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

function stageRect(el: Element, stage: DOMRect): Rect {
  const r = el.getBoundingClientRect();
  return {
    left: r.left - stage.left,
    top: r.top - stage.top,
    right: r.right - stage.left,
    bottom: r.bottom - stage.top,
  };
}

function setPreviewTransform(
  el: Element,
  original: string | null,
  extra: string,
  prepend: boolean,
) {
  const base = original ?? '';
  el.setAttribute('transform', (prepend ? `${extra} ${base}` : `${base} ${extra}`).trim());
}

function restoreTransform(el: Element, original: string | null) {
  if (original === null) el.removeAttribute('transform');
  else el.setAttribute('transform', original);
}

/**
 * The live drawing surface: a sanitized copy of the SVG inside a shadow root, with
 * fit-to-stage sizing, wheel zoom toward the cursor, pan, selection, and direct
 * manipulation (move with smart guides, resize and rotate handles, arrow-key nudge,
 * Delete). Gestures preview on the copy and are reported once, on release.
 */
export function LiveSvgStage({
  svg,
  className,
  showBounds,
  viewport,
  onViewportChange,
  selectedId,
  onSelect,
  onGesture,
  onDelete,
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
  const [cursor, setCursor] = useState('default');
  const [overlay, setOverlay] = useState<Overlay>({ hover: null, selected: null, guides: [] });
  const gestureRef = useRef<Gesture | null>(null);
  const spaceDownRef = useRef(false);
  const previewTimerRef = useRef<number | undefined>(undefined);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const findEl = (id: string | null): Element | null =>
    id && shadowRef.current
      ? shadowRef.current.querySelector(`[${SOURCE_ID_ATTR}="${CSS.escape(id)}"]`)
      : null;

  const transformableEl = (id: string | null): SVGGraphicsElement | null => {
    const el = findEl(id);
    return el instanceof SVGGraphicsElement && isTransformableTag(el.localName, id === '0')
      ? el
      : null;
  };

  // Render: rebuild the sanitized copy whenever the document text changes.
  useLayoutEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    window.clearTimeout(previewTimerRef.current);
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

  /** Recomputes outlines, handles and guides from the live DOM (also during gestures). */
  const measure = (guides: Guide[] = []) => {
    const stage = stageRef.current;
    if (!stage || !shadowRef.current) return;
    const rect = stage.getBoundingClientRect();

    const outline = (el: Element | null): { points: Point[]; box: Box; ctm: DOMMatrix } | null => {
      const box = el ? localBox(el) : null;
      const ctm = el instanceof SVGGraphicsElement ? el.getScreenCTM() : null;
      if (!box || !ctm) return null;
      const corners = [
        [0, 0],
        [1, 0],
        [1, 1],
        [0, 1],
      ].map(([u, v]) => boxPoint(box, ctm, rect, u, v));
      return { points: corners, box, ctm };
    };

    const hovered = hoverId && hoverId !== selectedId ? outline(findEl(hoverId)) : null;
    const selectedEl = findEl(selectedId);
    const sel = outline(selectedEl);
    let selected: SelectionOverlay | null = null;
    if (sel) {
      const editable = transformableEl(selectedId) !== null;
      const handles = editable
        ? RESIZE_HANDLES.map((h) => ({ key: h.key, ...boxPoint(sel.box, sel.ctm, rect, h.u, h.v) }))
        : [];
      let rotate: SelectionOverlay['rotate'] = null;
      if (editable) {
        const top = boxPoint(sel.box, sel.ctm, rect, 0.5, 0);
        const center = boxPoint(sel.box, sel.ctm, rect, 0.5, 0.5);
        const len = Math.hypot(top.x - center.x, top.y - center.y);
        if (len > 0.5) {
          const k = ROTATE_HANDLE_PX / len;
          rotate = {
            x: top.x + (top.x - center.x) * k,
            y: top.y + (top.y - center.y) * k,
            from: top,
          };
        }
      }
      selected = { points: polygonPoints(sel.points), handles, rotate };
    }
    setOverlay({ hover: hovered ? polygonPoints(hovered.points) : null, selected, guides });
    onSelectionBox?.(sel ? { width: sel.box.width, height: sel.box.height } : null);
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // Outlines follow selection, hover, re-renders, zoom/pan and stage resizes.
  useLayoutEffect(() => {
    measureRef.current();
  }, [selectedId, hoverId, renderTick, viewport, stageSize.width, stageSize.height, baseWidth]);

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

  const handleUnder = (e: { nativeEvent: Event }): string | null => {
    const first = e.nativeEvent.composedPath()[0];
    return first instanceof Element ? first.getAttribute('data-handle') : null;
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
      if (gestureRef.current && gestureRef.current.kind !== 'pan') return;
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

  /** Keeps a preview until the document re-renders; rolls it back if no update arrives. */
  const holdPreview = (el: Element, original: string | null) => {
    window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => {
      restoreTransform(el, original);
      measureRef.current();
    }, PREVIEW_TIMEOUT_MS);
  };

  const startMove = (e: ReactPointerEvent, id: string): Gesture | null => {
    const el = transformableEl(id);
    const parent = el?.parentNode;
    const stage = stageRef.current;
    if (!el || !(parent instanceof SVGGraphicsElement) || !stage) return null;
    const ctm = el.getScreenCTM();
    const parentCtm = parent.getScreenCTM();
    if (!ctm || !parentCtm) return null;
    const rect = stage.getBoundingClientRect();
    const targets: Rect[] = [];
    if (rootSvgRef.current) targets.push(stageRect(rootSvgRef.current, rect));
    for (const other of Array.from(
      shadowRef.current!.querySelectorAll(`[${SOURCE_ID_ATTR}]`),
    ).slice(0, 400)) {
      if (other === el || other === rootSvgRef.current) continue;
      if (!(other instanceof SVGGraphicsElement) || other.contains(el) || el.contains(other)) {
        continue;
      }
      const r = stageRect(other, rect);
      if (r.right - r.left > 0 || r.bottom - r.top > 0) targets.push(r);
    }
    return {
      kind: 'move',
      pointerId: e.pointerId,
      id,
      el,
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      originalTransform: el.getAttribute('transform'),
      parentCtm,
      ctm,
      startRect: stageRect(el, rect),
      targets,
      delta: { x: 0, y: 0 },
    };
  };

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Synthetic or already-released pointers cannot be captured; dragging still works.
    }
    e.currentTarget.focus();
    const start = { x: e.clientX, y: e.clientY };
    const panGesture = (hit: string | null): Gesture => ({
      kind: 'pan',
      pointerId: e.pointerId,
      start,
      pan: viewport.pan,
      moved: false,
      hit,
    });

    if (e.button === 1 || spaceDownRef.current) {
      gestureRef.current = panGesture(null);
      return;
    }

    const handle = handleUnder(e);
    const el = transformableEl(selectedId);
    if (handle && el && selectedId) {
      const ctm = el.getScreenCTM();
      const box = localBox(el);
      if (!ctm || !box) return;
      if (handle === 'rotate') {
        const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
        const p = toLocal(ctm, e.clientX, e.clientY);
        gestureRef.current = {
          kind: 'rotate',
          pointerId: e.pointerId,
          id: selectedId,
          el,
          originalTransform: el.getAttribute('transform'),
          ctm,
          center,
          startAngle: Math.atan2(p.y - center.y, p.x - center.x),
          angle: 0,
        };
      } else {
        gestureRef.current = {
          kind: 'resize',
          pointerId: e.pointerId,
          id: selectedId,
          el,
          handle: handle as ResizeHandleKey,
          originalTransform: el.getAttribute('transform'),
          ctm,
          from: box,
          to: box,
          keepAspect: e.shiftKey || el.localName === 'circle',
        };
      }
      return;
    }

    const hit = hitTest(e);
    if (!hit) {
      gestureRef.current = panGesture(null);
      return;
    }
    const pick = chooseSelection(hit, selectedId, e.ctrlKey || e.metaKey);
    if (pick !== selectedId) onSelect(pick);
    gestureRef.current = startMove(e, pick) ?? panGesture(pick);
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerUserPoint?.(userPoint(e.clientX, e.clientY));
    const g = gestureRef.current;
    if (!g || g.pointerId !== e.pointerId) {
      const handle = handleUnder(e);
      if (handle) {
        setCursor(handle === 'rotate' ? 'grab' : HANDLE_CURSORS[handle as ResizeHandleKey]);
        return;
      }
      const hit = hitTest(e);
      const pick = hit ? chooseSelection(hit, selectedId, e.ctrlKey || e.metaKey) : null;
      setHoverId(pick);
      setCursor(pick ? (transformableEl(pick) ? 'move' : 'pointer') : 'default');
      return;
    }

    if (g.kind === 'pan') {
      const dx = e.clientX - g.start.x;
      const dy = e.clientY - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) > CLICK_SLOP) {
        g.moved = true;
        setCursor('grabbing');
      }
      if (g.moved)
        onViewportChange({ zoom: viewport.zoom, pan: { x: g.pan.x + dx, y: g.pan.y + dy } });
      return;
    }

    if (g.kind === 'move') {
      let dx = e.clientX - g.start.x;
      let dy = e.clientY - g.start.y;
      if (!g.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return;
      g.moved = true;
      setHoverId(null);
      let guides: Guide[] = [];
      if (!e.altKey) {
        const moving = {
          left: g.startRect.left + dx,
          right: g.startRect.right + dx,
          top: g.startRect.top + dy,
          bottom: g.startRect.bottom + dy,
        };
        const snap = snapMove(moving, g.targets, SNAP_PX);
        dx += snap.dx;
        dy += snap.dy;
        guides = snap.guides;
      }
      if (e.shiftKey) {
        // Constrain to the dominant axis.
        if (Math.abs(dx) > Math.abs(dy)) dy = 0;
        else dx = 0;
        guides = [];
      }
      g.delta = { x: dx, y: dy };
      const p = inverseVector(g.parentCtm, g.delta);
      setPreviewTransform(g.el, g.originalTransform, `translate(${p.x} ${p.y})`, true);
      measureRef.current(guides);
      return;
    }

    if (g.kind === 'resize') {
      const p = toLocal(g.ctm, e.clientX, e.clientY);
      // Keep at least ~2 screen pixels so the box never collapses or flips.
      const twoPx = inverseVector(g.ctm, { x: 2, y: 0 });
      const minSize = Math.max(1e-3, Math.hypot(twoPx.x, twoPx.y));
      g.to = resizeBox(g.from, g.handle, p, g.keepAspect || e.shiftKey, minSize);
      const sx = g.from.width > 0 ? g.to.width / g.from.width : 1;
      const sy = g.from.height > 0 ? g.to.height / g.from.height : 1;
      const tx = g.to.x - sx * g.from.x;
      const ty = g.to.y - sy * g.from.y;
      setPreviewTransform(
        g.el,
        g.originalTransform,
        `translate(${tx} ${ty}) scale(${sx} ${sy})`,
        false,
      );
      measureRef.current();
      return;
    }

    if (g.kind === 'rotate') {
      const p = toLocal(g.ctm, e.clientX, e.clientY);
      let angle = ((Math.atan2(p.y - g.center.y, p.x - g.center.x) - g.startAngle) * 180) / Math.PI;
      if (e.shiftKey) angle = Math.round(angle / 15) * 15;
      g.angle = angle;
      setCursor('grabbing');
      setPreviewTransform(
        g.el,
        g.originalTransform,
        `rotate(${angle} ${g.center.x} ${g.center.y})`,
        false,
      );
      measureRef.current();
    }
  };

  const finishGesture = (cancel: boolean) => {
    const g = gestureRef.current;
    gestureRef.current = null;
    setCursor('default');
    if (!g) return;

    if (g.kind === 'pan') {
      if (!g.moved && !cancel) onSelect(g.hit);
      return;
    }

    const commit = (gesture: ElementGesture | null) => {
      if (cancel || !gesture) {
        restoreTransform(g.el, g.originalTransform);
        measureRef.current();
        return;
      }
      holdPreview(g.el, g.originalTransform);
      measureRef.current();
      onGesture(g.id, gesture);
    };

    if (g.kind === 'move') {
      // A drag that snapped back to where it started (up to float error) is no edit.
      if (!g.moved || Math.hypot(g.delta.x, g.delta.y) < 0.01) return commit(null);
      commit({
        kind: 'move',
        local: inverseVector(g.ctm, g.delta),
        parent: inverseVector(g.parentCtm, g.delta),
      });
    } else if (g.kind === 'resize') {
      const same =
        g.to.x === g.from.x &&
        g.to.y === g.from.y &&
        g.to.width === g.from.width &&
        g.to.height === g.from.height;
      commit(same ? null : { kind: 'resize', from: g.from, to: g.to });
    } else {
      commit(g.angle === 0 ? null : { kind: 'rotate', angle: g.angle, center: g.center });
    }
  };

  const onPointerUp = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (gestureRef.current?.pointerId === e.pointerId) finishGesture(false);
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    const hit = hitTest(e);
    if (hit) onSelect(drillDown(hit, selectedId));
  };

  const onPointerLeave = () => {
    if (!gestureRef.current) setHoverId(null);
    onPointerUserPoint?.(null);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if (e.key === ' ') {
      spaceDownRef.current = true;
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (gestureRef.current) finishGesture(true);
      else onSelect(null);
      return;
    }
    if (!selectedId || gestureRef.current) return;
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId !== '0') {
      e.preventDefault();
      onDelete(selectedId);
      return;
    }
    const arrows: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const dir = arrows[e.key];
    const el = transformableEl(selectedId);
    const parent = el?.parentNode;
    const rootCtm = rootSvgRef.current?.getScreenCTM();
    if (!dir || !el || !(parent instanceof SVGGraphicsElement) || !rootCtm) return;
    e.preventDefault();
    // One document unit (ten with Shift) along the screen axis, whatever the nesting.
    const step = e.shiftKey ? 10 : 1;
    const screen = applyVector(rootCtm, { x: dir.x * step, y: dir.y * step });
    const ctm = el.getScreenCTM();
    const parentCtm = parent.getScreenCTM();
    if (!ctm || !parentCtm) return;
    onGesture(selectedId, {
      kind: 'move',
      local: inverseVector(ctm, screen),
      parent: inverseVector(parentCtm, screen),
    });
  };

  const onKeyUp = (e: ReactKeyboardEvent) => {
    if (e.key === ' ') spaceDownRef.current = false;
  };

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      role="application"
      aria-label="SVG canvas. Click to select, double-click to enter a group, drag to move, drag handles to resize or rotate, arrows to nudge, Delete to remove, scroll to zoom, Space or middle-drag to pan."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => finishGesture(true)}
      onPointerLeave={onPointerLeave}
      onDoubleClick={onDoubleClick}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      style={{ cursor }}
      className={`relative flex-1 min-h-0 overflow-hidden flex items-center justify-center select-none touch-none focus:outline-none ${className}`}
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

      {/* Outlines, handles and smart guides, in stage pixels */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        aria-hidden="true"
      >
        {overlay.guides.map((g, i) => (
          <line
            key={i}
            x1={g.x1}
            y1={g.y1}
            x2={g.x2}
            y2={g.y2}
            stroke="var(--vf-danger)"
            strokeWidth={1}
            strokeDasharray="4 3"
          />
        ))}
        {overlay.hover && (
          <polygon
            points={overlay.hover}
            fill="none"
            stroke="var(--vf-accent-text)"
            strokeOpacity={0.6}
            strokeWidth={1}
            strokeDasharray="3 2"
          />
        )}
        {overlay.selected && (
          <>
            <polygon
              points={overlay.selected.points}
              fill="color-mix(in srgb, var(--vf-accent) 6%, transparent)"
              stroke="var(--vf-accent-text)"
              strokeWidth={1.5}
            />
            {overlay.selected.rotate && (
              <>
                <line
                  x1={overlay.selected.rotate.from.x}
                  y1={overlay.selected.rotate.from.y}
                  x2={overlay.selected.rotate.x}
                  y2={overlay.selected.rotate.y}
                  stroke="var(--vf-accent-text)"
                  strokeWidth={1}
                />
                <circle
                  data-handle="rotate"
                  cx={overlay.selected.rotate.x}
                  cy={overlay.selected.rotate.y}
                  r={5}
                  fill="var(--vf-surface)"
                  stroke="var(--vf-accent-text)"
                  strokeWidth={1.5}
                  style={{ pointerEvents: 'all', cursor: 'grab' }}
                >
                  <title>Rotate (Shift: 15° steps)</title>
                </circle>
              </>
            )}
            {overlay.selected.handles.map((h) => (
              <rect
                key={h.key}
                data-handle={h.key}
                x={h.x - 4}
                y={h.y - 4}
                width={8}
                height={8}
                rx={1.5}
                fill="var(--vf-surface)"
                stroke="var(--vf-accent-text)"
                strokeWidth={1.5}
                style={{ pointerEvents: 'all', cursor: HANDLE_CURSORS[h.key] }}
              />
            ))}
          </>
        )}
      </svg>
    </div>
  );
}
