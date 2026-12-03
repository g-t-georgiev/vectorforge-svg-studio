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
