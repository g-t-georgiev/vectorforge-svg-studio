/**
 * Boolean operations on selected shapes (union, subtract, intersect, exclude) with
 * PathBool.js, which keeps lines, curves and arcs as they are instead of flattening them.
 *
 * The shapes are combined in their parent's user space. The result replaces the
 * bottom-most shape in place: its tag becomes `path`, its geometry attributes give way to
 * `d`, and everything else it has (id, class, paint, style, children) stays as written.
 * The other shapes are removed. One operation is one change list, so one undo step.
 */
import {
  arcSegmentToCubics,
  FillRule,
  PathBoolean,
  PathBooleanOperation,
  pathFromPathData,
  samplePathSegmentAt,
  type Path,
} from 'path-bool';
import { parsePathData } from './pathData.ts';
import { readProperty, setPropertiesChanges } from './svgDocumentEdits.ts';
import { formatNumber, parseNumberList, parseUserLength } from './svgNumber.ts';
import { parentOf } from './svgSelectionEdits.ts';
import { removeAttributeChange, setAttributeChange } from './svgSource.ts';
import { deleteElementChange } from './svgTransform.ts';
import type { TextChange } from './textChanges.ts';
import { parseTransformList, transformListMatrix, type Matrix } from './transformList.ts';
import type { SvgElementNode } from './types.ts';

export type BooleanOperation = 'union' | 'subtract' | 'intersect' | 'exclude';

export const BOOLEAN_OPERATIONS: ReadonlyArray<{
  op: BooleanOperation;
  label: string;
  /** The letter used with Alt+Shift. */
  key: string;
  description: string;
}> = [
  { op: 'union', label: 'Union', key: 'U', description: 'Merge the shapes into one outline' },
  {
    op: 'subtract',
    label: 'Subtract',
    key: 'S',
    description: 'Cut the shapes above out of the bottom one',
  },
  { op: 'intersect', label: 'Intersect', key: 'I', description: 'Keep where all shapes overlap' },
  {
    op: 'exclude',
    label: 'Exclude',
    key: 'X',
    description: 'Keep where an odd number of shapes overlap',
  },
];

/** The attributes that describe each shape's geometry (replaced by `d`). */
const GEOMETRY: Record<string, readonly string[]> = {
  path: ['d', 'pathLength'],
  rect: ['x', 'y', 'width', 'height', 'rx', 'ry', 'pathLength'],
  circle: ['cx', 'cy', 'r', 'pathLength'],
  ellipse: ['cx', 'cy', 'rx', 'ry', 'pathLength'],
  polygon: ['points', 'pathLength'],
  polyline: ['points', 'pathLength'],
};

export function isBooleanShape(tag: string): boolean {
  return tag in GEOMETRY;
}

const f = formatNumber;

/** A shape's outline as path data in its own coordinates, or null when it has no area. */
export function shapePathData(node: SvgElementNode): string | null {
  const a = node.attributes;
  const len = (name: string, fallback = 0) => parseUserLength(a[name], fallback);
  switch (node.tag) {
    case 'path':
      return a.d && parsePathData(a.d) ? a.d : null;
    case 'rect': {
      const [x, y, w, h] = [len('x'), len('y'), len('width'), len('height')];
      if (x === null || y === null || w === null || h === null || w <= 0 || h <= 0) return null;
      // rx and ry default to each other, and are at most half the side.
      const auto = (v: string | undefined) => v === undefined || v.trim() === 'auto';
      let rx = auto(a.rx) ? null : len('rx');
      let ry = auto(a.ry) ? null : len('ry');
      if ((!auto(a.rx) && rx === null) || (!auto(a.ry) && ry === null)) return null;
      rx ??= ry ?? 0;
      ry ??= rx;
      rx = Math.min(Math.max(rx, 0), w / 2);
      ry = Math.min(Math.max(ry, 0), h / 2);
      if (rx === 0 || ry === 0) return `M${f(x)} ${f(y)}H${f(x + w)}V${f(y + h)}H${f(x)}Z`;
      const arc = (ex: number, ey: number) => `A${f(rx)} ${f(ry)} 0 0 1 ${f(ex)} ${f(ey)}`;
      return [
        `M${f(x + rx)} ${f(y)}H${f(x + w - rx)}`,
        `${arc(x + w, y + ry)}V${f(y + h - ry)}`,
        `${arc(x + w - rx, y + h)}H${f(x + rx)}`,
        `${arc(x, y + h - ry)}V${f(y + ry)}`,
        `${arc(x + rx, y)}Z`,
      ].join('');
    }
    case 'circle':
    case 'ellipse': {
      const [cx, cy] = [len('cx'), len('cy')];
      const rx = node.tag === 'circle' ? len('r') : len('rx', NaN);
      const ry = node.tag === 'circle' ? rx : len('ry', NaN);
      // An ellipse's missing radius takes the other one ('auto').
      const rX = Number.isNaN(rx) ? ry : rx;
      const rY = Number.isNaN(ry) ? rx : ry;
      if (cx === null || cy === null || rX === null || rY === null) return null;
      if (!(rX > 0) || !(rY > 0)) return null;
      const half = `A${f(rX)} ${f(rY)} 0 1 0`;
      return `M${f(cx - rX)} ${f(cy)}${half} ${f(cx + rX)} ${f(cy)}${half} ${f(cx - rX)} ${f(cy)}Z`;
    }
    case 'polygon':
    case 'polyline': {
      const nums = parseNumberList(a.points ?? '');
      if (!nums || nums.length < 6) return null;
      const pairs: string[] = [];
      for (let i = 0; i + 1 < nums.length; i += 2) pairs.push(`${f(nums[i])} ${f(nums[i + 1])}`);
      return `M${pairs.join('L')}Z`;
    }
    default:
      return null;
  }
}

