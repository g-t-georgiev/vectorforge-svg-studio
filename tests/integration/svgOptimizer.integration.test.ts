import { describe, expect, it } from 'vite-plus/test';
import { SAMPLE_SVGS } from '../../src/shared/sampleSvgs';
import {
  analyzeSvgMetrics,
  computeLineDiff,
  formatSvgXml,
  optimizeSvg,
  roundPathData,
} from '../../src/shared/svgOptimizer';
import { DEFAULT_OPTIMIZATION_OPTIONS } from '../../src/shared/types';

describe('SVG AST Analyzer & Optimizer Integration', () => {
  it('optimizes editor metadata, comments, hidden nodes, and float precision cleanly', () => {
    const sample = SAMPLE_SVGS[0].svg;
    const result = optimizeSvg(sample, DEFAULT_OPTIMIZATION_OPTIONS);

    expect(result.originalMetrics.valid).toBe(true);
    expect(result.optimizedMetrics.valid).toBe(true);
    expect(result.optimizedMetrics.bytes).toBeLessThan(result.originalMetrics.bytes);
    expect(result.optimizedSvg).not.toContain('inkscape:');
    expect(result.optimizedSvg).not.toContain('sodipodi:');
    expect(result.optimizedSvg).not.toContain('hidden-guide');
    expect(result.optimizedSvg).not.toContain('<!--');
    expect(result.tree?.tag).toBe('svg');
  });

  it('reports precise line and column diagnostics for malformed XML without throwing', () => {
    const broken = `<svg viewBox="0 0 100 100">\n  <g>\n    <path d="M0 0"/>\n  </svg>`;
    const { metrics } = analyzeSvgMetrics(broken);

    expect(metrics.valid).toBe(false);
    expect(metrics.error).not.toBeNull();
    expect(metrics.error?.line).toBe(4);
    expect(metrics.error?.message).toContain('Mismatched closing tag');
  });

  it('pretty-prints minified SVG XML and produces deterministic line diffs', () => {
    const compact = `<svg viewBox="0 0 24 24"><g id="icon"><circle cx="12" cy="12" r="8"/></g></svg>`;
    const formatted = formatSvgXml(compact, 2);

    expect(formatted.split('\n').length).toBeGreaterThan(3);
    const diff = computeLineDiff(formatted, compact);
    expect(diff.some((d) => d.type === 'remove')).toBe(true);
    expect(diff.some((d) => d.type === 'add')).toBe(true);
  });

  it('escapes double quotes from single-quoted attribute values', () => {
    const svg = `<svg viewBox="0 0 10 10"><text font-family='"Open Sans"'>x</text></svg>`;
    const out = optimizeSvg(svg, DEFAULT_OPTIMIZATION_OPTIONS).optimizedSvg;
    expect(out).toContain('font-family="&quot;Open Sans&quot;"');
    expect(analyzeSvgMetrics(out).metrics.valid).toBe(true);
  });

  it('preserves whitespace inside text content when formatting and minifying', () => {
    const svg = `<svg viewBox="0 0 10 10"><text>Hello <tspan>World</tspan> <tspan>again</tspan></text></svg>`;
    expect(formatSvgXml(svg)).toContain(
      '<text>Hello <tspan>World</tspan> <tspan>again</tspan></text>',
    );
    expect(optimizeSvg(svg, DEFAULT_OPTIMIZATION_OPTIONS).optimizedSvg).toContain(
      '<text>Hello <tspan>World</tspan> <tspan>again</tspan></text>',
    );
  });

  it('keeps compact arc flags intact when rounding path data', () => {
    expect(roundPathData('M0 0a5 5 0 015 5', 2)).toBe('M0 0a5 5 0 0 1 5 5');
    expect(roundPathData('M1.23456,2.5L3 4', 2)).toBe('M1.23 2.5L3 4');
    const out = optimizeSvg(
      `<svg viewBox="0 0 10 10"><path d="M0 0a5 5 0 015 5"/></svg>`,
      DEFAULT_OPTIMIZATION_OPTIONS,
    ).optimizedSvg;
    expect(out).toContain('a5 5 0 0 1 5 5');
  });

  it('does not drop inherited-property overrides or xml:space, and leaves transforms alone', () => {
    const svg = `<svg viewBox="0 0 10 10" xml:space="preserve"><g fill-opacity=".5" transform="matrix(0.7071 0.7071 -0.7071 0.7071 0 0)"><path fill-opacity="1" opacity="1" d="M0 0h1"/></g><path fill-opacity="1" d="M0 0h2"/></svg>`;
    const out = optimizeSvg(svg, DEFAULT_OPTIMIZATION_OPTIONS).optimizedSvg;
    expect(out).toContain('xml:space="preserve"');
    expect(out).toContain('matrix(0.7071 0.7071 -0.7071 0.7071 0 0)');
    expect(out).toContain('<path fill-opacity="1" d="M0 0h1"/>');
    expect(out).toContain('<path d="M0 0h2"/>');
    expect(out).not.toContain(' opacity="1"');
  });

  it('parses large documents in linear time', () => {
    const big =
      '<svg viewBox="0 0 1 1">\n' +
      '<rect x="1" y="1" width="1" height="1"/>\n'.repeat(40_000) +
      '</svg>';
    const start = performance.now();
    const { metrics } = analyzeSvgMetrics(big);
    expect(metrics.elementCount).toBe(40_001);
    expect(performance.now() - start).toBeLessThan(2_000);

    const broken = big.replace('</svg>', '<g>');
    expect(analyzeSvgMetrics(broken).metrics.error?.line).toBe(40_002);
  });
});
