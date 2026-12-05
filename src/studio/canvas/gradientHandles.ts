/**
 * Gradient handles on the live canvas: which gradient an element paints with, the matrix
 * from gradient space to the screen, where the handles are, and the geometry a drag
 * produces. Reads the sanitized live copy, whose elements carry their source ids.
 */
import {
  gradientGeometry,
  gradientUnits,
  paintReference,
  resolveGradient,
  type GradientGeometry,
  type GradientNodeLike,
  type PaintProperty,
  type ResolvedGradient,
} from '../../shared/svgGradients';
import { SOURCE_ID_ATTR, SVG_NS } from './sanitizeSvg';

export type GradientHandleKey = 'start' | 'end' | 'center' | 'radius' | 'focal';

interface Point {
  x: number;
  y: number;
}

/** A live element as the shared gradient reader sees it (ids are source ids). */
function toNodeLike(el: Element): GradientNodeLike {
  return {
    id: el.getAttribute(SOURCE_ID_ATTR) ?? '',
    tag: el.localName,
    attributes: Object.fromEntries(Array.from(el.attributes, (a) => [a.name, a.value])),
    children: Array.from(el.children, toNodeLike),
  };
}

export interface GradientTarget {
  el: SVGGraphicsElement;
  /** The paint the handles edit (fill first), or the one a drag would create. */
  prop: PaintProperty;
  /** Null when the paint is not a gradient (a drag creates one). */
  gradient: ResolvedGradient | null;
  /** The live gradient element the paint refers to, for previews. */
  gradientEl: Element | null;
}

/** The gradient an element paints with (fill, else stroke), resolved from the live copy. */
export function gradientTarget(el: SVGGraphicsElement, root: ShadowRoot): GradientTarget {
  const style = getComputedStyle(el);
  const byId = (id: string) => {
    const found = root.getElementById(id);
    return found ? toNodeLike(found) : null;
  };
  for (const prop of ['fill', 'stroke'] as const) {
    const ref = paintReference(style.getPropertyValue(prop));
    const gradient = ref ? resolveGradient(byId, ref) : null;
    if (gradient) return { el, prop, gradient, gradientEl: root.getElementById(ref!) };
  }
  // No gradient: a drag paints the fill, or the stroke of an unfilled outline.
  const fill = style.getPropertyValue('fill').trim();
  const stroke = style.getPropertyValue('stroke').trim();
  const prop = fill === 'none' && stroke !== '' && stroke !== 'none' ? 'stroke' : 'fill';
  return { el, prop, gradient: null, gradientEl: null };
}

/**
 * Gradient space -> client pixels: the element's screen matrix, its bounding box for
 * objectBoundingBox units (also used for a gradient a drag will create), then
 * gradientTransform. Null for an empty box.
 */
export function gradientMatrix(target: GradientTarget): DOMMatrix | null {
  const ctm = target.el.getScreenCTM();
  if (!ctm) return null;
  let m = DOMMatrix.fromMatrix(ctm);
  const g = target.gradient;
  if (!g || gradientUnits(g) === 'objectBoundingBox') {
    const bb = target.el.getBBox();
    if (bb.width <= 0 || bb.height <= 0) return null;
    m = m.translate(bb.x, bb.y).scale(bb.width, bb.height);
  }
  const transform = g?.attrs.gradientTransform;
  if (transform) {
    const parsed = document.createElementNS(SVG_NS, 'linearGradient') as SVGLinearGradientElement;
    parsed.setAttribute('gradientTransform', transform);
    const gm = parsed.gradientTransform.baseVal.consolidate()?.matrix;
    if (gm) m = m.multiply(DOMMatrix.fromMatrix(gm));
  }
  return m;
}

const apply = (m: DOMMatrix, p: Point): Point => {
  const q = new DOMPoint(p.x, p.y).matrixTransform(m);
  return { x: q.x, y: q.y };
};

/** The axis the stops lie on (start -> end, or center -> radius), in gradient space. */
export function stopAxis(geo: GradientGeometry): { a: Point; b: Point } {
  return geo.kind === 'linear'
    ? { a: { x: geo.x1, y: geo.y1 }, b: { x: geo.x2, y: geo.y2 } }
    : { a: { x: geo.cx, y: geo.cy }, b: { x: geo.cx + geo.r, y: geo.cy } };
}

