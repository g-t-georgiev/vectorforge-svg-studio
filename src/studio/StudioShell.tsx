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
import { analyzeSvgMetrics, formatSvgXml, optimizeSvg } from '../shared/svgOptimizer';
import { deleteElementChange, gestureChanges, type ElementGesture } from '../shared/svgTransform';
import { applyTextChanges, diffText, type TextChange } from '../shared/textChanges';
import {
  DEFAULT_OPTIMIZATION_OPTIONS,
  type EditorLayoutMode,
  type OptimizationOptions,
  type SvgElementNode,
} from '../shared/types';
import { DiffViewerPane } from './components/DiffViewerPane';
import { Inspector, type InspectorTab } from './components/Inspector';
import { SvgPreviewCanvas } from './components/SvgPreviewCanvas';
import { XmlCodeEditor, type EditorCommands, type RevealRequest } from './components/XmlCodeEditor';
import { useStudioHost } from './host';
import { ManualPanel } from './manual/ManualPanel';
import { readManualMemory, writeManualMemory } from './manual/manualState';
import { useEditorFlags } from './useEditorFlags';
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
  text: string;
  /**
   * Every document change arrives here as TextChanges against `text`: typing, Format XML,
   * applying or reverting an optimization. Hosts apply them as range edits.
   */
  onEdit: (changes: readonly TextChange[]) => void;
  initialUiState?: Partial<StudioUiState>;
  onUiStateChange?: (state: StudioUiState) => void;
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
  text,
  onEdit: hostEdit,
  initialUiState,
  onUiStateChange,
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
  /** Element selected in the inspector or under the code cursor (SvgElementNode.id). */
  const [selectedElementId, setSelectedElementId] = useState<string | null>(null);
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
  }, [documentKey]);

  useEffect(() => {
    onUiStateChange?.({ layoutMode, inspectorOpen, splitPercent, options, inspectorTab });
  }, [onUiStateChange, layoutMode, inspectorOpen, splitPercent, options, inspectorTab]);

  // The optimizer is pure TypeScript and runs locally in both hosts, so results always
  // match the current text and options.
  const analysis = useMemo(() => optimizeSvg(text, options), [text, options]);

  // Lock and editor-only visibility: never written to the file, carried through edits.
  const { lockedIds, hiddenIds, toggleFlag, noteEdit } = useEditorFlags(
    documentKey,
    text,
    analysis.tree,
  );

  /** Every edit goes through here, so editor flags follow their elements. */
  const onEdit = useCallback(
    (changes: readonly TextChange[], relocate?: (offset: number) => number | null | undefined) => {
      noteEdit(changes, relocate);
      hostEdit(changes);
    },
    [noteEdit, hostEdit],
  );

  /** Whole-text producers (format, optimize, revert) still reach hosts as one range edit. */
  const replaceText = (next: string) => {
    const change = diffText(text, next);
    if (change) onEdit([change]);
  };

  const handleFormatXml = () => replaceText(formatSvgXml(text, 2));

  const selectedElement = useMemo(
    () => (selectedElementId ? findElementById(analysis.tree, selectedElementId) : null),
    [analysis.tree, selectedElementId],
  );

  /**
   * Selects an element from the canvas or the tree: the code editor selects and reveals
   * its opening tag. (A selection made in the code editor arrives via handleCursorChange.)
   */
  const selectElement = useCallback(
    (id: string | null) => {
      setSelectedElementId(id);
      const node = id ? findElementById(analysis.tree, id) : null;
      if (node) {
        setReveal({ from: node.source.start, to: node.source.openEnd, nonce: Date.now() });
      }
    },
    [analysis.tree],
  );

  /** Canvas gestures become one TextChange list each, so each is one undo step. */
  const handleElementGesture = useCallback(
    (id: string, gesture: ElementGesture) => {
      const node = findElementById(analysis.tree, id);
      if (!node) return;
      const changes = gestureChanges(node, text, gesture);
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
    [analysis.tree, text, onEdit],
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

  /** Appends a drawn element to `parentId` and selects it. */
  const handleInsertElement = useCallback(
    (parentId: string, markup: string) => {
      const parent = findElementById(analysis.tree, parentId);
      if (!parent) return;
      const { change, childId } = insertChildChange(parent, text, markup);
      onEdit([change]);
      setSelectedElementId(childId);
    },
    [analysis.tree, text, onEdit],
  );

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

  const handleDeleteElement = useCallback(
    (id: string) => {
      const node = findElementById(analysis.tree, id);
      if (!node) return;
      setSelectedElementId(null);
      onEdit([deleteElementChange(node, text)]);
    },
    [analysis.tree, text, onEdit],
  );

  const handleCursorChange = useCallback(
    (offset: number) => {
      setSelectedElementId(findElementAtOffset(analysis.tree, offset)?.id ?? null);
    },
    [analysis.tree],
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
      selectedElementId={selectedElementId}
      selectedElementTag={selectedElement?.tag ?? null}
      onSelectElement={selectElement}
      onElementGesture={handleElementGesture}
      onDeleteElement={handleDeleteElement}
      onReorderElement={handleReorder}
      onInsertElement={handleInsertElement}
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
              layers={{
                onSelect: (node) => {
                  selectElement(node.id);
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
                onDelete: () => selectedElement && handleDeleteElement(selectedElement.id),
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
