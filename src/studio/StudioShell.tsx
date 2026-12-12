import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  Code2,
  Columns2,
  Eye,
  GitCompareArrows,
  PanelRightClose,
  PanelRightOpen,
  BookOpen,
} from 'lucide-react';
import {
  insertChildChange,
  isHidden,
  setHiddenChanges,
  setPropertyChanges,
  moveElementChanges,
  siblingOf,
  type DropPosition,
} from '../shared/svgDocumentEdits';
import {
  findElementAtOffset,
  findElementById,
  removeAttributeChange,
  setAttributeChange,
} from '../shared/svgSource';
import { booleanBlocker, booleanChanges, type BooleanOperation } from '../shared/svgBooleans';
import { analyzeSvgMetrics, formatSvgXml, optimizeSvg } from '../shared/svgOptimizer';
import { gestureChanges, type ElementGesture } from '../shared/svgTransform';
import {
  deleteElementsChanges,
  groupChanges,
  normalizeSelection,
  parentOf,
  reorderElementsChanges,
  toggleInSelection,
  ungroupBlocker,
  ungroupChanges,
} from '../shared/svgSelectionEdits';
import {
  addStopChanges,
  createGradientChanges,
  gradientAttributeChanges,
  gradientUsers,
  indexByDomId,
  listGradients,
  removeStopChanges,
  resolveGradient,
  setStopChanges,
  type GradientKind,
  type PaintProperty,
} from '../shared/svgGradients';
import { lineEndingView } from '../shared/lineEndings';
import { readTextContent, setTextContentChanges } from '../shared/svgText';
import { applyTextChanges, diffText, mapOffset, type TextChange } from '../shared/textChanges';
import {
  DEFAULT_OPTIMIZATION_OPTIONS,
  type EditorLayoutMode,
  type OptimizationOptions,
  type SvgElementNode,
} from '../shared/types';
import { DiffViewerPane } from './components/DiffViewerPane';
import type { GradientActions } from './components/GradientEditor';
import { Inspector, type InspectorTab } from './components/Inspector';
import { SvgPreviewCanvas } from './components/SvgPreviewCanvas';
import { XmlCodeEditor, type EditorCommands, type RevealRequest } from './components/XmlCodeEditor';
import { useStudioHost } from './host';
import { ManualPanel } from './manual/ManualPanel';
import { readManualMemory, writeManualMemory } from './manual/manualState';
import { useEditorFlags, type SavedEditorFlags } from './useEditorFlags';
import { useElementSize } from './useElementSize';

/**
 * `full`: the web companion, where the studio owns the window.
 * `compact`: the VS Code webview, which usually gets an editor group; denser chrome and
 * the inspector starts hidden. Both variants also adapt to their measured width.
 */
export type StudioVariant = 'full' | 'compact';

/** UI state a host may persist (VS Code keeps it with the webview's getState/setState). */
export interface StudioUiState {
  layoutMode: EditorLayoutMode;
  inspectorOpen: boolean;
  splitPercent: number;
  inspectorTab?: InspectorTab;
  options: OptimizationOptions;
}

export interface StudioShellProps {
  variant: StudioVariant;
  /** Identity of the open document; per-document state resets when it changes. */
  documentKey: string;
  filename: string;
  /** The document as the host keeps it, with its own line endings (`\r\n`, mixed). */
  text: string;
  /**
   * Every document change arrives here as TextChanges against `text`: typing, Format XML,
   * applying or reverting an optimization. Hosts apply them as range edits. Line breaks
   * the studio inserts take the document's own line ending.
   */
  onEdit: (changes: readonly TextChange[]) => void;
  initialUiState?: Partial<StudioUiState>;
  onUiStateChange?: (state: StudioUiState) => void;
  /**
   * Lock and canvas-only hide saved for this document (VS Code: workspace storage), read
   * when the document opens. The studio reports changes through onEditorFlagsChange.
   */
  initialEditorFlags?: SavedEditorFlags | null;
  onEditorFlagsChange?: (flags: SavedEditorFlags) => void;
  /** Host controls at the start of the toolbar (web: document tabs; VS Code: file name). */
  toolbarStart?: ReactNode;
  /** Host controls before the inspector toggle (web: theme switch; VS Code: open as text). */
  toolbarEnd?: ReactNode;
}

