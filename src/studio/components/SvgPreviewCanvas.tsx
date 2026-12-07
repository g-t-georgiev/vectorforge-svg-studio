import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Download,
  Frame,
  Image as ImageIcon,
  Maximize2,
  Circle,
  MousePointer2,
  PenTool,
  Slash,
  Square,
  Type,
  Blend,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import type { BooleanOperation } from '../../shared/svgBooleans';
import { ensureSvgNamespaces } from '../../shared/svgPreview';
import type { ElementGesture } from '../../shared/svgTransform';
import type { PreviewBackground, SvgMetrics } from '../../shared/types';
import type { DrawTool } from '../canvas/drawTools';
import { LiveSvgStage, MAX_ZOOM, MIN_ZOOM, type Viewport } from '../canvas/LiveSvgStage';
import { useStudioHost } from '../host';

interface SvgPreviewCanvasProps {
  svg: string;
  filename: string;
  metrics: SvgMetrics;
  /** Selected elements (SvgElementNode.id; shared with the code editor and tree), primary last. */
  selectedIds: readonly string[];
  /** Tag of the primary selected element, for the readout. */
  selectedElementTag: string | null;
  onSelectElements: (ids: string[]) => void;
  /** A finished canvas move/resize/rotate of one or more elements: one edit. */
  onElementGestures: (items: Array<{ id: string; gesture: ElementGesture }>) => void;
  onDeleteElements: (ids: string[]) => void;
  onReorderElements: (ids: string[], direction: -1 | 1) => void;
  onGroup: (ids: string[]) => void;
  onUngroup: (ids: string[]) => void;
  onBoolean: (ids: string[], op: BooleanOperation) => void;
  /** Appends a drawn element (markup) to `parentId`. */
  onInsertElement: (parentId: string, markup: string) => void;
  /** Replaces the characters of a plain <text> typed on the canvas. */
  onSetText: (id: string, value: string) => void;
  /** Gradient tool edits (see LiveSvgStage). */
  onGradientAttributes: (gradientId: string, values: Record<string, string>) => void;
  onStopOffset: (stopId: string, offset: number) => void;
  onCreateGradient: (
    elementId: string,
    prop: 'fill' | 'stroke',
    kind: 'linear' | 'radial',
    geometry: Record<string, number>,
  ) => void;
  /** Editor-only lock and visibility (see useEditorFlags). */
  lockedIds: ReadonlySet<string>;
  hiddenIds: ReadonlySet<string>;
  /** Web: undo/redo through the code editor's history (VS Code handles them itself). */
  onUndo?: () => void;
  onRedo?: () => void;
}

const TOOLS: Array<{ id: DrawTool; label: string; key: string; icon: typeof Square }> = [
  { id: 'select', label: 'Select', key: 'V', icon: MousePointer2 },
  { id: 'rect', label: 'Rectangle', key: 'R', icon: Square },
  { id: 'ellipse', label: 'Ellipse', key: 'E', icon: Circle },
  { id: 'line', label: 'Line', key: 'L', icon: Slash },
  { id: 'pen', label: 'Pen', key: 'P', icon: PenTool },
  { id: 'text', label: 'Text', key: 'T', icon: Type },
  { id: 'gradient', label: 'Gradient', key: 'G', icon: Blend },
];

const TOOL_HINTS: Partial<Record<DrawTool, string>> = {
  rect: 'Drag to draw · Shift: square · Alt: from center',
  ellipse: 'Drag to draw · Shift: circle · Alt: from center',
  line: 'Drag to draw · Shift: 45° steps',
  gradient:
    'Click a shape · drag across it to set the gradient direction (or add one) · drag the ends, or the stops beside the line · Shift: 45° steps',
  text: 'Click to place text, or click text to edit it · Enter finishes · Esc cancels',
  pen: 'Click for corners, drag for curves · click the first point to close · Enter or double-click to finish · Esc cancels',
};

const DEFAULT_VIEWPORT: Viewport = { zoom: 1, pan: { x: 0, y: 0 } };

function formatUnits(value: number): string {
  return Number(value.toFixed(2)).toString();
}

const BG_OPTIONS: Array<{ id: PreviewBackground; label: string }> = [
  { id: 'checker', label: 'Checker' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'blueprint', label: 'Grid' },
];

