/**
 * Minimal SVG `transform` attribute model: parse, serialize, and the three edits the
 * canvas makes (translate in parent space, scale about a point and rotate in local
 * space), merged into existing trailing/leading functions so repeated gestures do not
 * pile up `translate(...) translate(...)`.
 */
import { formatNumber } from './svgNumber.ts';

export interface TransformFn {
  name: 'matrix' | 'translate' | 'scale' | 'rotate' | 'skewX' | 'skewY';
  args: number[];
}

const FUNCTION = /\s*,?\s*(matrix|translate|scale|rotate|skewX|skewY)\s*\(([^)]*)\)/y;

export function parseTransformList(value: string | undefined): TransformFn[] | null {
  if (value === undefined || value.trim() === '') return [];
  const list: TransformFn[] = [];
  FUNCTION.lastIndex = 0;
  let index = 0;
  while (index < value.length) {
    if (/^[\s,]*$/.test(value.slice(index))) break;
    FUNCTION.lastIndex = index;
    const match = FUNCTION.exec(value);
    if (!match) return null;
    const args =
      match[2].trim() === ''
        ? []
        : match[2]
            .trim()
            .split(/[\s,]+/)
            .map(Number);
    if (!args.every(Number.isFinite)) return null;
    list.push({ name: match[1] as TransformFn['name'], args });
    index = FUNCTION.lastIndex;
  }
  return list;
}

export function serializeTransformList(list: readonly TransformFn[]): string {
  return list.map((fn) => `${fn.name}(${fn.args.map(formatNumber).join(' ')})`).join(' ');
}

function isIdentity(fn: TransformFn): boolean {
  if (fn.name === 'translate') return fn.args.every((v) => Math.abs(v) < 1e-9);
  if (fn.name === 'scale') return fn.args.every((v) => Math.abs(v - 1) < 1e-9);
  if (fn.name === 'rotate') return Math.abs(fn.args[0] % 360) < 1e-9;
  return false;
}

function compact(list: TransformFn[]): TransformFn[] {
  return list.filter((fn) => !isIdentity(fn));
}

/** Moves by (dx, dy) in the parent's user space: a translate in front of the list. */
export function prependTranslate(
  list: readonly TransformFn[],
  dx: number,
  dy: number,
): TransformFn[] {
  const [first, ...rest] = list;
  if (first?.name === 'translate') {
    const tx = first.args[0] ?? 0;
    const ty = first.args[1] ?? 0;
    return compact([{ name: 'translate', args: [tx + dx, ty + dy] }, ...rest]);
  }
  return compact([{ name: 'translate', args: [dx, dy] }, ...list]);
}

/**
 * Maps local coordinates by x' = sx*x + tx, y' = sy*y + ty (applied before the existing
 * list). A trailing `translate scale` pair from an earlier resize is composed with it.
 */
export function appendScale(
  list: readonly TransformFn[],
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): TransformFn[] {
  const n = list.length;
  const last = list[n - 1];
  const prev = list[n - 2];
  if (last?.name === 'scale' && prev?.name === 'translate') {
    const a = prev.args[0] ?? 0;
    const b = prev.args[1] ?? 0;
    const c = last.args[0] ?? 1;
    const d = last.args[1] ?? c;
    // existing: x -> c*x + a; new step applied first: x -> sx*x + tx.
    return compact([
      ...list.slice(0, n - 2),
      { name: 'translate', args: [a + c * tx, b + d * ty] },
      { name: 'scale', args: [c * sx, d * sy] },
    ]);
  }
  return compact([
    ...list,
    { name: 'translate', args: [tx, ty] },
    { name: 'scale', args: [sx, sy] },
  ]);
}

/** Rotates by `angle` degrees about (cx, cy) in local space, after the existing list. */
export function appendRotate(
  list: readonly TransformFn[],
  angle: number,
  cx: number,
  cy: number,
): TransformFn[] {
  const last = list[list.length - 1];
  if (
    last?.name === 'rotate' &&
    Math.abs((last.args[1] ?? 0) - cx) < 1e-6 &&
    Math.abs((last.args[2] ?? 0) - cy) < 1e-6
  ) {
    return compact([
      ...list.slice(0, -1),
      { name: 'rotate', args: [last.args[0] + angle, cx, cy] },
    ]);
  }
  return compact([...list, { name: 'rotate', args: [angle, cx, cy] }]);
}

/** An affine matrix [a, b, c, d, e, f] as in SVG's `matrix()`. */
export type Matrix = [number, number, number, number, number, number];

function multiply(m: Matrix, n: Matrix): Matrix {
  return [
    m[0] * n[0] + m[2] * n[1],
    m[1] * n[0] + m[3] * n[1],
    m[0] * n[2] + m[2] * n[3],
    m[1] * n[2] + m[3] * n[3],
    m[0] * n[4] + m[2] * n[5] + m[4],
    m[1] * n[4] + m[3] * n[5] + m[5],
  ];
}

/**
 * Applies `m` in the parent's user space (in front of the list). A pure translation
 * becomes a translate; a leading matrix from an earlier gesture is composed with it.
 */
export function prependMatrix(list: readonly TransformFn[], m: Matrix): TransformFn[] {
  const linearIdentity =
    Math.abs(m[0] - 1) < 1e-9 &&
    Math.abs(m[1]) < 1e-9 &&
    Math.abs(m[2]) < 1e-9 &&
    Math.abs(m[3] - 1) < 1e-9;
  if (linearIdentity) return prependTranslate(list, m[4], m[5]);
  const [first, ...rest] = list;
  if (first?.name === 'matrix' && first.args.length === 6) {
    return [{ name: 'matrix', args: multiply(m, first.args as Matrix) }, ...rest];
  }
  return [{ name: 'matrix', args: [...m] }, ...list];
}

/** The matrix of a whole transform list (functions applied right to left, as in SVG). */
export function transformListMatrix(list: readonly TransformFn[]): Matrix {
  let m: Matrix = [1, 0, 0, 1, 0, 0];
  for (const { name, args } of list) {
    const [a = 0, b, c] = args;
    let n: Matrix;
    switch (name) {
      case 'matrix':
        n = args.length === 6 ? (args as Matrix) : [1, 0, 0, 1, 0, 0];
        break;
      case 'translate':
        n = [1, 0, 0, 1, a, b ?? 0];
        break;
      case 'scale':
        n = [a, 0, 0, b ?? a, 0, 0];
        break;
      case 'rotate': {
        const r = (a * Math.PI) / 180;
        const cos = Math.cos(r);
        const sin = Math.sin(r);
        const cx = b ?? 0;
        const cy = c ?? 0;
        n = [cos, sin, -sin, cos, cx - cos * cx + sin * cy, cy - sin * cx - cos * cy];
        break;
      }
      case 'skewX':
        n = [1, 0, Math.tan((a * Math.PI) / 180), 1, 0, 0];
        break;
      case 'skewY':
        n = [1, Math.tan((a * Math.PI) / 180), 0, 1, 0, 0];
        break;
    }
    m = multiply(m, n);
  }
  return m;
}