const LAYOUT_MODES = [
  { id: 'split', label: 'Split', icon: Columns2 },
  { id: 'code', label: 'Code', icon: Code2 },
  { id: 'preview', label: 'Preview', icon: Eye },
  { id: 'diff', label: 'Diff', icon: GitCompareArrows },
] as const;

/** Below this width the split stacks code above preview. */
const STACK_BELOW_PX = 640;
/** From this width the inspector docks beside the workspace; below it, it overlays. */
const DOCK_INSPECTOR_FROM_PX = 900;

export function StudioShell({
  variant,
  documentKey,
  filename,
  text: sourceText,
  onEdit: hostEdit,
  initialUiState,
  onUiStateChange,
  initialEditorFlags,
  onEditorFlagsChange,
  toolbarStart,
  toolbarEnd,
}: StudioShellProps) {
  const [layoutMode, setLayoutMode] = useState<EditorLayoutMode>(
    initialUiState?.layoutMode ?? 'split',
  );
  // Open by default only where it docks; as an overlay it would cover the editor on load.
  const [inspectorOpen, setInspectorOpen] = useState(
    () =>
      initialUiState?.inspectorOpen ??
      (variant === 'full' && window.innerWidth >= DOCK_INSPECTOR_FROM_PX),
  );
  const [splitPercent, setSplitPercent] = useState(initialUiState?.splitPercent ?? 48);
  const [options, setOptions] = useState<OptimizationOptions>(
    initialUiState?.options ?? DEFAULT_OPTIMIZATION_OPTIONS,
  );
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  // The manual remembers, per document and browser session, whether it was open and where
  // the reader was, so closing it to try something and reopening lands in the same place.
  // Derived during render (not in an effect) so that switching documents never shows the
  // panel for the new document before its own remembered state is read.
  const [manualState, setManualState] = useState(() => ({
    documentKey,
    open: readManualMemory(documentKey).open,
  }));
  if (manualState.documentKey !== documentKey) {
    setManualState({ documentKey, open: readManualMemory(documentKey).open });
  }
  const manualOpen =
    manualState.documentKey === documentKey ? manualState.open : readManualMemory(documentKey).open;
  const manualButtonRef = useRef<HTMLButtonElement>(null);
  const setManual = (open: boolean) => {
    setManualState({ documentKey, open });
    writeManualMemory(documentKey, { ...readManualMemory(documentKey), open });
    if (!open) manualButtonRef.current?.focus();
  };
  const handleManualPosition = useCallback(
    (scrollTop: number, anchorId: string | null) =>
      writeManualMemory(documentKey, { open: true, scrollTop, anchorId }),
    [documentKey],
  );

  const [inspectorTab, setInspectorTab] = useState<InspectorTab>(
    initialUiState?.inspectorTab ?? 'layers',
  );
  /**
   * Selected elements (SvgElementNode.id), from the canvas, the inspector or the code
   * cursor. The last one is the primary selection: the code editor reveals it and the
   * single-element tools (handles, point editing, Properties) act on it when it is alone.
   */
  const [selectedIds, setSelectedIdsState] = useState<string[]>([]);
  const setSelectedIds = useCallback(
    (ids: readonly string[]) => setSelectedIdsState(normalizeSelection(ids)),
    [],
  );
  const setSelectedElementId = useCallback(
    (id: string | null) => setSelectedIds(id ? [id] : []),
    [setSelectedIds],
  );
  const [reveal, setReveal] = useState<RevealRequest | null>(null);
  const host = useStudioHost();
  const editorCommands = useRef<EditorCommands | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{ documentKey: string; svg: string } | null>(
    null,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(rootRef);
  const stacked = width > 0 && width < STACK_BELOW_PX;
  const inspectorDocked = width === 0 || width >= DOCK_INSPECTOR_FROM_PX;

  useEffect(() => {
    setSelectedElementId(null);
    setReveal(null);
  }, [documentKey, setSelectedElementId]);

  useEffect(() => {
    onUiStateChange?.({ layoutMode, inspectorOpen, splitPercent, options, inspectorTab });
  }, [onUiStateChange, layoutMode, inspectorOpen, splitPercent, options, inspectorTab]);

  // CodeMirror holds every line break as one `\n`, so the whole studio works on that form
  // of the document and its offsets match the code editor's. Edits are mapped back onto
  // the host's text (with `\r\n` or mixed line endings) in `onEdit` below.
  const text = useMemo(() => lineEndingView(sourceText).text, [sourceText]);
  // The host's text including edits sent since the host last rendered (keystrokes can
  // arrive faster), so every edit is mapped against the text it was made on.
  const source = useRef({ prop: sourceText, current: sourceText });
  if (source.current.prop !== sourceText)
    source.current = { prop: sourceText, current: sourceText };

  // The optimizer is pure TypeScript and runs locally in both hosts, so results always
  // match the current text and options.
  const analysis = useMemo(() => optimizeSvg(text, options), [text, options]);

  // Lock and editor-only visibility: never written to the file, carried through edits.
  const { lockedIds, hiddenIds, toggleFlag, noteEdit } = useEditorFlags(
    documentKey,
    text,
    analysis.tree,
    { initial: initialEditorFlags, onChange: onEditorFlagsChange },
  );

  /** Every edit goes through here, so editor flags follow their elements. */
  const onEdit = useCallback(
    (changes: readonly TextChange[], relocate?: (offset: number) => number | null | undefined) => {
      noteEdit(changes, relocate);
      const toSource = lineEndingView(source.current.current).toSource(changes);
      source.current.current = applyTextChanges(source.current.current, toSource);
      hostEdit(toSource);
    },
    [noteEdit, hostEdit],
  );

  /** Whole-text producers (format, optimize, revert) still reach hosts as one range edit. */
  const replaceText = (next: string) => {
    const change = diffText(text, next);
    if (change) onEdit([change]);
  };

  const handleFormatXml = () => replaceText(formatSvgXml(text, 2));

  const selectedElements = useMemo(
    () =>
      selectedIds
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null),
    [analysis.tree, selectedIds],
  );
  const selectedElement =
    selectedElements.length > 0 ? selectedElements[selectedElements.length - 1] : null;

  /**
   * Selects elements from the canvas or the tree: the code editor selects and reveals the
   * primary one's opening tag. (A selection made in the code editor arrives via
   * handleCursorChange.)
   */
  const selectElements = useCallback(
    (ids: readonly string[]) => {
      const next = normalizeSelection(ids);
      setSelectedIds(next);
      const primary = next.length > 0 ? next[next.length - 1] : null;
      const node = primary ? findElementById(analysis.tree, primary) : null;
      if (node) {
        setReveal({ from: node.source.start, to: node.source.openEnd, nonce: Date.now() });
      }
    },
    [analysis.tree, setSelectedIds],
  );
  const selectElement = useCallback(
    (id: string | null) => selectElements(id ? [id] : []),
    [selectElements],
  );

  /**
   * Canvas gestures become one TextChange list, so each is one undo step, also when it
   * moves, resizes or rotates several elements.
   */
  const handleElementGestures = useCallback(
    (items: ReadonlyArray<{ id: string; gesture: ElementGesture }>) => {
      const changes = items.flatMap(({ id, gesture }) => {
        const node = findElementById(analysis.tree, id);
        return node ? gestureChanges(node, text, gesture) : [];
      });
      if (changes.length > 0) onEdit(changes);
    },
    [analysis.tree, text, onEdit],
  );

  /**
   * Moves an element before/after another or into a group (Layers drag-and-drop, and
   * reordering, which is a move past the neighbouring sibling). Selection and editor
   * flags follow the moved element and its descendants.
   */
  const handleMoveElement = useCallback(
    (id: string, targetId: string, position: DropPosition) => {
      const node = findElementById(analysis.tree, id);
      const target = findElementById(analysis.tree, targetId);
      if (!node || !target) return;
      const moved = moveElementChanges(node, target, position, text);
      if (!moved) return;
      const nextTree = analyzeSvgMetrics(applyTextChanges(text, moved.changes)).tree;
      const newNode = findElementAtOffset(nextTree, moved.newStart);
      // Flags inside the moved subtree: same relative path under the element's new id.
      const oldOffsets = new Map<number, string>();
      const collect = (n: SvgElementNode) => {
        oldOffsets.set(n.source.start, n.id.slice(node.id.length));
        n.children.forEach(collect);
      };
      collect(node);
      onEdit(moved.changes, (offset) => {
        const suffix = oldOffsets.get(offset);
        if (suffix === undefined) return undefined;
        const relocated = newNode ? findElementById(nextTree, newNode.id + suffix) : null;
        return relocated ? relocated.source.start : null;
      });
      if (newNode) setSelectedElementId(newNode.id);
    },
    [analysis.tree, text, onEdit, setSelectedElementId],
  );

  /** Moves the element one step back (-1) or forward (+1) among its siblings. */
  const handleReorder = useCallback(
    (id: string, direction: -1 | 1) => {
      const node = findElementById(analysis.tree, id);
      const sibling = node ? siblingOf(analysis.tree, node, direction) : null;
      if (node && sibling) handleMoveElement(id, sibling.id, direction < 0 ? 'before' : 'after');
    },
    [analysis.tree, handleMoveElement],
  );

  /** Reorders the selection one step; several elements move as blocks, keeping their order. */
  const handleReorderMany = useCallback(
    (ids: readonly string[], direction: -1 | 1) => {
      if (ids.length === 1) return handleReorder(ids[0], direction);
      const nodes = ids
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null);
      const parentNode = (n: SvgElementNode) => {
        const p = parentOf(n.id);
        return p ? findElementById(analysis.tree, p) : null;
      };
      const result = reorderElementsChanges(parentNode, nodes, direction, text);
      if (!result) return;
      const nextTree = analyzeSvgMetrics(applyTextChanges(text, result.changes)).tree;
      // Editor flags inside a neighbor that moved past the selection go with it.
      const relocations = new Map<number, number>();
      for (const { node, newStart } of result.neighbors) {
        const moved = findElementAtOffset(nextTree, newStart);
        if (!moved) continue;
        const visit = (n: SvgElementNode) => {
          const relocated = findElementById(nextTree, moved.id + n.id.slice(node.id.length));
          if (relocated) relocations.set(n.source.start, relocated.source.start);
          n.children.forEach(visit);
        };
        visit(node);
      }
      onEdit(result.changes, (offset) => relocations.get(offset));
      // The selected elements did not move in the text; find their new ids.
      setSelectedIds(
        nodes.flatMap((n) => {
          const at = mapOffset(result.changes, n.source.start);
          const found = at === null ? null : findElementAtOffset(nextTree, at);
          return found ? [found.id] : [];
        }),
      );
    },
    [analysis.tree, text, onEdit, handleReorder, setSelectedIds],
  );

  /** Wraps the selected siblings in a new group and selects it (Ctrl/Cmd+G). */
  const handleGroup = useCallback(
    (ids: readonly string[]) => {
      const nodes = ids
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null);
      const result = groupChanges(nodes, text);
      if (!result) return;
      const nextTree = analyzeSvgMetrics(applyTextChanges(text, result.changes)).tree;
      const sorted = [...nodes].sort((a, b) => a.source.start - b.source.start);
      // Editor flags follow the grouped elements to their new place inside the group.
      const relocations = new Map<number, number>();
      sorted.forEach((node, i) => {
        const visit = (n: SvgElementNode) => {
          const id = `${result.groupId}.${i}${n.id.slice(node.id.length)}`;
          const relocated = findElementById(nextTree, id);
          if (relocated) relocations.set(n.source.start, relocated.source.start);
          n.children.forEach(visit);
        };
        visit(node);
      });
      onEdit(result.changes, (offset) => relocations.get(offset));
      selectElements([result.groupId]);
    },
    [analysis.tree, text, onEdit, selectElements],
  );

  /** Replaces the selected groups with their contents and selects those (Ctrl/Cmd+Shift+G). */
  const handleUngroup = useCallback(
    (ids: readonly string[]) => {
      const groups = normalizeSelection(ids)
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null && n.tag === 'g');
      const changes: TextChange[] = [];
      const children: SvgElementNode[] = [];
      for (const group of groups) {
        const result = ungroupChanges(group, text);
        if (!result) continue;
        changes.push(...result.changes);
        children.push(...group.children);
      }
      if (changes.length === 0) return;
      const nextTree = analyzeSvgMetrics(applyTextChanges(text, changes)).tree;
      onEdit(changes);
      selectElements(
        children.flatMap((child) => {
          const at = mapOffset(changes, child.source.start);
          const found = at === null ? null : findElementAtOffset(nextTree, at);
          return found ? [found.id] : [];
        }),
      );
    },
    [analysis.tree, text, onEdit, selectElements],
  );

  /**
   * Combines the selected shapes (union, subtract, intersect, exclude) into the
   * bottom-most one and selects the result. Does nothing when they cannot be combined;
   * the Selection panel says why.
   */
  const handleBoolean = useCallback(
    (ids: readonly string[], op: BooleanOperation) => {
      const nodes = ids
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null);
      const result = booleanChanges(nodes, text, op);
      if ('error' in result) return;
      onEdit(result.changes);
      selectElements([result.resultId]);
    },
    [analysis.tree, text, onEdit, selectElements],
  );

  /** Appends a drawn element to `parentId` and selects it. */
  const handleInsertElement = useCallback(
    (parentId: string, markup: string) => {
      const parent = findElementById(analysis.tree, parentId);
      if (!parent) return;
      const { change, childId } = insertChildChange(parent, text, markup);
      onEdit([change]);
      setSelectedElementId(childId);
    },
    [analysis.tree, text, onEdit, setSelectedElementId],
  );

  /**
   * Applies an edit that may insert elements before the selected ones (a new `<defs>`),
   * keeping the selection on the same elements.
   */
  const editKeepingSelection = (changes: TextChange[]) => {
    if (changes.length === 0) return;
    const nextTree = analyzeSvgMetrics(applyTextChanges(text, changes)).tree;
    onEdit(changes);
    selectElements(
      selectedElements.flatMap((node) => {
        const at = mapOffset(changes, node.source.start);
        const found = at === null ? null : findElementAtOffset(nextTree, at);
        return found ? [found.id] : [];
      }),
    );
  };

  const gradientIndex = useMemo(() => indexByDomId(analysis.tree), [analysis.tree]);
  const gradientList = useMemo(() => listGradients(analysis.tree), [analysis.tree]);
  const resolveById = (domId: string) => resolveGradient((id) => gradientIndex.get(id), domId);

  /** Creates a gradient for an element's fill or stroke (optionally with canvas geometry). */
  const handleCreateGradient = (
    elementId: string,
    prop: PaintProperty,
    kind: GradientKind,
    geometry?: Record<string, number>,
  ) => {
    const element = findElementById(analysis.tree, elementId);
    if (!element || !analysis.tree) return;
    editKeepingSelection(
      createGradientChanges(analysis.tree, element, text, prop, kind, geometry).changes,
    );
  };

  const gradientActions: GradientActions = {
    list: gradientList,
    resolve: resolveById,
    users: (domId) => gradientUsers(analysis.tree, domId).length,
    onCreate: (prop, kind) => {
      if (selectedElement) handleCreateGradient(selectedElement.id, prop, kind);
    },
    onStop: (stop, patch) => {
      const changes = setStopChanges(stop, text, patch);
      if (changes.length > 0) onEdit(changes);
    },
    onAddStop: (gradient, offset) => onEdit(addStopChanges(gradient, text, offset)),
    onRemoveStop: (stop) => onEdit(removeStopChanges(stop, text)),
  };

  /** A finished drag of gradient handles on the canvas: attributes of one gradient. */
  const handleGradientAttributes = (gradientId: string, values: Record<string, string>) => {
    const node = findElementById(analysis.tree, gradientId);
    const changes = node ? gradientAttributeChanges(node, values) : [];
    if (changes.length > 0) onEdit(changes);
  };

  /** A stop dragged along the gradient on the canvas. */
  const handleStopOffset = (stopId: string, offset: number) => {
    const node = findElementById(analysis.tree, stopId);
    const changes = node ? setStopChanges(node, text, { offset }) : [];
    if (changes.length > 0) onEdit(changes);
  };

  const handleSetText = (id: string, value: string) => {
    const node = findElementById(analysis.tree, id);
    const changes = node ? setTextContentChanges(node, text, value) : null;
    if (changes && changes.length > 0) onEdit(changes);
  };

  const handleSetProperty = (prop: string, value: string | null) => {
    if (!selectedElement) return;
    const changes = setPropertyChanges(selectedElement, text, prop, value);
    if (changes.length > 0) onEdit(changes);
  };

  const handleSetAttribute = (name: string, value: string | null) => {
    if (!selectedElement) return;
    if (value === null) {
      const removed = removeAttributeChange(selectedElement, name, text);
      if (removed) onEdit([removed]);
    } else if (selectedElement.attributes[name] !== value) {
      onEdit([setAttributeChange(selectedElement, name, value)]);
    }
  };

  const handleDeleteElements = useCallback(
    (ids: readonly string[]) => {
      const nodes = ids
        .map((id) => findElementById(analysis.tree, id))
        .filter((n): n is SvgElementNode => n !== null);
      const changes = deleteElementsChanges(nodes, text);
      if (changes.length === 0) return;
      setSelectedElementId(null);
      onEdit(changes);
    },
    [analysis.tree, text, onEdit, setSelectedElementId],
  );

  const handleCursorChange = useCallback(
    (offset: number) => {
      setSelectedElementId(findElementAtOffset(analysis.tree, offset)?.id ?? null);
    },
    [analysis.tree, setSelectedElementId],
  );

  const canApply = analysis.originalMetrics.valid && analysis.optimizedSvg !== text;
  const handleApplyOptimization = () => {
    if (!canApply) return;
    setUndoSnapshot({ documentKey, svg: text });
    replaceText(analysis.optimizedSvg);
  };

  const canRevert = undoSnapshot?.documentKey === documentKey;
  const handleRevertOptimization = () => {
    if (!undoSnapshot || !canRevert) return;
    replaceText(undoSnapshot.svg);
    setUndoSnapshot(null);
  };

  const onSashPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    setIsDraggingSplit(true);
  };
  const onSashPointerMove = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      if (!isDraggingSplit) return;
      const rect = splitContainerRef.current?.getBoundingClientRect();
      if (!rect) return;
      const raw = stacked
        ? ((e.clientY - rect.top) / rect.height) * 100
        : ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.min(78, Math.max(22, raw)));
    },
    [isDraggingSplit, stacked],
  );
  const onSashPointerUp = () => setIsDraggingSplit(false);

  // Overlay inspector closes on Escape.
  useEffect(() => {
    if (!inspectorOpen || inspectorDocked) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setInspectorOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [inspectorOpen, inspectorDocked]);

  const editor = (
    <XmlCodeEditor
      documentKey={documentKey}
      value={text}
      onEdit={onEdit}
      validationError={analysis.originalMetrics.error}
      onFormat={handleFormatXml}
      reveal={reveal}
      onCursorChange={handleCursorChange}
      // In VS Code, undo/redo belongs to the TextDocument.
      undoHistory={host.kind === 'web'}
      commandsRef={editorCommands}
    />
  );
  const preview = (
    <SvgPreviewCanvas
      svg={text}
      filename={filename}
      metrics={analysis.originalMetrics}
      selectedIds={selectedIds}
      selectedElementTag={selectedElement?.tag ?? null}
      onSelectElements={selectElements}
      onElementGestures={handleElementGestures}
      onDeleteElements={handleDeleteElements}
      onReorderElements={handleReorderMany}
      onGroup={handleGroup}
      onUngroup={handleUngroup}
      onBoolean={handleBoolean}
      onInsertElement={handleInsertElement}
      onSetText={handleSetText}
      onGradientAttributes={handleGradientAttributes}
      onStopOffset={handleStopOffset}
      onCreateGradient={handleCreateGradient}
      // In VS Code, undo/redo already reach the TextDocument from anywhere.
      onUndo={host.kind === 'web' ? () => editorCommands.current?.undo() : undefined}
      onRedo={host.kind === 'web' ? () => editorCommands.current?.redo() : undefined}
      lockedIds={lockedIds}
      hiddenIds={hiddenIds}
    />
  );

  const compact = variant === 'compact';

  return (
    <div
      ref={rootRef}
      data-variant={variant}
      className="vf-studio @container flex-1 min-h-0 flex flex-col bg-vf-app text-vf-fg"
    >
      {/* Toolbar: host controls, layout switcher, inspector toggle */}
      <div
        className={`${compact ? 'h-9' : 'h-11'} shrink-0 border-b border-vf-border bg-vf-chrome px-2 @2xl:px-3 flex items-center justify-between gap-3 overflow-x-auto`}
      >
        <div className="flex items-center gap-1 min-w-0">{toolbarStart}</div>

        <div className="flex items-center gap-1.5 @2xl:gap-2 shrink-0">
          <div
            className="flex items-center p-0.5 rounded-md border border-vf-control-border bg-vf-input"
            role="tablist"
            aria-label="Editor layout mode"
          >
            {LAYOUT_MODES.map((mode) => {
              const Icon = mode.icon;
              const active = layoutMode === mode.id;
              return (
                <button
                  key={mode.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  title={mode.label}
                  onClick={() => setLayoutMode(mode.id)}
                  className={`inline-flex items-center gap-1.5 px-2 @3xl:px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    active ? 'bg-vf-accent text-vf-accent-fg' : 'text-vf-muted hover:text-vf-fg'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden @3xl:inline">{mode.label}</span>
                </button>
              );
            })}
          </div>

          {toolbarEnd}

          <button
            ref={manualButtonRef}
            type="button"
            onClick={() => setManual(!manualOpen)}
            aria-pressed={manualOpen}
            aria-label={manualOpen ? 'Close the manual' : 'Open the manual'}
            title={manualOpen ? 'Close the manual' : 'Manual: how everything works'}
            className="inline-flex items-center gap-1.5 px-2 @2xl:px-2.5 py-1.5 text-xs font-medium rounded border border-vf-control-border bg-vf-input text-vf-fg hover:bg-vf-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <BookOpen className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">Manual</span>
          </button>

          <button
            type="button"
            onClick={() => setInspectorOpen((o) => !o)}
            aria-pressed={inspectorOpen}
            aria-label={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            title={inspectorOpen ? 'Hide inspector' : 'Show inspector'}
            className="inline-flex items-center gap-1.5 px-2 @2xl:px-2.5 py-1.5 text-xs font-medium rounded border border-vf-control-border bg-vf-input text-vf-fg hover:bg-vf-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {inspectorOpen ? (
              <PanelRightClose className="w-3.5 h-3.5" />
            ) : (
              <PanelRightOpen className="w-3.5 h-3.5" />
            )}
            <span className="hidden @2xl:inline">Inspector</span>
          </button>
        </div>
      </div>

      {/* Workspace: panes plus docked or overlaid inspector */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {manualOpen && (
          <ManualPanel
            // A new document starts from its own remembered position.
            key={documentKey}
            host={host.kind}
            initialScrollTop={readManualMemory(documentKey).scrollTop}
            onPositionChange={handleManualPosition}
            onClose={() => setManual(false)}
          />
        )}
        <div
          ref={splitContainerRef}
          className={`flex-1 min-w-0 min-h-0 flex overflow-hidden ${stacked ? 'flex-col' : 'flex-row'}`}
        >
          {/*
            The editor and canvas stay mounted in every layout (hidden when not shown), so
            the editor's undo history and the canvas viewport survive layout switches.
          */}
          <div
            style={
              layoutMode === 'split'
                ? stacked
                  ? { height: `${splitPercent}%` }
                  : { width: `${splitPercent}%` }
                : undefined
            }
            className={
              layoutMode === 'split'
                ? 'flex flex-col min-w-0 min-h-0 shrink-0'
                : layoutMode === 'code'
                  ? 'flex-1 flex flex-col min-w-0 min-h-0'
                  : 'hidden'
            }
          >
            {editor}
          </div>

          {layoutMode === 'split' && (
            <div
              role="separator"
              aria-orientation={stacked ? 'horizontal' : 'vertical'}
              aria-label="Resize XML editor and preview panes"
              onPointerDown={onSashPointerDown}
              onPointerMove={onSashPointerMove}
              onPointerUp={onSashPointerUp}
              onPointerCancel={onSashPointerUp}
              className={`shrink-0 touch-none transition-colors ${
                stacked ? 'h-1 cursor-row-resize' : 'w-1 cursor-col-resize'
              } ${isDraggingSplit ? 'bg-vf-accent' : 'bg-vf-border hover:bg-vf-accent/70'}`}
            />
          )}

          <div
            className={
              layoutMode === 'split' || layoutMode === 'preview'
                ? 'flex-1 min-w-0 min-h-0'
                : 'hidden'
            }
          >
            {preview}
          </div>

          {layoutMode === 'diff' && (
            <div className="flex-1 min-w-0 min-h-0">
              <DiffViewerPane
                originalSvg={text}
                optimizedSvg={analysis.optimizedSvg}
                originalMetrics={analysis.originalMetrics}
                optimizedMetrics={analysis.optimizedMetrics}
                onApplyOptimized={handleApplyOptimization}
              />
            </div>
          )}
        </div>

        {inspectorOpen && (
          <div
            className={
              inspectorDocked
                ? `${compact ? 'w-72' : 'w-80'} shrink-0 border-l border-vf-border min-h-0`
                : 'absolute inset-y-0 right-0 z-20 w-[min(20rem,88%)] border-l border-vf-border shadow-2xl min-h-0'
            }
          >
            <Inspector
              tab={inspectorTab}
              onTabChange={setInspectorTab}
              elementCount={analysis.originalMetrics.elementCount}
              tree={analysis.tree}
              selected={selectedElement}
              selectedNodes={selectedElements}
              layers={{
                selectedIds,
                onSelect: (node, toggle) => {
                  if (toggle) {
                    selectElements(toggleInSelection(selectedIds, node.id));
                  } else {
                    selectElement(node.id);
                  }
                  if (layoutMode === 'diff') setLayoutMode('split');
                },
                lockedIds,
                hiddenIds,
                onToggleFlag: (node, flag) => toggleFlag(node.id, flag),
                onToggleFileHidden: (node) => onEdit(setHiddenChanges(node, text, !isHidden(node))),
                onMove: (node, direction) => handleReorder(node.id, direction),
                onDropMove: (node, target, position) =>
                  handleMoveElement(node.id, target.id, position),
              }}
              properties={{
                onSetProperty: handleSetProperty,
                onSetAttribute: handleSetAttribute,
                onDelete: () => handleDeleteElements(selectedIds),
                textContent:
                  selectedElement?.tag === 'text' ? readTextContent(selectedElement, text) : null,
                onSetText: (value) => selectedElement && handleSetText(selectedElement.id, value),
                gradients: gradientActions,
              }}
              selection={{
                onSetPropertyAll: (prop, value) => {
                  const changes = selectedElements.flatMap((node) =>
                    setPropertyChanges(node, text, prop, value),
                  );
                  if (changes.length > 0) onEdit(changes);
                },
                onGroup: () => handleGroup(selectedIds),
                onUngroup: () => handleUngroup(selectedIds),
                onBoolean: (op) => handleBoolean(selectedIds, op),
                booleanBlocker: () => booleanBlocker(selectedElements),
                onDelete: () => handleDeleteElements(selectedIds),
                ungroupBlocker: (node) => ungroupBlocker(node, text),
              }}
              optimize={{
                options,
                onChangeOptions: setOptions,
                passes: analysis.passes,
                originalMetrics: analysis.originalMetrics,
                optimizedMetrics: analysis.optimizedMetrics,
                canApply,
                canRevert,
                onApply: handleApplyOptimization,
                onRevert: handleRevertOptimization,
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
