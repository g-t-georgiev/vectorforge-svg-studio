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
} from 'lucide-react';
import { formatSvgXml, optimizeSvg } from '../shared/svgOptimizer';
import {
  DEFAULT_OPTIMIZATION_OPTIONS,
  type EditorLayoutMode,
  type OptimizationOptions,
} from '../shared/types';
import { DiffViewerPane } from './components/DiffViewerPane';
import { OptimizerInspector } from './components/OptimizerInspector';
import { SvgPreviewCanvas } from './components/SvgPreviewCanvas';
import { XmlCodeEditor } from './components/XmlCodeEditor';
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
  options: OptimizationOptions;
}

export interface StudioShellProps {
  variant: StudioVariant;
  /** Identity of the open document; per-document state resets when it changes. */
  documentKey: string;
  filename: string;
  text: string;
  onChangeText: (next: string) => void;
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
  onChangeText,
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
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{ documentKey: string; svg: string } | null>(
    null,
  );

  const rootRef = useRef<HTMLDivElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);
  const { width } = useElementSize(rootRef);
  const stacked = width > 0 && width < STACK_BELOW_PX;
  const inspectorDocked = width === 0 || width >= DOCK_INSPECTOR_FROM_PX;

  useEffect(() => {
    setHighlightedLine(null);
  }, [documentKey]);

  useEffect(() => {
    onUiStateChange?.({ layoutMode, inspectorOpen, splitPercent, options });
  }, [onUiStateChange, layoutMode, inspectorOpen, splitPercent, options]);

  // The optimizer is pure TypeScript and runs locally in both hosts, so results always
  // match the current text and options.
  const analysis = useMemo(() => optimizeSvg(text, options), [text, options]);

  const handleFormatXml = () => onChangeText(formatSvgXml(text, 2));

  const canApply = analysis.originalMetrics.valid && analysis.optimizedSvg !== text;
  const handleApplyOptimization = () => {
    if (!canApply) return;
    setUndoSnapshot({ documentKey, svg: text });
    onChangeText(analysis.optimizedSvg);
  };

  const canRevert = undoSnapshot?.documentKey === documentKey;
  const handleRevertOptimization = () => {
    if (!undoSnapshot || !canRevert) return;
    onChangeText(undoSnapshot.svg);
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
      value={text}
      onChange={onChangeText}
      validationError={analysis.originalMetrics.error}
      onFormat={handleFormatXml}
      highlightedLine={highlightedLine}
    />
  );
  const preview = (
    <SvgPreviewCanvas svg={text} filename={filename} metrics={analysis.originalMetrics} />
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
        <div
          ref={splitContainerRef}
          className={`flex-1 min-w-0 min-h-0 flex overflow-hidden ${stacked ? 'flex-col' : 'flex-row'}`}
        >
          {layoutMode === 'split' && (
            <>
              <div
                style={stacked ? { height: `${splitPercent}%` } : { width: `${splitPercent}%` }}
                className="flex flex-col min-w-0 min-h-0 shrink-0"
              >
                {editor}
              </div>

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

              <div className="flex-1 min-w-0 min-h-0">{preview}</div>
            </>
          )}

          {layoutMode === 'code' && <div className="flex-1 min-w-0 min-h-0">{editor}</div>}

          {layoutMode === 'preview' && <div className="flex-1 min-w-0 min-h-0">{preview}</div>}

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
            <OptimizerInspector
              options={options}
              onChangeOptions={setOptions}
              passes={analysis.passes}
              originalMetrics={analysis.originalMetrics}
              optimizedMetrics={analysis.optimizedMetrics}
              canApply={canApply}
              canRevert={canRevert}
              onApply={handleApplyOptimization}
              onRevert={handleRevertOptimization}
              tree={analysis.tree}
              onSelectElementLine={(line) => {
                setHighlightedLine(line);
                if (layoutMode === 'preview' || layoutMode === 'diff') setLayoutMode('split');
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}
