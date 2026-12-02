export type LayoutMode = 'split' | 'code' | 'preview' | 'diff';

/** Settings for the `vectorforge.optimizeActiveSvg` command (extension host side). */
export interface OptimizationSettings {
  removeComments: boolean;
  stripMetadata: boolean;
  roundPrecision: boolean;
  floatPrecision: number;
  minifyPaths: boolean;
  preferViewBox: boolean;
}

export type ExtensionMessage =
  | {
      type: 'document:init';
      uri: string;
      fileName: string;
      content: string;
      defaultLayout: LayoutMode;
      floatPrecision: number;
    }
  | {
      /** The TextDocument changed outside the webview (undo, git, another editor). */
      type: 'document:externalChange';
      content: string;
    };

/**
 * The webview runs the shared optimizer itself (src/shared/svgOptimizer.ts), so applying
 * an optimization is an ordinary `document:edit`.
 */
export type WebviewMessage =
  | { type: 'webview:ready' }
  | { type: 'document:edit'; content: string }
  | { type: 'editor:openNativeText' }
  | {
      /** Save a derived file (SVG copy or PNG render); bytes are base64-encoded. */
      type: 'file:export';
      suggestedName: string;
      base64: string;
    };
