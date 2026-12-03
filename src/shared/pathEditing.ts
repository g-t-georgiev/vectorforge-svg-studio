/**
 * Node editing for path data. Paths are edited in absolute coordinates and written back
 * in each segment's original absolute/relative form, so a relative path stays relative
 * and moving one node does not drift the rest of the path.
 */
import type { PathSegment } from './pathData.ts';

export interface Point {
  x: number;
  y: number;
}

export type AbsCommand = 'M' | 'L' | 'H' | 'V' | 'C' | 'S' | 'Q' | 'T' | 'A' | 'Z';

/** A segment with absolute arguments; `relative` remembers how it was written. */
export interface AbsSegment {
  command: AbsCommand;
  relative: boolean;
  args: number[];
}

/** Draggable points: segment anchors and the curve control points. */
export interface PathPoint {
  /** Stable within one model: `${segment}:${role}`. */
  key: string;
  segment: number;
  role: 'anchor' | 'c1' | 'c2';
  x: number;
  y: number;
  /** For control points: the anchor the handle line is drawn to. */
  attachedTo?: Point;
}

export function toAbsolute(segments: readonly PathSegment[]): AbsSegment[] {
  const out: AbsSegment[] = [];
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  segments.forEach((seg, index) => {
    const command = seg.command.toUpperCase() as AbsCommand;
    // A path's first moveto is absolute even when written as `m`.
    const relative = seg.command !== command && !(index === 0 && command === 'M');
    const ox = relative ? cur.x : 0;
    const oy = relative ? cur.y : 0;
    let args: number[];
    switch (command) {
      case 'Z':
        args = [];
        break;
      case 'H':
        args = [seg.args[0] + ox];
        break;
      case 'V':
        args = [seg.args[0] + oy];
        break;
      case 'A':
        args = [...seg.args.slice(0, 5), seg.args[5] + ox, seg.args[6] + oy];
        break;
      default:
        args = seg.args.map((v, k) => v + (k % 2 === 0 ? ox : oy));
    }
    out.push({ command, relative: seg.command !== command, args });
    cur = endPoint(command, args, cur, start);
    if (command === 'M') start = cur;
    if (command === 'Z') cur = start;
  });
  return out;
}

export function fromAbsolute(segments: readonly AbsSegment[]): PathSegment[] {
  const out: PathSegment[] = [];
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  for (const seg of segments) {
    const ox = seg.relative ? cur.x : 0;
    const oy = seg.relative ? cur.y : 0;
    let args: number[];
    switch (seg.command) {
      case 'Z':
        args = [];
        break;
      case 'H':
        args = [seg.args[0] - ox];
        break;
      case 'V':
        args = [seg.args[0] - oy];
        break;
      case 'A':
        args = [...seg.args.slice(0, 5), seg.args[5] - ox, seg.args[6] - oy];
        break;
      default:
        args = seg.args.map((v, k) => v - (k % 2 === 0 ? ox : oy));
    }
    out.push({ command: seg.relative ? seg.command.toLowerCase() : seg.command, args });
    cur = endPoint(seg.command, seg.args, cur, start);
    if (seg.command === 'M') start = cur;
    if (seg.command === 'Z') cur = start;
  }
  return out;
}

function endPoint(command: AbsCommand, args: number[], cur: Point, start: Point): Point {
  switch (command) {
    case 'Z':
      return start;
    case 'H':
      return { x: args[0], y: cur.y };
    case 'V':
      return { x: cur.x, y: args[0] };
    default:
      return { x: args[args.length - 2], y: args[args.length - 1] };
  }
}

/** Start point of each segment (the current point before it). */
export function segmentStarts(segments: readonly AbsSegment[]): Point[] {
  const starts: Point[] = [];
  let cur = { x: 0, y: 0 };
  let start = { x: 0, y: 0 };
  for (const seg of segments) {
    starts.push(cur);
    cur = endPoint(seg.command, seg.args, cur, start);
    if (seg.command === 'M') start = cur;
    if (seg.command === 'Z') cur = start;
  }
  return starts;
}

