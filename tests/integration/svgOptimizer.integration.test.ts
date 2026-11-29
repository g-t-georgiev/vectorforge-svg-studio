import { describe, expect, it } from 'vite-plus/test';
import { SAMPLE_SVGS } from '../../src/shared/sampleSvgs';
import {
  analyzeSvgMetrics,
  computeLineDiff,
  formatSvgXml,
  optimizeSvg,
  sanitizeSvgForPreview,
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

  it('sanitizes script tags and inline event handlers for preview rendering', () => {
    const unsafe = `<svg onload="alert(1)"><script>alert(2)</script><rect width="10" height="10" onclick="hack()"/></svg>`;
    const safe = sanitizeSvgForPreview(unsafe);

    expect(safe).not.toContain('<script');
    expect(safe).not.toContain('onload=');
    expect(safe).not.toContain('onclick=');
    expect(safe).toContain('<rect width="10" height="10"');
  });
});
