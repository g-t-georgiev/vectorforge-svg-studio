/**
 * Path data (`d`) parsing, affine scale/translate and serialization. Commands keep their
 * absolute/relative form; implicit repeats are written out explicitly on serialize.
 */
import { formatNumber } from './svgNumber.ts';

export interface PathSegment {
  /** Command letter as written (case = absolute/relative). */
  command: string;
  args: number[];
  /** Where each argument was written in the parsed string, as [start, end) offsets. */
  spans?: Array<[number, number]>;
}

const ARG_COUNTS: Record<string, number> = {
  m: 2,
  l: 2,
  h: 1,
  v: 1,
  c: 6,
  s: 4,
  q: 4,
  t: 2,
  a: 7,
  z: 0,
};

const NUMBER = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/y;

/** Parses path data, or returns null when it is malformed. */
export function parsePathData(d: string): PathSegment[] | null {
  const segments: PathSegment[] = [];
  let i = 0;
  let command: string | null = null;
  let args: number[] = [];
  let spans: Array<[number, number]> = [];

  const skipSeparators = () => {
    while (i < d.length && /[\s,]/.test(d[i])) i++;
  };

  while (true) {
    skipSeparators();
    if (i >= d.length) break;
    const ch = d[i];

    if (/[a-zA-Z]/.test(ch)) {
      const lower = ch.toLowerCase();
      if (!(lower in ARG_COUNTS) || args.length > 0) return null;
      command = ch;
      i++;
      if (lower === 'z') {
        segments.push({ command, args: [] });
      }
      continue;
    }

    if (command === null || command.toLowerCase() === 'z') return null;
    const lower = command.toLowerCase();

    // Arc flags are single 0/1 characters and may be written without separators.
    if (lower === 'a' && (args.length === 3 || args.length === 4)) {
      if (ch !== '0' && ch !== '1') return null;
      args.push(Number(ch));
      spans.push([i, i + 1]);
      i++;
    } else {
      NUMBER.lastIndex = i;
      const match = NUMBER.exec(d);
      if (!match) return null;
      args.push(Number(match[0]));
      spans.push([i, NUMBER.lastIndex]);
      i = NUMBER.lastIndex;
    }

    if (args.length === ARG_COUNTS[lower]) {
      segments.push({ command, args, spans });
      args = [];
      spans = [];
      // Extra coordinate pairs after a moveto are implicit linetos.
      if (lower === 'm') command = command === 'm' ? 'l' : 'L';
    }
  }

  return args.length === 0 && segments.length > 0 ? segments : null;
}

export function serializePathData(segments: readonly PathSegment[]): string {
  return segments
    .map((seg) =>
      seg.args.length === 0 ? seg.command : `${seg.command}${seg.args.map(formatNumber).join(' ')}`,
    )
    .join(' ');
}

/**
 * Applies x' = sx*x + tx, y' = sy*y + ty to the path. Relative coordinates only scale.
 * Returns null when the result cannot be expressed exactly in path data (a rotated arc
 * under non-uniform scale); callers then fall back to a transform attribute.
 */
export function scalePathData(
  segments: readonly PathSegment[],
  sx: number,
  sy: number,
  tx: number,
  ty: number,
): PathSegment[] | null {
  const out: PathSegment[] = [];
  for (let index = 0; index < segments.length; index++) {
    const { command, args } = segments[index];
    const lower = command.toLowerCase();
    // A path's first moveto is relative to the origin, so it moves like an absolute one.
    const absolute = command !== lower || index === 0;
    const X = (x: number) => sx * x + (absolute ? tx : 0);
    const Y = (y: number) => sy * y + (absolute ? ty : 0);

    switch (lower) {
      case 'z':
        out.push({ command, args: [] });
        break;
      case 'h':
        out.push({ command, args: [X(args[0])] });
        break;
      case 'v':
        out.push({ command, args: [Y(args[0])] });
        break;
      case 'a': {
        const [rx, ry, rotation, large, sweep, x, y] = args;
        if (rotation % 180 !== 0 && Math.abs(sx) !== Math.abs(sy)) return null;
        const flipped = sx * sy < 0;
        out.push({
          command,
          args: [
            Math.abs(rx * sx),
            Math.abs(ry * sy),
            flipped ? -rotation : rotation,
            large,
            flipped ? 1 - sweep : sweep,
            X(x),
            Y(y),
          ],
        });
        break;
      }
      default:
        out.push({ command, args: args.map((v, k) => (k % 2 === 0 ? X(v) : Y(v))) });
    }
  }
  return out;
}

/**
 * Writes `next` back over `d` while keeping its formatting: when the command structure is
 * unchanged, only the numbers whose value changed are replaced (with a separator added
 * where the new text would otherwise run into a neighbour). Otherwise the path is
 * serialized afresh.
 */
export function patchPathData(
  d: string,
  before: readonly PathSegment[],
  next: readonly PathSegment[],
): string {
  const sameShape =
    before.length === next.length &&
    before.every(
      (seg, i) =>
        seg.command === next[i].command &&
        seg.args.length === next[i].args.length &&
        (seg.spans?.length ?? 0) === seg.args.length,
    );
  if (!sameShape) return serializePathData(next);

  const replacements: Array<{ from: number; to: number; text: string }> = [];
  before.forEach((seg, i) => {
    seg.args.forEach((value, k) => {
      const updated = next[i].args[k];
      // Unchanged at the written precision (3 decimals): keep the original token.
      if (formatNumber(updated) === formatNumber(value)) return;
      const [from, to] = seg.spans![k];
      replacements.push({ from, to, text: formatNumber(updated) });
    });
  });
  return patchNumbers(d, replacements);
}

/** Replaces number tokens in `text`, keeping neighbouring tokens from merging. */
export function patchNumbers(
  text: string,
  replacements: ReadonlyArray<{ from: number; to: number; text: string }>,
): string {
  let out = text;
  for (const r of [...replacements].sort((a, b) => b.from - a.from)) {
    let insert = r.text;
    const prev = out[r.from - 1] ?? '';
    const nextCh = out[r.to] ?? '';
    if (/[0-9.eE]/.test(prev) && !/^[-+]/.test(insert)) insert = ` ${insert}`;
    else if (/[0-9.eE]/.test(prev) && /^[-+]/.test(insert) && /[eE]/.test(prev))
      insert = ` ${insert}`;
    if (/[0-9.]/.test(nextCh)) insert = `${insert} `;
    out = out.slice(0, r.from) + insert + out.slice(r.to);
  }
  return out;
}
