import { RotateCcw } from "lucide-react";
import {
  MAX_FLOAT_PRECISION,
  type OptimizationOptions,
  type OptimizationPassResult,
  type SvgMetrics,
} from "../../shared/types";
import { Segmented } from "./Segmented";

export interface OptimizePanelProps {
  options: OptimizationOptions;
  onChangeOptions: (next: OptimizationOptions) => void;
  passes: OptimizationPassResult[];
  originalMetrics: SvgMetrics;
  optimizedMetrics: SvgMetrics;
  canApply: boolean;
  canRevert: boolean;
  onApply: () => void;
  onRevert: () => void;
}

/** How the optimized size compares, such as "48.0% smaller than 1,979 B". */
export function savedText(original: SvgMetrics, optimized: SvgMetrics): string {
  const saved = original.bytes - optimized.bytes;
  if (saved <= 0) return "nothing to save";
  const percent = ((saved / original.bytes) * 100).toFixed(1);
  return `${percent}% smaller than ${original.bytes.toLocaleString()} B`;
}

type Preset = "safe" | "balanced" | "aggressive";

const PRESETS: Record<Preset, OptimizationOptions> = {
  safe: {
    removeCommentsAndDoctype: true,
    stripEditorMetadata: true,
    removeHiddenAndEmpty: true,
    collapseRedundantGroups: false,
    roundNumericPrecision: false,
    floatPrecision: 3,
    minifyPathData: false,
    minifyWhitespaceAndStyles: false,
    preferViewBox: false,
  },
  balanced: {
    removeCommentsAndDoctype: true,
    stripEditorMetadata: true,
    removeHiddenAndEmpty: true,
    collapseRedundantGroups: true,
    roundNumericPrecision: true,
    floatPrecision: 2,
    minifyPathData: true,
    minifyWhitespaceAndStyles: true,
    preferViewBox: false,
  },
  aggressive: {
    removeCommentsAndDoctype: true,
    stripEditorMetadata: true,
    removeHiddenAndEmpty: true,
    collapseRedundantGroups: true,
    roundNumericPrecision: true,
    floatPrecision: 1,
    minifyPathData: true,
    minifyWhitespaceAndStyles: true,
    preferViewBox: true,
  },
};

const PRESET_ITEMS = [
  { id: "safe", label: "Safe" },
  { id: "balanced", label: "Balanced" },
  { id: "aggressive", label: "Aggressive" },
] as const;

/** The preset these options are, or null when they were changed by hand. */
function presetOf(options: OptimizationOptions): Preset | null {
  const keys = Object.keys(PRESETS.safe) as (keyof OptimizationOptions)[];
  const match = PRESET_ITEMS.find(({ id }) =>
    keys.every(
      (key) =>
        PRESETS[id][key] === options[key] ||
        // The number of decimals does nothing while rounding is off.
        (key === "floatPrecision" && !options.roundNumericPrecision),
    ),
  );
  return match?.id ?? null;
}

/** Optimizer presets, passes with per-pass savings, and Apply/Revert. */
export function OptimizePanel({
  options,
  onChangeOptions,
  passes,
  originalMetrics,
  optimizedMetrics,
  canApply,
  canRevert,
  onApply,
  onRevert,
}: OptimizePanelProps) {
  return (
    <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
      <div className="p-4 space-y-3 border-b border-vf-border">
        <div className="flex items-baseline gap-2 tabular-nums">
          <span className="text-xl font-semibold text-vf-fg">
            {optimizedMetrics.bytes.toLocaleString()} B
          </span>
          <span className="text-xs text-vf-muted">
            {savedText(originalMetrics, optimizedMetrics)}
          </span>
        </div>
        <Segmented
          stretch
          label="Preset"
          items={PRESET_ITEMS}
          value={presetOf(options)}
          onChange={(id) => onChangeOptions(PRESETS[id])}
        />
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto py-1.5">
        {passes.map((pass) => (
          <div key={pass.id}>
            <label
              title={pass.description}
              className="flex items-center gap-2.5 px-4 py-1.5 text-xs text-vf-fg hover:bg-vf-hover cursor-pointer transition-colors"
            >
              <input
                type="checkbox"
                aria-description={pass.description}
                checked={pass.enabled}
                onChange={(e) => onChangeOptions({ ...options, [pass.id]: e.target.checked })}
                className="shrink-0 rounded border-vf-control-border accent-(--vf-accent) cursor-pointer"
              />
              <span className="flex-1 min-w-0">{pass.label}</span>
              {pass.bytesSaved > 0 && (
                <span className="shrink-0 tabular-nums text-vf-muted">-{pass.bytesSaved} B</span>
              )}
            </label>
            {pass.id === "roundNumericPrecision" && pass.enabled && (
              <label className="flex items-center gap-2 pl-10 pr-4 pb-1.5 text-xs text-vf-muted">
                Decimals
                <input
                  type="range"
                  min={0}
                  max={MAX_FLOAT_PRECISION}
                  step={1}
                  value={options.floatPrecision}
                  onChange={(e) =>
                    onChangeOptions({ ...options, floatPrecision: Number(e.target.value) })
                  }
                  className="flex-1 min-w-0 accent-(--vf-accent) cursor-pointer"
                />
                <span className="w-3 text-right tabular-nums">{options.floatPrecision}</span>
              </label>
            )}
          </div>
        ))}
      </div>

      <div className="p-3 border-t border-vf-border bg-vf-toolbar flex items-center gap-2">
        <button
          type="button"
          onClick={onApply}
          disabled={!canApply}
          className="flex-1 py-2 px-3 text-xs font-semibold rounded-md bg-vf-accent hover:bg-vf-accent-hover disabled:opacity-45 text-vf-accent-fg transition-colors cursor-pointer"
        >
          Apply optimization
        </button>
        {canRevert && (
          <button
            type="button"
            onClick={onRevert}
            title="Revert the last optimization"
            aria-label="Revert the last optimization"
            className="p-2 rounded-md border border-vf-control-border text-vf-fg hover:bg-vf-hover transition-colors cursor-pointer"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}
