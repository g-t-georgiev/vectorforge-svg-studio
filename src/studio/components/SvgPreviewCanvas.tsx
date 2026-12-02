import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Download,
  Frame,
  Image as ImageIcon,
  Maximize2,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { ensureSvgNamespaces, svgToDataUri } from '../../shared/svgPreview';
import type { PreviewBackground, SvgMetrics } from '../../shared/types';
import { useStudioHost } from '../host';

interface SvgPreviewCanvasProps {
  svg: string;
  filename: string;
  metrics: SvgMetrics;
}

const BG_OPTIONS: Array<{ id: PreviewBackground; label: string }> = [
  { id: 'checker', label: 'Checker' },
  { id: 'light', label: 'Light' },
  { id: 'dark', label: 'Dark' },
  { id: 'blueprint', label: 'Grid' },
];

export function SvgPreviewCanvas({ svg, filename, metrics }: SvgPreviewCanvasProps) {
  const host = useStudioHost();
  const [lastValidSvg, setLastValidSvg] = useState(svg);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isPanning, setIsPanning] = useState(false);
  const [bg, setBg] = useState<PreviewBackground>('checker');
  const [showBounds, setShowBounds] = useState(true);

  const panStartRef = useRef({ x: 0, y: 0, panX: 0, panY: 0 });
  const stageRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (metrics.valid) {
      setLastValidSvg(svg);
    }
  }, [svg, metrics.valid]);

  const previewSrc = useMemo(() => svgToDataUri(lastValidSvg), [lastValidSvg]);

  // React registers wheel listeners as passive, which ignores preventDefault() and lets
  // the page scroll while zooming. Attach a non-passive native listener instead.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.12 : 0.89;
      setZoom((z) => Math.min(8, Math.max(0.2, Number((z * factor).toFixed(2)))));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, []);

  const handleMouseDown = (e: React.MouseEvent) => {
    if (e.button !== 0) return;
    setIsPanning(true);
    panStartRef.current = {
      x: e.clientX,
      y: e.clientY,
      panX: pan.x,
      panY: pan.y,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!isPanning) return;
    setPan({
      x: panStartRef.current.panX + (e.clientX - panStartRef.current.x),
      y: panStartRef.current.panY + (e.clientY - panStartRef.current.y),
    });
  };

  const stopPanning = () => setIsPanning(false);

  const resetViewport = () => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  };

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
          <label className="@md:hidden">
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
          <div className="hidden @md:flex items-center rounded border border-vf-control-border bg-vf-surface p-0.5">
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
            <span className="hidden @lg:inline">Bounds</span>
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.25).toFixed(2))))}
            aria-label="Zoom out"
            className="p-1 text-vf-muted hover:text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetViewport}
            title="Reset zoom and pan"
            className="px-2 py-0.5 text-xs font-mono tabular-nums text-vf-fg hover:bg-vf-hover rounded cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))))}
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
            <span className="hidden @lg:inline">PNG 2x</span>
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            title="Export SVG copy"
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span className="hidden @lg:inline">SVG</span>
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

      {/* Interactive Pan/Zoom Stage */}
      <div
        ref={stageRef}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={stopPanning}
        onMouseLeave={stopPanning}
        className={`relative flex-1 min-h-0 overflow-hidden flex items-center justify-center select-none ${canvasBgClass} ${
          isPanning ? 'cursor-grabbing' : 'cursor-grab'
        }`}
      >
        <div
          style={{
            transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom})`,
          }}
          className="transition-transform duration-75 ease-out flex items-center justify-center"
        >
          <div
            className={`relative flex items-center justify-center ${
              showBounds ? 'outline-1 outline-dashed outline-vf-accent-text/60' : ''
            }`}
          >
            <img
              src={previewSrc}
              alt={`Preview of ${filename}`}
              draggable={false}
              className="block max-w-[min(460px,80cqw)] max-h-[420px]"
            />
          </div>
        </div>

        {/* Quiet Corner Canvas Readout */}
        <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-vf-surface/85 border border-vf-border text-[11px] font-mono tabular-nums text-vf-muted pointer-events-none flex items-center gap-2">
          <span>{metrics.viewBox ? `viewBox ${metrics.viewBox}` : 'No viewBox'}</span>
          <span aria-hidden="true">·</span>
          <span>{metrics.elementCount} nodes</span>
          <span aria-hidden="true" className="hidden @sm:inline">
            ·
          </span>
          <span className="hidden @sm:inline">{metrics.pathCount} paths</span>
        </div>
      </div>
    </div>
  );
}