export function anchorOf(segments: readonly AbsSegment[], index: number): Point {
  return endPoint(segments[index].command, segments[index].args, segmentStarts(segments)[index], {
    x: 0,
    y: 0,
  });
}

export function pathPoints(segments: readonly AbsSegment[]): PathPoint[] {
  const starts = segmentStarts(segments);
  const points: PathPoint[] = [];
  segments.forEach((seg, i) => {
    if (seg.command === 'Z') return;
    const end = endPoint(seg.command, seg.args, starts[i], starts[i]);
    const a = seg.args;
    if (seg.command === 'C') {
      points.push({
        key: `${i}:c1`,
        segment: i,
        role: 'c1',
        x: a[0],
        y: a[1],
        attachedTo: starts[i],
      });
      points.push({ key: `${i}:c2`, segment: i, role: 'c2', x: a[2], y: a[3], attachedTo: end });
    } else if (seg.command === 'S') {
      points.push({ key: `${i}:c2`, segment: i, role: 'c2', x: a[0], y: a[1], attachedTo: end });
    } else if (seg.command === 'Q') {
      points.push({ key: `${i}:c1`, segment: i, role: 'c1', x: a[0], y: a[1], attachedTo: end });
    }
    points.push({ key: `${i}:anchor`, segment: i, role: 'anchor', x: end.x, y: end.y });
  });
  return points;
}

function clone(segments: readonly AbsSegment[]): AbsSegment[] {
  return segments.map((s) => ({ ...s, args: [...s.args] }));
}

/**
 * Moves one point. Moving an anchor carries the control points attached to it (the
 * incoming curve's second handle and the outgoing curve's first handle), as editors do.
 */
export function movePathPoint(
  segments: readonly AbsSegment[],
  segment: number,
  role: PathPoint['role'],
  to: Point,
): AbsSegment[] {
  const out = clone(segments);
  const seg = out[segment];
  const a = seg.args;
  if (role === 'c1') {
    a[0] = to.x;
    a[1] = to.y;
    return out;
  }
  if (role === 'c2') {
    const k = seg.command === 'S' ? 0 : 2;
    a[k] = to.x;
    a[k + 1] = to.y;
    return out;
  }

  const from = anchorOf(segments, segment);
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (seg.command === 'H' || seg.command === 'V') {
    // A free drag leaves the horizontal/vertical line: it becomes a lineto.
    seg.command = 'L';
    seg.args = [to.x, to.y];
  } else {
    a[a.length - 2] = to.x;
    a[a.length - 1] = to.y;
    if (seg.command === 'C') {
      a[2] += dx;
      a[3] += dy;
    } else if (seg.command === 'S') {
      a[0] += dx;
      a[1] += dy;
    }
  }
  const next = out[segment + 1];
  if (next?.command === 'C') {
    next.args[0] += dx;
    next.args[1] += dy;
  }
  return out;
}

/**
 * Removes the node at the end of `segment`. A subpath's starting moveto hands its role to
 * the following node. Returns null when the path would be left without drawing segments.
 */
export function deletePathNode(
  segments: readonly AbsSegment[],
  segment: number,
): AbsSegment[] | null {
  const out = clone(segments);
  const seg = out[segment];
  if (!seg || seg.command === 'Z') return null;
  if (seg.command === 'M') {
    const next = out[segment + 1];
    if (!next || next.command === 'M' || next.command === 'Z') {
      out.splice(segment, next?.command === 'Z' ? 2 : 1);
    } else {
      const end = anchorOf(segments, segment + 1);
      out.splice(segment, 2, { command: 'M', relative: seg.relative, args: [end.x, end.y] });
    }
  } else {
    out.splice(segment, 1);
    materializeSmooth(segments, segment + 1, out, segment);
  }
  const drawing = out.filter((s) => s.command !== 'M' && s.command !== 'Z');
  return drawing.length > 0 ? out : null;
}