type Vec = [number, number];
type Segment = Path[number];

const near = (p: Vec, q: Vec, eps = 1e-9) =>
  Math.abs(p[0] - q[0]) <= eps && Math.abs(p[1] - q[1]) <= eps;
const startOf = (seg: Segment): Vec => seg[1];
function endOf(seg: Segment): Vec {
  switch (seg[0]) {
    case 'L':
      return seg[2];
    case 'Q':
      return seg[3];
    case 'C':
      return seg[4];
    case 'A':
      return seg[7];
  }
}

/** Closes every open subpath with a line: a fill closes them, and so do the operations. */
function closeSubpaths(path: Path): Path {
  const out: Path = [];
  let first: Vec | null = null;
  let last: Vec | null = null;
  const close = () => {
    if (first && last && !near(first, last)) out.push(['L', last, first]);
  };
  for (const seg of path) {
    if (!last || !near(startOf(seg), last)) {
      close();
      first = startOf(seg);
    }
    out.push(seg);
    last = endOf(seg);
  }
  close();
  return out;
}

const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const isIdentity = (m: Matrix) => m.every((v, i) => Math.abs(v - IDENTITY[i]) < 1e-12);

/** The path with `m` applied. Arcs stay arcs under rotation and uniform scale. */
function transformPath(path: Path, m: Matrix): Path {
  if (isIdentity(m)) return path;
  const [a, b, c, d, e, g] = m;
  const p = ([x, y]: Vec): Vec => [a * x + c * y + e, b * x + d * y + g];
  const det = a * d - b * c;
  const scale = Math.sqrt(Math.abs(det));
  const similar = det > 0 && Math.abs(a - d) < 1e-9 && Math.abs(b + c) < 1e-9;
  const rotation = (Math.atan2(b, a) * 180) / Math.PI;
  return path.flatMap((seg): Segment[] => {
    switch (seg[0]) {
      case 'L':
        return [['L', p(seg[1]), p(seg[2])]];
      case 'Q':
        return [['Q', p(seg[1]), p(seg[2]), p(seg[3])]];
      case 'C':
        return [['C', p(seg[1]), p(seg[2]), p(seg[3]), p(seg[4])]];
      case 'A': {
        if (similar) {
          const [, from, rx, ry, phi, large, sweep, to] = seg;
          return [['A', p(from), rx * scale, ry * scale, phi + rotation, large, sweep, p(to)]];
        }
        return arcSegmentToCubics(seg).map((s) => transformPath([s], m)[0]);
      }
    }
  });
}

/** Splits a path into its closed loops (a new loop starts where the previous one ended). */
function loopsOf(path: Path): Path[] {
  const loops: Path[] = [];
  let last: Vec | null = null;
  for (const seg of path) {
    if (!last || !near(startOf(seg), last, 1e-6)) loops.push([]);
    loops[loops.length - 1].push(seg);
    last = endOf(seg);
  }
  return loops;
}

