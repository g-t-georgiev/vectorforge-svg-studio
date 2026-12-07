import { describe, expect, it } from 'vite-plus/test';
import { booleanBlocker, booleanChanges, shapePathData } from '../../src/shared/svgBooleans';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { findElementById } from '../../src/shared/svgSource';
import { applyTextChanges } from '../../src/shared/textChanges';
import { parseTransformList, transformListMatrix } from '../../src/shared/transformList';
import type { SvgElementNode } from '../../src/shared/types';

const tree = (text: string) => analyzeSvgMetrics(text).tree;

function nodes(text: string, ...ids: string[]): SvgElementNode[] {
  return ids.map((id) => {
    const found = findElementById(tree(text), id);
    if (!found) throw new Error(`no node ${id}`);
    return found;
  });
}

function combine(text: string, op: Parameters<typeof booleanChanges>[2], ...ids: string[]) {
  const result = booleanChanges(nodes(text, ...ids), text, op);
  if ('error' in result) throw new Error(result.error);
  const next = applyTextChanges(text, result.changes);
  expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
  return { next, resultId: result.resultId };
}

const SQUARES = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="a" class="base" x="0" y="0" width="20" height="20" fill="red"/>
  <rect id="b" x="10" y="10" width="20" height="20" fill="blue"/>
  <rect id="c" x="50" y="50" width="10" height="10"/>