export interface GradientOverlay {
  kind: 'linear' | 'radial';
  /** In stage pixels. */
  axis: { a: Point; b: Point };
  ring: Point[] | null;
  handles: Array<{ key: GradientHandleKey } & Point>;
  stops: Array<{ index: number; color: string; opacity: number } & Point>;
}

/** Handles, axis, stops and (radial) ring in stage pixels; `origin` is the stage corner. */
export function gradientOverlay(
  geo: GradientGeometry,
  stops: ResolvedGradient['stops'],
  m: DOMMatrix,
  origin: Point,
  showFocal: boolean,
): GradientOverlay {
  const stage = (p: Point): Point => {
    const q = apply(m, p);
    return { x: q.x - origin.x, y: q.y - origin.y };
  };
  const axis = stopAxis(geo);
  const a = stage(axis.a);
  const b = stage(axis.b);
  const lerp = (t: number) => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
  const handles: GradientOverlay['handles'] =
    geo.kind === 'linear'
      ? [
          { key: 'start', ...a },
          { key: 'end', ...b },
        ]
      : [
          { key: 'center', ...a },
          { key: 'radius', ...b },
          ...(showFocal ? [{ key: 'focal' as const, ...stage({ x: geo.fx, y: geo.fy }) }] : []),
        ];
  const ring =
    geo.kind === 'radial'
      ? Array.from({ length: 48 }, (_, i) => {
          const t = (i / 48) * Math.PI * 2;
          return stage({ x: geo.cx + geo.r * Math.cos(t), y: geo.cy + geo.r * Math.sin(t) });
        })
      : null;
  return {
    kind: geo.kind,
    axis: { a, b },
    ring,
    handles,
    stops: stops.map((s, index) => ({
      index,
      color: s.color,
      opacity: s.opacity,
      ...lerp(s.offset),
    })),
  };
}

/** Points `to` on a 45° step from `from` (screen space), for Shift. */
export function constrainAngle(from: Point, to: Point): Point {
  const step = Math.PI / 4;
  const angle = Math.round(Math.atan2(to.y - from.y, to.x - from.x) / step) * step;
  const len = Math.hypot(to.x - from.x, to.y - from.y);
  return { x: from.x + Math.cos(angle) * len, y: from.y + Math.sin(angle) * len };
}

/** The geometry after dragging `handle` to `p` (gradient space); `start` is where it began. */
export function draggedGeometry(
  geo: GradientGeometry,
  handle: GradientHandleKey | 'draw',
  p: Point,
  start: Point,
): GradientGeometry {
  if (geo.kind === 'linear') {
    if (handle === 'start') return { ...geo, x1: p.x, y1: p.y };
    if (handle === 'end') return { ...geo, x2: p.x, y2: p.y };
    if (handle === 'draw') return { ...geo, x1: start.x, y1: start.y, x2: p.x, y2: p.y };
    return geo;
  }
  switch (handle) {
    case 'center': {
      const dx = p.x - geo.cx;
      const dy = p.y - geo.cy;
      return { ...geo, cx: p.x, cy: p.y, fx: geo.fx + dx, fy: geo.fy + dy };
    }
    case 'radius':
      return { ...geo, r: Math.hypot(p.x - geo.cx, p.y - geo.cy) };
    case 'focal':
      return { ...geo, fx: p.x, fy: p.y };
    case 'draw':
      return {
        ...geo,
        cx: start.x,
        cy: start.y,
        fx: start.x,
        fy: start.y,
        r: Math.hypot(p.x - start.x, p.y - start.y),
      };
    default:
      return geo;
  }
}

/**
 * The numbers to write for a geometry: only the attributes the gradient's kind has, and
 * the focal point only when the gradient already sets it (it follows the center otherwise).
 */
export function geometryValues(
  geo: GradientGeometry,
  attrs: Record<string, string>,
): Record<string, number> {
  if (geo.kind === 'linear') return { x1: geo.x1, y1: geo.y1, x2: geo.x2, y2: geo.y2 };
  const out: Record<string, number> = { cx: geo.cx, cy: geo.cy, r: geo.r };
  if (attrs.fx !== undefined || attrs.fy !== undefined) {
    out.fx = geo.fx;
    out.fy = geo.fy;
  }
  return out;
}

/** Position (0..1) of a client point projected on the axis a -> b (client pixels). */
export function projectOnAxis(a: Point, b: Point, p: Point): number {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return 0;
  return Math.min(1, Math.max(0, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
}

export { gradientGeometry };
