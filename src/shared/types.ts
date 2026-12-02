export type EditorLayoutMode = 'split' | 'code' | 'preview' | 'diff';
export type PreviewBackground = 'checker' | 'light' | 'dark' | 'blueprint';
export type AppSection = 'studio' | 'extension' | 'architecture';

export interface OptimizationOptions {
  removeCommentsAndDoctype: boolean;
  stripEditorMetadata: boolean;
  removeHiddenAndEmpty: boolean;
  collapseRedundantGroups: boolean;
  roundNumericPrecision: boolean;
  floatPrecision: number;
  minifyPathData: boolean;
  minifyWhitespaceAndStyles: boolean;
  preferViewBox: boolean;
}

/** Supported decimal places for coordinate rounding (shared by web app, API and extension). */
export const MAX_FLOAT_PRECISION = 5;

export const DEFAULT_OPTIMIZATION_OPTIONS: OptimizationOptions = {
  removeCommentsAndDoctype: true,
  stripEditorMetadata: true,
  removeHiddenAndEmpty: true,
  collapseRedundantGroups: true,
  roundNumericPrecision: true,
  floatPrecision: 2,
  minifyPathData: true,
  minifyWhitespaceAndStyles: true,
  preferViewBox: false,
};

export interface OptimizationPassResult {
  id: keyof Omit<OptimizationOptions, 'floatPrecision'>;
  label: string;
  description: string;
  enabled: boolean;
  bytesSaved: number;
}

export interface SvgValidationError {
  message: string;
  line: number;
  column: number;
}

/** Where an attribute was written in the source text (offsets are UTF-16 indices). */
export interface SvgAttributeSource {
  name: string;
  value: string;
  nameStart: number;
  /** Start of the value, inside the quotes. Equals valueEnd for a bare attribute. */
  valueStart: number;
  valueEnd: number;
  quote: '"' | "'" | null;
}

/** Where an element was written in the source text. */
export interface SvgElementSource {
  /** Offset of the opening `<`. */
  start: number;
  /** Offset just past the opening tag's `>`. */
  openEnd: number;
  /** Offset just past the closing tag; equals openEnd for a self-closing element. */
  end: number;
  attributes: SvgAttributeSource[];
}

export interface SvgElementNode {
  id: string;
  tag: string;
  domId?: string;
  attributes: Record<string, string>;
  children: SvgElementNode[];
  line: number;
  source: SvgElementSource;
}

export interface SvgMetrics {
  bytes: number;
  characters: number;
  lines: number;
  elementCount: number;
  pathCount: number;
  viewBox: string | null;
  width: string | null;
  height: string | null;
  hasComments: boolean;
  hasMetadata: boolean;
  valid: boolean;
  error: SvgValidationError | null;
}

export interface OptimizationResponse {
  originalSvg: string;
  optimizedSvg: string;
  originalMetrics: SvgMetrics;
  optimizedMetrics: SvgMetrics;
  passes: OptimizationPassResult[];
  tree: SvgElementNode | null;
}

export interface ExtensionFileEntry {
  path: string;
  language: 'json' | 'typescript' | 'tsx' | 'css' | 'markdown' | 'javascript' | 'text';
  category: 'manifest' | 'extension-host' | 'shared' | 'webview' | 'build' | 'tests';
  summary: string;
  content: string;
}

export interface SampleSvgItem {
  id: string;
  name: string;
  filename: string;
  category: string;
  svg: string;
}
