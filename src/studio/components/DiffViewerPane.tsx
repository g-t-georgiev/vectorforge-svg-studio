import { useMemo } from "react";
import { computeLineDiff, formatSvgXml } from "../../shared/svgOptimizer";
import { svgToDataUri } from "../../shared/svgPreview";
import type { SvgMetrics } from "../../shared/types";
import { savedText } from "./OptimizePanel";

interface DiffViewerPaneProps {
  originalSvg: string;
  optimizedSvg: string;
  originalMetrics: SvgMetrics;
  optimizedMetrics: SvgMetrics;
  /** Left out while the inspector's Optimize tab shows the same button. */
  onApply?: () => void;
}

/** The optimizer's result next to the original: both drawings, and what changed in the code. */
export function DiffViewerPane({
  originalSvg,
  optimizedSvg,
  originalMetrics,
  optimizedMetrics,
  onApply,
}: DiffViewerPaneProps) {
  // The optimizer writes few, very long lines. Both sides are formatted the same way, so the
  // diff shows what changed inside the elements instead of every line of the file.
  const diffLines = useMemo(
    () => computeLineDiff(formatSvgXml(originalSvg, 2), formatSvgXml(optimizedSvg, 2)),
    [originalSvg, optimizedSvg],
  );
  const hasChanges = originalSvg !== optimizedSvg;
  const onlyWhitespace = diffLines.every((line) => line.type === "equal");

  const drawing = (label: string, svg: string) => (
    <figure className="relative p-3 flex items-center justify-center vf-checkerboard overflow-hidden">
      <figcaption className="absolute top-2 left-2.5 px-1.5 py-0.5 rounded text-[11px] font-medium text-vf-fg bg-vf-surface/85">
        {label}
      </figcaption>
      <img
        src={svgToDataUri(svg)}
        alt={`${label} drawing`}
        className="block max-h-24 @2xl:max-h-36 max-w-full w-auto"
      />
    </figure>
  );

  return (
    <div className="@container flex flex-col h-full min-h-0 bg-vf-surface">
      <div className="h-10 shrink-0 px-4 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-4 text-xs">
        <span className="truncate tabular-nums text-vf-muted">
          <span className="mr-1 font-semibold text-vf-fg">
            {optimizedMetrics.bytes.toLocaleString()} B
          </span>
          {savedText(originalMetrics, optimizedMetrics)}
        </span>
        {onApply && (
          <button
            type="button"
            onClick={onApply}
            disabled={!hasChanges}
            className="px-3 py-1 font-semibold rounded bg-vf-accent hover:bg-vf-accent-hover disabled:opacity-45 text-vf-accent-fg transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            Apply optimization
          </button>
        )}
      </div>

      <div className="grid grid-cols-2 divide-x divide-vf-border border-b border-vf-border shrink-0 h-32 @2xl:h-48">
        {drawing("Original", originalSvg)}
        {drawing("Optimized", optimizedSvg)}
      </div>

      <div className="flex-1 min-h-0 overflow-auto font-mono text-[12px] leading-[1.6]">
        {onlyWhitespace ? (
          <p className="p-8 text-center text-sm font-sans text-vf-muted">
            {hasChanges ? "Only whitespace changes." : "Nothing to optimize."}
          </p>
        ) : (
          <table className="w-full border-collapse">
            <tbody>
              {diffLines.map((line, index) => (
                <tr
                  key={index}
                  className={
                    line.type === "add"
                      ? "bg-vf-success/10 text-vf-fg"
                      : line.type === "remove"
                        ? "bg-vf-danger/10 text-vf-fg"
                        : "text-vf-muted"
                  }
                >
                  <td className="w-8 text-center align-top select-none font-semibold">
                    {line.type === "add" ? "+" : line.type === "remove" ? "-" : ""}
                  </td>
                  <td className="pr-3 whitespace-pre-wrap break-all">{line.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}
