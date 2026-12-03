/**
 * Path data (`d`) parsing, affine scale/translate and serialization. Commands keep their
 * absolute/relative form; implicit repeats are written out explicitly on serialize.
 */
import { formatNumber } from './svgNumber.ts';

export interface PathSegment {
  /** Command letter as written (case = absolute/relative). */
  command: string;
  args: number[];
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
      i++;
    } else {
      NUMBER.lastIndex = i;
      const match = NUMBER.exec(d);
      if (!match) return null;
      args.push(Number(match[0]));
      i = NUMBER.lastIndex;
    }

    if (args.length === ARG_COUNTS[lower]) {
      segments.push({ command, args });
      args = [];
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
