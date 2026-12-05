/**
 * Linear and radial gradients: reading them (with `href` inheritance), their geometry in
 * gradient space, and the TextChanges that edit stops and handles or create a gradient
 * for an element's fill or stroke.
 *
 * The reading functions work on any tree of `{ id, tag, attributes, children }`, so the
 * canvas can resolve gradients from its live copy and the panels from the parsed source.
 */
import { formatNumber } from './svgNumber.ts';
import { deleteElementsChanges, indentUnit } from './svgSelectionEdits.ts';
import {
  elementMarkup,
  insertChildChange,
  lineIndent,
  readProperty,
  reindent,
  setPropertiesChanges,
  setPropertyChanges,
} from './svgDocumentEdits.ts';
import { setAttributeChange } from './svgSource.ts';
import type { TextChange } from './textChanges.ts';
import type { SvgElementNode } from './types.ts';

export type GradientKind = 'linear' | 'radial';
export type PaintProperty = 'fill' | 'stroke';

/** The shape of a parsed element (SvgElementNode) or of a node read from the live canvas. */
export interface GradientNodeLike {
  id: string;
  tag: string;
  attributes: Record<string, string>;
  children: readonly GradientNodeLike[];
}

export interface ResolvedStop<N extends GradientNodeLike = GradientNodeLike> {
  node: N;
  /** 0..1, never below the previous stop's (as rendered). */
  offset: number;
  color: string;
  opacity: number;
}

export interface ResolvedGradient<N extends GradientNodeLike = GradientNodeLike> {
  /** The gradient a paint refers to. */
  node: N;
  domId: string;
  kind: GradientKind;
  /** The gradient that holds the stops: `node` itself or one it references with href. */
  stopsOwner: N | null;
  stops: Array<ResolvedStop<N>>;
  /** Geometry, units, transform and spread after href inheritance (own values win). */
  attrs: Record<string, string>;
}

export const isGradientTag = (tag: string) => tag === 'linearGradient' || tag === 'radialGradient';

const KIND_ATTRS: Record<GradientKind, string[]> = {
  linear: ['x1', 'y1', 'x2', 'y2'],
  radial: ['cx', 'cy', 'r', 'fx', 'fy', 'fr'],
};
const SHARED_ATTRS = ['gradientUnits', 'gradientTransform', 'spreadMethod'];

/**
 * The id in a paint value such as `url(#grad)` or `url("#grad") red`, or null. A document
 * address before the `#` (as in a computed style) is ignored.
 */
export function paintReference(value: string | null | undefined): string | null {
  const match = value?.match(/^\s*url\(\s*(['"]?)[^'"()#]*#([^'")\s]+)\1\s*\)/);
  return match ? match[2] : null;
}

function hrefOf(node: GradientNodeLike): string | null {
  const href = node.attributes.href ?? node.attributes['xlink:href'];
  return href?.startsWith('#') ? href.slice(1) : null;
}

/** Maps every element with an `id` attribute in the tree to its node. */
export function indexByDomId<N extends GradientNodeLike>(root: N | null): Map<string, N> {
  const map = new Map<string, N>();
  const walk = (node: N) => {
    const id = node.attributes.id;
    if (id && !map.has(id)) map.set(id, node);
    for (const child of node.children) walk(child as N);
  };
  if (root) walk(root);
  return map;
}

function parseOffset(value: string | undefined): number {
  if (!value) return 0;
  const v = value.trim();
  const n = v.endsWith('%') ? Number(v.slice(0, -1)) / 100 : Number(v);
  return Number.isFinite(n) ? Math.min(1, Math.max(0, n)) : 0;
}

