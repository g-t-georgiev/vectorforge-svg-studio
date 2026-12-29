import { optimizeSvg } from "../../src/shared/svgOptimizer.ts";
import type { OptimizationSettings } from "../../src/shared/protocol.ts";

export interface OptimizeResult {
  optimizedSvg: string;
  originalBytes: number;
  optimizedBytes: number;
  /** False when the source is not well-formed XML; optimizedSvg is then the input unchanged. */
  valid: boolean;
  error: string | null;
}

/**
 * Adapter over the shared AST optimizer used by the web companion app, so both targets
 * produce identical output. It has no vscode or DOM dependencies and is bundled into
 * dist/extension.cjs.
 */
export function optimizeSvgSource(svg: string, settings: OptimizationSettings): OptimizeResult {
  const result = optimizeSvg(svg, {
    removeCommentsAndDoctype: settings.removeComments,
    stripEditorMetadata: settings.stripMetadata,
    // Hidden elements may still be referenced by <use>, so the extension leaves them alone.
    removeHiddenAndEmpty: false,
    collapseRedundantGroups: true,
    roundNumericPrecision: settings.roundPrecision,
    floatPrecision: settings.floatPrecision, // clamped by optimizeSvg
    minifyPathData: settings.minifyPaths,
    minifyWhitespaceAndStyles: true,
    preferViewBox: settings.preferViewBox,
  });

  const error = result.originalMetrics.error;
  return {
    optimizedSvg: result.optimizedSvg,
    originalBytes: result.originalMetrics.bytes,
    optimizedBytes: result.optimizedMetrics.bytes,
    valid: result.originalMetrics.valid,
    error: error ? `Line ${error.line}:${error.column} ${error.message}` : null,
  };
}
