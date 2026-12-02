/**
 * Source-mapped queries and edits over the element tree from `analyzeSvgMetrics`.
 * Each SvgElementNode carries `source` offsets into the text it was parsed from, so a
 * change to one attribute becomes a TextChange touching only that attribute and the rest
 * of the file (formatting, comments, attribute order) is left as written.
 */
import type { TextChange } from './textChanges.ts';
import type { SvgAttributeSource, SvgElementNode } from './types.ts';

/** The innermost element whose source range contains `offset`. */
export function findElementAtOffset(
  root: SvgElementNode | null,
  offset: number,
): SvgElementNode | null {
  if (!root || offset < root.source.start || offset >= root.source.end) return null;
  for (const child of root.children) {
    const hit = findElementAtOffset(child, offset);
    if (hit) return hit;
  }
  return root;
}

export function findElementById(root: SvgElementNode | null, id: string): SvgElementNode | null {
  if (!root) return null;
  if (root.id === id) return root;
  for (const child of root.children) {
    const hit = findElementById(child, id);
    if (hit) return hit;
  }
  return null;
}

function findAttribute(node: SvgElementNode, name: string): SvgAttributeSource | undefined {
  return node.source.attributes.find((a) => a.name === name);
}

/** Escapes a value for an attribute delimited by `quote`. */
function escapeAttributeValue(value: string, quote: '"' | "'"): string {
  const escaped = value.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  return quote === '"' ? escaped.replace(/"/g, '&quot;') : escaped.replace(/'/g, '&apos;');
}

/** Offset just past an attribute's closing quote (or bare value). */
function attributeEnd(attr: SvgAttributeSource): number {
  return attr.quote ? attr.valueEnd + 1 : attr.valueEnd;
}

/**
 * Sets an attribute on an element. An existing attribute keeps its position and quote
 * style and only its value is replaced; a new one is appended after the last attribute.
 * `value` is the plain value; it is escaped for the quotes it ends up in.
 */
export function setAttributeChange(node: SvgElementNode, name: string, value: string): TextChange {
  const existing = findAttribute(node, name);
  if (existing) {
    if (existing.quote) {
      return {
        from: existing.valueStart,
        to: existing.valueEnd,
        insert: escapeAttributeValue(value, existing.quote),
      };
    }
    // Bare or unquoted attribute: rewrite it as name="value".
    return {
      from: existing.nameStart,
      to: attributeEnd(existing),
      insert: `${name}="${escapeAttributeValue(value, '"')}"`,
    };
  }
  const last = node.source.attributes[node.source.attributes.length - 1];
  const at = last ? attributeEnd(last) : node.source.start + 1 + node.tag.length;
  return { from: at, to: at, insert: ` ${name}="${escapeAttributeValue(value, '"')}"` };
}

/**
 * Removes an attribute along with the whitespace before it, or returns null when the
 * element does not have it.
 */
export function removeAttributeChange(
  node: SvgElementNode,
  name: string,
  text: string,
): TextChange | null {
  const existing = findAttribute(node, name);
  if (!existing) return null;
  let from = existing.nameStart;
  while (from > node.source.start && /\s/.test(text[from - 1])) from--;
  return { from, to: attributeEnd(existing), insert: '' };
}