/** Follows `href` from the gradient `domId` and collects what the renderer would use. */
export function resolveGradient<N extends GradientNodeLike>(
  byId: (domId: string) => N | null | undefined,
  domId: string,
): ResolvedGradient<N> | null {
  const node = byId(domId);
  if (!node || !isGradientTag(node.tag)) return null;
  const kind: GradientKind = node.tag === 'linearGradient' ? 'linear' : 'radial';
  const inherited = [...KIND_ATTRS[kind], ...SHARED_ATTRS];
  const attrs: Record<string, string> = {};
  let stopsOwner: N | null = null;
  const seen = new Set<N>();
  for (let cur: N | null | undefined = node; cur && isGradientTag(cur.tag) && !seen.has(cur);) {
    seen.add(cur);
    const sameKind = cur.tag === node.tag;
    for (const name of sameKind ? inherited : SHARED_ATTRS) {
      if (attrs[name] === undefined && cur.attributes[name] !== undefined) {
        attrs[name] = cur.attributes[name];
      }
    }
    if (!stopsOwner && cur.children.some((c) => c.tag === 'stop')) stopsOwner = cur;
    const href = hrefOf(cur);
    cur = href ? byId(href) : null;
  }
  let previous = 0;
  const stops = (stopsOwner?.children ?? [])
    .filter((c) => c.tag === 'stop')
    .map((stop) => {
      const offset = Math.max(previous, parseOffset(stop.attributes.offset));
      previous = offset;
      const opacity = Number(readProperty(stop, 'stop-opacity') ?? '1');
      return {
        node: stop as N,
        offset,
        color: readProperty(stop, 'stop-color')?.trim() || 'black',
        opacity: Number.isFinite(opacity) ? Math.min(1, Math.max(0, opacity)) : 1,
      };
    });
  return { node, domId, kind, stopsOwner, stops, attrs };
}

/** Points of a gradient in its own coordinate space (before gradientTransform). */
export type GradientGeometry =
  | { kind: 'linear'; x1: number; y1: number; x2: number; y2: number }
  | { kind: 'radial'; cx: number; cy: number; r: number; fx: number; fy: number };

export function gradientUnits(g: ResolvedGradient): 'objectBoundingBox' | 'userSpaceOnUse' {
  return g.attrs.gradientUnits === 'userSpaceOnUse' ? 'userSpaceOnUse' : 'objectBoundingBox';
}

/**
 * Parses a gradient coordinate: a fraction or percentage of the box in objectBoundingBox
 * units, a plain number in userSpaceOnUse (where percentages of the viewport are not
 * supported for editing).
 */
function coordinate(value: string | undefined, fallback: string, bbox: boolean): number | null {
  const v = (value ?? fallback).trim();
  if (v.endsWith('%')) {
    const n = Number(v.slice(0, -1));
    return bbox && Number.isFinite(n) ? n / 100 : null;
  }
  const n = Number(v.replace(/px$/, ''));
  return Number.isFinite(n) ? n : null;
}

/** The gradient's handles in gradient space, or null when they cannot be edited. */
export function gradientGeometry(g: ResolvedGradient): GradientGeometry | null {
  const bbox = gradientUnits(g) === 'objectBoundingBox';
  const a = g.attrs;
  if (g.kind === 'linear') {
    const x1 = coordinate(a.x1, '0%', bbox);
    const y1 = coordinate(a.y1, '0%', bbox);
    const x2 = coordinate(a.x2, '100%', bbox);
    const y2 = coordinate(a.y2, '0%', bbox);
    if (x1 === null || y1 === null || x2 === null || y2 === null) return null;
    return { kind: 'linear', x1, y1, x2, y2 };
  }
  const cx = coordinate(a.cx, '50%', bbox);
  const cy = coordinate(a.cy, '50%', bbox);
  const r = coordinate(a.r, '50%', bbox);
  if (cx === null || cy === null || r === null) return null;
  const fx = a.fx === undefined ? cx : coordinate(a.fx, '50%', bbox);
  const fy = a.fy === undefined ? cy : coordinate(a.fy, '50%', bbox);
  if (fx === null || fy === null) return null;
  return { kind: 'radial', cx, cy, r, fx, fy };
}

/**
 * Attribute values for new geometry, written like the current ones: as a percentage where
 * the gradient used one, as a plain number otherwise. Unchanged values are left out.
 */
export function geometryAttributes(
  g: ResolvedGradient,
  next: Partial<Record<'x1' | 'y1' | 'x2' | 'y2' | 'cx' | 'cy' | 'r' | 'fx' | 'fy', number>>,
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [name, value] of Object.entries(next)) {
    if (value === undefined) continue;
    const current = g.attrs[name];
    const percent = current?.trim().endsWith('%') ?? false;
    const text = percent ? `${formatNumber(value * 100)}%` : formatNumber(value);
    // A value that does not change keeps its spelling (72.000 stays 72.000).
    const written = current === undefined ? NaN : Number(current.trim().replace(/%$/, ''));
    const same =
      Number.isFinite(written) &&
      formatNumber(written) === formatNumber(percent ? value * 100 : value);
    if (!same) out[name] = text;
  }
  return out;
}

