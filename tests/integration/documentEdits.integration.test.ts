import { describe, expect, it } from 'vite-plus/test';
import {
  elementMarkup,
  insertChildChange,
  isHidden,
  readProperty,
  setHiddenChanges,
  setPropertyChanges,
  siblingOf,
  swapSiblingsChanges,
} from '../../src/shared/svgDocumentEdits';
import { findElementById } from '../../src/shared/svgSource';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { applyTextChanges, type TextChange } from '../../src/shared/textChanges';
import { dedupeAnchors, penPathData, shapeFromDrag } from '../../src/studio/canvas/drawTools';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g id="layer">
    <rect id="a" width="10" height="10"/>
    <circle id="b" r="5" style="fill: red; stroke:blue"/>
  </g>
  <g id="empty"/>
</svg>
`;

function node(id: string, text = SVG) {
  const found = findElementById(analyzeSvgMetrics(text).tree, id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
}

function apply(changes: TextChange[], text = SVG): string {
  const next = applyTextChanges(text, changes);
  expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
  return next;
}

describe('Inserting drawn elements', () => {
  it('appends on its own line with the siblings indentation and returns the new id', () => {
    const { change, childId } = insertChildChange(
      node('0.0'),
      SVG,
      elementMarkup('ellipse', { rx: '2', ry: '1' }),
    );
    const next = apply([change]);
    expect(next).toContain(
      'style="fill: red; stroke:blue"/>\n    <ellipse rx="2" ry="1"/>\n  </g>',
    );
    expect(childId).toBe('0.0.2');
    expect(node(childId, next).tag).toBe('ellipse');
  });

  it('opens a self-closing group and indents into an empty root', () => {
    const { change, childId } = insertChildChange(node('0.1'), SVG, '<path d="M0 0"/>');
    const next = apply([change]);
    expect(next).toContain('<g id="empty"><path d="M0 0"/></g>');
    expect(node(childId, next).tag).toBe('path');

    const root = '<svg viewBox="0 0 1 1">\n</svg>';
    const inserted = apply([insertChildChange(node('0', root), root, '<rect/>').change], root);
    expect(inserted).toBe('<svg viewBox="0 0 1 1">\n  <rect/>\n</svg>');
  });

  it('escapes attribute values in new markup', () => {
    expect(elementMarkup('text', { 'data-x': 'a"b<c&' })).toBe(
      '<text data-x="a&quot;b&lt;c&amp;"/>',
    );
  });
});

describe('Reordering', () => {
  it('swaps adjacent siblings and finds siblings in either direction', () => {
    const root = analyzeSvgMetrics(SVG).tree!;
    const rect = node('0.0.0');
    const circle = siblingOf(root, rect, 1)!;
    expect(circle.domId).toBe('b');
    expect(siblingOf(root, rect, -1)).toBeNull();
    const next = apply(swapSiblingsChanges(rect, circle, SVG));
    expect(next.indexOf('id="b"')).toBeLessThan(next.indexOf('id="a"'));
    expect(node('0.0.0', next).domId).toBe('b');
  });
});

describe('Properties', () => {
  it('reads and writes inside style when the element declares it there', () => {
    const circle = node('0.0.1');
    expect(readProperty(circle, 'fill')).toBe('red');
    expect(apply(setPropertyChanges(circle, SVG, 'fill', '#00ff00'))).toContain(
      'style="fill:#00ff00;stroke:blue"',
    );
    // Not in style: a plain attribute.
    expect(apply(setPropertyChanges(circle, SVG, 'opacity', '0.5'))).toContain('opacity="0.5"');
    expect(apply(setPropertyChanges(node('0.0.0'), SVG, 'fill', 'none'))).toContain(
      '<rect id="a" width="10" height="10" fill="none"/>',
    );
  });

  it('removes a property, and the style attribute once it is empty', () => {
    const circle = node('0.0.1');
    const noFill = apply(setPropertyChanges(circle, SVG, 'fill', null));
    expect(noFill).toContain('style="stroke:blue"');
    const bare = apply(setPropertyChanges(node('0.0.1', noFill), noFill, 'stroke', null), noFill);
    expect(bare).toContain('<circle id="b" r="5"/>');
  });

  it('hides and shows with display="none"', () => {
    const rect = node('0.0.0');
    expect(isHidden(rect)).toBe(false);
    const hidden = apply(setHiddenChanges(rect, SVG, true));
    expect(isHidden(node('0.0.0', hidden))).toBe(true);
    expect(apply(setHiddenChanges(node('0.0.0', hidden), hidden, false), hidden)).toBe(SVG);
  });
});

describe('Drawing tool geometry', () => {
  const opts = { constrain: false, fromCenter: false, minSize: 1, strokeWidth: 2 };

  it('makes boxes from any drag direction, squares/circles with Shift, centred with Alt', () => {
    expect(shapeFromDrag('rect', { x: 30, y: 40 }, { x: 10, y: 10 }, opts)!.attrs).toMatchObject({
      x: '10',
      y: '10',
      width: '20',
      height: '30',
    });
    expect(
      shapeFromDrag('ellipse', { x: 0, y: 0 }, { x: 10, y: 4 }, { ...opts, constrain: true }),
    ).toMatchObject({ tag: 'circle', attrs: { cx: '5', cy: '5', r: '5' } });
    expect(
      shapeFromDrag('rect', { x: 50, y: 50 }, { x: 60, y: 55 }, { ...opts, fromCenter: true })!
        .attrs,
    ).toMatchObject({ x: '40', y: '45', width: '20', height: '10' });
    expect(shapeFromDrag('rect', { x: 0, y: 0 }, { x: 0.5, y: 10 }, opts)).toBeNull();
  });

  it('snaps lines to 45 degrees with Shift', () => {
    const line = shapeFromDrag(
      'line',
      { x: 0, y: 0 },
      { x: 10, y: 1 },
      { ...opts, constrain: true },
    )!;
    expect(line.attrs.y2).toBe('0');
    expect(line.attrs.stroke).toBeDefined();
  });

  it('builds pen paths with lines, smooth curves, closing and a rubber band', () => {
    const anchors = [
      { p: { x: 0, y: 0 }, out: null },
      { p: { x: 10, y: 0 }, out: { x: 15, y: 5 } },
      { p: { x: 20, y: 10 }, out: null },
    ];
    expect(penPathData(anchors, false)).toBe('M0 0 C0 0 5 -5 10 0 C15 5 20 10 20 10');
    expect(penPathData(anchors, true)).toBe('M0 0 C0 0 5 -5 10 0 C15 5 20 10 20 10 L0 0 Z');
    expect(penPathData(anchors.slice(0, 1), false, { x: 3, y: 4 })).toBe('M0 0 L3 4');
    expect(
      dedupeAnchors(
        [
          { p: { x: 0, y: 0 }, out: null },
          { p: { x: 5, y: 5 }, out: null },
          { p: { x: 5, y: 5 }, out: null },
        ],
        0.5,
      ),
    ).toHaveLength(2);
  });
});
