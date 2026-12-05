/**
 * Selection rules and edits on several elements at once: delete, reorder, group and
 * ungroup. Like every edit in the studio they return TextChanges against the source text
 * (one list per command, so one undo step), touching only what they change.
 */
import {
  lineIndent,
  moveElementChanges,
  readProperty,
  reindent,
  setPropertyChanges,
} from './svgDocumentEdits.ts';
import { setAttributeChange } from './svgSource.ts';
import { deleteElementChange } from './svgTransform.ts';
import type { TextChange } from './textChanges.ts';
import type { SvgElementNode } from './types.ts';

/** Parent path id ('0.3.1' -> '0.3'); the root '0' has none. */
export function parentOf(id: string): string | null {
  const dot = id.lastIndexOf('.');
  return dot === -1 ? null : id.slice(0, dot);
}

function isAncestor(ancestor: string, id: string): boolean {
  return id.startsWith(`${ancestor}.`);
}

/**
 * A selection holds no duplicates and never an element together with its ancestor (the
 * ancestor already covers it). Order is kept; the last id is the primary selection.
 */
export function normalizeSelection(ids: readonly string[]): string[] {
  const unique = [...new Set(ids)];
  return unique.filter((id) => !unique.some((other) => other !== id && isAncestor(other, id)));
}

/** Shift-click: removes `id` when selected, otherwise adds it (replacing its ancestors and descendants). */
export function toggleInSelection(ids: readonly string[], id: string): string[] {
  if (ids.includes(id)) return ids.filter((other) => other !== id);
  return [...ids.filter((other) => !isAncestor(other, id) && !isAncestor(id, other)), id];
}

function byStart(a: SvgElementNode, b: SvgElementNode): number {
  return a.source.start - b.source.start;
}

/** Removes every element (and its line). */
export function deleteElementsChanges(
  nodes: readonly SvgElementNode[],
  text: string,
): TextChange[] {
  const ids = normalizeSelection(nodes.map((n) => n.id));
  return nodes
    .filter((n) => ids.includes(n.id) && n.id.includes('.'))
    .sort(byStart)
    .map((n) => deleteElementChange(n, text));
}

/** An element moved past the selection by a multi-element reorder. */
export interface ReorderedNeighbor {
  node: SvgElementNode;
  /** Offset of the neighbor's `<` in the text after all the changes. */
  newStart: number;
}

/**
 * Moves the selected elements one step back (-1) or forward (+1) among their siblings.
 * Each run of adjacent selected siblings moves as a block: the unselected sibling just
 * behind (or in front of) it moves to its other side, so the selected elements keep
 * their order and their own text. Returns null when nothing can move.
 */
export function reorderElementsChanges(
  parentOfNode: (node: SvgElementNode) => SvgElementNode | null,
  nodes: readonly SvgElementNode[],
  direction: -1 | 1,
  text: string,
): { changes: TextChange[]; neighbors: ReorderedNeighbor[] } | null {
  const ids = new Set(normalizeSelection(nodes.map((n) => n.id)));
  const byParent = new Map<string, { parent: SvgElementNode; indices: number[] }>();
  for (const node of nodes) {
    if (!ids.has(node.id)) continue;
    const parent = parentOfNode(node);
    if (!parent) continue;
    const index = parent.children.findIndex((c) => c.id === node.id);
    const entry = byParent.get(parent.id) ?? { parent, indices: [] };
    entry.indices.push(index);
    byParent.set(parent.id, entry);
  }

  const moves: Array<{ neighbor: SvgElementNode; changes: TextChange[]; newStart: number }> = [];
  for (const { parent, indices } of byParent.values()) {
    indices.sort((a, b) => a - b);
    // Runs of adjacent selected siblings.
    const runs: Array<[number, number]> = [];
    for (const i of indices) {
      const last = runs[runs.length - 1];
      if (last && last[1] === i - 1) last[1] = i;
      else runs.push([i, i]);
    }
    for (const [first, last] of runs) {
      const neighbor = parent.children[direction < 0 ? first - 1 : last + 1];
      if (!neighbor) continue;
      const edge = parent.children[direction < 0 ? last : first];
      const moved = moveElementChanges(neighbor, edge, direction < 0 ? 'after' : 'before', text);
      if (moved) moves.push({ neighbor, ...moved });
    }
  }
  if (moves.length === 0) return null;

  // Each move's `newStart` refers to the text after that move alone; shift it by the
  // other moves' changes that come before its insertion point.
  const neighbors = moves.map((move) => {
    const anchor = move.changes[0].from;
    let shift = 0;
    for (const other of moves) {
      if (other === move) continue;
      for (const c of other.changes) {
        if (c.to <= anchor) shift += c.insert.length - (c.to - c.from);
      }
    }
    return { node: move.neighbor, newStart: move.newStart + shift };
  });
  return { changes: moves.flatMap((m) => m.changes), neighbors };
}