/** A CSS preview of the stops, left to right. */
export function gradientCss(g: ResolvedGradient): string {
  if (g.stops.length === 0) return 'transparent';
  const color = (s: ResolvedStop) =>
    s.opacity >= 1
      ? s.color
      : `color-mix(in srgb, ${s.color} ${formatNumber(s.opacity * 100)}%, transparent)`;
  if (g.stops.length === 1) return color(g.stops[0]);
  const parts = g.stops.map((s) => `${color(s)} ${formatNumber(s.offset * 100)}%`);
  return `linear-gradient(90deg, ${parts.join(', ')})`;
}

/** Elements whose fill or stroke uses the gradient, and gradients that build on it. */
export function gradientUsers(root: SvgElementNode | null, domId: string): SvgElementNode[] {
  const users: SvgElementNode[] = [];
  const walk = (node: SvgElementNode) => {
    const uses =
      paintReference(readProperty(node, 'fill')) === domId ||
      paintReference(readProperty(node, 'stroke')) === domId ||
      (isGradientTag(node.tag) && hrefOf(node) === domId);
    if (uses) users.push(node);
    node.children.forEach(walk);
  };
  if (root) walk(root);
  return users;
}

/** Every gradient with an id, in document order. */
export function listGradients(
  root: SvgElementNode | null,
): Array<ResolvedGradient<SvgElementNode>> {
  const index = indexByDomId(root);
  const out: Array<ResolvedGradient<SvgElementNode>> = [];
  for (const [domId, node] of index) {
    if (!isGradientTag(node.tag)) continue;
    const g = resolveGradient((id) => index.get(id), domId);
    if (g) out.push(g);
  }
  return out;
}

/** Sets attributes on a gradient element (geometry from the canvas handles). */
export function gradientAttributeChanges(
  node: SvgElementNode,
  values: Record<string, string>,
): TextChange[] {
  return Object.entries(values)
    .filter(([name, value]) => node.attributes[name] !== value)
    .map(([name, value]) => setAttributeChange(node, name, value));
}

/** Edits one stop: offset (as written: number or %), color and opacity (style-aware). */
export function setStopChanges(
  stop: SvgElementNode,
  text: string,
  patch: { offset?: number; color?: string | null; opacity?: number | null },
): TextChange[] {
  const changes: TextChange[] = [];
  if (patch.offset !== undefined) {
    const clamped = Math.min(1, Math.max(0, patch.offset));
    const current = stop.attributes.offset;
    const value = current?.trim().endsWith('%')
      ? `${formatNumber(clamped * 100)}%`
      : formatNumber(clamped);
    if (value !== current) changes.push(setAttributeChange(stop, 'offset', value));
  }
  const props: Record<string, string | null> = {};
  if (patch.color !== undefined) props['stop-color'] = patch.color;
  if (patch.opacity !== undefined) {
    props['stop-opacity'] =
      patch.opacity === null || patch.opacity >= 1
        ? null
        : formatNumber(Math.max(0, patch.opacity));
  }
  return [...changes, ...setPropertiesChanges(stop, text, props)];
}

/**
 * Adds a stop to the gradient that holds the stops, in offset order, with the color the
 * gradient already has there (so the look does not change until it is edited).
 */
export function addStopChanges(
  g: ResolvedGradient<SvgElementNode>,
  text: string,
  offset: number,
): TextChange[] {
  const owner = g.stopsOwner ?? g.node;
  const at = Math.min(1, Math.max(0, offset));
  const after = g.stops.findIndex((s) => s.offset > at);
  const before = after === -1 ? g.stops[g.stops.length - 1] : g.stops[after - 1];
  const next = after === -1 ? undefined : g.stops[after];
  // Between two hex colors, the color the gradient already has there; otherwise the color
  // of the nearer neighbor.
  const span = before && next ? next.offset - before.offset : 0;
  const t = before && next && span > 0 ? (at - before.offset) / span : 0;
  const lender = before && next ? (t <= 0.5 ? before : next) : (before ?? next);
  const mixed = before && next ? mixHex(before.color, next.color, t) : null;
  const opacity =
    before && next ? before.opacity + (next.opacity - before.opacity) * t : (lender?.opacity ?? 1);
  const percent = g.stops.some((s) => s.node.attributes.offset?.trim().endsWith('%'));
  const attrs: Record<string, string> = {
    offset: percent ? `${formatNumber(at * 100)}%` : formatNumber(at),
    'stop-color': mixed ?? lender?.color ?? 'black',
  };
  if (opacity < 1) attrs['stop-opacity'] = formatNumber(opacity);
  const markup = elementMarkup('stop', attrs);
  if (next) {
    const start = next.node.source.start;
    const indent = lineIndent(text, start);
    return [{ from: start, to: start, insert: indent === null ? markup : `${markup}\n${indent}` }];
  }
  return [insertChildChange(owner, text, markup).change];
}

