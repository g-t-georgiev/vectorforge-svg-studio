import type { SavedEditorFlags } from '../../../src/shared/editorFlagRefs.ts';
import type { TextChange } from '../../../src/shared/textChanges.ts';

export type LayoutMode = 'split' | 'code' | 'preview' | 'diff';

/** Settings for the optimize commands (`optimizeActiveSvg`, `optimizeSvgFiles`; extension host side). */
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
      /** Sync version of `content`; see `document:edit`. */
      version: number;
      defaultLayout: LayoutMode;
      floatPrecision: number;
      /** Lock and canvas-only hide kept for this document in workspace storage. */
      editorFlags: SavedEditorFlags | null;
    }
  | {
      /** The TextDocument changed outside the webview (undo, git, another editor). */
      type: 'document:externalChange';
      content: string;
      /** Increases with every externalChange; the webview echoes it in later edits. */
      version: number;
    };

/**
 * The webview runs the shared optimizer itself (src/shared/svgOptimizer.ts), so applying
 * an optimization is an ordinary `document:edit`.
 */
export type WebviewMessage =
  | { type: 'webview:ready' }
  | {
      /**
       * Range edits against the text the webview had at `baseVersion`. Edits made before
       * the webview received a newer externalChange are dropped instead of being applied
       * at offsets that no longer match.
       */
      type: 'document:edit';
      changes: TextChange[];
      baseVersion: number;
    }
  | { type: 'editor:openNativeText' }
  | {
      /** Keep these lock and canvas-only hide flags for the document (never in the file). */
      type: 'editorFlags:save';
      flags: SavedEditorFlags;
    }
  | {
      /** Save a derived file (SVG copy or PNG render); bytes are base64-encoded. */
      type: 'file:export';
      suggestedName: string;
      base64: string;
    };