/** Straight line <-> cubic curve for the segment ending at the node. */
export function toggleSegmentCurve(
  segments: readonly AbsSegment[],
  segment: number,
): AbsSegment[] | null {
  const seg = segments[segment];
  if (!seg || seg.command === 'M' || seg.command === 'Z' || seg.command === 'A') return null;
  const out = clone(segments);
  const start = segmentStarts(segments)[segment];
  const end = anchorOf(segments, segment);
  if (seg.command === 'L' || seg.command === 'H' || seg.command === 'V') {
    out[segment] = {
      command: 'C',
      relative: seg.relative,
      args: [
        start.x + (end.x - start.x) / 3,
        start.y + (end.y - start.y) / 3,
        start.x + ((end.x - start.x) * 2) / 3,
        start.y + ((end.y - start.y) * 2) / 3,
        end.x,
        end.y,
      ],
    };
  } else {
    out[segment] = { command: 'L', relative: seg.relative, args: [end.x, end.y] };
  }
  return materializeSmooth(segments, segment + 1, out, segment + 1);
}

/**
 * S and T take their first control point from the segment before them. When that segment
 * changes type, write the reflected point out (S -> C, T -> Q) so the next curve keeps its
 * shape.
 */
function materializeSmooth(
  before: readonly AbsSegment[],
  beforeIndex: number,
  after: AbsSegment[],
  index: number,
): AbsSegment[] {
  const seg = after[index];
  if (!seg || (seg.command !== 'S' && seg.command !== 'T')) return after;
  const control = reflectedControl(before, beforeIndex);
  if (seg.command === 'S') {
    after[index] = {
      command: 'C',
      relative: seg.relative,
      args: [control.x, control.y, ...seg.args],
    };
  } else {
    after[index] = {
      command: 'Q',
      relative: seg.relative,
      args: [control.x, control.y, ...seg.args],
    };
  }
  return after;
}

/** The implicit first control point of an S/T segment. */
function reflectedControl(segments: readonly AbsSegment[], index: number): Point {
  const start = segmentStarts(segments)[index];
  const prev = segments[index - 1];
  const isS = segments[index].command === 'S';
  let control: Point | null = null;
  if (prev && isS && (prev.command === 'C' || prev.command === 'S')) {
    const k = prev.command === 'C' ? 2 : 0;
    control = { x: prev.args[k], y: prev.args[k + 1] };
  } else if (prev && !isS && prev.command === 'Q') {
    control = { x: prev.args[0], y: prev.args[1] };
  } else if (prev && !isS && prev.command === 'T') {
    control = reflectedControl(segments, index - 1);
  }
  return control ? { x: 2 * start.x - control.x, y: 2 * start.y - control.y } : start;
}

const lerp = (a: Point, b: Point, t: number): Point => ({
  x: a.x + (b.x - a.x) * t,
  y: a.y + (b.y - a.y) * t,
});

/** Point on the segment at parameter t (arcs are approximated by their chord). */
function pointAt(segments: readonly AbsSegment[], starts: Point[], i: number, t: number): Point {
  const seg = segments[i];
  const p0 = starts[i];
  const end =
    seg.command === 'Z' ? subpathStart(segments, i) : endPoint(seg.command, seg.args, p0, p0);
  const a = seg.args;
  if (seg.command === 'C' || seg.command === 'S') {
    const c1 = seg.command === 'C' ? { x: a[0], y: a[1] } : reflectedControl(segments, i);
    const c2 = seg.command === 'C' ? { x: a[2], y: a[3] } : { x: a[0], y: a[1] };
    const ab = lerp(p0, c1, t);
    const bc = lerp(c1, c2, t);
    const cd = lerp(c2, end, t);
    return lerp(lerp(ab, bc, t), lerp(bc, cd, t), t);
  }
  if (seg.command === 'Q' || seg.command === 'T') {
    const c = seg.command === 'Q' ? { x: a[0], y: a[1] } : reflectedControl(segments, i);
    return lerp(lerp(p0, c, t), lerp(c, end, t), t);
  }
  return lerp(p0, end, t);
}

function subpathStart(segments: readonly AbsSegment[], index: number): Point {
  for (let i = index; i >= 0; i--) {
    if (segments[i].command === 'M') return { x: segments[i].args[0], y: segments[i].args[1] };
  }
  return { x: 0, y: 0 };
}