function hexChannels(color: string): number[] | null {
  const v = color.trim().toLowerCase();
  const long = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/.exec(v);
  if (long) return long.slice(1).map((h) => parseInt(h, 16));
  const short = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(v);
  return short ? short.slice(1).map((h) => parseInt(h + h, 16)) : null;
}

/** `a` and `b` mixed at `t` (0 = a), for hex colors; null otherwise. */
export function mixHex(a: string, b: string, t: number): string | null {
  const ca = hexChannels(a);
  const cb = hexChannels(b);
  if (!ca || !cb) return null;
  return `#${ca
    .map((v, i) =>
      Math.round(v + (cb[i] - v) * t)
        .toString(16)
        .padStart(2, '0'),
    )
    .join('')}`;
}

/** Removes a stop (the panel keeps at least two). */
export function removeStopChanges(stop: SvgElementNode, text: string): TextChange[] {
  return deleteElementsChanges([stop], text);
}

/** A color usable as a stop color: the paint itself when it is a plain color. */
function solidColor(paint: string | null): string | null {
  const v = paint?.trim();
  if (!v || v === 'none' || v.startsWith('url(') || /^(inherit|currentColor)$/i.test(v)) {
    return null;
  }
  return v;
}

/**
 * Creates a gradient in `<defs>` (adding `<defs>` when the document has none) and points
 * the element's fill or stroke at it, in one change list. The stops run from the current
 * color to white; `geometry` overrides the default left-to-right line or centered circle,
 * in objectBoundingBox fractions.
 */
export function createGradientChanges(
  root: SvgElementNode,
  element: SvgElementNode,
  text: string,
  prop: PaintProperty,
  kind: GradientKind,
  geometry: Record<string, number> = {},
): { changes: TextChange[]; domId: string } {
  const taken = indexByDomId(root);
  let n = 1;
  while (taken.has(`${kind}-gradient-${n}`)) n++;
  const domId = `${kind}-gradient-${n}`;

  const tag = kind === 'linear' ? 'linearGradient' : 'radialGradient';
  const defaults: Record<string, number> =
    kind === 'linear' ? { x1: 0, y1: 0, x2: 1, y2: 0 } : { cx: 0.5, cy: 0.5, r: 0.5 };
  const attrs: Record<string, string> = { id: domId };
  for (const [name, value] of Object.entries({ ...defaults, ...geometry })) {
    attrs[name] = formatNumber(value);
  }
  const from = solidColor(readProperty(element, prop)) ?? '#2563eb';
  const defs = root.children.find((c) => c.tag === 'defs');
  const firstChild = root.children[0];
  const anchorIndent = firstChild ? lineIndent(text, firstChild.source.start) : null;
  const unit = indentUnit(text, anchorIndent);
  const open = elementMarkup(tag, attrs).replace(/\/>$/, '>');
  const stops = [
    elementMarkup('stop', { offset: '0', 'stop-color': from }),
    elementMarkup('stop', { offset: '1', 'stop-color': '#ffffff' }),
  ];
  const gradient = `${open}\n${stops.map((s) => unit + s).join('\n')}\n</${tag}>`;

  const changes: TextChange[] = [];
  if (defs) {
    changes.push(insertChildChange(defs, text, gradient).change);
  } else {
    const block = `<defs>\n${reindent(gradient, '', unit).replace(/^/, unit)}\n</defs>`;
    if (firstChild) {
      const at = firstChild.source.start;
      const insert =
        anchorIndent === null
          ? block.replace(/\n[ \t]*/g, '')
          : `${reindent(block, '', anchorIndent)}\n${anchorIndent}`;
      changes.push({ from: at, to: at, insert });
    } else {
      changes.push(insertChildChange(root, text, block).change);
    }
  }
  changes.push(...setPropertyChanges(element, text, prop, `url(#${domId})`));
  return { changes, domId };
}
