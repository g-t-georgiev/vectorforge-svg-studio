import { useMemo } from 'react';
import { ArrowRight, Check } from 'lucide-react';
import { computeLineDiff, sanitizeSvgForPreview } from '../shared/svgOptimizer';
import type { SvgMetrics } from '../shared/types';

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
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0D1117]">
      {/* Diff Header */}
      <div className="h-10 shrink-0 px-4 border-b border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
          <span>Original: {originalMetrics.bytes.toLocaleString()} B</span>
          <ArrowRight className="w-3.5 h-3.5 text-slate-400" />
          <span className="font-semibold text-emerald-600 dark:text-emerald-400">
            Optimized: {optimizedMetrics.bytes.toLocaleString()} B
          </span>
          <span aria-hidden="true">·</span>
          <span>-{percentSaved}%</span>
        </div>

        <button
          type="button"
          onClick={onApplyOptimized}
          disabled={!hasChanges}
          className="inline-flex items-center gap-1.5 px-3 py-1 text-xs font-semibold rounded bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white transition-colors whitespace-nowrap shrink-0 cursor-pointer"
        >
          <Check className="w-3.5 h-3.5" />
          Apply Optimization
        </button>
      </div>

      {/* Visual Before/After Strip */}
      <div className="grid grid-cols-2 border-b border-slate-200 dark:border-[#262C36] shrink-0 h-48">
        <div className="p-3 border-r border-slate-200 dark:border-[#262C36] flex flex-col items-center justify-center svg-checkerboard-light dark:svg-checkerboard-dark relative overflow-hidden">
          <span className="absolute top-2 left-2.5 text-[11px] font-medium text-slate-600 dark:text-slate-300 bg-white/85 dark:bg-[#0D1117]/85 px-2 py-0.5 rounded border border-slate-200/70 dark:border-[#262C36]">
            Original Render
          </span>
          <div
            className="max-h-36 max-w-full [&>svg]:max-h-36 [&>svg]:w-auto"
            dangerouslySetInnerHTML={{ __html: sanitizeSvgForPreview(originalSvg) }}
          />
        </div>

        <div className="p-3 flex flex-col items-center justify-center svg-checkerboard-light dark:svg-checkerboard-dark relative overflow-hidden">
          <span className="absolute top-2 left-2.5 text-[11px] font-medium text-emerald-700 dark:text-emerald-300 bg-white/85 dark:bg-[#0D1117]/85 px-2 py-0.5 rounded border border-emerald-500/30">
            Optimized Render
          </span>
          <div
            className="max-h-36 max-w-full [&>svg]:max-h-36 [&>svg]:w-auto"
            dangerouslySetInnerHTML={{ __html: sanitizeSvgForPreview(optimizedSvg) }}
          />
        </div>
      </div>

      {/* Line-by-Line XML Diff */}
      <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.6]">
        {!hasChanges ? (
          <div className="p-8 text-center text-sm text-slate-500 dark:text-slate-400">
            Active XML already matches current optimization settings.
          </div>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {diffLines.map((line, index) => {
                const rowBg =
                  line.type === 'add'
                    ? 'bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
                    : line.type === 'remove'
                      ? 'bg-red-500/10 text-red-800 dark:text-red-200'
                      : 'text-slate-600 dark:text-slate-400';

                const marker = line.type === 'add' ? '+' : line.type === 'remove' ? '-' : ' ';

                return (
                  <tr key={index} className={rowBg}>
                    <td className="w-10 px-2 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums border-r border-slate-200/60 dark:border-[#262C36]/60">
                      {line.lineNumberOld ?? ''}
                    </td>
                    <td className="w-10 px-2 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums border-r border-slate-200/60 dark:border-[#262C36]/60">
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
