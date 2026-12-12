import { describe, expect, it } from 'vite-plus/test';
import {
  DEFAULT_PNG_EXPORT_SCALE,
  isPngExportScale,
  MAX_PNG_PIXELS,
  MAX_PNG_SIDE,
  PNG_EXPORT_SCALES,
  pngExportName,
  pngExportSize,
  svgIntrinsicSize,
} from '../../src/shared/pngExport';

describe('PNG export scale', () => {
  it('offers 1x, 2x and 4x with 2x as the default', () => {
    expect(PNG_EXPORT_SCALES).toEqual([1, 2, 4]);
    expect(DEFAULT_PNG_EXPORT_SCALE).toBe(2);
    expect(isPngExportScale(4)).toBe(true);
    expect(isPngExportScale(3)).toBe(false);
    expect(isPngExportScale('2')).toBe(false);
  });

  it('multiplies the intrinsic size by the chosen scale', () => {
    expect(pngExportSize(100, 50, 1)).toEqual({ width: 100, height: 50, scale: 1, clamped: false });
    expect(pngExportSize(100, 50, 2)).toEqual({
      width: 200,
      height: 100,
      scale: 2,
      clamped: false,
    });
    expect(pngExportSize(100, 50, 4)).toEqual({
      width: 400,
      height: 200,
      scale: 4,
      clamped: false,
    });
    expect(pngExportSize(24, 24, 4)).toMatchObject({ width: 96, height: 96 });
  });

  it('rounds fractional intrinsic sizes and never goes below one pixel', () => {
    expect(pngExportSize(10.4, 3.3, 2)).toMatchObject({ width: 21, height: 7 });
    expect(pngExportSize(0.1, 0.1, 1)).toMatchObject({ width: 1, height: 1 });
  });

  it('falls back to 512 when the image reports no size', () => {
    expect(pngExportSize(0, 0, 2)).toMatchObject({ width: 1024, height: 1024 });
    expect(pngExportSize(Number.NaN, 100, 1)).toMatchObject({ width: 512, height: 100 });
  });

  it('clamps a wide drawing to the side limit, keeping the aspect ratio', () => {
    const size = pngExportSize(8000, 1000, 4);
    expect(size.clamped).toBe(true);
    expect(size.width).toBe(MAX_PNG_SIDE);
    expect(size.height).toBe(2048);
    expect(size.scale).toBeCloseTo(MAX_PNG_SIDE / 8000);
  });

  it('clamps a large square drawing to the pixel budget', () => {
    const size = pngExportSize(5000, 5000, 4);
    expect(size.clamped).toBe(true);
    expect(size.width * size.height).toBeLessThanOrEqual(MAX_PNG_PIXELS);
    expect(size.width).toBe(size.height);
    expect(size.width).toBe(8192);
  });

  it('never exceeds either limit after rounding', () => {
    for (const [w, h] of [
      [3333, 7777],
      [12345, 6789],
      [99999, 3],
      [4097.5, 4097.5],
    ]) {
      for (const scale of PNG_EXPORT_SCALES) {
        const size = pngExportSize(w, h, scale);
        expect(size.width).toBeLessThanOrEqual(MAX_PNG_SIDE);
        expect(size.height).toBeLessThanOrEqual(MAX_PNG_SIDE);
        expect(size.width * size.height).toBeLessThanOrEqual(MAX_PNG_PIXELS);
      }
    }
  });

  it('keeps a size that fits exactly at the limit', () => {
    expect(pngExportSize(4096, 4096, 2)).toMatchObject({
      width: 8192,
      height: 8192,
      clamped: false,
    });
  });
});

describe('PNG export file name', () => {
  it('carries the scale as an @Nx suffix above 1x', () => {
    expect(pngExportName('logo.svg', 1, pngExportSize(10, 10, 1))).toBe('logo.png');
    expect(pngExportName('logo.svg', 2, pngExportSize(10, 10, 2))).toBe('logo@2x.png');
    expect(pngExportName('Logo.SVG', 4, pngExportSize(10, 10, 4))).toBe('Logo@4x.png');
    expect(pngExportName('untitled', 2, pngExportSize(10, 10, 2))).toBe('untitled@2x.png');
  });

  it('names a clamped export by its pixel size instead', () => {
    expect(pngExportName('poster.svg', 4, pngExportSize(8000, 1000, 4))).toBe(
      'poster-16384x2048.png',
    );
  });
});

describe('SVG intrinsic size', () => {
  it('uses width and height in CSS pixels', () => {
    expect(svgIntrinsicSize('40', '20', '0 0 100 100')).toEqual({ width: 40, height: 20 });
    expect(svgIntrinsicSize('40px', ' 20px ', null)).toEqual({ width: 40, height: 20 });
    expect(svgIntrinsicSize('1in', '72pt', null)).toEqual({ width: 96, height: 96 });
  });

  it('falls back to the viewBox when the size is missing or relative', () => {
    expect(svgIntrinsicSize(null, null, '0 0 100 50')).toEqual({ width: 100, height: 50 });
    expect(svgIntrinsicSize('100%', '100%', '-5,-5,24,24')).toEqual({ width: 24, height: 24 });
  });

  it('derives a missing side from the viewBox aspect ratio', () => {
    expect(svgIntrinsicSize('200', null, '0 0 100 50')).toEqual({ width: 200, height: 100 });
    expect(svgIntrinsicSize(null, '10em', '0 0 100 50')).toEqual({ width: 100, height: 50 });
    expect(svgIntrinsicSize(null, '25', '0 0 100 50')).toEqual({ width: 50, height: 25 });
  });

  it('gives up without a usable size or viewBox', () => {
    expect(svgIntrinsicSize(null, null, null)).toBeNull();
    expect(svgIntrinsicSize('40', null, null)).toBeNull();
    expect(svgIntrinsicSize(null, null, '0 0 0 10')).toBeNull();
    expect(svgIntrinsicSize('-4', 'abc', 'nope')).toBeNull();
  });
});
