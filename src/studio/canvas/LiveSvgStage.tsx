import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type KeyboardEvent as ReactKeyboardEvent,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  deleteNode,
  insertNode,
  modelAttributes,
  modelPoints,
  moveNode,
  nodeModelFor,
  toggleNode,
  type NodeModel,
} from '../../shared/nodeEditing';
import { BOOLEAN_OPERATIONS, type BooleanOperation } from '../../shared/svgBooleans';
import { elementMarkup } from '../../shared/svgDocumentEdits';
import { toggleInSelection } from '../../shared/svgSelectionEdits';
import { geometryAttributes, type GradientKind } from '../../shared/svgGradients';
import { formatNumber } from '../../shared/svgNumber';
import { textMarkup } from '../../shared/svgText';
import { isTransformableTag, type Box, type ElementGesture } from '../../shared/svgTransform';
import { hasFlagInChain } from '../useEditorFlags';
import { useElementSize } from '../useElementSize';
import {
  applyVector,
  boxPoint,
  chooseSelection,
  drillDown,
  idChain,
  inverseVector,
  localBox,
  parentId,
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
import {
  dedupeAnchors,
  DRAW_FILL,
  DRAW_STROKE,
  penPathData,
  shapeFromDrag,
  TEXT_FONT_FAMILY,
  textSizeFor,
  type DrawTool,
  type PenAnchor,
} from './drawTools';
import {
  constrainAngle,
  draggedGeometry,
  geometryValues,
  gradientGeometry,
  gradientMatrix,
  gradientOverlay,
  gradientTarget,
  projectOnAxis,
  stopAxis,
  type GradientHandleKey,
  type GradientOverlay,
  type GradientTarget,
} from './gradientHandles';
import { SOURCE_ID_ATTR, SVG_NS, sanitizeSvgForCanvas } from './sanitizeSvg';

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
  /** Selected elements (SvgElementNode.id), the primary one last. */
  selectedIds: readonly string[];
  onSelect: (ids: string[]) => void;
  /** A finished move/resize/rotate of one or more elements (one undo step). */
  onGesture: (items: Array<{ id: string; gesture: ElementGesture }>) => void;
  onDelete: (ids: string[]) => void;
  /** Moves the elements one step back (-1) or forward (+1) among their siblings. */
  onReorder: (ids: string[], direction: -1 | 1) => void;
  /** Ctrl/Cmd+G and Ctrl/Cmd+Shift+G. */
  onGroup: (ids: string[]) => void;
  onUngroup: (ids: string[]) => void;
  /** Alt+Shift+U / S / I / X: union, subtract, intersect, exclude. */
  onBoolean: (ids: string[], op: BooleanOperation) => void;
  /** Active drawing tool; 'select' is the normal editing mode. */
  tool: DrawTool;
  onToolChange: (tool: DrawTool) => void;
  /** Appends new element markup as the last child of `parentId`. */
  onInsert: (parentId: string, markup: string) => void;
  /** Replaces the characters of a plain <text> (typed on the canvas). */
  onSetText: (id: string, value: string) => void;
  /** Gradient tool: new geometry for a gradient (source id), from its handles. */
  onGradientAttributes: (gradientId: string, values: Record<string, string>) => void;
  /** Gradient tool: a stop (source id) dragged to a new offset (0..1). */
  onStopOffset: (stopId: string, offset: number) => void;
  /** Gradient tool: a drag across a shape without a gradient creates one (bbox fractions). */
  onCreateGradient: (
    elementId: string,
    prop: 'fill' | 'stroke',
    kind: GradientKind,
    geometry: Record<string, number>,
  ) => void;
  /** Editor-only: locked elements cannot be picked or changed on the canvas. */
  lockedIds: ReadonlySet<string>;
  /** Editor-only: hidden on the canvas, untouched in the file. */
  hiddenIds: ReadonlySet<string>;
  /** Ctrl/Cmd+Z and Ctrl/Cmd+Shift+Z / Ctrl+Y on the canvas (web host). */
  onUndo?: () => void;
  onRedo?: () => void;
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
  /** Node-edit mode: anchors and curve handles, in stage pixels. */
  nodes: Array<{ key: string; role: string; x: number; y: number; attached: Point | null }>;
}

/** Tags whose points can be edited one by one. */
const NODE_EDITABLE = new Set(['path', 'polygon', 'polyline', 'line']);
const NODE_ATTRIBUTES = ['d', 'points', 'x1', 'y1', 'x2', 'y2'];
/** Marks elements hidden in the editor only (see the shadow stylesheet). */
const EDITOR_HIDDEN_ATTR = 'data-vf-editor-hidden';
/** Elements new shapes can be drawn into. */
const CONTAINERS = new Set(['svg', 'g', 'a', 'switch']);
/** Clicking within this many pixels of the first pen anchor closes the path. */
const CLOSE_PATH_PX = 8;
const TOOL_KEYS: Record<string, DrawTool> = {
  v: 'select',
  r: 'rect',
  e: 'ellipse',
  l: 'line',
  p: 'pen',
  t: 'text',
  g: 'gradient',
};
/** How far (px) stop markers sit beside the gradient line, clear of its end handles. */
const STOP_OFFSET_PX = 14;
/** How close (px) a double-click must be to the outline to add a node. */
const INSERT_NODE_PX = 8;

/** Text being typed on the canvas: a new <text>, or the characters of an existing one. */
interface TextEdit {
  target:
    | { kind: 'new'; parentId: string; at: Point; fontSize: number }
    | { kind: 'edit'; id: string; original: string };
  /** Top-left of the field and its font, in stage pixels. */
  left: number;
  top: number;
  fontPx: number;
  font: { family: string; weight: string; style: string; color: string };
  value: string;
}

let measureContext: CanvasRenderingContext2D | null | undefined;

/** Width (px) of the typed text in its font, so the field fits it without scrolling. */
function measureTextWidth(edit: TextEdit): number {
  measureContext ??= document.createElement('canvas').getContext('2d');
  const sample = edit.value || 'M';
  if (!measureContext) return sample.length * edit.fontPx * 0.6;
  const { style, weight, family } = edit.font;
  measureContext.font = `${style} ${weight} ${edit.fontPx}px ${family}`;
  return measureContext.measureText(sample).width;
}

interface MultiOverlay {
  /** Each selected element's outline. */
  outlines: string[];
  /** The selection's bounding box (stage pixels) with its handles, when all can transform. */
  box: string;
  handles: Array<{ key: ResizeHandleKey; x: number; y: number }>;
  rotate: { x: number; y: number; from: Point } | null;
}

interface Overlay {
  hover: string | null;
  selected: SelectionOverlay | null;
  multi: MultiOverlay | null;
  guides: Guide[];
  /** Gradient tool: the selected shape's gradient handles, or why there are none. */
  gradient?: GradientOverlay | null;
  gradientNote?: string | null;
  /** The line of a drag that will create a gradient, in stage pixels. */
  gradientDraft?: { a: Point; b: Point } | null;
}

/** A drag with the Gradient tool, measured when it starts. */
interface GradientDrag {
  /** The shape whose gradient is edited (or created). */
  elementId: string;
  pointerId: number;

  handle: GradientHandleKey | 'draw' | 'stop';
  stopIndex: number;
  target: GradientTarget;
  /** Gradient space -> client pixels, and back. */
  matrix: DOMMatrix;
  inverse: DOMMatrix;
  startClient: Point;
  startLocal: Point;
  moved: boolean;
  /** Geometry attributes of the live gradient element before the drag. */
  original: Record<string, string | null>;
  stopOriginal: string | null;
  /** What the drag will write. */
  values: Record<string, string> | null;
  offset: number | null;
  draft: { a: Point; b: Point } | null;
}

const GRADIENT_ATTRS = ['x1', 'y1', 'x2', 'y2', 'cx', 'cy', 'r', 'fx', 'fy'];

/** One element of a multi-element gesture, measured when the gesture starts. */
interface MultiItem {
  id: string;
  el: SVGGraphicsElement;
  ctm: DOMMatrix;
  parentCtm: DOMMatrix;
  originalTransform: string | null;
  box: Box | null;
}

type Gesture =
  | { kind: 'pan'; pointerId: number; start: Point; pan: Point; moved: boolean; hit: string | null }
  /** Box selection, in client coordinates. */
  | {
      kind: 'marquee';
      pointerId: number;
      start: Point;
      current: Point;
      additive: boolean;
      moved: boolean;
    }
  /**
   * Move, resize or rotate of several elements. `matrix` is the change in client
   * coordinates; each element previews it in its parent's space.
   */
  | {
      kind: 'multi';
      mode: 'move' | 'resize' | 'rotate';
      pointerId: number;
      items: MultiItem[];
      start: Point;
      moved: boolean;
      /** Union of the elements' boxes, client coordinates. */
      box: Box;
      handle: ResizeHandleKey | null;
      startRect: Rect;
      targets: Rect[];
      delta: Point;
      matrix: DOMMatrix;
      center: Point;
      startAngle: number;
      angle: number;
      /** A press on a selected element that ends without a drag selects just that one. */
      clickPick: string | null;
    }
  | {
      kind: 'node';
      pointerId: number;
      id: string;
      el: SVGGraphicsElement;
      key: string;
      ctm: DOMMatrix;
      start: Point;
      moved: boolean;
      model: NodeModel;
      current: NodeModel;
      originalAttributes: Record<string, string | null>;
    }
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