/**
 * Inserts a node on the segment nearest to `p` (local coordinates), splitting curves so
 * the shape is unchanged. Returns null when nothing is close enough or the nearest
 * segment is an arc. `maxDistance` is in the same units as `p`.
 */
export function insertPathNode(
  segments: readonly AbsSegment[],
  p: Point,
  maxDistance: number,
): { segments: AbsSegment[]; segment: number } | null {
  const starts = segmentStarts(segments);
  let best: { i: number; t: number; d: number } | null = null;
  segments.forEach((seg, i) => {
    if (seg.command === 'M') return;
    for (let k = 1; k < 64; k++) {
      const t = k / 64;
      const q = pointAt(segments, starts, i, t);
      const d = Math.hypot(q.x - p.x, q.y - p.y);
      if (!best || d < best.d) best = { i, t, d };
    }
  });
  if (!best) return null;
  // Refine around the best sample (finer and finer steps) so the new node lands on the
  // point under the pointer, not on the nearest of the 64 samples.
  {
    const found = best as { i: number; t: number; d: number };
    let step = 1 / 64;
    for (let round = 0; round < 4; round++) {
      step /= 8;
      const centre = found.t;
      for (let j = -8; j <= 8; j++) {
        const t = Math.min(1, Math.max(0, centre + j * step));
        const q = pointAt(segments, starts, found.i, t);
        const dist = Math.hypot(q.x - p.x, q.y - p.y);
        if (dist < found.d) {
          found.d = dist;
          found.t = t;
        }
      }
    }
  }
  const { i, t, d } = best as { i: number; t: number; d: number };
  if (d > maxDistance) return null;
  const seg = segments[i];
  if (seg.command === 'A') return null;

  const out = clone(segments);
  const p0 = starts[i];
  const rel = seg.relative;
  const mid = pointAt(segments, starts, i, t);
  if (seg.command === 'C' || seg.command === 'S') {
    const a = seg.args;
    const end = endPoint(seg.command, a, p0, p0);
    const c1 = seg.command === 'C' ? { x: a[0], y: a[1] } : reflectedControl(segments, i);
    const c2 = seg.command === 'C' ? { x: a[2], y: a[3] } : { x: a[0], y: a[1] };
    const ab = lerp(p0, c1, t);
    const bc = lerp(c1, c2, t);
    const cd = lerp(c2, end, t);
    const abc = lerp(ab, bc, t);
    const bcd = lerp(bc, cd, t);
    out.splice(
      i,
      1,
      { command: 'C', relative: rel, args: [ab.x, ab.y, abc.x, abc.y, mid.x, mid.y] },
      { command: 'C', relative: rel, args: [bcd.x, bcd.y, cd.x, cd.y, end.x, end.y] },
    );
  } else if (seg.command === 'Q' || seg.command === 'T') {
    const a = seg.args;
    const end = endPoint(seg.command, a, p0, p0);
    const c = seg.command === 'Q' ? { x: a[0], y: a[1] } : reflectedControl(segments, i);
    out.splice(
      i,
      1,
      { command: 'Q', relative: rel, args: [lerp(p0, c, t).x, lerp(p0, c, t).y, mid.x, mid.y] },
      { command: 'Q', relative: rel, args: [lerp(c, end, t).x, lerp(c, end, t).y, end.x, end.y] },
    );
  } else if (seg.command === 'Z') {
    // The closing line: add a lineto before the closepath.
    out.splice(i, 0, { command: 'L', relative: rel, args: [mid.x, mid.y] });
  } else {
    const end = endPoint(seg.command, seg.args, p0, p0);
    out.splice(
      i,
      1,
      { command: 'L', relative: rel, args: [mid.x, mid.y] },
      { command: 'L', relative: rel, args: [end.x, end.y] },
    );
  }
  // A smooth segment after the split must not change: write its reflection out.
  materializeSmooth(segments, i + 1, out, i + 2);
  return { segments: out, segment: i };
}