export function SvgPreviewCanvas({
  svg,
  filename,
  metrics,
  selectedIds,
  selectedElementTag,
  onSelectElements,
  onElementGestures,
  onDeleteElements,
  onReorderElements,
  onGroup,
  onUngroup,
  onBoolean,
  onInsertElement,
  onSetText,
  onGradientAttributes,
  onStopOffset,
  onCreateGradient,
  lockedIds,
  hiddenIds,
  onUndo,
  onRedo,
}: SvgPreviewCanvasProps) {
  const [tool, setTool] = useState<DrawTool>('select');
  const host = useStudioHost();
  const [lastValidSvg, setLastValidSvg] = useState(svg);
  const [viewport, setViewport] = useState<Viewport>(DEFAULT_VIEWPORT);
  const [scale, setScale] = useState(1);
  const [pointer, setPointer] = useState<{ x: number; y: number } | null>(null);
  const [selectionBox, setSelectionBox] = useState<{ width: number; height: number } | null>(null);
  const [bg, setBg] = useState<PreviewBackground>('checker');
  const [showBounds, setShowBounds] = useState(true);

  useEffect(() => {
    if (metrics.valid) {
      setLastValidSvg(svg);
    }
  }, [svg, metrics.valid]);

  const zoomBy = (factor: number) =>
    setViewport((v) => {
      const zoom = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, v.zoom * factor));
      const k = zoom / v.zoom;
      // Zoom around the stage center: the pan scales with the drawing.
      return { zoom, pan: { x: v.pan.x * k, y: v.pan.y * k } };
    });

  const resetViewport = () => setViewport(DEFAULT_VIEWPORT);
  const handleSelectionBox = useCallback(
    (box: { width: number; height: number } | null) => setSelectionBox(box),
    [],
  );

  const handleDownloadSvg = () => {
    const blob = new Blob([lastValidSvg], { type: 'image/svg+xml;charset=utf-8' });
    void host.exportFile({
      data: blob,
      suggestedName: filename.endsWith('.svg') ? filename : `${filename}.svg`,
    });
  };

  const handleExportPng = () => {
    const blob = new Blob([ensureSvgNamespaces(lastValidSvg)], {
      type: 'image/svg+xml;charset=utf-8',
    });
    const url = URL.createObjectURL(blob);
    const img = new Image();
    img.onload = () => {
      const naturalW = img.naturalWidth || 512;
      const naturalH = img.naturalHeight || 512;
      // 2x export; tiny icons are upscaled so the longer side is at least 240px.
      // A single factor for both sides keeps the aspect ratio.
      const scale = 2 * Math.max(1, 240 / Math.max(naturalW, naturalH));
      const w = Math.round(naturalW * scale);
      const h = Math.round(naturalH * scale);
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(img, 0, 0, w, h);
        canvas.toBlob((pngBlob) => {
          if (!pngBlob) return;
          void host.exportFile({
            data: pngBlob,
            suggestedName: filename.replace(/\.svg$/i, '') + '@2x.png',
          });
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const canvasBgClass =
    bg === 'checker'
      ? 'vf-checkerboard'
      : bg === 'light'
        ? 'bg-white'
        : bg === 'dark'
          ? 'bg-[#090d12]'
          : 'vf-blueprint';

  return (
    <div className="@container flex flex-col h-full min-h-0 bg-vf-stage">
      {/* Preview Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <label className="@xl:hidden">
            <span className="sr-only">Canvas background</span>
            <select
              value={bg}
              onChange={(e) => setBg(e.target.value as PreviewBackground)}
              className="h-6 px-1 text-[11px] rounded border border-vf-control-border bg-vf-input text-vf-fg cursor-pointer"
            >
              {BG_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {opt.label}
                </option>
              ))}
            </select>
          </label>
          <div className="hidden @xl:flex items-center rounded border border-vf-control-border bg-vf-surface p-0.5">
            {BG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBg(opt.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  bg === opt.id
                    ? 'bg-vf-accent text-vf-accent-fg'
                    : 'text-vf-muted hover:text-vf-fg'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowBounds((b) => !b)}
            title="Show SVG bounds"
            aria-pressed={showBounds}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBounds
                ? 'border-vf-accent/40 bg-vf-accent/10 text-vf-accent-text'
                : 'border-transparent text-vf-muted hover:bg-vf-hover'
            }`}
          >
            <Frame className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">Bounds</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => zoomBy(1 / 1.25)}
            aria-label="Zoom out"
            className="p-1 text-vf-muted hover:text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetViewport}
            title="Scale of one document unit. Click to fit."
            className="px-2 py-0.5 text-xs font-mono tabular-nums text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            {Math.round(scale * 100)}%
          </button>
          <button
            type="button"
            onClick={() => zoomBy(1.25)}
            aria-label="Zoom in"
            className="p-1 text-vf-muted hover:text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetViewport}
            aria-label="Fit to canvas"
            className="p-1 text-vf-muted hover:text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-vf-control-border mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={handleExportPng}
            title="Export PNG at 2x"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">PNG 2x</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            title="Export SVG copy"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden @2xl:inline">SVG</span>
          </button>
        </div>
      </div>

      {/* Stale render warning when XML currently has syntax errors */}
      {!metrics.valid && (
        <div className="shrink-0 px-3 py-1.5 bg-vf-warning/10 border-b border-vf-warning/30 text-vf-warning text-xs flex items-center gap-2">
          <AlertCircle className="w-3.5 h-3.5 shrink-0" />
          <span>Showing last valid SVG frame while XML syntax error is resolved.</span>
        </div>
      )}

      {/* Live, selectable drawing */}
      <div className="relative flex-1 min-h-0 flex">
        <LiveSvgStage
          svg={lastValidSvg}
          className={canvasBgClass}
          showBounds={showBounds}
          viewport={viewport}
          onViewportChange={setViewport}
          selectedIds={selectedIds}
          onSelect={onSelectElements}
          onGesture={onElementGestures}
          onDelete={onDeleteElements}
          onReorder={onReorderElements}
          onGroup={onGroup}
          onUngroup={onUngroup}
          onBoolean={onBoolean}
          tool={tool}
          onToolChange={setTool}
          onInsert={onInsertElement}
          onSetText={onSetText}
          onGradientAttributes={onGradientAttributes}
          onStopOffset={onStopOffset}
          onCreateGradient={onCreateGradient}
          lockedIds={lockedIds}
          hiddenIds={hiddenIds}
          onUndo={onUndo}
          onRedo={onRedo}
          onPointerUserPoint={setPointer}
          onSelectionBox={handleSelectionBox}
          onScaleChange={setScale}
        />

        {/* Tool rail */}
        <div
          role="toolbar"
          aria-label="Drawing tools"
          aria-orientation="vertical"
          className="absolute top-3 left-3 flex flex-col gap-0.5 p-0.5 rounded-md border border-vf-border bg-vf-surface/90 shadow-sm"
        >
          {TOOLS.map(({ id, label, key, icon: Icon }) => (
            <button
              key={id}
              type="button"
              aria-pressed={tool === id}
              title={`${label} (${key})`}
              aria-label={label}
              onClick={() => setTool(id)}
              className={`p-1.5 rounded cursor-pointer transition-colors ${
                tool === id
                  ? 'bg-vf-accent text-vf-accent-fg'
                  : 'text-vf-muted hover:text-vf-fg hover:bg-vf-hover'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
            </button>
          ))}
        </div>
        {TOOL_HINTS[tool] && (
          <div className="absolute top-3 left-14 right-3 flex pointer-events-none">
            <span className="max-w-full truncate px-2.5 py-1 rounded bg-vf-surface/90 border border-vf-border text-[11px] text-vf-muted">
              {TOOL_HINTS[tool]}
            </span>
          </div>
        )}

        {/* Quiet corner readout */}
        <div className="absolute bottom-3 left-3 max-w-[calc(100%-1.5rem)] px-2.5 py-1 rounded bg-vf-surface/85 border border-vf-border text-[11px] font-mono tabular-nums text-vf-muted pointer-events-none flex items-center gap-2 overflow-hidden whitespace-nowrap">
          {selectedIds.length > 1 || selectedElementTag ? (
            <span className="text-vf-accent-text">
              {selectedIds.length > 1
                ? `${selectedIds.length} elements`
                : `<${selectedElementTag}>`}
              {selectionBox &&
                ` ${formatUnits(selectionBox.width)} × ${formatUnits(selectionBox.height)}`}
            </span>
          ) : (
            <span>{metrics.viewBox ? `viewBox ${metrics.viewBox}` : 'No viewBox'}</span>
          )}
          {pointer && (
            <>
              <span aria-hidden="true">·</span>
              <span>
                x {formatUnits(pointer.x)}, y {formatUnits(pointer.y)}
              </span>
            </>
          )}
          <span aria-hidden="true" className="hidden @sm:inline">
            ·
          </span>
          <span className="hidden @sm:inline">{metrics.elementCount} nodes</span>
        </div>
      </div>
    </div>
  );
}