function unionRect(rects: readonly Rect[]): Rect | null {
  if (rects.length === 0) return null;
  return {
    left: Math.min(...rects.map((r) => r.left)),
    top: Math.min(...rects.map((r) => r.top)),
    right: Math.max(...rects.map((r) => r.right)),
    bottom: Math.max(...rects.map((r) => r.bottom)),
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

function matrixString(m: DOMMatrixReadOnly): string {
  return `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f})`;
}

/** The change `matrix` (client coordinates) as a gesture of one element. */
function multiGesture(
  item: MultiItem,
  mode: 'move' | 'resize' | 'rotate',
  matrix: DOMMatrix,
  delta: Point,
  center: Point,
): ElementGesture {
  if (mode === 'move') {
    return {
      kind: 'move',
      local: inverseVector(item.ctm, delta),
      parent: inverseVector(item.parentCtm, delta),
    };
  }
  // The same change in the element's own user space.
  const l = item.ctm.inverse().multiply(matrix).multiply(item.ctm);
  const eps = 1e-6;
  if (
    mode === 'resize' &&
    item.box &&
    Math.abs(l.b) < eps &&
    Math.abs(l.c) < eps &&
    l.a > 0 &&
    l.d > 0
  ) {
    const b = item.box;
    return {
      kind: 'resize',
      from: b,
      to: { x: l.a * b.x + l.e, y: l.d * b.y + l.f, width: l.a * b.width, height: l.d * b.height },
    };
  }
  if (
    mode === 'rotate' &&
    Math.abs(l.a - l.d) < eps &&
    Math.abs(l.b + l.c) < eps &&
    Math.abs(l.a * l.a + l.b * l.b - 1) < eps
  ) {
    return {
      kind: 'rotate',
      angle: (Math.atan2(l.b, l.a) * 180) / Math.PI,
      center: toLocal(item.ctm, center.x, center.y),
    };
  }
  // Not a plain resize or rotation of this element (it is rotated or skewed against the
  // screen): the exact change, in the parent's space.
  const p = item.parentCtm.inverse().multiply(matrix).multiply(item.parentCtm);
  return { kind: 'matrix', parent: [p.a, p.b, p.c, p.d, p.e, p.f] };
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
  selectedIds,
  onSelect,
  onGesture,
  onDelete,
  onReorder,
  onGroup,
  onUngroup,
  onBoolean,
  tool,
  onToolChange,
  onInsert,
  onSetText,
  onGradientAttributes,
  onStopOffset,
  onCreateGradient,
  lockedIds,
  hiddenIds,
  onUndo,
  onRedo,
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
  const [overlay, setOverlay] = useState<Overlay>({
    hover: null,
    selected: null,
    multi: null,
    guides: [],
  });
  const [marquee, setMarquee] = useState<Rect | null>(null);
  /** The primary selected element; single-element tools act on it when it is alone. */
  const selectedId = selectedIds.length > 0 ? selectedIds[selectedIds.length - 1] : null;
  const multi = selectedIds.length > 1;
  const gestureRef = useRef<Gesture | null>(null);
  /** Node-edit mode for the selected element, and the selected node within it. */
  const [nodeEdit, setNodeEdit] = useState<{ id: string; key: string | null } | null>(null);
  /** Shape being dragged out with the rect/ellipse/line tool. */
  const drawRef = useRef<{
    tool: 'rect' | 'ellipse' | 'line';
    pointerId: number;
    parentId: string;
    parentEl: Element;
    ctm: DOMMatrix;
    start: Point;
    temp: Element | null;
  } | null>(null);
  /** Path being placed with the pen tool. */
  const penRef = useRef<{
    parentId: string;
    ctm: DOMMatrix;
    anchors: PenAnchor[];
    temp: SVGPathElement;
    dragging: number | null;
  } | null>(null);
  const [penMarks, setPenMarks] = useState<Point[]>([]);
  const gradientDragRef = useRef<GradientDrag | null>(null);
  const [textEdit, setTextEdit] = useState<TextEdit | null>(null);
  const textEditRef = useRef(textEdit);
  textEditRef.current = textEdit;
  /** The live element hidden while its text is typed over it. */
  const textHiddenRef = useRef<SVGElement | null>(null);
  const nodeEditRef = useRef(nodeEdit);
  nodeEditRef.current = nodeEdit;
  const spaceDownRef = useRef(false);
  const previewTimerRef = useRef<number | undefined>(undefined);
  const viewportRef = useRef(viewport);
  viewportRef.current = viewport;

  const findEl = (id: string | null): Element | null =>
    id && shadowRef.current
      ? shadowRef.current.querySelector(`[${SOURCE_ID_ATTR}="${CSS.escape(id)}"]`)
      : null;

  const isLocked = (id: string | null) => hasFlagInChain(lockedIds, id);

  const transformableEl = (id: string | null): SVGGraphicsElement | null => {
    if (isLocked(id)) return null;
    const el = findEl(id);
    return el instanceof SVGGraphicsElement && isTransformableTag(el.localName, id === '0')
      ? el
      : null;
  };

  /** The node model of an element, read from the live copy (same text as the source). */
  const loadModel = (id: string | null): { el: SVGGraphicsElement; model: NodeModel } | null => {
    if (isLocked(id)) return null;
    const el = findEl(id);
    if (!(el instanceof SVGGraphicsElement) || !NODE_EDITABLE.has(el.localName)) return null;
    const attrs: Record<string, string | undefined> = {};
    for (const name of NODE_ATTRIBUTES) attrs[name] = el.getAttribute(name) ?? undefined;
    const model = nodeModelFor(el.localName, attrs);
    return model ? { el, model } : null;
  };

  const snapshotAttributes = (el: Element): Record<string, string | null> =>
    Object.fromEntries(NODE_ATTRIBUTES.map((n) => [n, el.getAttribute(n)]));

  const restoreAttributes = (el: Element, original: Record<string, string | null>) => {
    for (const [name, value] of Object.entries(original)) {
      if (value === null) el.removeAttribute(name);
      else el.setAttribute(name, value);
    }
  };

  /** Writes a node edit: one attributes gesture, previewed on the copy until re-render. */
  const commitNodeModel = (id: string, el: Element, model: NodeModel) => {
    const original = snapshotAttributes(el);
    const values = modelAttributes(model);
    for (const [name, value] of Object.entries(values)) el.setAttribute(name, value);
    holdPreview(() => restoreAttributes(el, original));
    onGesture([{ id, gesture: { kind: 'attributes', values } }]);
  };

  /**
   * Where a drawn shape goes: into the selected group (or <svg>), next to the selected
   * element otherwise, and into the root when nothing is selected.
   */
  const insertionParent = (): { id: string; el: SVGGraphicsElement } | null => {
    let id: string | null = selectedId;
    while (id) {
      const el = findEl(id);
      if (el instanceof SVGGraphicsElement && CONTAINERS.has(el.localName) && !isLocked(id)) {
        return { id, el };
      }
      const dot = id.lastIndexOf('.');
      id = dot === -1 ? null : id.slice(0, dot);
    }
    return rootSvgRef.current ? { id: '0', el: rootSvgRef.current } : null;
  };

  /** About two screen pixels in the parent's units, rounded to a tidy number. */
  const strokeWidthFor = (ctm: DOMMatrix): number => {
    const v = inverseVector(ctm, { x: 2, y: 0 });
    return Math.max(0.01, Math.round(Math.hypot(v.x, v.y) * 100) / 100);
  };

  const updatePenMarks = () => {
    const pen = penRef.current;
    const stage = stageRef.current;
    if (!pen || !stage) {
      setPenMarks([]);
      return;
    }
    const rect = stage.getBoundingClientRect();
    setPenMarks(
      pen.anchors.map((a) => {
        const q = new DOMPoint(a.p.x, a.p.y).matrixTransform(pen.ctm);
        return { x: q.x - rect.left, y: q.y - rect.top };
      }),
    );
  };

  const cancelPen = () => {
    penRef.current?.temp.remove();
    penRef.current = null;
    setPenMarks([]);
  };

  /** Writes the pen path (if it has at least two anchors) and returns to Select. */
  const finishPen = (closed: boolean) => {
    const pen = penRef.current;
    if (!pen) return;
    const twoPx = inverseVector(pen.ctm, { x: 2, y: 0 });
    const anchors = dedupeAnchors(pen.anchors, Math.hypot(twoPx.x, twoPx.y));
    cancelPen();
    if (anchors.length >= 2) {
      onInsert(
        pen.parentId,
        elementMarkup('path', {
          d: penPathData(anchors, closed),
          fill: closed ? DRAW_FILL : 'none',
          stroke: DRAW_STROKE,
          'stroke-width': String(strokeWidthFor(pen.ctm)),
          'stroke-linejoin': 'round',
          'stroke-linecap': 'round',
        }),
      );
    }
    onToolChange('select');
  };

  /** Scale of the element's user units on screen (CSS px per unit). */
  const screenScale = (ctm: DOMMatrix) => Math.hypot(ctm.a, ctm.b) || 1;

  /** The live <text> for `id` when its characters can be typed over (no child elements). */
  const editableText = (id: string | null): SVGTextElement | null => {
    if (!id || isLocked(id)) return null;
    const el = findEl(id);
    return el instanceof SVGTextElement && el.children.length === 0 ? el : null;
  };

  const openTextEdit = (edit: TextEdit) => {
    // The ref first: the mousedown that follows must already see the open field.
    textEditRef.current = edit;
    setTextEdit(edit);
  };

  /** Starts typing a new <text> whose baseline begins at the pointer. */
  const startNewText = (clientX: number, clientY: number) => {
    const parent = insertionParent();
    const ctm = parent?.el.getScreenCTM();
    const stage = stageRef.current;
    if (!parent || !ctm || !stage) return;
    const fontSize = textSizeFor(screenScale(ctm));
    const fontPx = fontSize * screenScale(ctm);
    const rect = stage.getBoundingClientRect();
    openTextEdit({
      target: { kind: 'new', parentId: parent.id, at: toLocal(ctm, clientX, clientY), fontSize },
      left: clientX - rect.left,
      // The field's line box is about 1.2em; its baseline sits near 0.95em from the top.
      top: clientY - rect.top - fontPx * 0.95,
      fontPx,
      font: { family: TEXT_FONT_FAMILY, weight: 'normal', style: 'normal', color: DRAW_STROKE },
      value: '',
    });
  };

  /** Starts typing over an existing <text>, which hides until the edit ends. */
  const startTextEdit = (id: string): boolean => {
    const el = editableText(id);
    const ctm = el?.getScreenCTM();
    const stage = stageRef.current;
    if (!el || !ctm || !stage) return false;
    const style = getComputedStyle(el);
    const fontPx = (parseFloat(style.fontSize) || 16) * screenScale(ctm);
    const box = el.getBoundingClientRect();
    const rect = stage.getBoundingClientRect();
    const original = el.textContent ?? '';
    const fill = style.fill.startsWith('rgb') || style.fill.startsWith('#') ? style.fill : '';
    el.style.visibility = 'hidden';
    textHiddenRef.current = el;
    setNodeEdit(null);
    openTextEdit({
      target: { kind: 'edit', id, original },
      left: box.left - rect.left,
      top: box.top - rect.top - (fontPx * 1.2 - box.height) / 2,
      fontPx,
      font: {
        family: style.fontFamily,
        weight: style.fontWeight,
        style: style.fontStyle,
        color: fill,
      },
      value: original,
    });
    return true;
  };

  /** Ends typing: writes the text (one edit) unless `cancel`, and returns focus to the canvas. */
  const endTextEdit = (cancel: boolean) => {
    const edit = textEditRef.current;
    if (!edit) return;
    textEditRef.current = null;
    setTextEdit(null);
    const hidden = textHiddenRef.current;
    textHiddenRef.current = null;
    if (hidden) hidden.style.visibility = '';
    stageRef.current?.focus({ preventScroll: true });
    if (cancel) return;
    const { target, value } = edit;
    if (target.kind === 'new') {
      if (value.trim() === '') return;
      onInsert(
        target.parentId,
        textMarkup(
          {
            x: formatNumber(target.at.x),
            y: formatNumber(target.at.y),
            'font-family': TEXT_FONT_FAMILY,
            'font-size': formatNumber(target.fontSize),
            fill: DRAW_STROKE,
          },
          value,
        ),
      );
      onToolChange('select');
      return;
    }
    if (value === target.original) return;
    // Clearing the text removes the element, as in other editors.
    if (value.trim() === '') onDelete([target.id]);
    else onSetText(target.id, value);
  };

  // Switching tools abandons an unfinished pen path or shape.
  useEffect(() => {
    if (tool !== 'pen') cancelPen();
    drawRef.current?.temp?.remove();
    drawRef.current = null;
    setHoverId(null);
    if (tool !== 'select') setNodeEdit(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tool]);

  // Zooming or panning moves the drawing away from the field: keep what was typed.
  useEffect(() => {
    if (textEditRef.current) endTextEdit(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewport]);

  // Leaving the element (selecting another, deselecting) leaves node-edit mode.
  useEffect(() => {
    if (nodeEdit && (nodeEdit.id !== selectedId || multi)) setNodeEdit(null);
  }, [selectedId, multi, nodeEdit]);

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
    style.textContent = `:host { display: block; } [${EDITOR_HIDDEN_ATTR}] { display: none !important; }`;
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

    const hovered = hoverId && !selectedIds.includes(hoverId) ? outline(findEl(hoverId)) : null;

    if (multi) {
      const els = selectedIds
        .map((id) => findEl(id))
        .filter((el): el is SVGGraphicsElement => el instanceof SVGGraphicsElement);
      const outlines = els.flatMap((el) => {
        const o = outline(el);
        return o ? [polygonPoints(o.points)] : [];
      });
      const box = unionRect(els.map((el) => stageRect(el, rect)));
      let multiOverlay: MultiOverlay | null = null;
      if (box) {
        const editable = selectedIds.every((id) => transformableEl(id) !== null);
        const at = (u: number, v: number): Point => ({
          x: box.left + (box.right - box.left) * u,
          y: box.top + (box.bottom - box.top) * v,
        });
        const top = at(0.5, 0);
        multiOverlay = {
          outlines,
          box: polygonPoints([at(0, 0), at(1, 0), at(1, 1), at(0, 1)]),
          handles: editable ? RESIZE_HANDLES.map((h) => ({ key: h.key, ...at(h.u, h.v) })) : [],
          rotate: editable ? { x: top.x, y: top.y - ROTATE_HANDLE_PX, from: top } : null,
        };
      }
      setOverlay({
        hover: hovered ? polygonPoints(hovered.points) : null,
        selected: null,
        multi: multiOverlay,
        guides,
        gradientNote: tool === 'gradient' ? 'Click one shape to edit its gradient.' : null,
      });
      const rootCtm = rootSvgRef.current?.getScreenCTM();
      onSelectionBox?.(
        box && rootCtm
          ? {
              width: (box.right - box.left) / Math.hypot(rootCtm.a, rootCtm.b),
              height: (box.bottom - box.top) / Math.hypot(rootCtm.c, rootCtm.d),
            }
          : null,
      );
      return;
    }

    const selectedEl = findEl(selectedId);
    const sel = outline(selectedEl);
    let selected: SelectionOverlay | null = null;
    const editingNodes = nodeEditRef.current?.id === selectedId ? nodeEditRef.current : null;
    if (sel) {
      let nodes: SelectionOverlay['nodes'] = [];
      if (editingNodes) {
        const g = gestureRef.current;
        const model = g?.kind === 'node' ? g.current : loadModel(selectedId)?.model;
        if (model) {
          const toStage = (p: Point): Point => {
            const q = new DOMPoint(p.x, p.y).matrixTransform(sel.ctm);
            return { x: q.x - rect.left, y: q.y - rect.top };
          };
          nodes = modelPoints(model).map((pt) => ({
            key: pt.key,
            role: pt.role,
            ...toStage(pt),
            attached: pt.attachedTo ? toStage(pt.attachedTo) : null,
          }));
        }
      }
      const editable = !editingNodes && tool === 'select' && transformableEl(selectedId) !== null;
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
      selected = { points: polygonPoints(sel.points), handles, rotate, nodes };
    }
    // Gradient tool: the selected shape's gradient, as live (previews included).
    let gradient: GradientOverlay | null = null;
    let gradientNote: string | null = null;
    let gradientDraft: Overlay['gradientDraft'] = null;
    if (tool === 'gradient') {
      const drag = gradientDragRef.current;
      if (drag?.draft) {
        const at = (p: Point) => ({ x: p.x - rect.left, y: p.y - rect.top });
        gradientDraft = { a: at(drag.draft.a), b: at(drag.draft.b) };
      }
      if (
        !(selectedEl instanceof SVGGraphicsElement) ||
        selectedId === '0' ||
        CONTAINERS.has(selectedEl.localName) ||
        isLocked(selectedId)
      ) {
        gradientNote = 'Click a shape to edit its gradient.';
      } else {
        const target = gradientTarget(selectedEl, shadowRef.current);
        const m = gradientMatrix(target);
        const geo = target.gradient ? gradientGeometry(target.gradient) : null;
        if (!target.gradient) {
          gradientNote = gradientDraft
            ? null
            : 'No gradient yet: drag across the shape to add one, or pick one in Properties.';
        } else if (!geo || !m) {
          gradientNote =
            'This gradient is set in percentages of the viewport; edit it in the code.';
        } else {
          const attrs = target.gradient.attrs;
          gradient = gradientOverlay(
            geo,
            target.gradient.stops,
            m,
            { x: rect.left, y: rect.top },
            attrs.fx !== undefined || attrs.fy !== undefined,
          );
        }
      }
    }
    setOverlay({
      hover: hovered ? polygonPoints(hovered.points) : null,
      selected,
      multi: null,
      guides,
      gradient,
      gradientNote,
      gradientDraft,
    });
    onSelectionBox?.(sel ? { width: sel.box.width, height: sel.box.height } : null);
  };
  const measureRef = useRef(measure);
  measureRef.current = measure;

  // Editor-only hiding: mark the copies; the file and its own display values stay as is.
  useLayoutEffect(() => {
    const shadow = shadowRef.current;
    if (!shadow) return;
    for (const el of Array.from(shadow.querySelectorAll(`[${SOURCE_ID_ATTR}]`))) {
      el.toggleAttribute(EDITOR_HIDDEN_ATTR, hiddenIds.has(el.getAttribute(SOURCE_ID_ATTR)!));
    }
    measureRef.current();
  }, [hiddenIds, renderTick]);

  // Outlines follow selection, hover, re-renders, zoom/pan and stage resizes.
  useLayoutEffect(() => {
    measureRef.current();
  }, [
    selectedIds,
    hoverId,
    renderTick,
    viewport,
    stageSize.width,
    stageSize.height,
    baseWidth,
    nodeEdit,
    tool,
  ]);

  /** The innermost selectable source element under the event, if any. */
  /**
   * The innermost selectable element under the pointer. Painted shapes are checked top to
   * bottom, skipping locked ones (and anything inside a locked group), so a click falls
   * through a locked background or overlay to the shape beneath it.
   */
  const hitTest = (e: { clientX: number; clientY: number }): string | null => {
    const shadow = shadowRef.current;
    if (!shadow) return null;
    for (const el of shadow.elementsFromPoint(e.clientX, e.clientY)) {
      if (CONTAINERS.has(el.localName)) continue;
      const owner = el.closest(`[${SOURCE_ID_ATTR}]`);
      const id = owner?.getAttribute(SOURCE_ID_ATTR) ?? null;
      // The root <svg> is the canvas itself: clicking its empty area deselects.
      if (!id || id === '0' || isLocked(id)) continue;
      return id;
    }
    return null;
  };

  const nodeUnder = (e: { nativeEvent: Event }): string | null => {
    const first = e.nativeEvent.composedPath()[0];
    return first instanceof Element ? first.getAttribute('data-node') : null;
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
  const holdPreview = (restore: () => void) => {
    window.clearTimeout(previewTimerRef.current);
    previewTimerRef.current = window.setTimeout(() => {
      restore();
      measureRef.current();
    }, PREVIEW_TIMEOUT_MS);
  };

  /** Boxes (stage pixels) a moving selection snaps to: everything but itself and its kin. */
  const snapTargets = (moving: readonly Element[], rect: DOMRect): Rect[] => {
    const targets: Rect[] = [];
    if (rootSvgRef.current) targets.push(stageRect(rootSvgRef.current, rect));
    for (const other of Array.from(
      shadowRef.current!.querySelectorAll(`[${SOURCE_ID_ATTR}]`),
    ).slice(0, 400)) {
      if (other === rootSvgRef.current || !(other instanceof SVGGraphicsElement)) continue;
      if (moving.some((el) => el === other || other.contains(el) || el.contains(other))) continue;
      const r = stageRect(other, rect);
      if (r.right - r.left > 0 || r.bottom - r.top > 0) targets.push(r);
    }
    return targets;
  };

  /** Starts moving, resizing or rotating every selected element, or null if one cannot. */
  const startMulti = (
    e: ReactPointerEvent,
    mode: 'move' | 'resize' | 'rotate',
    handle: ResizeHandleKey | null,
    clickPick: string | null,
  ): Gesture | null => {
    const stage = stageRef.current;
    if (!stage) return null;
    const items: MultiItem[] = [];
    for (const id of selectedIds) {
      const el = transformableEl(id);
      const parent = el?.parentNode;
      if (!el || !(parent instanceof SVGGraphicsElement)) return null;
      const ctm = el.getScreenCTM();
      const parentCtm = parent.getScreenCTM();
      if (!ctm || !parentCtm) return null;
      items.push({
        id,
        el,
        // getScreenCTM returns an SVGMatrix, which cannot be multiplied with a DOMMatrix.
        ctm: DOMMatrix.fromMatrix(ctm),
        parentCtm: DOMMatrix.fromMatrix(parentCtm),
        originalTransform: el.getAttribute('transform'),
        box: localBox(el),
      });
    }
    const rect = stage.getBoundingClientRect();
    const client = unionRect(
      items.map((i) => {
        const r = i.el.getBoundingClientRect();
        return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
      }),
    );
    if (!client) return null;
    const box = {
      x: client.left,
      y: client.top,
      width: client.right - client.left,
      height: client.bottom - client.top,
    };
    const center = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    return {
      kind: 'multi',
      mode,
      pointerId: e.pointerId,
      items,
      start: { x: e.clientX, y: e.clientY },
      moved: false,
      box,
      handle,
      startRect: {
        left: client.left - rect.left,
        top: client.top - rect.top,
        right: client.right - rect.left,
        bottom: client.bottom - rect.top,
      },
      targets:
        mode === 'move'
          ? snapTargets(
              items.map((i) => i.el),
              rect,
            )
          : [],
      delta: { x: 0, y: 0 },
      matrix: new DOMMatrix(),
      center,
      startAngle: Math.atan2(e.clientY - center.y, e.clientX - center.x),
      angle: 0,
      clickPick,
    };
  };

  const previewMulti = (g: Extract<Gesture, { kind: 'multi' }>) => {
    for (const item of g.items) {
      const p = item.parentCtm.inverse().multiply(g.matrix).multiply(item.parentCtm);
      setPreviewTransform(item.el, item.originalTransform, matrixString(p), true);
    }
  };

  const restoreMulti = (g: Extract<Gesture, { kind: 'multi' }>) => {
    for (const item of g.items) restoreTransform(item.el, item.originalTransform);
  };

  /**
   * Elements a box selection (client coordinates) picks: those entirely inside it, at the
   * level being worked on (inside the group of the current selection, or the top level).
   */
  const marqueePick = (a: Point, b: Point): string[] => {
    const shadow = shadowRef.current;
    if (!shadow) return [];
    const left = Math.min(a.x, b.x);
    const right = Math.max(a.x, b.x);
    const top = Math.min(a.y, b.y);
    const bottom = Math.max(a.y, b.y);
    const pickAt = (level: string) =>
      Array.from(shadow.querySelectorAll(`[${SOURCE_ID_ATTR}]`)).flatMap((el) => {
        const id = el.getAttribute(SOURCE_ID_ATTR)!;
        if (parentId(id) !== level || !transformableEl(id) || hasFlagInChain(hiddenIds, id)) {
          return [];
        }
        const r = el.getBoundingClientRect();
        if (r.width === 0 && r.height === 0) return [];
        const inside = r.left >= left && r.right <= right && r.top >= top && r.bottom <= bottom;
        return inside ? [id] : [];
      });
    const level = selectedId && selectedId !== '0' ? (parentId(selectedId) ?? '0') : '0';
    const picked = pickAt(level);
    return picked.length > 0 || level === '0' ? picked : pickAt('0');
  };

  /** Everything selectable at the current level (Ctrl/Cmd+A). */
  const selectAll = () => {
    const level = selectedId && selectedId !== '0' ? (parentId(selectedId) ?? '0') : '0';
    const shadow = shadowRef.current;
    if (!shadow) return;
    const ids = Array.from(shadow.querySelectorAll(`[${SOURCE_ID_ATTR}]`))
      .map((el) => el.getAttribute(SOURCE_ID_ATTR)!)
      .filter(
        (id) => parentId(id) === level && transformableEl(id) && !hasFlagInChain(hiddenIds, id),
      );
    onSelect(ids);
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
    const targets = snapTargets([el], rect);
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
    // A click away from an open text field finishes it, and does nothing else.
    if (textEditRef.current) {
      endTextEdit(false);
      return;
    }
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

    if (tool === 'gradient') {
      startGradientDrag(e);
      return;
    }

    if (tool === 'text') {
      // A click on existing text edits it; anywhere else starts a new one. (A field that
      // is open was just committed by its blur.)
      e.preventDefault();
      const hit = hitTest(e);
      if (hit && editableText(hit)) {
        onSelect([hit]);
        startTextEdit(hit);
      } else {
        startNewText(e.clientX, e.clientY);
      }
      return;
    }

    if (tool !== 'select') {
      const parent = penRef.current ? null : insertionParent();
      if (tool === 'pen') {
        let pen = penRef.current;
        if (!pen) {
          const ctm = parent?.el.getScreenCTM();
          if (!parent || !ctm) return;
          const temp = document.createElementNS(SVG_NS, 'path');
          temp.setAttribute('fill', 'none');
          temp.setAttribute('stroke', DRAW_STROKE);
          temp.setAttribute('stroke-width', String(strokeWidthFor(ctm)));
          parent.el.appendChild(temp);
          pen = { parentId: parent.id, ctm, anchors: [], temp, dragging: null };
          penRef.current = pen;
        }
        const first = pen.anchors[0];
        if (first && pen.anchors.length >= 2) {
          const q = new DOMPoint(first.p.x, first.p.y).matrixTransform(pen.ctm);
          if (Math.hypot(q.x - e.clientX, q.y - e.clientY) <= CLOSE_PATH_PX) {
            finishPen(true);
            return;
          }
        }
        pen.anchors.push({ p: toLocal(pen.ctm, e.clientX, e.clientY), out: null });
        pen.dragging = e.pointerId;
        pen.temp.setAttribute('d', penPathData(pen.anchors, false));
        updatePenMarks();
        return;
      }
      const ctm = parent?.el.getScreenCTM();
      if (!parent || !ctm) return;
      drawRef.current = {
        tool,
        pointerId: e.pointerId,
        parentId: parent.id,
        parentEl: parent.el,
        ctm,
        start: toLocal(ctm, e.clientX, e.clientY),
        temp: null,
      };
      return;
    }

    const nodeKey = nodeUnder(e);
    const editing = nodeEditRef.current;
    if (nodeKey && editing && editing.id === selectedId && !multi) {
      const loaded = loadModel(selectedId);
      const ctm = loaded?.el.getScreenCTM();
      if (!loaded || !ctm) return;
      setNodeEdit({ id: editing.id, key: nodeKey });
      gestureRef.current = {
        kind: 'node',
        pointerId: e.pointerId,
        id: editing.id,
        el: loaded.el,
        key: nodeKey,
        ctm,
        start,
        moved: false,
        model: loaded.model,
        current: loaded.model,
        originalAttributes: snapshotAttributes(loaded.el),
      };
      return;
    }

    const handle = handleUnder(e);
    if (handle && multi) {
      const g =
        handle === 'rotate'
          ? startMulti(e, 'rotate', null, null)
          : startMulti(e, 'resize', handle as ResizeHandleKey, null);
      if (g) gestureRef.current = g;
      return;
    }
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
      // Empty space on the drawing (or anywhere with Shift) starts a box selection; the
      // area around the drawing pans.
      const root = rootSvgRef.current?.getBoundingClientRect();
      const onDrawing =
        root &&
        e.clientX >= root.left &&
        e.clientX <= root.right &&
        e.clientY >= root.top &&
        e.clientY <= root.bottom;
      gestureRef.current =
        onDrawing || e.shiftKey
          ? {
              kind: 'marquee',
              pointerId: e.pointerId,
              start,
              current: start,
              additive: e.shiftKey,
              moved: false,
            }
          : panGesture(null);
      return;
    }
    // A selected element the press landed on (or inside).
    const chain = idChain(hit);
    const grabbed = selectedIds.find((id) => chain.includes(id)) ?? null;
    if (e.shiftKey) {
      // Shift-click adds the element to the selection, or takes it out.
      const pick = grabbed ?? chooseSelection(hit, selectedId, e.ctrlKey || e.metaKey);
      onSelect(toggleInSelection(selectedIds, pick));
      return;
    }
    if (multi && grabbed) {
      gestureRef.current = startMulti(e, 'move', null, grabbed) ?? panGesture(grabbed);
      return;
    }
    const pick = chooseSelection(hit, selectedId, e.ctrlKey || e.metaKey);
    if (pick !== selectedId || multi) onSelect([pick]);
    gestureRef.current = startMove(e, pick) ?? panGesture(pick);
  };

  /** Gradient tool press: a handle, a stop, the selected shape (draw a direction), or select. */
  const startGradientDrag = (e: ReactPointerEvent<HTMLDivElement>) => {
    const first = e.nativeEvent.composedPath()[0];
    const handleKey = first instanceof Element ? first.getAttribute('data-ghandle') : null;
    const stopKey = first instanceof Element ? first.getAttribute('data-gstop') : null;
    const onHandle = !multi && selectedId !== null && (handleKey !== null || stopKey !== null);
    // Otherwise the press picks the shape under it (the shape itself, not its group, since
    // gradients belong to shapes) and a drag across it sets its gradient direction.
    const id = onHandle ? selectedId : hitTest(e);
    if (!onHandle && (id !== selectedId || multi)) onSelect(id ? [id] : []);
    if (!id) return;
    const el = findEl(id);
    if (!(el instanceof SVGGraphicsElement) || isLocked(id) || id === '0') return;
    if (CONTAINERS.has(el.localName)) return;
    const target = gradientTarget(el, shadowRef.current!);
    const matrix = gradientMatrix(target);
    if (!matrix) return;
    if (target.gradient && !gradientGeometry(target.gradient)) return;
    const inverse = matrix.inverse();
    const local = new DOMPoint(e.clientX, e.clientY).matrixTransform(inverse);
    const stopIndex = stopKey === null ? -1 : Number(stopKey);
    const stopEl =
      stopIndex >= 0 ? findEl(target.gradient?.stops[stopIndex]?.node.id ?? null) : null;
    gradientDragRef.current = {
      elementId: id,
      pointerId: e.pointerId,
      handle: stopKey !== null ? 'stop' : ((handleKey as GradientHandleKey | null) ?? 'draw'),
      stopIndex,
      target,
      matrix,
      inverse,
      startClient: { x: e.clientX, y: e.clientY },
      startLocal: { x: local.x, y: local.y },
      moved: false,
      original: Object.fromEntries(
        GRADIENT_ATTRS.map((n) => [n, target.gradientEl?.getAttribute(n) ?? null]),
      ),
      stopOriginal: stopEl?.getAttribute('offset') ?? null,
      values: null,
      offset: null,
      draft: null,
    };
  };

  const restoreGradientPreview = (drag: GradientDrag) => {
    const el = drag.target.gradientEl;
    if (el) {
      for (const [name, value] of Object.entries(drag.original)) {
        if (value === null) el.removeAttribute(name);
        else el.setAttribute(name, value);
      }
    }
    const stop = drag.target.gradient?.stops[drag.stopIndex];
    const stopEl = stop ? findEl(stop.node.id) : null;
    if (stopEl) {
      if (drag.stopOriginal === null) stopEl.removeAttribute('offset');
      else stopEl.setAttribute('offset', drag.stopOriginal);
    }
  };

  const moveGradientDrag = (drag: GradientDrag, e: ReactPointerEvent<HTMLDivElement>) => {
    const { target, matrix, inverse, handle } = drag;
    if (
      !drag.moved &&
      Math.hypot(e.clientX - drag.startClient.x, e.clientY - drag.startClient.y) < CLICK_SLOP
    ) {
      return;
    }
    drag.moved = true;
    const geo = target.gradient ? gradientGeometry(target.gradient) : null;
    const toClient = (p: Point) => {
      const q = new DOMPoint(p.x, p.y).matrixTransform(matrix);
      return { x: q.x, y: q.y };
    };
    let client: Point = { x: e.clientX, y: e.clientY };
    if (e.shiftKey && geo && handle !== 'stop') {
      // Shift: 45° steps around the fixed end (or the press point when drawing).
      const axis = stopAxis(geo);
      const fixed =
        handle === 'start'
          ? toClient(axis.b)
          : handle === 'end' || handle === 'radius'
            ? toClient(axis.a)
            : handle === 'draw'
              ? drag.startClient
              : null;
      if (fixed) client = constrainAngle(fixed, client);
    } else if (e.shiftKey && !geo) {
      client = constrainAngle(drag.startClient, client);
    }
    const local = new DOMPoint(client.x, client.y).matrixTransform(inverse);
    const p = { x: local.x, y: local.y };

    if (handle === 'stop' && target.gradient && geo) {
      const stops = target.gradient.stops;
      const axis = stopAxis(geo);
      let t = projectOnAxis(toClient(axis.a), toClient(axis.b), client);
      // Stops keep their order: a stop cannot pass its neighbors.
      t = Math.min(
        stops[drag.stopIndex + 1]?.offset ?? 1,
        Math.max(stops[drag.stopIndex - 1]?.offset ?? 0, t),
      );
      drag.offset = t;
      findEl(stops[drag.stopIndex]?.node.id ?? null)?.setAttribute('offset', formatNumber(t));
    } else if (target.gradient && geo && handle !== 'stop') {
      const next = draggedGeometry(geo, handle, p, drag.startLocal);
      const values = geometryAttributes(
        target.gradient,
        geometryValues(next, target.gradient.attrs) as Parameters<typeof geometryAttributes>[1],
      );
      drag.values = values;
      for (const [name, value] of Object.entries(values)) {
        target.gradientEl?.setAttribute(name, value);
      }
    } else if (!target.gradient) {
      drag.draft = { a: drag.startClient, b: client };
    }
    measureRef.current();
  };

  const finishGradientDrag = (drag: GradientDrag, cancel: boolean) => {
    gradientDragRef.current = null;
    if (cancel || !drag.moved) {
      restoreGradientPreview(drag);
      measureRef.current();
      return;
    }
    const { target } = drag;
    if (drag.handle === 'stop' && drag.offset !== null && target.gradient) {
      const stop = target.gradient.stops[drag.stopIndex];
      if (stop) onStopOffset(stop.node.id, drag.offset);
      holdPreview(() => restoreGradientPreview(drag));
    } else if (drag.values && target.gradient) {
      if (Object.keys(drag.values).length > 0) {
        onGradientAttributes(target.gradient.node.id, drag.values);
      }
      holdPreview(() => restoreGradientPreview(drag));
    } else if (!target.gradient && drag.draft) {
      const a = new DOMPoint(drag.draft.a.x, drag.draft.a.y).matrixTransform(drag.inverse);
      const b = new DOMPoint(drag.draft.b.x, drag.draft.b.y).matrixTransform(drag.inverse);
      onCreateGradient(drag.elementId, target.prop, 'linear', {
        x1: a.x,
        y1: a.y,
        x2: b.x,
        y2: b.y,
      });
    }
    measureRef.current();
  };

  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    onPointerUserPoint?.(userPoint(e.clientX, e.clientY));
    const gradientDrag = gradientDragRef.current;
    if (gradientDrag && gradientDrag.pointerId === e.pointerId) {
      moveGradientDrag(gradientDrag, e);
      return;
    }

    const draw = drawRef.current;
    if (draw && draw.pointerId === e.pointerId) {
      const shape = shapeFromDrag(draw.tool, draw.start, toLocal(draw.ctm, e.clientX, e.clientY), {
        constrain: e.shiftKey,
        fromCenter: e.altKey,
        minSize: 0,
        strokeWidth: strokeWidthFor(draw.ctm),
      });
      draw.temp?.remove();
      draw.temp = null;
      if (shape) {
        const temp = document.createElementNS(SVG_NS, shape.tag);
        for (const [name, value] of Object.entries(shape.attrs)) temp.setAttribute(name, value);
        draw.parentEl.appendChild(temp);
        draw.temp = temp;
      }
      return;
    }
    const pen = penRef.current;
    if (pen) {
      const p = toLocal(pen.ctm, e.clientX, e.clientY);
      const last = pen.anchors[pen.anchors.length - 1];
      if (pen.dragging === e.pointerId && last) {
        // Dragging after placing an anchor pulls out a smooth curve handle.
        const twoPx = inverseVector(pen.ctm, { x: 2, y: 0 });
        last.out =
          Math.hypot(p.x - last.p.x, p.y - last.p.y) > Math.hypot(twoPx.x, twoPx.y) ? p : null;
        pen.temp.setAttribute('d', penPathData(pen.anchors, false));
      } else {
        pen.temp.setAttribute('d', penPathData(pen.anchors, false, p));
      }
      return;
    }
    if (tool !== 'select') return;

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

    if (g.kind === 'marquee') {
      g.current = { x: e.clientX, y: e.clientY };
      if (!g.moved && Math.hypot(g.current.x - g.start.x, g.current.y - g.start.y) <= CLICK_SLOP) {
        return;
      }
      g.moved = true;
      setHoverId(null);
      const rect = stageRef.current?.getBoundingClientRect();
      if (rect) {
        setMarquee({
          left: Math.min(g.start.x, g.current.x) - rect.left,
          right: Math.max(g.start.x, g.current.x) - rect.left,
          top: Math.min(g.start.y, g.current.y) - rect.top,
          bottom: Math.max(g.start.y, g.current.y) - rect.top,
        });
      }
      return;
    }

    if (g.kind === 'multi') {
      if (g.mode === 'move') {
        let dx = e.clientX - g.start.x;
        let dy = e.clientY - g.start.y;
        if (!g.moved && Math.hypot(dx, dy) <= CLICK_SLOP) return;
        g.moved = true;
        setHoverId(null);
        let guides: Guide[] = [];
        if (!e.altKey) {
          const snap = snapMove(
            {
              left: g.startRect.left + dx,
              right: g.startRect.right + dx,
              top: g.startRect.top + dy,
              bottom: g.startRect.bottom + dy,
            },
            g.targets,
            SNAP_PX,
          );
          dx += snap.dx;
          dy += snap.dy;
          guides = snap.guides;
        }
        if (e.shiftKey) {
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
          guides = [];
        }
        g.delta = { x: dx, y: dy };
        g.matrix = new DOMMatrix().translateSelf(dx, dy);
        previewMulti(g);
        measureRef.current(guides);
        return;
      }
      g.moved = true;
      if (g.mode === 'resize' && g.handle) {
        const to = resizeBox(g.box, g.handle, { x: e.clientX, y: e.clientY }, e.shiftKey, 2);
        const sx = g.box.width > 0 ? to.width / g.box.width : 1;
        const sy = g.box.height > 0 ? to.height / g.box.height : 1;
        g.matrix = new DOMMatrix()
          .translateSelf(to.x - sx * g.box.x, to.y - sy * g.box.y)
          .scaleSelf(sx, sy);
      } else {
        let angle =
          ((Math.atan2(e.clientY - g.center.y, e.clientX - g.center.x) - g.startAngle) * 180) /
          Math.PI;
        if (e.shiftKey) angle = Math.round(angle / 15) * 15;
        g.angle = angle;
        setCursor('grabbing');
        g.matrix = new DOMMatrix()
          .translateSelf(g.center.x, g.center.y)
          .rotateSelf(angle)
          .translateSelf(-g.center.x, -g.center.y);
      }
      previewMulti(g);
      measureRef.current();
      return;
    }

    if (g.kind === 'node') {
      if (!g.moved && Math.hypot(e.clientX - g.start.x, e.clientY - g.start.y) <= CLICK_SLOP)
        return;
      g.moved = true;
      g.current = moveNode(g.model, g.key, toLocal(g.ctm, e.clientX, e.clientY));
      for (const [name, value] of Object.entries(modelAttributes(g.current))) {
        g.el.setAttribute(name, value);
      }
      measureRef.current();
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
      if (!g.moved && !cancel) onSelect(g.hit ? [g.hit] : []);
      return;
    }

    if (g.kind === 'marquee') {
      setMarquee(null);
      if (cancel) return;
      if (!g.moved) {
        // A click on empty space clears the selection (Shift keeps it).
        if (!g.additive) onSelect([]);
        return;
      }
      const picked = marqueePick(g.start, g.current);
      onSelect(g.additive ? [...selectedIds, ...picked] : picked);
      return;
    }

    if (g.kind === 'multi') {
      const unchanged =
        !g.moved ||
        (g.mode === 'move' && Math.hypot(g.delta.x, g.delta.y) < 0.01) ||
        (g.mode === 'rotate' && g.angle === 0) ||
        (g.mode === 'resize' && g.matrix.isIdentity);
      if (cancel || unchanged) {
        restoreMulti(g);
        measureRef.current();
        if (!cancel && !g.moved && g.clickPick) onSelect([g.clickPick]);
        return;
      }
      holdPreview(() => restoreMulti(g));
      measureRef.current();
      onGesture(
        g.items.map((item) => ({
          id: item.id,
          gesture: multiGesture(item, g.mode, g.matrix, g.delta, g.center),
        })),
      );
      return;
    }

    if (g.kind === 'node') {
      if (!g.moved) return;
      if (cancel) {
        restoreAttributes(g.el, g.originalAttributes);
        measureRef.current();
        return;
      }
      holdPreview(() => restoreAttributes(g.el, g.originalAttributes));
      measureRef.current();
      onGesture([
        { id: g.id, gesture: { kind: 'attributes', values: modelAttributes(g.current) } },
      ]);
      return;
    }

    const commit = (gesture: ElementGesture | null) => {
      if (cancel || !gesture) {
        restoreTransform(g.el, g.originalTransform);
        measureRef.current();
        return;
      }
      holdPreview(() => restoreTransform(g.el, g.originalTransform));
      measureRef.current();
      onGesture([{ id: g.id, gesture }]);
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
    const gradientDrag = gradientDragRef.current;
    if (gradientDrag && gradientDrag.pointerId === e.pointerId) {
      finishGradientDrag(gradientDrag, false);
      return;
    }
    const draw = drawRef.current;
    if (draw && draw.pointerId === e.pointerId) {
      drawRef.current = null;
      draw.temp?.remove();
      const twoPx = inverseVector(draw.ctm, { x: 2, y: 0 });
      const shape = shapeFromDrag(draw.tool, draw.start, toLocal(draw.ctm, e.clientX, e.clientY), {
        constrain: e.shiftKey,
        fromCenter: e.altKey,
        minSize: Math.hypot(twoPx.x, twoPx.y),
        strokeWidth: strokeWidthFor(draw.ctm),
      });
      if (shape) {
        onInsert(draw.parentId, elementMarkup(shape.tag, shape.attrs));
        onToolChange('select');
      }
      return;
    }
    if (penRef.current?.dragging === e.pointerId) {
      penRef.current.dragging = null;
      return;
    }
    if (gestureRef.current?.pointerId === e.pointerId) finishGesture(false);
  };

  const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
    if (tool === 'pen') {
      finishPen(false);
      return;
    }
    if (tool !== 'select') return;
    const editing = nodeEditRef.current;
    if (editing && editing.id === selectedId) {
      const loaded = loadModel(editing.id);
      const ctm = loaded?.el.getScreenCTM();
      if (!loaded || !ctm) return;
      const nodeKey = nodeUnder(e);
      if (nodeKey) {
        // Double-click a node: its incoming segment switches between line and curve.
        const next = toggleNode(loaded.model, nodeKey);
        if (next) commitNodeModel(editing.id, loaded.el, next);
        return;
      }
      // Double-click the outline: add a node there.
      const reach = inverseVector(ctm, { x: INSERT_NODE_PX, y: 0 });
      const inserted = insertNode(
        loaded.model,
        toLocal(ctm, e.clientX, e.clientY),
        Math.hypot(reach.x, reach.y),
      );
      if (inserted) {
        commitNodeModel(editing.id, loaded.el, inserted.model);
        setNodeEdit({ id: editing.id, key: inserted.key });
      }
      return;
    }
    const hit = hitTest(e);
    if (!hit) return;
    // Double-clicking text types over it.
    const textTarget = hit === selectedId ? hit : drillDown(hit, selectedId);
    if (!multi && editableText(textTarget)) {
      onSelect([textTarget]);
      startTextEdit(textTarget);
      return;
    }
    // Double-clicking the selected shape (rather than a group) edits its points.
    if (selectedId && !multi && hit === selectedId && loadModel(selectedId)) {
      setNodeEdit({ id: selectedId, key: null });
      return;
    }
    onSelect([drillDown(hit, selectedId)]);
  };

  const onPointerLeave = () => {
    if (!gestureRef.current) setHoverId(null);
    onPointerUserPoint?.(null);
  };

  const onKeyDown = (e: ReactKeyboardEvent) => {
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !gestureRef.current) {
      const key = e.key.toLowerCase();
      const redoKey = (key === 'z' && e.shiftKey) || key === 'y';
      if (key === 'z' && !e.shiftKey && onUndo) {
        e.preventDefault();
        onUndo();
        return;
      }
      if (redoKey && onRedo) {
        e.preventDefault();
        onRedo();
        return;
      }
      // Group / ungroup / select all. Stopped here so that VS Code does not also run its
      // own shortcuts for these keys (Go to Line, Source Control, Select All).
      if (key === 'g' || key === 'a') {
        e.preventDefault();
        e.stopPropagation();
        if (key === 'a') selectAll();
        else if (e.shiftKey) onUngroup([...selectedIds]);
        else if (selectedIds.length > 0) onGroup([...selectedIds]);
        return;
      }
    }
    // Boolean operations. e.code, since Alt changes the typed character on macOS; stopped
    // so that VS Code does not run its own Alt+Shift shortcuts.
    if (e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !gestureRef.current) {
      const op = BOOLEAN_OPERATIONS.find((o) => e.code === `Key${o.key}`)?.op;
      if (op) {
        e.preventDefault();
        e.stopPropagation();
        if (selectedIds.length > 1) onBoolean([...selectedIds], op);
        return;
      }
    }
    if (penRef.current && (e.key === 'Enter' || e.key === 'Escape')) {
      e.preventDefault();
      if (e.key === 'Enter') finishPen(false);
      else {
        cancelPen();
        onToolChange('select');
      }
      return;
    }
    if (tool !== 'select' && e.key === 'Escape') {
      onToolChange('select');
      return;
    }
    const toolKey = TOOL_KEYS[e.key.toLowerCase()];
    if (toolKey && !e.ctrlKey && !e.metaKey && !e.altKey && !gestureRef.current) {
      onToolChange(toolKey);
      return;
    }
    // Ctrl/Cmd+[ sends back, Ctrl/Cmd+] brings forward (one step in file order). Match the
    // physical key or the character, so it works on any layout and with synthetic events.
    const back = e.code === 'BracketLeft' || e.key === '[';
    const forward = e.code === 'BracketRight' || e.key === ']';
    if ((e.ctrlKey || e.metaKey) && (back || forward)) {
      const ids = selectedIds.filter((id) => id !== '0');
      if (ids.length > 0) {
        e.preventDefault();
        onReorder(ids, back ? -1 : 1);
      }
      return;
    }
    if (e.key === ' ') {
      spaceDownRef.current = true;
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      if (gradientDragRef.current) {
        finishGradientDrag(gradientDragRef.current, true);
        return;
      }
      if (gestureRef.current) finishGesture(true);
      else if (nodeEditRef.current) setNodeEdit(null);
      else onSelect([]);
      return;
    }
    if (!selectedId || gestureRef.current) return;
    const editing = nodeEditRef.current?.id === selectedId ? nodeEditRef.current : null;
    if (multi) {
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        onDelete(selectedIds.filter((id) => id !== '0' && !isLocked(id)));
        return;
      }
      const arrow = (
        { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<
          string,
          [number, number]
        >
      )[e.key];
      const rootCtm = rootSvgRef.current?.getScreenCTM();
      if (!arrow || !rootCtm) return;
      e.preventDefault();
      const step = e.shiftKey ? 10 : 1;
      const screen = applyVector(rootCtm, { x: arrow[0] * step, y: arrow[1] * step });
      const items = selectedIds.flatMap((id) => {
        const el = transformableEl(id);
        const parent = el?.parentNode;
        const ctm = el?.getScreenCTM();
        const parentCtm = parent instanceof SVGGraphicsElement ? parent.getScreenCTM() : null;
        if (!ctm || !parentCtm) return [];
        return [
          {
            id,
            gesture: {
              kind: 'move' as const,
              local: inverseVector(ctm, screen),
              parent: inverseVector(parentCtm, screen),
            },
          },
        ];
      });
      if (items.length > 0) onGesture(items);
      return;
    }
    if (e.key === 'Enter' && !editing && !multi && editableText(selectedId)) {
      e.preventDefault();
      startTextEdit(selectedId);
      return;
    }
    if (e.key === 'Enter' && !editing && loadModel(selectedId)) {
      e.preventDefault();
      setNodeEdit({ id: selectedId, key: null });
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && editing) {
      // In node-edit mode Delete removes the selected node, never the whole element.
      e.preventDefault();
      const loaded = editing.key ? loadModel(selectedId) : null;
      const next = loaded && editing.key ? deleteNode(loaded.model, editing.key) : null;
      if (loaded && next) {
        commitNodeModel(selectedId, loaded.el, next);
        setNodeEdit({ id: selectedId, key: null });
      }
      return;
    }
    if (
      (e.key === 'Delete' || e.key === 'Backspace') &&
      selectedId !== '0' &&
      !isLocked(selectedId)
    ) {
      e.preventDefault();
      onDelete([selectedId]);
      return;
    }
    const arrows: Record<string, Point> = {
      ArrowLeft: { x: -1, y: 0 },
      ArrowRight: { x: 1, y: 0 },
      ArrowUp: { x: 0, y: -1 },
      ArrowDown: { x: 0, y: 1 },
    };
    const dir = arrows[e.key];
    if (dir && editing?.key) {
      // Nudge the selected node one document unit (ten with Shift) along the screen axis.
      const loaded = loadModel(selectedId);
      const ctm = loaded?.el.getScreenCTM();
      const rootCtmForNode = rootSvgRef.current?.getScreenCTM();
      const point = loaded && modelPoints(loaded.model).find((pt) => pt.key === editing.key);
      if (!loaded || !ctm || !rootCtmForNode || !point) return;
      e.preventDefault();
      const nodeStep = e.shiftKey ? 10 : 1;
      const local = inverseVector(
        ctm,
        applyVector(rootCtmForNode, { x: dir.x * nodeStep, y: dir.y * nodeStep }),
      );
      commitNodeModel(
        selectedId,
        loaded.el,
        moveNode(loaded.model, editing.key, { x: point.x + local.x, y: point.y + local.y }),
      );
      return;
    }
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
    onGesture([
      {
        id: selectedId,
        gesture: {
          kind: 'move',
          local: inverseVector(ctm, screen),
          parent: inverseVector(parentCtm, screen),
        },
      },
    ]);
  };

  const onKeyUp = (e: ReactKeyboardEvent) => {
    if (e.key === ' ') spaceDownRef.current = false;
  };

  return (
    <div
      ref={stageRef}
      tabIndex={0}
      role="application"
      aria-label="SVG canvas. Click to select, Shift-click to add to the selection, drag across empty space to select with a box, double-click to enter a group, to edit the points of a shape or to type over text (Enter also does this), drag to move, drag handles to resize or rotate, arrows to nudge, Delete to remove, Ctrl+G to group, scroll to zoom, Space or middle-drag to pan."
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={() => {
        if (gradientDragRef.current) finishGradientDrag(gradientDragRef.current, true);
        finishGesture(true);
      }}
      onPointerLeave={onPointerLeave}
      onDoubleClick={onDoubleClick}
      // Keep focus in a text field that a press just opened (the press would move it here).
      onMouseDown={(e) => {
        if (textEditRef.current) e.preventDefault();
      }}
      onKeyDown={onKeyDown}
      onKeyUp={onKeyUp}
      style={{
        cursor:
          tool === 'select'
            ? cursor
            : tool === 'text'
              ? 'text'
              : tool === 'gradient'
                ? 'default'
                : 'crosshair',
      }}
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

      {textEdit && (
        <input
          // Focus on mount (autoFocus is not reliable inside a webview).
          ref={(el) => el?.focus({ preventScroll: true })}
          type="text"
          aria-label={textEdit.target.kind === 'new' ? 'New text' : 'Edit text'}
          spellCheck={false}
          value={textEdit.value}
          onChange={(e) => {
            const value = e.target.value;
            setTextEdit((prev) => (prev ? { ...prev, value } : prev));
            if (textEditRef.current) textEditRef.current = { ...textEditRef.current, value };
          }}
          onBlur={() => endTextEdit(false)}
          // Keys and clicks belong to the field, not to the canvas shortcuts and gestures.
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') {
              e.preventDefault();
              endTextEdit(false);
            } else if (e.key === 'Escape') {
              e.preventDefault();
              endTextEdit(true);
            }
          }}
          onKeyUp={(e) => e.stopPropagation()}
          onPointerDown={(e) => e.stopPropagation()}
          onMouseDown={(e) => e.stopPropagation()}
          onDoubleClick={(e) => e.stopPropagation()}
          style={{
            left: textEdit.left,
            top: textEdit.top,
            fontSize: textEdit.fontPx,
            lineHeight: 1.2,
            height: textEdit.fontPx * 1.2,
            fontFamily: textEdit.font.family,
            fontWeight: textEdit.font.weight,
            fontStyle: textEdit.font.style,
            color: textEdit.font.color || undefined,
            width: measureTextWidth(textEdit) + textEdit.fontPx * 0.6,
          }}
          className="absolute z-10 min-w-8 p-0 m-0 border-0 bg-transparent text-vf-fg outline-1 outline-dashed outline-vf-accent-text select-text"
        />
      )}

      {tool === 'gradient' && overlay.gradientNote && (
        <div className="absolute bottom-12 left-1/2 -translate-x-1/2 max-w-[calc(100%-1rem)] px-2.5 py-1 rounded bg-vf-surface/90 border border-vf-border text-[11px] text-vf-muted pointer-events-none truncate">
          {overlay.gradientNote}
        </div>
      )}

      {nodeEdit && (
        <div className="absolute top-2 left-1/2 -translate-x-1/2 max-w-[calc(100%-1rem)] px-2.5 py-1 rounded bg-vf-surface/90 border border-vf-border text-[11px] text-vf-muted pointer-events-none truncate">
          Editing points · drag to move · double-click the outline to add · double-click a point to
          toggle curve · Delete removes · Esc exits
        </div>
      )}

      {/* Outlines, handles and smart guides, in stage pixels */}
      <svg
        className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        aria-hidden="true"
      >
        {penMarks.map((m, i) => (
          <rect
            key={`pen-${i}`}
            x={m.x - 3.5}
            y={m.y - 3.5}
            width={7}
            height={7}
            fill={i === 0 && penMarks.length > 1 ? 'var(--vf-accent-text)' : 'var(--vf-surface)'}
            stroke="var(--vf-accent-text)"
            strokeWidth={1.5}
          />
        ))}
        {overlay.gradientDraft && (
          <line
            x1={overlay.gradientDraft.a.x}
            y1={overlay.gradientDraft.a.y}
            x2={overlay.gradientDraft.b.x}
            y2={overlay.gradientDraft.b.y}
            stroke="var(--vf-accent-text)"
            strokeWidth={1.5}
            strokeDasharray="4 3"
          />
        )}
        {overlay.gradient && <GradientHandles overlay={overlay.gradient} />}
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
        {marquee && (
          <rect
            x={marquee.left}
            y={marquee.top}
            width={marquee.right - marquee.left}
            height={marquee.bottom - marquee.top}
            fill="color-mix(in srgb, var(--vf-accent) 8%, transparent)"
            stroke="var(--vf-accent-text)"
            strokeWidth={1}
            strokeDasharray="4 2"
          />
        )}
        {overlay.multi && (
          <>
            {overlay.multi.outlines.map((points, i) => (
              <polygon
                key={`outline-${i}`}
                points={points}
                fill="color-mix(in srgb, var(--vf-accent) 6%, transparent)"
                stroke="var(--vf-accent-text)"
                strokeWidth={1}
              />
            ))}
            <polygon
              points={overlay.multi.box}
              fill="none"
              stroke="var(--vf-accent-text)"
              strokeWidth={1}
              strokeDasharray="4 3"
            />
            {overlay.multi.rotate && (
              <>
                <line
                  x1={overlay.multi.rotate.from.x}
                  y1={overlay.multi.rotate.from.y}
                  x2={overlay.multi.rotate.x}
                  y2={overlay.multi.rotate.y}
                  stroke="var(--vf-accent-text)"
                  strokeWidth={1}
                />
                <circle
                  data-handle="rotate"
                  cx={overlay.multi.rotate.x}
                  cy={overlay.multi.rotate.y}
                  r={5}
                  fill="var(--vf-surface)"
                  stroke="var(--vf-accent-text)"
                  strokeWidth={1.5}
                  style={{ pointerEvents: 'all', cursor: 'grab' }}
                >
                  <title>Rotate the selection (Shift: 15° steps)</title>
                </circle>
              </>
            )}
            {overlay.multi.handles.map((h) => (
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
              fill={
                overlay.selected.nodes.length > 0
                  ? 'none'
                  : 'color-mix(in srgb, var(--vf-accent) 6%, transparent)'
              }
              stroke="var(--vf-accent-text)"
              strokeOpacity={overlay.selected.nodes.length > 0 ? 0.35 : 1}
              strokeWidth={overlay.selected.nodes.length > 0 ? 1 : 1.5}
              strokeDasharray={overlay.selected.nodes.length > 0 ? '2 3' : undefined}
            />
            {overlay.selected.nodes.map(
              (n) =>
                n.attached && (
                  <line
                    key={`line-${n.key}`}
                    x1={n.attached.x}
                    y1={n.attached.y}
                    x2={n.x}
                    y2={n.y}
                    stroke="var(--vf-accent-text)"
                    strokeOpacity={0.7}
                    strokeWidth={1}
                  />
                ),
            )}
            {overlay.selected.nodes.map((n) => {
              const active = nodeEdit?.key === n.key;
              const common = {
                'data-node': n.key,
                fill: active ? 'var(--vf-accent-text)' : 'var(--vf-surface)',
                stroke: 'var(--vf-accent-text)',
                strokeWidth: 1.5,
                style: { pointerEvents: 'all' as const, cursor: 'move' },
              };
              return n.role === 'anchor' ? (
                <rect key={n.key} x={n.x - 4} y={n.y - 4} width={8} height={8} {...common} />
              ) : (
                <circle key={n.key} cx={n.x} cy={n.y} r={3.5} {...common} />
              );
            })}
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

/**
 * Gradient tool overlay: the gradient line (and ring for radial), its end handles, and
 * the stops as swatches beside the line, where they do not cover the end handles.
 */
function GradientHandles({ overlay }: { overlay: GradientOverlay }) {
  const { a, b } = overlay.axis;
  const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const n = { x: (-(b.y - a.y) / len) * STOP_OFFSET_PX, y: ((b.x - a.x) / len) * STOP_OFFSET_PX };
  const titles: Record<GradientHandleKey, string> = {
    start: 'Start of the gradient (Shift: 45° steps)',
    end: 'End of the gradient (Shift: 45° steps)',
    center: 'Center of the gradient',
    radius: 'Radius of the gradient',
    focal: 'Focal point of the gradient',
  };
  return (
    <g>
      {overlay.ring && (
        <polygon
          points={polygonPoints(overlay.ring)}
          fill="none"
          stroke="var(--vf-accent-text)"
          strokeWidth={1}
          strokeDasharray="4 3"
        />
      )}
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--vf-surface)" strokeWidth={3} />
      <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="var(--vf-accent-text)" strokeWidth={1.5} />
      {overlay.stops.map((s) => (
        <g key={s.index}>
          <line
            x1={s.x}
            y1={s.y}
            x2={s.x + n.x}
            y2={s.y + n.y}
            stroke="var(--vf-accent-text)"
            strokeWidth={1}
          />
          <circle
            data-gstop={s.index}
            cx={s.x + n.x}
            cy={s.y + n.y}
            r={5.5}
            fill={s.color}
            fillOpacity={Math.max(s.opacity, 0.15)}
            stroke="var(--vf-surface)"
            strokeWidth={2}
            style={{ pointerEvents: 'all', cursor: 'grab' }}
          >
            <title>Stop {s.index + 1}: drag along the line</title>
          </circle>
        </g>
      ))}
      {overlay.handles.map((h) => (
        <rect
          key={h.key}
          data-ghandle={h.key}
          x={h.x - (h.key === 'focal' ? 3.5 : 4.5)}
          y={h.y - (h.key === 'focal' ? 3.5 : 4.5)}
          width={h.key === 'focal' ? 7 : 9}
          height={h.key === 'focal' ? 7 : 9}
          transform={h.key === 'focal' ? `rotate(45 ${h.x} ${h.y})` : undefined}
          fill={
            h.key === 'start' || h.key === 'center' ? 'var(--vf-accent-text)' : 'var(--vf-surface)'
          }
          stroke="var(--vf-accent-text)"
          strokeWidth={1.5}
          style={{ pointerEvents: 'all', cursor: 'move' }}
        >
          <title>{titles[h.key]}</title>
        </rect>
      ))}
    </g>
  );
}