/** Whether line b continues line a in the same direction. */
function continues(a: Segment, b: Segment): boolean {
  if (a[0] !== 'L' || b[0] !== 'L') return false;
  const [ax, ay] = [a[2][0] - a[1][0], a[2][1] - a[1][1]];
  const [bx, by] = [b[2][0] - b[1][0], b[2][1] - b[1][1]];
  const cross = ax * by - ay * bx;
  const scale = Math.hypot(ax, ay) * Math.hypot(bx, by);
  return scale > 0 && Math.abs(cross) <= 1e-9 * scale && ax * bx + ay * by > 0;
}

function reverseSegment(seg: Segment): Segment {
  switch (seg[0]) {
    case 'L':
      return ['L', seg[2], seg[1]];
    case 'Q':
      return ['Q', seg[3], seg[2], seg[1]];
    case 'C':
      return ['C', seg[4], seg[3], seg[2], seg[1]];
    case 'A':
      return ['A', seg[7], seg[2], seg[3], seg[4], seg[5], !seg[6], seg[1]];
  }
}

/** Twice the signed area (positive: clockwise on screen, where y points down). */
function signedArea(loop: Path): number {
  const points = loop.flatMap((seg) =>
    seg[0] === 'L' ? [seg[1]] : [0, 0.25, 0.5, 0.75].map((t) => samplePathSegmentAt(seg, t)),
  );
  let area = 0;
  points.forEach(([x, y], i) => {
    const [nx, ny] = points[(i + 1) % points.length];
    area += x * ny - nx * y;
  });
  return area;
}

/**
 * A closed loop tidied for writing: clockwise, like the basic shapes are drawn; lines that continue each other (where edges of the
 * inputs met) become one, and it starts at its top-left point.
 */
function tidyLoop(loop: Path): Path {
  const out: Path = [];
  const ordered = signedArea(loop) < 0 ? [...loop].reverse().map(reverseSegment) : loop;
  for (const seg of ordered) {
    const prev = out[out.length - 1];
    if (prev && continues(prev, seg)) out[out.length - 1] = ['L', prev[1], endOf(seg)];
    else out.push(seg);
  }
  // Across the start: the last line may continue into the first.
  if (out.length > 2 && continues(out[out.length - 1], out[0])) {
    const last = out.pop()!;
    out[0] = ['L', last[1], endOf(out[0])];
  }
  let start = 0;
  out.forEach((seg, i) => {
    const [x, y] = startOf(seg);
    const [bx, by] = startOf(out[start]);
    if (y < by - 1e-9 || (Math.abs(y - by) <= 1e-9 && x < bx)) start = i;
  });
  return [...out.slice(start), ...out.slice(0, start)];
}

/** Path data for an operation's result: absolute commands, closed subpaths, H/V lines. */
function resultPathData(results: readonly Path[]): { d: string; subpaths: number } {
  const parts: string[] = [];
  let subpaths = 0;
  const pt = ([x, y]: Vec) => `${f(x)} ${f(y)}`;
  for (const path of results.flatMap(loopsOf).map(tidyLoop)) {
    let first: Vec | null = null;
    let last: Vec | null = null;
    for (let i = 0; i < path.length; i++) {
      const seg = path[i];
      if (!last || !near(startOf(seg), last, 1e-6)) {
        if (first) parts.push('Z');
        first = startOf(seg);
        parts.push(`M${pt(first)}`);
        subpaths++;
      }
      const end = endOf(seg);
      const next = path[i + 1];
      const closesHere = !next || !near(startOf(next), end, 1e-6);
      switch (seg[0]) {
        case 'L': {
          // The line back to the start is written as the Z.
          if (closesHere && first && near(end, first, 1e-6)) break;
          const [x0, y0] = seg[1];
          if (f(y0) === f(end[1])) parts.push(`H${f(end[0])}`);
          else if (f(x0) === f(end[0])) parts.push(`V${f(end[1])}`);
          else parts.push(`L${pt(end)}`);
          break;
        }
        case 'Q':
          parts.push(`Q${pt(seg[2])} ${pt(end)}`);
          break;
        case 'C':
          parts.push(`C${pt(seg[2])} ${pt(seg[3])} ${pt(end)}`);
          break;
        case 'A':
          parts.push(
            `A${f(seg[2])} ${f(seg[3])} ${f(seg[4])} ${seg[5] ? 1 : 0} ${seg[6] ? 1 : 0} ${pt(end)}`,
          );
          break;
      }
      last = end;
    }
    if (first) parts.push('Z');
  }
  return { d: parts.join(''), subpaths };
}

const byStart = (a: SvgElementNode, b: SvgElementNode) => a.source.start - b.source.start;

