import { useMemo } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { computeLineDiff } from '../../shared/svgOptimizer';
import { svgToDataUri } from '../../shared/svgPreview';
import type { SvgMetrics } from '../../shared/types';

interface DiffViewerPaneProps {
  originalSvg: string;
  optimizedSvg: string;
  originalMetrics: SvgMetrics;
  optimizedMetrics: SvgMetrics;
  onApplyOptimized: () => void;
}

export function DiffViewerPane({
  originalSvg,
  optimizedSvg,
  originalMetrics,
  optimizedMetrics,
  onApplyOptimized,
}: DiffViewerPaneProps) {
  const diffLines = useMemo(
    () => computeLineDiff(originalSvg, optimizedSvg),
    [originalSvg, optimizedSvg],
  );

  const bytesSaved = Math.max(0, originalMetrics.bytes - optimizedMetrics.bytes);
  const percentSaved =
    originalMetrics.bytes > 0 ? ((bytesSaved / originalMetrics.bytes) * 100).toFixed(1) : '0.0';

  const hasChanges = originalSvg !== optimizedSvg;

  return (
    <div className="@container flex flex-col h-full min-h-0 bg-vf-surface">
      {/* Diff Header */}
      <div className="h-10 shrink-0 px-4 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-vf-muted font-mono tabular-nums">
          <span>
            <span className="hidden @lg:inline">Original: </span>
            {originalMetrics.bytes.toLocaleString()} B
          </span>
          <ArrowRight className="w-3.5 h-3.5 text-vf-subtle" />
          <span className="font-semibold text-vf-success">
            <span className="hidden @lg:inline">Optimized: </span>
            {optimizedMetrics.bytes.toLocaleString()} B
          </span>
          <span aria-hidden="true">·</span>
          <span>-{percentSaved}%</span>
        </div>

        <button
          type="button"
          onClick={onApplyOptimized}
          disabled={!hasChanges}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-vf-accent hover:bg-vf-accent-hover disabled:opacity-45 text-vf-accent-fg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          <span className="hidden @md:inline">Apply Optimization</span>
          <span className="@md:hidden">Apply</span>
        </button>
      </div>

      {/* Visual Before/After Strip */}
      <div className="grid grid-cols-2 border-b border-vf-border shrink-0 h-32 @2xl:h-48">
        <div className="p-3 border-r border-vf-border flex flex-col items-center justify-center vf-checkerboard relative overflow-hidden">
          <span className="absolute top-2 left-2.5 text-[11px] font-medium text-vf-muted bg-vf-surface/85 px-2 py-0.5 rounded border border-vf-border">
            Original Render
          </span>
          <img
            src={svgToDataUri(originalSvg)}
            alt="Original render"
            className="block max-h-24 @2xl:max-h-36 max-w-full w-auto"
          />
        </div>

        <div className="p-3 flex flex-col items-center justify-center vf-checkerboard relative overflow-hidden">
          <span className="absolute top-2 left-2.5 text-[11px] font-medium text-vf-success bg-vf-surface/85 px-2 py-0.5 rounded border border-vf-success/30">
            Optimized Render
          </span>
          <img
            src={svgToDataUri(optimizedSvg)}
            alt="Optimized render"
            className="block max-h-24 @2xl:max-h-36 max-w-full w-auto"
          />
        </div>
      </div>

      {/* Line-by-Line XML Diff */}
      <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.6]">
        {!hasChanges ? (
          <div className="p-8 text-center text-sm text-vf-muted">
            Active XML already matches current optimization settings.
          </div>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {diffLines.map((line, index) => {
                const rowBg =
                  line.type === 'add'
                    ? 'bg-vf-success/10 text-vf-fg'
                    : line.type === 'remove'
                      ? 'bg-vf-danger/10 text-vf-fg'
                      : 'text-vf-muted';

                const marker = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';

                return (
                  <tr key={index} className={rowBg}>
                    <td className="w-10 px-2 text-right select-none text-vf-subtle tabular-nums border-r border-vf-border/60">
                      {line.lineNumberOld ?? ''}
                    </td>
                    <td className="w-10 px-2 text-right select-none text-vf-subtle tabular-nums border-r border-vf-border/60">
                      {line.lineNumberNew ?? ''}
                    </td>
                    <td className="w-6 text-center select-none font-semibold">{marker}</td>
                    <td className="px-3 whitespace-pre-wrap break-all">{line.text}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