/** The document's indentation step: a tab when it indents with tabs, else two spaces. */
export function indentUnit(text: string, indent: string | null): string {
  return indent?.includes('\t') || /\n\t/.test(text) ? '\t' : '  ';
}

/**
 * Wraps sibling elements in a new `<g>` placed where the frontmost of them is (so the
 * group keeps their stacking against everything else). Their text moves into the group
 * re-indented one level deeper. Returns the changes and the new group's id, or null when
 * the elements are not siblings.
 */
export function groupChanges(
  nodes: readonly SvgElementNode[],
  text: string,
): { changes: TextChange[]; groupId: string } | null {
  if (nodes.length === 0) return null;
  const parent = parentOf(nodes[0].id);
  if (!parent || nodes.some((n) => parentOf(n.id) !== parent)) return null;
  const sorted = [...new Map(nodes.map((n) => [n.id, n])).values()].sort(byStart);
  const front = sorted[sorted.length - 1];

  const indent = lineIndent(text, front.source.start);
  const inner = indent === null ? null : indent + indentUnit(text, indent);
  const blocks = sorted.map((n) =>
    reindent(text.slice(n.source.start, n.source.end), lineIndent(text, n.source.start), inner),
  );
  const markup =
    inner === null
      ? `<g>${blocks.join('')}</g>`
      : `<g>\n${blocks.map((b) => inner + b).join('\n')}\n${indent}</g>`;

  const changes: TextChange[] = sorted
    .slice(0, -1)
    .map((n) => deleteElementChange(n, text))
    .concat({ from: front.source.start, to: front.source.end, insert: markup });
  const frontIndex = Number(front.id.slice(parent.length + 1));
  return { changes, groupId: `${parent}.${frontIndex - (sorted.length - 1)}` };
}

/** Inherited presentation properties a group can hand down to its children. */
const INHERITED = [
  'fill',
  'fill-opacity',
  'fill-rule',
  'stroke',
  'stroke-width',
  'stroke-opacity',
  'stroke-linecap',
  'stroke-linejoin',
  'stroke-miterlimit',
  'stroke-dasharray',
  'stroke-dashoffset',
  'color',
  'visibility',
  'clip-rule',
  'paint-order',
  'font-family',
  'font-size',
  'font-weight',
  'font-style',
  'font-variant',
  'letter-spacing',
  'word-spacing',
  'text-anchor',
  'dominant-baseline',
];

/** Children that are not drawn: they get no transform or paint from the group. */
const NOT_DRAWN = new Set([
  'title',
  'desc',
  'metadata',
  'defs',
  'style',
  'linearGradient',
  'radialGradient',
  'pattern',
  'clipPath',
  'mask',
  'filter',
  'marker',
  'symbol',
]);

function parseStyleProps(style: string): string[] {
  return style
    .split(';')
    .map((d) => d.slice(0, d.indexOf(':')).trim().toLowerCase())
    .filter(Boolean);
}

