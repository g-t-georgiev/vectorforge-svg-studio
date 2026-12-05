/**
 * Structural and property edits used by the Layers and Properties panels and the drawing
 * tools. Like every edit in the studio they return TextChanges against the source text,
 * touching only what they change.
 */
import { removeAttributeChange, setAttributeChange } from './svgSource.ts';
import { applyTextChanges, type TextChange } from './textChanges.ts';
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

/** The whitespace before `offset` when it is the first thing on its line, else null. */
export function lineIndent(text: string, offset: number): string | null {
  const lineStart = text.lastIndexOf('\n', offset - 1) + 1;
  const before = text.slice(lineStart, offset);
  return /^[ \t]*$/.test(before) ? before : null;
}

/**
 * Where a new last child of `parent` goes: replace [from, to) with before + markup + after.
 * `indent` is the child's line indentation, or null when it is written inline.
 */
function childInsertion(
  parent: SvgElementNode,
  text: string,
): { from: number; to: number; before: string; after: string; indent: string | null } {
  const { start, openEnd, end } = parent.source;
  if (end === openEnd) {
    // Self-closing parent (`<g/>`): open it up.
    const slash = text.lastIndexOf('/', openEnd - 1);
    return { from: slash, to: openEnd, before: '>', after: `</${parent.tag}>`, indent: null };
  }
  const closeStart = text.lastIndexOf(`</${parent.tag}`, end);
  const closeIndent = closeStart > start ? lineIndent(text, closeStart) : null;
  if (closeIndent === null) {
    return { from: closeStart, to: closeStart, before: '', after: '', indent: null };
  }
  const last = parent.children[parent.children.length - 1];
  const indent = (last && lineIndent(text, last.source.start)) ?? `${closeIndent}  `;
  const lineStart = closeStart - closeIndent.length;
  return { from: lineStart, to: lineStart, before: indent, after: '\n', indent };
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
  const at = childInsertion(parent, text);
  // Multi-line markup is written with its inner lines indented from column 0: indent them
  // to the new child's depth, or put everything on one line in an unindented document.
  const block = markup.includes('\n')
    ? at.indent === null
      ? markup.replace(/\n[ \t]*/g, '')
      : reindent(markup, '', at.indent)
    : markup;
  return {
    change: { from: at.from, to: at.to, insert: `${at.before}${block}${at.after}` },
    childId: `${parent.id}.${parent.children.length}`,
  };
}

/** Re-indents the continuation lines of a multi-line element for its new depth. */
export function reindent(block: string, from: string | null, to: string | null): string {
  if (from === null || to === null || from === to) return block;
  return block
    .split('\n')
    .map((line, i) => (i > 0 && line.startsWith(from) ? to + line.slice(from.length) : line))
    .join('\n');
}

export type DropPosition = 'before' | 'after' | 'inside';

/**
 * Moves `node` before or after `target`, or to the end of `target`'s children. The element
 * keeps its own text (re-indented for its new depth); its old line is removed. Returns the
 * changes and the offset of the moved element's `<` in the new text, or null when the move
 * is impossible (into itself, next to the root) or changes nothing.
 */
export function moveElementChanges(
  node: SvgElementNode,
  target: SvgElementNode,
  position: DropPosition,
  text: string,
): { changes: TextChange[]; newStart: number } | null {
  if (target.id === node.id || target.id.startsWith(`${node.id}.`)) return null;
  if (!node.id.includes('.')) return null;
  if (position !== 'inside' && !target.id.includes('.')) return null;

  const { start, end } = node.source;
  const oldIndent = lineIndent(text, start);
  let removeFrom = start;
  if (oldIndent !== null) {
    removeFrom = start - oldIndent.length;
    if (text[removeFrom - 1] === '\n') removeFrom--;
    if (text[removeFrom - 1] === '\r') removeFrom--;
  }
  const removal: TextChange = { from: removeFrom, to: end, insert: '' };

  let at: number;
  let to: number;
  let before: string;
  let after: string;
  let indent: string | null;
  if (position === 'inside') {
    ({ from: at, to, before, after, indent } = childInsertion(target, text));
  } else {
    const targetIndent = lineIndent(text, target.source.start);
    indent = targetIndent;
    if (position === 'before') {
      at = targetIndent === null ? target.source.start : target.source.start - targetIndent.length;
      before = targetIndent ?? '';
      after = targetIndent === null ? '' : '\n';
    } else {
      at = target.source.end;
      before = targetIndent === null ? '' : `\n${targetIndent}`;
      after = '';
    }
    to = at;
  }

  const block = reindent(text.slice(start, end), oldIndent, indent);
  const insertion: TextChange = { from: at, to, insert: `${before}${block}${after}` };
  const changes = [insertion, removal];
  const removedBefore = removal.to <= at ? removal.to - removal.from : 0;
  const newStart = at - removedBefore + before.length;
  const next = applyTextChanges(text, changes);
  return next === text ? null : { changes, newStart };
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
export function readProperty(
  node: Pick<SvgElementNode, 'attributes'>,
  prop: string,
): string | null {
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
  return setPropertiesChanges(node, text, { [prop]: value });
}

/**
 * Sets several presentation properties at once, like setPropertyChanges: those declared
 * in `style` are changed there in one rewrite of the attribute, the rest as attributes.
 */
export function setPropertiesChanges(
  node: SvgElementNode,
  text: string,
  values: Record<string, string | null>,
): TextChange[] {
  const style = node.attributes.style;
  const decls = style ? parseStyle(style) : [];
  const inStyle = new Set(Object.keys(values).filter((p) => decls.some((d) => d.prop === p)));
  const changes: TextChange[] = [];
  if (inStyle.size > 0) {
    const next = decls
      .filter((d) => !inStyle.has(d.prop) || values[d.prop] !== null)
      .map((d) => `${d.prop}:${inStyle.has(d.prop) ? values[d.prop] : d.value}`)
      .join(';');
    if (!next) {
      const removed = removeAttributeChange(node, 'style', text);
      if (removed) changes.push(removed);
    } else {
      changes.push(setAttributeChange(node, 'style', next));
    }
  }
  for (const [prop, value] of Object.entries(values)) {
    if (inStyle.has(prop)) continue;
    if (value === null) {
      const removed = removeAttributeChange(node, prop, text);
      if (removed) changes.push(removed);
    } else if (node.attributes[prop] !== value) {
      changes.push(setAttributeChange(node, prop, value));
    }
  }
  return changes;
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
