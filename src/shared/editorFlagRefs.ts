/**
 * Saving editor-only flags (lock, canvas-only hide) outside the document.
 *
 * In the studio, flags are kept by the element's source offset and carried through every
 * edit. A saved flag also records how to find its element again when the text changed in
 * between (another editor, git, a formatter): its path in the tree, its tag and `id`, and
 * a fingerprint of its opening tag. Restoring tries, in order: the same offset with the
 * same opening tag; the same `id` (and tag); a unique identical opening tag; the same path
 * and tag. A flag whose element cannot be found is dropped.
 */
import type { SvgElementNode } from './types.ts';

export interface EditorFlags {
  locked: boolean;
  hidden: boolean;
}

export interface FlagRef {
  offset: number;
  /** SvgElementNode.id when saved, such as '0.3.1'. */
  path: string;
  tag: string;
  /** The element's `id` attribute, when it has one. */
  domId?: string;
  /** Fingerprint of the opening tag's text. */
  sig: string;
  locked: boolean;
  hidden: boolean;
}

/** What a host stores per document. */
export interface SavedEditorFlags {
  version: 1;
  refs: FlagRef[];
}

/** FNV-1a, 32 bits, as hex: a short fingerprint for comparing opening tags. */
function fingerprint(value: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, '0');
}

const openTag = (node: SvgElementNode, text: string) =>
  fingerprint(text.slice(node.source.start, node.source.openEnd));

function walk(root: SvgElementNode | null, visit: (node: SvgElementNode) => void) {
  if (!root) return;
  const stack = [root];
  while (stack.length > 0) {
    const node = stack.pop()!;
    visit(node);
    for (let i = node.children.length - 1; i >= 0; i--) stack.push(node.children[i]);
  }
}

/** The flags of the elements in `tree` (parsed from `text`) as saveable references. */
export function saveFlags(
  flags: ReadonlyMap<number, EditorFlags>,
  tree: SvgElementNode | null,
  text: string,
): SavedEditorFlags {
  const refs: FlagRef[] = [];
  if (flags.size > 0) {
    walk(tree, (node) => {
      const f = flags.get(node.source.start);
      if (!f || (!f.locked && !f.hidden)) return;
      refs.push({
        offset: node.source.start,
        path: node.id,
        tag: node.tag,
        ...(node.attributes.id ? { domId: node.attributes.id } : {}),
        sig: openTag(node, text),
        locked: f.locked,
        hidden: f.hidden,
      });
    });
  }
  return { version: 1, refs };
}

/** Finds each saved flag's element in the current text; returns flags by source offset. */
export function restoreFlags(
  saved: SavedEditorFlags | null | undefined,
  tree: SvgElementNode | null,
  text: string,
): Map<number, EditorFlags> {
  const out = new Map<number, EditorFlags>();
  if (!saved || saved.version !== 1 || !Array.isArray(saved.refs) || !tree) return out;

  const byOffset = new Map<number, SvgElementNode>();
  const byPath = new Map<string, SvgElementNode>();
  const byDomId = new Map<string, SvgElementNode[]>();
  const bySig = new Map<string, SvgElementNode[]>();
  const sigOf = new Map<SvgElementNode, string>();
  walk(tree, (node) => {
    byOffset.set(node.source.start, node);
    byPath.set(node.id, node);
    const sig = openTag(node, text);
    sigOf.set(node, sig);
    bySig.set(sig, [...(bySig.get(sig) ?? []), node]);
    const domId = node.attributes.id;
    if (domId) byDomId.set(domId, [...(byDomId.get(domId) ?? []), node]);
  });

  const taken = new Set<SvgElementNode>();
  const unique = (nodes: SvgElementNode[] | undefined, tag: string) => {
    const free = (nodes ?? []).filter((n) => n.tag === tag && !taken.has(n));
    return free.length === 1 ? free[0] : null;
  };
  for (const ref of saved.refs) {
    if (!ref || typeof ref.offset !== 'number' || (!ref.locked && !ref.hidden)) continue;
    const atOffset = byOffset.get(ref.offset);
    const atPath = byPath.get(ref.path);
    const node =
      (atOffset && !taken.has(atOffset) && sigOf.get(atOffset) === ref.sig ? atOffset : null) ??
      (ref.domId ? unique(byDomId.get(ref.domId), ref.tag) : null) ??
      unique(bySig.get(ref.sig), ref.tag) ??
      (atPath && !taken.has(atPath) && atPath.tag === ref.tag ? atPath : null);
    if (!node) continue;
    taken.add(node);
    out.set(node.source.start, { locked: !!ref.locked, hidden: !!ref.hidden });
  }
  return out;
}
