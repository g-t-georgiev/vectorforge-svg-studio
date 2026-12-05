/**
 * Compiles canvas gestures into TextChanges on the element's source.
 *
 * Geometry is edited in the element's own attributes where that is exact (x/y/width/
 * height, cx/cy/r, points, path data), so the file stays clean; anything else (groups,
 * text, units the editor cannot convert, rotated arcs under non-uniform scale) gets a
 * merged `transform`. Every gesture is one list of changes, so it is one undo step.
 */
import { parsePathData, patchPathData, scalePathData } from './pathData.ts';
import { removeAttributeChange, setAttributeChange } from './svgSource.ts';
import { formatNumber, parseNumberList, parseUserLength } from './svgNumber.ts';
import type { TextChange } from './textChanges.ts';
import {
  appendRotate,
  appendScale,
  parseTransformList,
  prependMatrix,
  prependTranslate,
  serializeTransformList,
  type Matrix,
  type TransformFn,
} from './transformList.ts';
import type { SvgElementNode } from './types.ts';

export interface Vec {
  x: number;
  y: number;
}

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export type ElementGesture =
  /**
   * `local`: the delta in the element's own user space (inside its transform), used for
   * geometry attributes. `parent`: the same delta in the parent's user space, used when
   * the move becomes a transform.
   */
  | { kind: 'move'; local: Vec; parent: Vec }
  /** Element's bounding box before and after, in its local user space. */
  | { kind: 'resize'; from: Box; to: Box }
  /** Degrees, clockwise in local space, about `center` (local). */
  | { kind: 'rotate'; angle: number; center: Vec }
  /** New attribute values computed by the canvas (node editing: d, points, x1...). */
  | { kind: 'attributes'; values: Record<string, string> }
  /**
   * Any affine change, in the parent's user space (prepended to the element's transform).
   * Used when a multi-element resize or rotation is not a plain resize or rotation of
   * this element (for example a group resize of a rotated element).
   */
  | { kind: 'matrix'; parent: Matrix };

/** Elements the canvas may move, resize or rotate. */
const TRANSFORMABLE = new Set([
  'g',
  'a',
  'switch',
  'use',
  'image',
  'svg',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
]);

/** Whether the canvas offers move/resize/rotate for this tag (never the root <svg>). */
export function isTransformableTag(tag: string, isRoot: boolean): boolean {
  return !isRoot && TRANSFORMABLE.has(tag);
}

type Attrs = Record<string, string>;

function lengths(attrs: Attrs, names: string[], fallback = 0): number[] | null {
  const out: number[] = [];
  for (const name of names) {
    const v = parseUserLength(attrs[name], fallback);
    if (v === null) return null;
    out.push(v);
  }
  return out;
}

/**
 * Writes geometry attributes, skipping any whose value does not change (so a horizontal
 * move leaves `y="2.0000"` exactly as written) and missing ones that would be written as
 * their default 0.
 */
function setMany(node: SvgElementNode, values: Record<string, number>): TextChange[] {
  return Object.entries(values).flatMap(([name, value]) => {
    const written = node.attributes[name];
    const current = written === undefined ? 0 : parseUserLength(written);
    if (current !== null && Math.abs(current - value) < 1e-9) return [];
    return [setAttributeChange(node, name, formatNumber(value))];
  });
}

function transformChange(
  node: SvgElementNode,
  text: string,
  list: TransformFn[],
): TextChange | null {
  if (list.length === 0) return removeAttributeChange(node, 'transform', text);
  return setAttributeChange(node, 'transform', serializeTransformList(list));
}

function currentTransform(node: SvgElementNode): TransformFn[] | null {
  return parseTransformList(node.attributes.transform);
}