/** The shapes in document order (bottom first), or why they cannot be combined. */
function prepare(
  nodes: readonly SvgElementNode[],
): { shapes: SvgElementNode[]; error?: undefined } | { error: string } {
  const unique = [...new Map(nodes.map((n) => [n.id, n])).values()].sort(byStart);
  if (unique.length < 2) return { error: 'Select two or more shapes to combine them.' };
  const parent = parentOf(unique[0].id);
  if (!parent || unique.some((n) => parentOf(n.id) !== parent)) {
    return {
      error: 'Only shapes in the same group (or all at the top level) can be combined.',
    };
  }
  for (const n of unique) {
    if (!isBooleanShape(n.tag)) {
      return { error: `<${n.tag}> cannot be combined: select paths and basic shapes.` };
    }
    if (shapePathData(n) === null) {
      return { error: `A <${n.tag}> has no area here, or uses units the editor cannot convert.` };
    }
    if (parseTransformList(n.attributes.transform) === null) {
      return { error: `A <${n.tag}> has a transform the editor cannot read.` };
    }
    if (readProperty({ attributes: { style: n.attributes.style ?? '' } }, 'transform')) {
      return { error: `A <${n.tag}> is transformed in its style; combine it in the code.` };
    }
  }
  return { shapes: unique };
}

/** Why the elements cannot be combined, or null when they can. */
export function booleanBlocker(nodes: readonly SvgElementNode[]): string | null {
  return prepare(nodes).error ?? null;
}

const OPERATIONS: Record<BooleanOperation, PathBooleanOperation> = {
  union: PathBooleanOperation.Union,
  subtract: PathBooleanOperation.Difference,
  intersect: PathBooleanOperation.Intersection,
  exclude: PathBooleanOperation.Exclusion,
};

/**
 * Combines the shapes. The result takes the bottom-most shape's place and look; it keeps
 * the shapes' `transform` when they all have the same one, and otherwise has the
 * transforms applied to its points. Returns the changes and the result's element id.
 */
export function booleanChanges(
  nodes: readonly SvgElementNode[],
  text: string,
  op: BooleanOperation,
): { changes: TextChange[]; resultId: string } | { error: string } {
  const prepared = prepare(nodes);
  if (prepared.error !== undefined) return { error: prepared.error };
  const { shapes } = prepared;
  const [base] = shapes;

  const transforms = shapes.map((n) => (n.attributes.transform ?? '').trim());
  const shared = transforms.every((t) => t === transforms[0]);
  let result: Path[];
  try {
    const inputs = shapes.map((n) => {
      const own = closeSubpaths(pathFromPathData(shapePathData(n)!));
      const m = shared
        ? IDENTITY
        : transformListMatrix(parseTransformList(n.attributes.transform)!);
      const evenOdd = readProperty(n, 'fill-rule')?.trim() === 'evenodd';
      return {
        path: transformPath(own, m),
        fillRule: evenOdd ? FillRule.EvenOdd : FillRule.NonZero,
      };
    });
    result = new PathBoolean(inputs).get(OPERATIONS[op]).filter((p) => p.length > 0);
  } catch {
    return { error: 'These shapes could not be combined.' };
  }
  if (result.length === 0) {
    return {
      error:
        op === 'subtract'
          ? 'Nothing would be left of the bottom shape.'
          : 'The result would be empty: the shapes do not overlap.',
    };
  }
  const { d, subpaths } = resultPathData(result);

  const changes: TextChange[] = [];
  if (base.tag !== 'path') {
    const nameAt = base.source.start + 1;
    changes.push({ from: nameAt, to: nameAt + base.tag.length, insert: 'path' });
    if (base.source.end !== base.source.openEnd) {
      const close = text.lastIndexOf(`</${base.tag}`, base.source.end);
      changes.push({ from: close + 2, to: close + 2 + base.tag.length, insert: 'path' });
    }
  }
  const drop = [...GEOMETRY[base.tag].filter((n) => n !== 'd'), ...(shared ? [] : ['transform'])];
  for (const name of drop) {
    const removed = removeAttributeChange(base, name, text);
    if (removed) changes.push(removed);
  }
  changes.push(setAttributeChange(base, 'd', d));
  // Holes and separate pieces are written as subpaths; even-odd fills them as drawn
  // whatever their direction.
  if (subpaths > 1 && readProperty(base, 'fill-rule')?.trim() !== 'evenodd') {
    changes.push(...setPropertiesChanges(base, text, { 'fill-rule': 'evenodd' }));
  }
  for (const n of shapes.slice(1)) changes.push(deleteElementChange(n, text));
  return { changes, resultId: base.id };
}
