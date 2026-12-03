/**
 * The single edit currency of the studio. Every change to an SVG document (typing in the
 * code editor, Format XML, applying an optimization, and later canvas gestures) is a list
 * of TextChanges, so both hosts apply small range edits instead of replacing the file.
 *
 * Offsets are UTF-16 code unit indices (JavaScript string positions), the same unit
 * CodeMirror and VS Code's `TextDocument.positionAt` use.
 */
export interface TextChange {
  /** Start of the replaced range in the text the change was made against. */
  from: number;
  /** End of the replaced range (exclusive); equals `from` for an insertion. */
  to: number;
  insert: string;
}

/**
 * Applies changes that all refer to positions in the same original `text` (as CodeMirror's
 * `ChangeSet.iterChanges` reports them). Ranges must not overlap.
 */
export function applyTextChanges(text: string, changes: readonly TextChange[]): string {
  if (changes.length === 0) return text;
  const sorted = [...changes].sort((a, b) => a.from - b.from || a.to - b.to);
  let out = '';
  let cursor = 0;
  for (const change of sorted) {
    if (change.from < cursor || change.to < change.from || change.to > text.length) {
      throw new RangeError(
        `Invalid text change ${change.from}-${change.to} for a text of length ${text.length}`,
      );
    }
    out += text.slice(cursor, change.from) + change.insert;
    cursor = change.to;
  }
  return out + text.slice(cursor);
}

/**
 * The smallest single change turning `before` into `after` (common prefix and suffix
 * trimmed), or null when they are equal. Used where a whole new text is produced, such
 * as formatting, so that hosts still receive a range edit.
 */
export function diffText(before: string, after: string): TextChange | null {
  if (before === after) return null;
  const max = Math.min(before.length, after.length);
  let prefix = 0;
  while (prefix < max && before.charCodeAt(prefix) === after.charCodeAt(prefix)) prefix++;
  let suffix = 0;
  while (
    suffix < max - prefix &&
    before.charCodeAt(before.length - 1 - suffix) === after.charCodeAt(after.length - 1 - suffix)
  ) {
    suffix++;
  }
  // Never split a surrogate pair: widen the range by one code unit if needed.
  if (prefix > 0 && isHighSurrogate(before.charCodeAt(prefix - 1))) prefix--;
  if (suffix > 0 && isLowSurrogate(before.charCodeAt(before.length - suffix))) suffix--;
  return {
    from: prefix,
    to: before.length - suffix,
    insert: after.slice(prefix, after.length - suffix),
  };
}

function isHighSurrogate(code: number): boolean {
  return code >= 0xd800 && code <= 0xdbff;
}

function isLowSurrogate(code: number): boolean {
  return code >= 0xdc00 && code <= 0xdfff;
}

/**
 * Where the element (or any position) that starts at `offset` ends up after `changes`
 * (all made against the same text). Text inserted exactly at `offset` goes before it.
 * Returns null when a change replaces or removes the position itself.
 */
export function mapOffset(changes: readonly TextChange[], offset: number): number | null {
  let delta = 0;
  for (const change of changes) {
    if (change.from === change.to) {
      if (change.from <= offset) delta += change.insert.length;
    } else if (change.to <= offset) {
      delta += change.insert.length - (change.to - change.from);
    } else if (change.from <= offset) {
      return null;
    }
  }
  return offset + delta;
}
