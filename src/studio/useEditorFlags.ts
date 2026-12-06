import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { findElementById } from '../shared/svgSource';
import { applyTextChanges, diffText, mapOffset, type TextChange } from '../shared/textChanges';
import {
  restoreFlags,
  saveFlags,
  type EditorFlags,
  type SavedEditorFlags,
} from '../shared/editorFlagRefs';
import type { SvgElementNode } from '../shared/types';

export type { EditorFlags, SavedEditorFlags };

export type EditorFlagName = keyof EditorFlags;

/** Maps a flag's offset through an edit; may return null when the element is gone. */
export type Relocate = (offset: number) => number | null;

/**
 * Lock and editor-only visibility per element, for the open document.
 *
 * Element ids are positions in the tree and shift whenever siblings are added, removed or
 * reordered, so flags are kept by the element's source offset instead and carried through
 * every edit: through the edit's TextChanges when the studio made it, and through a
 * minimal diff when the text changed elsewhere (VS Code undo, git, another editor).
 *
 * A host that keeps flags between sessions passes the saved ones for the document in
 * `initial` (read when the document opens) and stores what `onChange` reports.
 */
export function useEditorFlags(
  documentKey: string,
  text: string,
  tree: SvgElementNode | null,
  persistence?: {
    initial?: SavedEditorFlags | null;
    onChange?: (saved: SavedEditorFlags) => void;
  },
) {
  const [flags, setFlags] = useState<ReadonlyMap<number, EditorFlags>>(() => new Map());
  /** The text the flag offsets currently refer to. */
  const baseTextRef = useRef(text);
  const initialRef = useRef(persistence?.initial);
  initialRef.current = persistence?.initial;
  const onChangeRef = useRef(persistence?.onChange);
  onChangeRef.current = persistence?.onChange;

  const remap = useCallback((relocate: Relocate) => {
    setFlags((prev) => {
      const next = new Map<number, EditorFlags>();
      for (const [offset, value] of prev) {
        const moved = relocate(offset);
        if (moved !== null) next.set(moved, value);
      }
      return next;
    });
  }, []);

  /** The last refs reported (or restored), to report only real changes. */
  const savedJsonRef = useRef('');
  /** Reports the pending change now; set while one waits. */
  const flushRef = useRef<(() => void) | null>(null);

  /** Set while the saved flags wait for the document to parse. */
  const restorePendingRef = useRef(true);

  const restore = (tree: SvgElementNode, text: string) => {
    restorePendingRef.current = false;
    const restored = restoreFlags(initialRef.current, tree, text);
    setFlags(restored);
    savedJsonRef.current = JSON.stringify(saveFlags(restored, tree, text));
  };

  useEffect(() => {
    setFlags(new Map());
    baseTextRef.current = text;
    restorePendingRef.current = true;
    if (tree) restore(tree, text);
    // A pending change belongs to this document: report it before another one opens.
    return () => flushRef.current?.();
    // Only a new document resets the flags.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentKey]);

  // Report changes (toggles, and offsets moved by edits) once the text has settled.
  useEffect(() => {
    // The flags refer to text the tree has not caught up with yet.
    if (text !== baseTextRef.current) return;
    // Without a tree (the text does not parse) the flags cannot be described: keep what
    // was saved, and restore it once the document parses.
    if (!tree) return;
    if (restorePendingRef.current) {
      restore(tree, text);
      return;
    }
    const flush = () => {
      flushRef.current = null;
      window.clearTimeout(timer);
      const saved = saveFlags(flags, tree, text);
      const json = JSON.stringify(saved);
      if (json === savedJsonRef.current) return;
      savedJsonRef.current = json;
      onChangeRef.current?.(saved);
    };
    const timer = window.setTimeout(flush, 300);
    flushRef.current = flush;
    return () => {
      window.clearTimeout(timer);
      if (flushRef.current === flush) flushRef.current = null;
    };
  }, [flags, tree, text]);

  /**
   * Call with every edit the studio makes. `relocate` overrides the mapping for offsets it
   * handles (a moved element and its descendants), returning undefined for the rest.
   */
  const noteEdit = useCallback(
    (changes: readonly TextChange[], relocate?: (offset: number) => number | null | undefined) => {
      remap((offset) => {
        const special = relocate?.(offset);
        return special !== undefined ? special : mapOffset(changes, offset);
      });
      baseTextRef.current = applyTextChanges(baseTextRef.current, changes);
    },
    [remap],
  );

  // Text that changed without passing through noteEdit.
  useEffect(() => {
    if (text === baseTextRef.current) return;
    const change = diffText(baseTextRef.current, text);
    baseTextRef.current = text;
    if (change) remap((offset) => mapOffset([change], offset));
  }, [text, remap]);

  const { lockedIds, hiddenIds } = useMemo(() => {
    const locked = new Set<string>();
    const hidden = new Set<string>();
    if (flags.size > 0 && tree) {
      const walk = (node: SvgElementNode) => {
        const f = flags.get(node.source.start);
        if (f?.locked) locked.add(node.id);
        if (f?.hidden) hidden.add(node.id);
        node.children.forEach(walk);
      };
      walk(tree);
    }
    return { lockedIds: locked, hiddenIds: hidden };
  }, [flags, tree]);

  const toggleFlag = useCallback(
    (id: string, name: EditorFlagName) => {
      const node = findElementById(tree, id);
      if (!node) return;
      setFlags((prev) => {
        const next = new Map(prev);
        const current = next.get(node.source.start) ?? { locked: false, hidden: false };
        const updated = { ...current, [name]: !current[name] };
        if (updated.locked || updated.hidden) next.set(node.source.start, updated);
        else next.delete(node.source.start);
        return next;
      });
    },
    [tree],
  );

  return { lockedIds, hiddenIds, toggleFlag, noteEdit };
}

/** Whether `id` or one of its ancestors is in `ids`. */
export function hasFlagInChain(ids: ReadonlySet<string>, id: string | null): boolean {
  if (!id || ids.size === 0) return false;
  let current: string | null = id;
  while (current) {
    if (ids.has(current)) return true;
    const dot = current.lastIndexOf('.');
    current = dot === -1 ? null : current.slice(0, dot);
  }
  return false;
}