</svg>`;

describe('Shape outlines', () => {
  it('writes basic shapes as closed path data', () => {
    const svg = `<svg>
      <rect width="10" height="4" x="1" y="2"/>
      <rect width="10" height="4" rx="1"/>
      <circle cx="5" cy="5" r="2"/>
      <ellipse cx="5" cy="5" rx="3"/>
      <polygon points="0,0 4,0 4,4"/>
      <line x2="4"/>
      <rect width="50%" height="4"/>
    </svg>`;
    const [r, rr, c, e, p, l, pct] = nodes(svg, '0.0', '0.1', '0.2', '0.3', '0.4', '0.5', '0.6');
    expect(shapePathData(r)).toBe('M1 2H11V6H1Z');
    expect(shapePathData(rr)).toBe(
      'M1 0H9A1 1 0 0 1 10 1V3A1 1 0 0 1 9 4H1A1 1 0 0 1 0 3V1A1 1 0 0 1 1 0Z',
    );
    expect(shapePathData(c)).toBe('M3 5A2 2 0 1 0 7 5A2 2 0 1 0 3 5Z');
    // A missing ry takes rx.
    expect(shapePathData(e)).toBe('M2 5A3 3 0 1 0 8 5A3 3 0 1 0 2 5Z');
    expect(shapePathData(p)).toBe('M0 0L4 0L4 4Z');
    expect(shapePathData(l)).toBeNull();
    expect(shapePathData(pct)).toBeNull();
  });

  it('composes transform lists right to left', () => {
    const m = transformListMatrix(parseTransformList('translate(10 0) scale(2)')!);
    expect(m).toEqual([2, 0, 0, 2, 10, 0]);
    const r = transformListMatrix(parseTransformList('rotate(90 5 5)')!).map(
      (v) => Math.round(v * 1e9) / 1e9 || 0,
    );
    expect(r).toEqual([0, 1, -1, 0, 10, 0]);
  });
});

describe('Combining shapes', () => {
  it('unites into the bottom shape, keeping its id, class and paint', () => {
    const { next, resultId } = combine(SQUARES, 'union', '0.1', '0.0');
    expect(resultId).toBe('0.0');
    expect(next).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <path id="a" class="base" fill="red" d="M0 0H20V10H30V30H10V20H0Z"/>
  <rect id="c" x="50" y="50" width="10" height="10"/>
</svg>`);
  });

  it('subtracts the shapes above from the bottom one', () => {
    const { next } = combine(SQUARES, 'subtract', '0.0', '0.1');
    expect(next).toContain('<path id="a" class="base" fill="red" d="M0 0H20V10H10V20H0Z"/>');
    expect(next).not.toContain('id="b"');
  });

  it('intersects, and refuses when nothing overlaps', () => {
    expect(combine(SQUARES, 'intersect', '0.0', '0.1').next).toContain('d="M10 10H20V20H10Z"');
    const apart = booleanChanges(nodes(SQUARES, '0.0', '0.2'), SQUARES, 'intersect');
    expect(apart).toEqual({ error: 'The result would be empty: the shapes do not overlap.' });
  });

  it('writes several pieces as subpaths filled even-odd', () => {
    const nested = `<svg>
  <rect width="30" height="30"/>
  <rect x="10" y="10" width="10" height="10"/>
</svg>`;
    expect(combine(nested, 'exclude', '0.0', '0.1').next).toContain(
      '<path d="M0 0H30V30H0ZM10 10H20V20H10Z" fill-rule="evenodd"/>',
    );
    const union = combine(SQUARES, 'union', '0.0', '0.2').next;
    expect(union).toMatch(/d="M[^"]*ZM[^"]*Z" fill-rule="evenodd"/);
  });

  it('keeps arcs as arcs', () => {
    const svg = `<svg>
  <circle cx="10" cy="10" r="10"/>
  <rect x="10" y="0" width="20" height="20"/>
</svg>`;
    const { next } = combine(svg, 'union', '0.0', '0.1');
    expect(next).toContain('<path d="M');
    expect(next).toMatch(/A10 10 0 [01] [01] /);
    expect(next).not.toContain('C');
  });

  it('keeps a shared transform, and applies different ones to the points', () => {
    const same = `<svg>
  <rect width="10" height="10" transform="rotate(45)"/>
  <rect x="5" width="10" height="10" transform="rotate(45)"/>
</svg>`;
    expect(combine(same, 'union', '0.0', '0.1').next).toContain(
      '<path transform="rotate(45)" d="M0 0H15V10H0Z"/>',
    );
    const moved = `<svg>
  <rect width="10" height="10"/>
  <rect width="10" height="10" transform="translate(5 0)"/>
</svg>`;
    expect(combine(moved, 'union', '0.0', '0.1').next).toBe(`<svg>
  <path d="M0 0H15V10H0Z"/>
</svg>`);
  });

  it('turns arcs into curves under a non-uniform scale', () => {
    const svg = `<svg>
  <circle r="10" transform="scale(2 1)"/>
  <rect width="5" height="5"/>
</svg>`;
    const { next } = combine(svg, 'union', '0.0', '0.1');
    expect(next).toContain('C');
    expect(next).not.toContain('transform');
  });

  it('rewrites a closing tag and keeps children', () => {
    const svg = `<svg>
  <rect width="10" height="10"><title>Box</title></rect>
  <rect x="5" width="10" height="10"/>
</svg>`;
    expect(combine(svg, 'union', '0.0', '0.1').next).toContain(
      '<path d="M0 0H15V10H0Z"><title>Box</title></path>',
    );
  });
});

describe('What cannot be combined', () => {
  it('explains why', () => {
    const svg = `<svg>
  <rect width="10" height="10"/>
  <g><rect width="10" height="10"/></g>
  <text>hi</text>
  <rect width="10" height="10" style="transform: rotate(4deg)"/>
</svg>`;
    const [r, g, inner, t, styled] = nodes(svg, '0.0', '0.1', '0.1.0', '0.2', '0.3');
    expect(booleanBlocker([r])).toBe('Select two or more shapes to combine them.');
    expect(booleanBlocker([r, inner])).toMatch(/same group/);
    expect(booleanBlocker([r, g])).toMatch(/<g> cannot be combined/);
    expect(booleanBlocker([r, t])).toMatch(/<text> cannot be combined/);
    expect(booleanBlocker([r, styled])).toMatch(/transformed in its style/);
    expect(booleanBlocker([r, nodes(SQUARES, '0.1')[0]])).toBeNull();
  });
});
