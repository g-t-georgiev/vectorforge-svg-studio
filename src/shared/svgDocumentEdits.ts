/**
 * Structural and property edits used by the Layers and Properties panels and the drawing
 * tools. Like every edit in the studio they return TextChanges against the source text,
 * touching only what they change.
 */
import { removeAttributeChange, setAttributeChange } from './svgSource.ts';
import type { TextChange } from './textChanges.ts';
import type { SvgElementNode } from './types.ts';

function escapeAttribute(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');
}

/** `<tag a="1" b="2"/>` for a new element. */
export function elementMarkup(tag: string, attrs: Record<string, string>): string {
  const list = Object.entries(attrs)
    .map(([name, value]) => `${name}="${escapeAttribute(value)}"`)
    .join(' ');
  return list ? `<${tag} ${list}/>` : `<${tag}/>`;
}

function lineIndent(text: string, offset: number): string | null {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const before = text.slice(lineStart, offset);
  return /^[ \t]*$/.test(before) ? before : null;
}

/**
 * Appends `markup` as the last child of `parent`, on its own line with the siblings'
 * indentation when the document is indented. Returns the change and the new child's id
 * (SvgElementNode.id), which is valid once the change is applied.
 */
export function insertChildChange(
  parent: SvgElementNode,
  text: string,
  markup: string,
): { change: TextChange; childId: string } {
  const childId = `${parent.id}.${parent.children.length}`;
  const { start, openEnd, end } = parent.source;

  if (end === openEnd) {
    // Self-closing parent (`<g/>`): open it up.
    const slash = text.lastIndexOf('/', openEnd - 1);
    return {
      change: { from: slash, to: openEnd, insert: `>${markup}</${parent.tag}>` },
      childId,
    };
  }

  const closeStart = text.lastIndexOf(`</${parent.tag}`, end);
  const closeIndent = closeStart > start ? lineIndent(text, closeStart) : null;
  if (closeIndent === null) {
    return { change: { from: closeStart, to: closeStart, insert: markup }, childId };
  }
  const last = parent.children[parent.children.length - 1];
  const indent = (last && lineIndent(text, last.source.start)) ?? `${closeIndent}  `;
  const lineStart = closeStart - closeIndent.length;
  return { change: { from: lineStart, to: lineStart, insert: `${indent}${markup}\n` }, childId };
}

/** Swaps two sibling elements' source text (their order in the document). */
export function swapSiblingsChanges(
  a: SvgElementNode,
  b: SvgElementNode,
  text: string,
): TextChange[] {
  const [first, second] = a.source.start < b.source.start ? [a, b] : [b, a];
  return [
    {
      from: first.source.start,
      to: first.source.end,
      insert: text.slice(second.source.start, second.source.end),
    },
    {
      from: second.source.start,
      to: second.source.end,
      insert: text.slice(first.source.start, first.source.end),
    },
  ];
}

interface Declaration {
  prop: string;
  value: string;
}

function parseStyle(style: string): Declaration[] {
  return style
    .split(';')
    .map((part) => {
      const colon = part.indexOf(':');
      return colon === -1
        ? null
        : { prop: part.slice(0, colon).trim().toLowerCase(), value: part.slice(colon + 1).trim() };
    })
    .filter((d): d is Declaration => d !== null && d.prop !== '');
}

/**
 * The effective value of a presentation property as written on the element: an inline
 * `style` declaration wins over the attribute, as in CSS. Inherited values are not
 * resolved.
 */
export function readProperty(node: SvgElementNode, prop: string): string | null {
  const style = node.attributes.style;
  if (style) {
    const decl = parseStyle(style).find((d) => d.prop === prop);
    if (decl) return decl.value.replace(/\s*!important\s*$/i, '');
  }
  return node.attributes[prop] ?? null;
}

/**
 * Sets (or with `value === null`, removes) a presentation property where it is defined:
 * inside `style` when the element declares it there, otherwise as an attribute.
 */
export function setPropertyChanges(
  node: SvgElementNode,
  text: string,
  prop: string,
  value: string | null,
): TextChange[] {
  const style = node.attributes.style;
  const decls = style ? parseStyle(style) : [];
  if (decls.some((d) => d.prop === prop)) {
    const next = decls
      .filter((d) => value !== null || d.prop !== prop)
      .map((d) => (d.prop === prop ? `${d.prop}:${value}` : `${d.prop}:${d.value}`))
      .join(';');
    if (!next) {
      const removed = removeAttributeChange(node, 'style', text);
      return removed ? [removed] : [];
    }
    return [setAttributeChange(node, 'style', next)];
  }
  if (value === null) {
    const removed = removeAttributeChange(node, prop, text);
    return removed ? [removed] : [];
  }
  if (node.attributes[prop] === value) return [];
  return [setAttributeChange(node, prop, value)];
}

/** Whether the element is hidden with display:none (attribute or style). */
export function isHidden(node: SvgElementNode): boolean {
  return readProperty(node, 'display')?.trim().toLowerCase() === 'none';
}

/** Hides with `display="none"`, or shows by removing it. */
export function setHiddenChanges(
  node: SvgElementNode,
  text: string,
  hidden: boolean,
): TextChange[] {
  return setPropertyChanges(node, text, 'display', hidden ? 'none' : null);
}

/** The element's sibling one step earlier (-1) or later (+1) in document order. */
export function siblingOf(
  root: SvgElementNode | null,
  node: SvgElementNode,
  direction: -1 | 1,
): SvgElementNode | null {
  const dot = node.id.lastIndexOf('.');
  if (!root || dot === -1) return null;
  const parentId = node.id.slice(0, dot);
  const index = Number(node.id.slice(dot + 1));
  const find = (n: SvgElementNode): SvgElementNode | null =>
    n.id === parentId ? n : (n.children.map(find).find(Boolean) ?? null);
  const parent = find(root);
  return parent?.children[index + direction] ?? null;
}