/** Fallback for anything without editable geometry: express the move as a transform. */
function moveByTransform(node: SvgElementNode, text: string, d: Vec): TextChange[] {
  const list = currentTransform(node);
  if (list === null) {
    // Unparsable transform: wrap it rather than lose it.
    const existing = node.attributes.transform ?? '';
    return [
      setAttributeChange(
        node,
        'transform',
        `translate(${formatNumber(d.x)} ${formatNumber(d.y)}) ${existing}`.trim(),
      ),
    ];
  }
  const change = transformChange(node, text, prependTranslate(list, d.x, d.y));
  return change ? [change] : [];
}

function scaleByTransform(
  node: SvgElementNode,
  text: string,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): TextChange[] {
  const list = currentTransform(node);
  if (list === null) {
    const existing = node.attributes.transform ?? '';
    const step = `translate(${formatNumber(tx)} ${formatNumber(ty)}) scale(${formatNumber(sx)} ${formatNumber(sy)})`;
    return [setAttributeChange(node, 'transform', `${existing} ${step}`.trim())];
  }
  const change = transformChange(node, text, appendScale(list, sx, sy, tx, ty));
  return change ? [change] : [];
}

function moveChanges(node: SvgElementNode, text: string, local: Vec, parent: Vec): TextChange[] {
  const a = node.attributes;
  const { x: dx, y: dy } = local;
  switch (node.tag) {
    case 'rect':
    case 'image':
    case 'use':
    case 'svg': {
      const v = lengths(a, ['x', 'y']);
      if (v) return setMany(node, { x: v[0] + dx, y: v[1] + dy });
      break;
    }
    case 'text': {
      // One position per axis; per-glyph lists (x="1 2 3") move by transform instead.
      if (node.children.length > 0) break;
      const v = lengths(a, ['x', 'y']);
      if (v) return setMany(node, { x: v[0] + dx, y: v[1] + dy });
      break;
    }
    case 'circle':
    case 'ellipse': {
      const v = lengths(a, ['cx', 'cy']);
      if (v) return setMany(node, { cx: v[0] + dx, cy: v[1] + dy });
      break;
    }
    case 'line': {
      const v = lengths(a, ['x1', 'y1', 'x2', 'y2']);
      if (v) return setMany(node, { x1: v[0] + dx, y1: v[1] + dy, x2: v[2] + dx, y2: v[3] + dy });
      break;
    }
    case 'polyline':
    case 'polygon': {
      const pts = parseNumberList(a.points ?? '');
      if (pts && pts.length % 2 === 0) {
        const moved = pts.map((v, i) => formatNumber(v + (i % 2 === 0 ? dx : dy)));
        return [setAttributeChange(node, 'points', pairs(moved))];
      }
      break;
    }
    case 'path': {
      const segments = parsePathData(a.d ?? '');
      const moved = segments && scalePathData(segments, 1, 1, dx, dy);
      if (moved) return [setAttributeChange(node, 'd', patchPathData(a.d ?? '', segments, moved))];
      break;
    }
  }
  return moveByTransform(node, text, parent);
}

function pairs(values: string[]): string {
  const out: string[] = [];
  for (let i = 0; i < values.length; i += 2) out.push(`${values[i]},${values[i + 1]}`);
  return out.join(' ');
}

