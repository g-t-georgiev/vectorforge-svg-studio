/**
 * One node-editing model over the elements whose shape is a list of points: <path>
 * (anchors and curve handles), <polygon>/<polyline> (vertices) and <line> (two ends).
 * Edits produce new attribute values that keep the original formatting wherever the
 * structure is unchanged.
 */
import { parsePathData, patchNumbers, patchPathData, type PathSegment } from './pathData.ts';
import {
  deletePathNode,
  fromAbsolute,
  insertPathNode,
  movePathPoint,
  pathPoints,
  toAbsolute,
  toggleSegmentCurve,
  type AbsSegment,
  type PathPoint,
  type Point,
} from './pathEditing.ts';
import { formatNumber, parseUserLength } from './svgNumber.ts';

export type { PathPoint, Point } from './pathEditing.ts';

export type NodeModel =
  | { kind: 'path'; d: string; parsed: PathSegment[]; segments: AbsSegment[] }
  | {
      kind: 'poly';
      closed: boolean;
      value: string;
      /** Number tokens of the original value, two per point. */
      spans: Array<[number, number]>;
      original: Point[];
      points: Point[];
    }
  | { kind: 'line'; original: [Point, Point]; points: [Point, Point] };

const NUMBER_TOKEN = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;

export function nodeModelFor(
  tag: string,
  attrs: Record<string, string | undefined>,
): NodeModel | null {
  if (tag === 'path') {
    const d = attrs.d ?? '';
    const parsed = parsePathData(d);
    return parsed ? { kind: 'path', d, parsed, segments: toAbsolute(parsed) } : null;
  }
  if (tag === 'polygon' || tag === 'polyline') {
    const value = attrs.points ?? '';
    const spans: Array<[number, number]> = [];
    const nums: number[] = [];
    for (const m of value.matchAll(NUMBER_TOKEN)) {
      nums.push(Number(m[0]));
      spans.push([m.index, m.index + m[0].length]);
    }
    if (nums.length < 4 || nums.length % 2 !== 0) return null;
    const points: Point[] = [];
    for (let i = 0; i < nums.length; i += 2) points.push({ x: nums[i], y: nums[i + 1] });
    return { kind: 'poly', closed: tag === 'polygon', value, spans, original: points, points };
  }
  if (tag === 'line') {
    const v = ['x1', 'y1', 'x2', 'y2'].map((n) => parseUserLength(attrs[n]));
    if (v.some((n) => n === null)) return null;
    const [x1, y1, x2, y2] = v as number[];
    const ends: [Point, Point] = [
      { x: x1, y: y1 },
      { x: x2, y: y2 },
    ];
    return { kind: 'line', original: ends, points: ends };
  }
  return null;
}

export function modelPoints(model: NodeModel): PathPoint[] {
  if (model.kind === 'path') return pathPoints(model.segments);
  return model.points.map((p, i) => ({ key: `${i}:anchor`, segment: i, role: 'anchor', ...p }));
}

function parseKey(key: string): { index: number; role: PathPoint['role'] } {
  const [index, role] = key.split(':');
  return { index: Number(index), role: role as PathPoint['role'] };
}

export function moveNode(model: NodeModel, key: string, to: Point): NodeModel {
  const { index, role } = parseKey(key);
  if (model.kind === 'path') {
    return { ...model, segments: movePathPoint(model.segments, index, role, to) };
  }
  const points = model.points.map((p, i) => (i === index ? to : p));
  return model.kind === 'line'
    ? { ...model, points: points as [Point, Point] }
    : { ...model, points };
}

/** Removes a node, or returns null when the shape would become degenerate. */
export function deleteNode(model: NodeModel, key: string): NodeModel | null {
  const { index, role } = parseKey(key);
  if (role !== 'anchor') return null;
  if (model.kind === 'path') {
    const segments = deletePathNode(model.segments, index);
    return segments ? { ...model, segments } : null;
  }
  if (model.kind === 'poly') {
    const min = model.closed ? 3 : 2;
    if (model.points.length <= min) return null;
    return { ...model, points: model.points.filter((_, i) => i !== index) };
  }
  return null;
}

function distanceToSegment(p: Point, a: Point, b: Point): { d: number; t: number } {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len2 = dx * dx + dy * dy;
  const t = len2 === 0 ? 0 : Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / len2));
  return { d: Math.hypot(a.x + dx * t - p.x, a.y + dy * t - p.y), t };
}

/** Adds a node on the outline nearest `p`; returns the new model and the new node's key. */
export function insertNode(
  model: NodeModel,
  p: Point,
  maxDistance: number,
): { model: NodeModel; key: string } | null {
  if (model.kind === 'path') {
    const result = insertPathNode(model.segments, p, maxDistance);
    return result
      ? { model: { ...model, segments: result.segments }, key: `${result.segment}:anchor` }
      : null;
  }
  if (model.kind !== 'poly') return null;
  const pts = model.points;
  const edges = model.closed ? pts.length : pts.length - 1;
  let best: { i: number; d: number; t: number } | null = null;
  for (let i = 0; i < edges; i++) {
    const hit = distanceToSegment(p, pts[i], pts[(i + 1) % pts.length]);
    if (!best || hit.d < best.d) best = { i, ...hit };
  }
  if (!best || best.d > maxDistance) return null;
  const a = pts[best.i];
  const b = pts[(best.i + 1) % pts.length];
  const at = { x: a.x + (b.x - a.x) * best.t, y: a.y + (b.y - a.y) * best.t };
  const points = [...pts.slice(0, best.i + 1), at, ...pts.slice(best.i + 1)];
  return { model: { ...model, points }, key: `${best.i + 1}:anchor` };
}

/** Straight <-> curved for the path segment ending at the node (paths only). */
export function toggleNode(model: NodeModel, key: string): NodeModel | null {
  const { index, role } = parseKey(key);
  if (model.kind !== 'path' || role !== 'anchor') return null;
  const segments = toggleSegmentCurve(model.segments, index);
  return segments ? { ...model, segments } : null;
}

/** The attribute values that write `model` back, keeping untouched numbers as written. */
export function modelAttributes(model: NodeModel): Record<string, string> {
  if (model.kind === 'path') {
    return { d: patchPathData(model.d, model.parsed, fromAbsolute(model.segments)) };
  }
  if (model.kind === 'poly') {
    if (model.points.length === model.original.length) {
      const replacements: Array<{ from: number; to: number; text: string }> = [];
      model.points.forEach((p, i) => {
        const o = model.original[i];
        if (formatNumber(p.x) !== formatNumber(o.x)) {
          replacements.push({
            from: model.spans[i * 2][0],
            to: model.spans[i * 2][1],
            text: formatNumber(p.x),
          });
        }
        if (formatNumber(p.y) !== formatNumber(o.y)) {
          replacements.push({
            from: model.spans[i * 2 + 1][0],
            to: model.spans[i * 2 + 1][1],
            text: formatNumber(p.y),
          });
        }
      });
      return { points: patchNumbers(model.value, replacements) };
    }
    return {
      points: model.points.map((p) => `${formatNumber(p.x)},${formatNumber(p.y)}`).join(' '),
    };
  }
  const out: Record<string, string> = {};
  const names: Array<[keyof Point, string, number]> = [
    ['x', 'x1', 0],
    ['y', 'y1', 0],
    ['x', 'x2', 1],
    ['y', 'y2', 1],
  ];
  for (const [axis, name, i] of names) {
    if (formatNumber(model.points[i][axis]) !== formatNumber(model.original[i][axis])) {
      out[name] = formatNumber(model.points[i][axis]);
    }
  }
  return out;
}
