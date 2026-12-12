/** Scales offered for PNG export; 2x is the default. */
export const PNG_EXPORT_SCALES = [1, 2, 4] as const;
export type PngExportScale = (typeof PNG_EXPORT_SCALES)[number];
export const DEFAULT_PNG_EXPORT_SCALE: PngExportScale = 2;

/**
 * Largest canvas the export draws on. Browsers refuse bigger canvases (Chromium: 32767
 * per side and 2^28 pixels in all; Safari less) and then `toBlob` yields nothing, so the
 * export stays well inside: 16384 per side and 8192 x 8192 pixels in all (256 MB RGBA).
 */
export const MAX_PNG_SIDE = 16384;
export const MAX_PNG_PIXELS = 8192 * 8192;

/** Fallback for an image without a usable intrinsic size. */
const FALLBACK_SIDE = 512;

export interface PngExportSize {
  width: number;
  height: number;
  /** The factor actually applied: the chosen scale, or less when the size was clamped. */
  scale: number;
  /** True when the chosen scale would exceed the canvas limits and was reduced. */
  clamped: boolean;
}

function usable(n: number): number {
  return Number.isFinite(n) && n > 0 ? n : FALLBACK_SIDE;
}

/**
 * Pixel size of a PNG rendered from an image of `naturalWidth` x `naturalHeight` at
 * `scale`, reduced uniformly (keeping the aspect ratio) to fit MAX_PNG_SIDE and
 * MAX_PNG_PIXELS.
 */
export function pngExportSize(
  naturalWidth: number,
  naturalHeight: number,
  scale: number,
): PngExportSize {
  const w = usable(naturalWidth);
  const h = usable(naturalHeight);
  const limit = Math.min(MAX_PNG_SIDE / w, MAX_PNG_SIDE / h, Math.sqrt(MAX_PNG_PIXELS / (w * h)));
  const clamped = scale > limit;
  const applied = clamped ? limit : scale;
  // Floor when clamped so rounding never steps back over a limit; at least one pixel.
  const round = clamped ? Math.floor : Math.round;
  return {
    width: Math.max(1, round(w * applied)),
    height: Math.max(1, round(h * applied)),
    scale: applied,
    clamped,
  };
}

/**
 * File name proposed for a PNG export of `filename`: `name.png` at 1x, `name@2x.png` /
 * `name@4x.png` above, and `name-<w>x<h>.png` when the size was clamped (the scale
 * suffix would no longer be true).
 */
export function pngExportName(filename: string, scale: number, size: PngExportSize): string {
  const base = filename.replace(/\.svg$/i, '') || 'export';
  if (size.clamped) return `${base}-${size.width}x${size.height}.png`;
  return scale === 1 ? `${base}.png` : `${base}@${scale}x.png`;
}

export function isPngExportScale(value: unknown): value is PngExportScale {
  return (PNG_EXPORT_SCALES as readonly unknown[]).includes(value);
}

/** CSS pixels per unit for the absolute units a root `width`/`height` may use. */
const UNIT_PX: Record<string, number> = {
  '': 1,
  px: 1,
  pt: 96 / 72,
  pc: 16,
  in: 96,
  cm: 96 / 2.54,
  mm: 96 / 25.4,
  q: 96 / 101.6,
};

/** A root `width`/`height` in CSS pixels; null for relative units (%, em) or nonsense. */
function lengthPx(value: string | null): number | null {
  const m = value?.trim().match(/^([+]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?)\s*([a-z]*)$/i);
  if (!m) return null;
  const unit = UNIT_PX[m[2].toLowerCase()];
  const px = unit === undefined ? Number.NaN : Number(m[1]) * unit;
  return px > 0 && Number.isFinite(px) ? px : null;
}

function viewBoxSize(viewBox: string | null): { width: number; height: number } | null {
  const parts = viewBox
    ?.trim()
    .split(/[\s,]+/)
    .map(Number);
  if (!parts || parts.length !== 4 || parts.some((n) => !Number.isFinite(n))) return null;
  const [, , width, height] = parts;
  return width > 0 && height > 0 ? { width, height } : null;
}

/**
 * The drawing's own size in CSS pixels from the root `width`, `height` and `viewBox`
 * (one side and the viewBox give the other side by its aspect ratio), or null when
 * neither says. Browsers report 300 x 150 for an `<img>` of an SVG without a size, which
 * is not what "1x" should mean.
 */
export function svgIntrinsicSize(
  width: string | null,
  height: string | null,
  viewBox: string | null,
): { width: number; height: number } | null {
  const w = lengthPx(width);
  const h = lengthPx(height);
  const box = viewBoxSize(viewBox);
  if (w && h) return { width: w, height: h };
  if (box) {
    if (w) return { width: w, height: (w * box.height) / box.width };
    if (h) return { width: (h * box.width) / box.height, height: h };
    return box;
  }
  return null;
}
