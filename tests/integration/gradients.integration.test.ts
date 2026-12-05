import { describe, expect, it } from 'vite-plus/test';
import { insertChildChange } from '../../src/shared/svgDocumentEdits';
import {
  addStopChanges,
  createGradientChanges,
  geometryAttributes,
  gradientCss,
  gradientGeometry,
  gradientUsers,
  indexByDomId,
  listGradients,
  mixHex,
  paintReference,
  removeStopChanges,
  resolveGradient,
  setStopChanges,
} from '../../src/shared/svgGradients';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { findElementById } from '../../src/shared/svgSource';
import { applyTextChanges, type TextChange } from '../../src/shared/textChanges';
import type { SvgElementNode } from '../../src/shared/types';
import {
  draggedGeometry,
  geometryValues,
  projectOnAxis,
} from '../../src/studio/canvas/gradientHandles';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100">
  <defs>
    <linearGradient id="base" x2="50%">
      <stop offset="0%" stop-color="#000000"/>
      <stop offset="100%" style="stop-color:#ffffff;stop-opacity:0.5"/>
    </linearGradient>
    <linearGradient id="tilted" xlink:href="#base" y2="1"/>
    <radialGradient id="glow" cx="20" cy="30" r="10" fx="22" gradientUnits="userSpaceOnUse">
      <stop offset="0.2" stop-color="red"/>
      <stop offset="0.1" stop-color="blue"/>
    </radialGradient>
    <radialGradient id="viewport" r="40%" gradientUnits="userSpaceOnUse"/>
  </defs>
  <rect id="a" width="10" height="10" fill="url(#base)"/>
  <rect id="b" width="10" height="10" fill="red" stroke="url('#tilted')"/>
  <circle id="c" r="5" style="fill:url(#glow)"/>
