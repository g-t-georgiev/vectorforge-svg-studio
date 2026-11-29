export type LayoutMode = 'split' | 'code' | 'preview' | 'diff';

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
      type: 'document:externalChange';
      content: string;
    }
  | {
      type: 'optimize:result';
      optimizedSvg: string;
      originalBytes: number;
      optimizedBytes: number;
    };

export type WebviewMessage =
  | { type: 'webview:ready' }
  | { type: 'document:edit'; content: string }
  | { type: 'optimize:request'; content: string; settings: OptimizationSettings }
  | { type: 'optimize:apply'; optimizedContent: string }
  | { type: 'editor:openNativeText' };
