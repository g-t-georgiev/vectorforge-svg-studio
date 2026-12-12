import type { TextChange } from './textChanges';

/**
 * The studio works on text whose line breaks are all `\n`: CodeMirror normalizes every
 * `\r\n` and lone `\r` to `\n` (one position each), so its offsets only match a text that
 * was normalized the same way. Hosts keep the file as it is on disk, with `\r\n` or mixed
 * line endings. `lineEndingView` is the boundary between the two: the studio edits
 * `text`, and `toSource` turns its changes back into changes against the host's text.
 */
export interface LineEndingView {
  /** The source with every line break (`\r\n`, `\r`, `\n`) as `\n`. */
  text: string;
  /** The source's most common line break, used for line breaks the studio inserts. */
  eol: '\n' | '\r\n' | '\r';
  /**
   * Changes against `text` as changes against the source: offsets move past the `\r` of
   * each `\r\n` before them, and inserted line breaks become `eol`. Line breaks the
   * changes do not touch keep their original form.
   */
  toSource: (changes: readonly TextChange[]) => TextChange[];
}

const LINE_BREAK = /\r\n?|\n/g;

export function lineEndingView(source: string): LineEndingView {
  if (!source.includes('\r')) {
    return { text: source, eol: '\n', toSource: (changes) => [...changes] };
  }

  // Positions in `text` of the `\n` that stands for a two-character `\r\n`, ascending.
  const crlfAt: number[] = [];
  const counts = { '\n': 0, '\r\n': 0, '\r': 0 };
  let text = '';
  let cursor = 0;
  for (const match of source.matchAll(LINE_BREAK)) {
    const lineBreak = match[0] as keyof typeof counts;
    counts[lineBreak]++;
    text += source.slice(cursor, match.index);
    if (lineBreak === '\r\n') crlfAt.push(text.length);
    text += '\n';
    cursor = match.index + lineBreak.length;
  }
  text += source.slice(cursor);

  const eol =
    counts['\r\n'] >= counts['\n'] && counts['\r\n'] >= counts['\r']
      ? '\r\n'
      : counts['\n'] >= counts['\r']
        ? '\n'
        : '\r';

  /** Number of `\r\n` breaks that start before `offset` in `text`. */
  const crlfBefore = (offset: number): number => {
    let lo = 0;
    let hi = crlfAt.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (crlfAt[mid] < offset) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };

  return {
    text,
    eol,
    toSource: (changes) =>
      changes.map((change) => ({
        from: change.from + crlfBefore(change.from),
        to: change.to + crlfBefore(change.to),
        insert: change.insert.replace(LINE_BREAK, eol),
      })),
  };
}