/**
 * Why a group cannot be ungrouped without changing how it looks, or null when it can:
 * group-only effects (opacity, filter, mask, clip-path), classes, and an id something
 * refers to.
 */
export function ungroupBlocker(group: SvgElementNode, text: string): string | null {
  if (group.tag !== 'g') return 'Only groups (<g>) can be ungrouped.';
  for (const [name, value] of Object.entries(group.attributes)) {
    if (name === 'transform' || INHERITED.includes(name)) continue;
    if (name === 'id') {
      if (text.includes(`#${value}`)) return `Something refers to the group's id "${value}".`;
      continue;
    }
    if (name === 'style') {
      const other = parseStyleProps(value).find((p) => !INHERITED.includes(p));
      if (other) return `The group's style sets ${other}, which applies to the group as a whole.`;
      continue;
    }
    return `The group's ${name} applies to the group as a whole.`;
  }
  return null;
}

/**
 * Replaces a group with its children: the group's transform is put in front of each
 * child's, and inherited paint it sets (fill, stroke, font...) is written on the children
 * that do not set their own. Returns null when `ungroupBlocker` objects.
 */
export function ungroupChanges(
  group: SvgElementNode,
  text: string,
): { changes: TextChange[]; childIds: string[] } | null {
  if (ungroupBlocker(group, text) !== null) return null;
  const parent = parentOf(group.id);
  if (!parent) return null;
  const index = Number(group.id.slice(parent.length + 1));
  const childIds = group.children.map((_, i) => `${parent}.${index + i}`);
  const { start, openEnd, end } = group.source;
  if (end === openEnd) return { changes: [deleteElementChange(group, text)], childIds: [] };

  const changes: TextChange[] = [];
  const transform = group.attributes.transform?.trim();
  const inherited = INHERITED.flatMap((prop) => {
    const value = readProperty(group, prop);
    return value === null ? [] : [[prop, value] as const];
  });
  for (const child of group.children) {
    if (NOT_DRAWN.has(child.tag)) continue;
    if (transform) {
      const own = child.attributes.transform?.trim();
      changes.push(setAttributeChange(child, 'transform', own ? `${transform} ${own}` : transform));
    }
    for (const [prop, value] of inherited) {
      if (readProperty(child, prop) === null)
        changes.push(...setPropertyChanges(child, text, prop, value));
    }
  }

  const closeStart = text.lastIndexOf('</g', end);
  const groupIndent = lineIndent(text, start);
  const closeIndent = lineIndent(text, closeStart);
  const firstChild = group.children[0];
  const childIndent = firstChild ? lineIndent(text, firstChild.source.start) : null;
  const lineEnd = text.indexOf('\n', openEnd);
  const restOfOpenLine = lineEnd === -1 ? null : text.slice(openEnd, lineEnd);
  if (groupIndent !== null && closeIndent !== null && restOfOpenLine?.trim() === '') {
    // Tags on their own lines: drop those lines and dedent the content one level.
    changes.push({ from: start - groupIndent.length, to: lineEnd + 1, insert: '' });
    let closeFrom = closeStart - closeIndent.length;
    if (text[closeFrom - 1] === '\n') closeFrom--;
    if (text[closeFrom - 1] === '\r') closeFrom--;
    changes.push({ from: closeFrom, to: end, insert: '' });
    const unit =
      childIndent !== null && childIndent.startsWith(groupIndent)
        ? childIndent.slice(groupIndent.length)
        : '';
    if (unit) {
      for (let at = lineEnd + 1; at < closeFrom; at = text.indexOf('\n', at) + 1) {
        if (text.startsWith(unit, at)) changes.push({ from: at, to: at + unit.length, insert: '' });
        if (text.indexOf('\n', at) === -1) break;
      }
    }
  } else {
    changes.push({ from: start, to: openEnd, insert: '' });
    changes.push({ from: closeStart, to: end, insert: '' });
  }
  return { changes, childIds };
}
