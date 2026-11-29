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
import { downloadBlob } from '../shared/download';
import { ensureSvgNamespaces, svgToDataUri } from '../shared/svgPreview';
import type { PreviewBackground, SvgMetrics } from '../shared/types';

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
    downloadBlob(blob, filename.endsWith('.svg') ? filename : `${filename}.svg`);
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
          downloadBlob(pngBlob, filename.replace(/\.svg$/i, '') + '@2x.png');
        }, 'image/png');
      }
      URL.revokeObjectURL(url);
    };
    img.src = url;
  };

  const canvasBgClass =
    bg === 'checker'
      ? 'svg-checkerboard-light dark:svg-checkerboard-dark'
      : bg === 'light'
        ? 'bg-white'
        : bg === 'dark'
          ? 'bg-[#090D12]'
          : 'svg-blueprint-bg';

  return (
    <div className="flex flex-col h-full min-h-0 bg-slate-50 dark:bg-[#0B0F14]">
      {/* Preview Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] flex items-center justify-between gap-3 overflow-x-auto">
        <div className="flex items-center gap-1.5 shrink-0">
          <div className="flex items-center rounded border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#0D1117] p-0.5">
            {BG_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setBg(opt.id)}
                className={`px-2 py-0.5 text-[11px] font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  bg === opt.id
                    ? 'bg-blue-600 text-white'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <button
            type="button"
            onClick={() => setShowBounds((b) => !b)}
            aria-pressed={showBounds}
            className={`inline-flex items-center gap-1 px-2 py-1 text-xs font-medium rounded border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              showBounds
                ? 'border-blue-500/40 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                : 'border-transparent text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800'
            }`}
          >
            <Frame className="w-3.5 h-3.5" />
            Bounds
          </button>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.2, Number((z - 0.25).toFixed(2))))}
            aria-label="Zoom out"
            className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            <ZoomOut className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetViewport}
            title="Reset zoom and pan"
            className="px-2 py-0.5 text-xs font-mono tabular-nums text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(8, Number((z + 0.25).toFixed(2))))}
            aria-label="Zoom in"
            className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            <ZoomIn className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={resetViewport}
            aria-label="Fit to canvas"
            className="p-1 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded cursor-pointer"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>

          <span className="w-px h-4 bg-slate-200 dark:bg-[#2B323D] mx-1" aria-hidden="true" />

          <button
            type="button"
            onClick={handleExportPng}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ImageIcon className="w-3.5 h-3.5" />
            PNG 2x
          </button>
          <button
            type="button"
            onClick={handleDownloadSvg}
            className="inline-flex items-center gap-1 px-2 py-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            SVG
          </button>
        </div>
      </div>

      {/* Stale render warning when XML currently has syntax errors */}
      {!metrics.valid && (
        <div className="shrink-0 px-3 py-1.5 bg-amber-50 dark:bg-amber-950/40 border-b border-amber-200 dark:border-amber-900/60 text-amber-800 dark:text-amber-300 text-xs flex items-center gap-2">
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
              showBounds ? 'outline-1 outline-dashed outline-blue-500/60' : ''
            }`}
          >
            <img
              src={previewSrc}
              alt={`Preview of ${filename}`}
              draggable={false}
              className="block max-w-[460px] max-h-[420px]"
            />
          </div>
        </div>

        {/* Quiet Corner Canvas Readout */}
        <div className="absolute bottom-3 left-3 px-2.5 py-1 rounded bg-white/85 dark:bg-[#0D1117]/85 border border-slate-200/80 dark:border-[#262C36] text-[11px] font-mono tabular-nums text-slate-600 dark:text-slate-400 pointer-events-none flex items-center gap-2">
          <span>{metrics.viewBox ? `viewBox ${metrics.viewBox}` : 'No viewBox'}</span>
          <span aria-hidden="true">·</span>
          <span>{metrics.elementCount} nodes</span>
          <span aria-hidden="true">·</span>
          <span>{metrics.pathCount} paths</span>
        </div>
      </div>
    </div>
  );
}