</svg>
`;

const tree = (text = SVG) => analyzeSvgMetrics(text).tree;

function node(id: string, text = SVG): SvgElementNode {
  const found = findElementById(tree(text), id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
}

function apply(changes: TextChange[], text = SVG): string {
  const next = applyTextChanges(text, changes);
  expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
  return next;
}

function gradient(domId: string, text = SVG) {
  const index = indexByDomId(tree(text));
  const g = resolveGradient((id) => index.get(id), domId);
  if (!g) throw new Error(`no gradient ${domId}`);
  return g;
}

describe('Reading gradients', () => {
  it('finds the gradient in a paint, also in computed and quoted forms', () => {
    expect(paintReference('url(#base)')).toBe('base');
    expect(paintReference(`url('#tilted') red`)).toBe('tilted');
    expect(paintReference('url("http://localhost:3000/#glow")')).toBe('glow');
    expect(paintReference('red')).toBeNull();
    expect(paintReference(null)).toBeNull();
  });

  it('follows href for stops and same-kind geometry, keeping own values', () => {
    const g = gradient('tilted');
    expect(g.kind).toBe('linear');
    expect(g.stopsOwner?.attributes.id).toBe('base');
    expect(g.attrs).toEqual({ x2: '50%', y2: '1' });
    expect(g.stops.map((s) => [s.offset, s.color, s.opacity])).toEqual([
      [0, '#000000', 1],
      [1, '#ffffff', 0.5],
    ]);
  });

  it('keeps stop offsets in order, as rendered', () => {
    expect(gradient('glow').stops.map((s) => s.offset)).toEqual([0.2, 0.2]);
  });

  it('measures handles in gradient space, with defaults and percentages', () => {
    expect(gradientGeometry(gradient('tilted'))).toEqual({
      kind: 'linear',
      x1: 0,
      y1: 0,
      x2: 0.5,
      y2: 1,
    });
    expect(gradientGeometry(gradient('glow'))).toEqual({
      kind: 'radial',
      cx: 20,
      cy: 30,
      r: 10,
      fx: 22,
      fy: 30,
    });
    // Percentages of the viewport (userSpaceOnUse) are left to the code.
    expect(gradientGeometry(gradient('viewport'))).toBeNull();
  });

  it('lists gradients, their users and a CSS preview', () => {
    expect(listGradients(tree()).map((g) => g.domId)).toEqual([
      'base',
      'tilted',
      'glow',
      'viewport',
    ]);
    expect(gradientUsers(tree(), 'base').map((n) => n.attributes.id)).toEqual(['tilted', 'a']);
    expect(gradientUsers(tree(), 'glow').map((n) => n.attributes.id)).toEqual(['c']);
    expect(gradientCss(gradient('base'))).toBe(
      'linear-gradient(90deg, #000000 0%, color-mix(in srgb, #ffffff 50%, transparent) 100%)',
    );
  });
});

describe('Editing handles', () => {
  it('writes moved handles like the current values, leaving unchanged ones as written', () => {
    expect(geometryAttributes(gradient('tilted'), { x1: 0, y1: 0, x2: 0.25, y2: 1 })).toEqual({
      x1: '0',
      y1: '0',
      x2: '25%',
    });
    const spelled = '<svg><linearGradient id="g" x1="72.000" x2="1"/></svg>';
    expect(geometryAttributes(gradient('g', spelled), { x1: 72, x2: 0.5 })).toEqual({
      x2: '0.5',
    });
  });

  it('moves the center with its focal point, and sets the radius', () => {
    const geo = gradientGeometry(gradient('glow'))!;
    const moved = draggedGeometry(geo, 'center', { x: 25, y: 30 }, { x: 0, y: 0 });
    expect(geometryValues(moved, gradient('glow').attrs)).toEqual({
      cx: 25,
      cy: 30,
      r: 10,
      fx: 27,
      fy: 30,
    });
    const radius = draggedGeometry(geo, 'radius', { x: 20, y: 45 }, { x: 0, y: 0 });
    expect(radius.kind === 'radial' && radius.r).toBe(15);
    // Without fx/fy, the focal point follows the center and is not written.
    const plain = { kind: 'radial' as const, cx: 0.5, cy: 0.5, r: 0.5, fx: 0.5, fy: 0.5 };
    expect(Object.keys(geometryValues(plain, {}))).toEqual(['cx', 'cy', 'r']);
  });

  it('draws a new direction, and projects stops onto the line', () => {
    const geo = gradientGeometry(gradient('base'))!;
    expect(draggedGeometry(geo, 'draw', { x: 1, y: 1 }, { x: 0.2, y: 0.1 })).toEqual({
      kind: 'linear',
      x1: 0.2,
      y1: 0.1,
      x2: 1,
      y2: 1,
    });
    expect(projectOnAxis({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: 4, y: 7 })).toBe(0.4);
    expect(projectOnAxis({ x: 0, y: 0 }, { x: 10, y: 0 }, { x: -4, y: 0 })).toBe(0);
  });
});

describe('Editing stops', () => {
  it('sets offset as written, and color and opacity where the stop keeps them', () => {
    const stop = node('0.0.0.1');
    const next = apply(setStopChanges(stop, SVG, { offset: 0.8, color: '#ff0000', opacity: 1 }));
    expect(next).toContain('<stop offset="80%" style="stop-color:#ff0000"/>');
    const first = node('0.0.0.0');
    expect(apply(setStopChanges(first, SVG, { opacity: 0.25 }))).toContain(
      '<stop offset="0%" stop-color="#000000" stop-opacity="0.25"/>',
    );
  });

  it('adds a stop in order with the color already there, on its own line', () => {
    const next = apply(addStopChanges(gradient('base'), SVG, 0.5));
    expect(next).toContain(
      '<stop offset="0%" stop-color="#000000"/>\n      <stop offset="50%" stop-color="#808080" stop-opacity="0.75"/>\n      <stop offset="100%"',
    );
    // Added to the gradient that holds the stops, after the last one.
    const end = apply(addStopChanges(gradient('glow'), SVG, 1));
    expect(end).toContain('<stop offset="1" stop-color="blue"/>\n    </radialGradient>');
    expect(mixHex('#000', '#ffffff', 0.25)).toBe('#404040');
    expect(mixHex('red', '#ffffff', 0.5)).toBeNull();
  });

  it('removes a stop with its line', () => {
    const next = apply(removeStopChanges(node('0.0.0.0'), SVG));
    expect(next).toContain('<linearGradient id="base" x2="50%">\n      <stop offset="100%"');
  });
});

describe('Creating gradients', () => {
  it('adds a gradient to <defs> from the current color and points the paint at it', () => {
    const { changes, domId } = createGradientChanges(tree()!, node('0.2'), SVG, 'fill', 'linear', {
      x1: 0.1,
      y1: 0,
      x2: 0.9,
      y2: 1,
    });
    expect(domId).toBe('linear-gradient-1');
    const next = apply(changes);
    expect(next).toContain(
      '    <linearGradient id="linear-gradient-1" x1="0.1" y1="0" x2="0.9" y2="1">\n      <stop offset="0" stop-color="red"/>\n      <stop offset="1" stop-color="#ffffff"/>\n    </linearGradient>\n  </defs>',
    );
    expect(next).toContain('<rect id="b" width="10" height="10" fill="url(#linear-gradient-1)"');
  });

  it('creates <defs> first in the document, indented or inline', () => {
    const indented = '<svg>\n\t<rect id="a" stroke="#123456"/>\n</svg>';
    const created = createGradientChanges(
      tree(indented)!,
      node('0.0', indented),
      indented,
      'stroke',
      'radial',
    );
    expect(apply(created.changes, indented)).toBe(
      '<svg>\n\t<defs>\n\t\t<radialGradient id="radial-gradient-1" cx="0.5" cy="0.5" r="0.5">\n\t\t\t<stop offset="0" stop-color="#123456"/>\n\t\t\t<stop offset="1" stop-color="#ffffff"/>\n\t\t</radialGradient>\n\t</defs>\n\t<rect id="a" stroke="url(#radial-gradient-1)"/>\n</svg>',
    );
    const inline = '<svg><rect id="a"/></svg>';
    const made = createGradientChanges(
      tree(inline)!,
      node('0.0', inline),
      inline,
      'fill',
      'linear',
    );
    expect(apply(made.changes, inline)).toBe(
      '<svg><defs><linearGradient id="linear-gradient-1" x1="0" y1="0" x2="1" y2="0"><stop offset="0" stop-color="#2563eb"/><stop offset="1" stop-color="#ffffff"/></linearGradient></defs><rect id="a" fill="url(#linear-gradient-1)"/></svg>',
    );
  });

  it('picks an unused id', () => {
    const taken = '<svg><g id="linear-gradient-1"/><rect id="a"/></svg>';
    expect(
      createGradientChanges(tree(taken)!, node('0.1', taken), taken, 'fill', 'linear').domId,
    ).toBe('linear-gradient-2');
  });

  it('indents multi-line markup inserted as a last child', () => {
    const svg = '<svg>\n  <g>\n    <rect/>\n  </g>\n</svg>';
    const { change } = insertChildChange(node('0.0', svg), svg, '<g>\n  <circle/>\n</g>');
    expect(apply([change], svg)).toBe(
      '<svg>\n  <g>\n    <rect/>\n    <g>\n      <circle/>\n    </g>\n  </g>\n</svg>',
    );
  });
});