function resizeChanges(node: SvgElementNode, text: string, from: Box, to: Box): TextChange[] {
  // x' = sx*x + tx maps the old box onto the new one. A zero-size side (a horizontal
  // line) cannot scale; it only moves.
  const sx = from.width > 0 ? to.width / from.width : 1;
  const sy = from.height > 0 ? to.height / from.height : 1;
  const tx = to.x - sx * from.x;
  const ty = to.y - sy * from.y;
  const X = (x: number) => sx * x + tx;
  const Y = (y: number) => sy * y + ty;
  const a = node.attributes;

  switch (node.tag) {
    case 'rect':
    case 'image':
    case 'svg':
    case 'use': {
      const v = lengths(a, ['x', 'y']);
      const size = node.tag === 'use' ? null : lengths(a, ['width', 'height']);
      if (v && size) {
        return setMany(node, {
          x: X(v[0]),
          y: Y(v[1]),
          width: size[0] * sx,
          height: size[1] * sy,
        });
      }
      break;
    }
    case 'circle': {
      const v = lengths(a, ['cx', 'cy', 'r']);
      if (v && Math.abs(sx - sy) < 1e-9) {
        return setMany(node, { cx: X(v[0]), cy: Y(v[1]), r: v[2] * sx });
      }
      // Non-uniform scale of a circle falls through to a transform.
      break;
    }
    case 'ellipse': {
      const v = lengths(a, ['cx', 'cy', 'rx', 'ry']);
      if (v) return setMany(node, { cx: X(v[0]), cy: Y(v[1]), rx: v[2] * sx, ry: v[3] * sy });
      break;
    }
    case 'line': {
      const v = lengths(a, ['x1', 'y1', 'x2', 'y2']);
      if (v) return setMany(node, { x1: X(v[0]), y1: Y(v[1]), x2: X(v[2]), y2: Y(v[3]) });
      break;
    }
    case 'polyline':
    case 'polygon': {
      const pts = parseNumberList(a.points ?? '');
      if (pts && pts.length % 2 === 0) {
        const scaled = pts.map((v, i) => formatNumber(i % 2 === 0 ? X(v) : Y(v)));
        return [setAttributeChange(node, 'points', pairs(scaled))];
      }
      break;
    }
    case 'path': {
      const segments = parsePathData(a.d ?? '');
      const scaled = segments && scalePathData(segments, sx, sy, tx, ty);
      if (scaled)
        return [setAttributeChange(node, 'd', patchPathData(a.d ?? '', segments, scaled))];
      break;
    }
  }
  return scaleByTransform(node, text, sx, sy, tx, ty);
}

function rotateChanges(node: SvgElementNode, text: string, angle: number, c: Vec): TextChange[] {
  const list = currentTransform(node);
  if (list === null) {
    const existing = node.attributes.transform ?? '';
    const step = `rotate(${formatNumber(angle)} ${formatNumber(c.x)} ${formatNumber(c.y)})`;
    return [setAttributeChange(node, 'transform', `${existing} ${step}`.trim())];
  }
  const change = transformChange(node, text, appendRotate(list, angle, c.x, c.y));
  return change ? [change] : [];
}

/** The TextChanges that apply `gesture` to `node` in `text` (offsets refer to `text`). */
export function gestureChanges(
  node: SvgElementNode,
  text: string,
  gesture: ElementGesture,
): TextChange[] {
  switch (gesture.kind) {
    case 'move':
      // Below the precision written back (3 decimals), a move changes nothing.
      if (Math.abs(gesture.local.x) < 5e-4 && Math.abs(gesture.local.y) < 5e-4) return [];
      return moveChanges(node, text, gesture.local, gesture.parent);
    case 'resize':
      return resizeChanges(node, text, gesture.from, gesture.to);
    case 'rotate':
      if (gesture.angle === 0) return [];
      return rotateChanges(node, text, gesture.angle, gesture.center);
    case 'matrix': {
      const list = currentTransform(node);
      const step = `matrix(${gesture.parent.map(formatNumber).join(' ')})`;
      if (list === null) {
        const existing = node.attributes.transform ?? '';
        return [setAttributeChange(node, 'transform', `${step} ${existing}`.trim())];
      }
      const change = transformChange(node, text, prependMatrix(list, gesture.parent));
      return change ? [change] : [];
    }
    case 'attributes':
      return Object.entries(gesture.values)
        .filter(([name, value]) => node.attributes[name] !== value)
        .map(([name, value]) => setAttributeChange(node, name, value));
  }
}

/** Removes the element's whole source, with the indentation and line break before it. */
export function deleteElementChange(node: SvgElementNode, text: string): TextChange {
  let from = node.source.start;
  while (from > 0 && (text[from - 1] === ' ' || text[from - 1] === '\t')) from--;
  if (from > 0 && text[from - 1] === '\n') from--;
  if (from > 0 && text[from - 1] === '\r') from--;
  return { from, to: node.source.end, insert: '' };
}
