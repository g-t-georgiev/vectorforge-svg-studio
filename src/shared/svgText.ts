/**
 * Text elements: the markup for a new <text>, and reading or replacing the characters of
 * an existing one. Only plain text content is edited here; a <text> with <tspan>
 * children, comments or CDATA is left to the code editor.
 */
import type { TextChange } from './textChanges.ts';
import type { SvgElementNode } from './types.ts';
import { elementMarkup } from './svgDocumentEdits.ts';

/** Escapes characters that cannot appear as-is in XML text content. */
export function escapeXmlText(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const NAMED_ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
};

/** Resolves the predefined and numeric character references of XML text. */
export function decodeXmlText(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#[0-9]+|[a-z]+);/gi, (whole, ref: string) => {
    if (ref[0] === '#') {
      const code =
        ref[1] === 'x' || ref[1] === 'X' ? parseInt(ref.slice(2), 16) : parseInt(ref.slice(1), 10);
      return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : whole;
    }
    return NAMED_ENTITIES[ref] ?? whole;
  });
}

/** `<text ...>content</text>` for a new text element. */
export function textMarkup(attrs: Record<string, string>, content: string): string {
  const open = elementMarkup('text', attrs).replace(/\/>$/, '>');
  return `${open}${escapeXmlText(content)}</text>`;
}

/**
 * The source range of a text element's characters, when they are plain text (no child
 * elements, comments or CDATA). A self-closing `<text/>` has an empty range at its `/>`.
 */
function contentRange(
  node: SvgElementNode,
  text: string,
): { from: number; to: number; selfClosing: boolean } | null {
  if (node.tag !== 'text' || node.children.length > 0) return null;
  const { start, openEnd, end } = node.source;
  if (end === openEnd) {
    const slash = text.lastIndexOf('/', openEnd - 1);
    return slash > start ? { from: slash, to: openEnd, selfClosing: true } : null;
  }
  const closeStart = text.lastIndexOf('</', end - 1);
  if (closeStart < openEnd) return null;
  const raw = text.slice(openEnd, closeStart);
  if (raw.includes('<')) return null;
  return { from: openEnd, to: closeStart, selfClosing: false };
}

/** The characters of a <text> with plain content, or null when it cannot be edited as one string. */
export function readTextContent(node: SvgElementNode, text: string): string | null {
  const range = contentRange(node, text);
  if (!range) return null;
  return range.selfClosing ? '' : decodeXmlText(text.slice(range.from, range.to));
}

/** Replaces the characters of a plain <text>; null when it has markup inside. */
export function setTextContentChanges(
  node: SvgElementNode,
  text: string,
  value: string,
): TextChange[] | null {
  const range = contentRange(node, text);
  if (!range) return null;
  const escaped = escapeXmlText(value);
  if (range.selfClosing) {
    return [{ from: range.from, to: range.to, insert: `>${escaped}</text>` }];
  }
  if (decodeXmlText(text.slice(range.from, range.to)) === value) return [];
  return [{ from: range.from, to: range.to, insert: escaped }];
}

/** Font weights offered in Properties, with their CSS names. */
export const FONT_WEIGHTS: ReadonlyArray<{ value: string; label: string }> = [
  { value: '100', label: 'Thin (100)' },
  { value: '200', label: 'Extra light (200)' },
  { value: '300', label: 'Light (300)' },
  { value: 'normal', label: 'Regular (400)' },
  { value: '500', label: 'Medium (500)' },
  { value: '600', label: 'Semibold (600)' },
  { value: 'bold', label: 'Bold (700)' },
  { value: '800', label: 'Extra bold (800)' },
  { value: '900', label: 'Black (900)' },
];

/** Font families suggested in Properties (any value can be typed). */
export const FONT_FAMILIES: readonly string[] = [
  'sans-serif',
  'serif',
  'monospace',
  'system-ui',
  'Arial, sans-serif',
  'Helvetica, Arial, sans-serif',
  'Verdana, sans-serif',
  'Georgia, serif',
  "'Times New Roman', serif",
  "'Courier New', monospace",
];
