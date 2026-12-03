import { describe, expect, it } from 'vite-plus/test';
import { parsePathData, scalePathData, serializePathData } from '../../src/shared/pathData';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import {
  deleteElementChange,
  gestureChanges,
  type ElementGesture,
} from '../../src/shared/svgTransform';
import { applyTextChanges } from '../../src/shared/textChanges';
import {
  appendRotate,
  appendScale,
  parseTransformList,
  prependTranslate,
  serializeTransformList,
} from '../../src/shared/transformList';
import {
  chooseSelection,
  drillDown,
  idChain,
  resizeBox,
  snapMove,
} from '../../src/studio/canvas/canvasGeometry';

/** Applies a gesture to the first element with `tag` and returns the new document. */
function apply(svg: string, tag: string, gesture: ElementGesture): string {
  const root = analyzeSvgMetrics(svg).tree!;
  const stack = [root];
  while (stack.length) {
    const node = stack.shift()!;
    if (node.tag === tag) {
      const next = applyTextChanges(svg, gestureChanges(node, svg, gesture));
      expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
      return next;
    }
    stack.push(...node.children);
  }
  throw new Error(`no <${tag}>`);
}

const wrap = (inner: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">\n  ${inner}\n</svg>`;
const move = (dx: number, dy: number, parent = { x: dx, y: dy }): ElementGesture => ({
  kind: 'move',
  local: { x: dx, y: dy },
  parent,
});

describe('Path data', () => {
  it('parses implicit repeats, compact numbers and arc flags', () => {
    const segs = parsePathData('M10-20L30.5.5 40 40a5 5 0 1010 10z')!;
    expect(segs.map((s) => s.command).join('')).toBe('MLLaz');
    expect(segs[1].args).toEqual([30.5, 0.5]);
    expect(segs[3].args).toEqual([5, 5, 0, 1, 0, 10, 10]);
  });

  it('rejects malformed data', () => {
    expect(parsePathData('M 10')).toBeNull();
    expect(parsePathData('10 10')).toBeNull();
    expect(parsePathData('M0 0 X 1')).toBeNull();
  });

  it('translates absolute coordinates and the leading relative moveto only', () => {
    const out = scalePathData(parsePathData('m10 10 l5 5 L20 20 h1 V3 z m1 1')!, 1, 1, 2, 3)!;
    expect(serializePathData(out)).toBe('m12 13 l5 5 L22 23 h1 V6 z m1 1');
  });

  it('scales arcs and refuses rotated arcs under non-uniform scale', () => {
    const arc = parsePathData('M0 0 A10 5 0 0 1 20 0')!;
    expect(serializePathData(scalePathData(arc, 2, 2, 0, 0)!)).toBe('M0 0 A20 10 0 0 1 40 0');
    // Mirroring flips the sweep flag.
    expect(serializePathData(scalePathData(arc, -1, 1, 0, 0)!)).toBe('M0 0 A10 5 0 0 0 -20 0');
    expect(scalePathData(parsePathData('M0 0 A10 5 30 0 1 20 0')!, 2, 1, 0, 0)).toBeNull();
  });
});

describe('Transform lists', () => {
  it('parses and serializes, and rejects what it does not understand', () => {
    const list = parseTransformList('translate(10,20) rotate(45 5 5)scale(2)')!;
    expect(serializeTransformList(list)).toBe('translate(10 20) rotate(45 5 5) scale(2)');
    expect(parseTransformList('perspective(3)')).toBeNull();
    expect(parseTransformList(undefined)).toEqual([]);
  });

  it('merges a leading translate and drops identities', () => {
    const list = parseTransformList('translate(10 20) rotate(30)')!;
    expect(serializeTransformList(prependTranslate(list, 5, -20))).toBe(
      'translate(15 0) rotate(30)',
    );
    expect(
      serializeTransformList(prependTranslate([{ name: 'translate', args: [3, 4] }], -3, -4)),
    ).toBe('');
  });

  it('composes repeated resizes into one translate/scale pair', () => {
    const once = appendScale([], 2, 2, 10, 0);
    const twice = appendScale(once, 0.5, 3, 4, 5);
    // x -> 2*(0.5x + 4) + 10 = x + 18 ; y -> 2*(3y + 5) + 0 = 6y + 10
    expect(serializeTransformList(twice)).toBe('translate(18 10) scale(1 6)');
  });

  it('accumulates rotation about the same center', () => {
    const list = appendRotate(appendRotate([], 30, 5, 5), 15, 5, 5);
    expect(serializeTransformList(list)).toBe('rotate(45 5 5)');
    expect(serializeTransformList(appendRotate(list, 10, 0, 0))).toBe(
      'rotate(45 5 5) rotate(10 0 0)',
    );
  });
});

describe('Gestures to text changes', () => {
  it('moves primitives through their own geometry attributes', () => {
    expect(
      apply(wrap('<rect x="10" y="20" width="5" height="5"/>'), 'rect', move(2.5, -20)),
    ).toContain('<rect x="12.5" y="0" width="5" height="5"/>');
    expect(apply(wrap('<circle r="3"/>'), 'circle', move(4, 5))).toContain(
      '<circle r="3" cx="4" cy="5"/>',
    );
    expect(apply(wrap('<line x1="0" y1="0" x2="10" y2="10"/>'), 'line', move(1, 1))).toContain(
      'x1="1" y1="1" x2="11" y2="11"',
    );
    expect(apply(wrap('<polygon points="0,0 10,0 5,8"/>'), 'polygon', move(1, 2))).toContain(
      'points="1,2 11,2 6,10"',
    );
    expect(apply(wrap('<path d="M0 0 L10 10"/>'), 'path', move(1, 2))).toContain('d="M1 2 L11 12"');
  });

  it('moves groups, text and unitful geometry with a merged transform in parent space', () => {
    expect(
      apply(wrap('<g><rect width="1" height="1"/></g>'), 'g', move(9, 9, { x: 3, y: 4 })),
    ).toContain('<g transform="translate(3 4)">');
    expect(
      apply(wrap('<g transform="translate(1 1) scale(2)"/>'), 'g', move(9, 9, { x: 3, y: 4 })),
    ).toContain('transform="translate(4 5) scale(2)"');
    expect(apply(wrap('<rect x="10%" y="0" width="5" height="5"/>'), 'rect', move(1, 1))).toContain(
      'transform="translate(1 1)"',
    );
  });

  it('ignores moves below the written precision', () => {
    const root = analyzeSvgMetrics(wrap('<path d="M 1.0000 2.0000 L 3 4"/>')).tree!;
    expect(gestureChanges(root.children[0], '', move(0.00001, 0))).toEqual([]);
  });

  it('leaves an unchanged axis exactly as written', () => {
    const svg = wrap('<circle cx="120.0000" cy="124.0000" r="10.5000"/>');
    expect(apply(svg, 'circle', move(30, 0))).toBe(svg.replace('cx="120.0000"', 'cx="150"'));
    const resized = apply(wrap('<rect x="10.00" y="5.00" width="20" height="10"/>'), 'rect', {
      kind: 'resize',
      from: { x: 10, y: 5, width: 20, height: 10 },
      to: { x: 10, y: 5, width: 30, height: 10 },
    });
    expect(resized).toContain('<rect x="10.00" y="5.00" width="30" height="10"/>');
  });

  it('only touches the attributes it changes', () => {
    const svg = wrap('<!-- note -->\n  <rect  x="1"  fill="red"   y="2" width="3" height="4"/>');
    const next = apply(svg, 'rect', move(1, 1));
    expect(next).toBe(svg.replace('x="1"', 'x="2"').replace('y="2"', 'y="3"'));
  });

  it('resizes boxes, circles and paths in their geometry', () => {
    const resize = (from: number[], to: number[]): ElementGesture => ({
      kind: 'resize',
      from: { x: from[0], y: from[1], width: from[2], height: from[3] },
      to: { x: to[0], y: to[1], width: to[2], height: to[3] },
    });
    expect(
      apply(
        wrap('<rect x="10" y="10" width="20" height="10"/>'),
        'rect',
        resize([10, 10, 20, 10], [10, 10, 40, 5]),
      ),
    ).toContain('<rect x="10" y="10" width="40" height="5"/>');
    expect(
      apply(
        wrap('<circle cx="10" cy="10" r="5"/>'),
        'circle',
        resize([5, 5, 10, 10], [5, 5, 20, 20]),
      ),
    ).toContain('<circle cx="15" cy="15" r="10"/>');
    expect(
      apply(wrap('<path d="M0 0 L10 10"/>'), 'path', resize([0, 0, 10, 10], [10, 10, 20, 5])),
    ).toContain('d="M10 10 L30 15"');
    // Non-uniform circle and groups use a transform instead.
    expect(
      apply(
        wrap('<circle cx="10" cy="10" r="5"/>'),
        'circle',
        resize([5, 5, 10, 10], [5, 5, 20, 10]),
      ),
    ).toContain('transform="translate(-5 0) scale(2 1)"');
  });

  it('rotates with a transform about the given center', () => {
    expect(
      apply(wrap('<rect width="10" height="10"/>'), 'rect', {
        kind: 'rotate',
        angle: 90,
        center: { x: 5, y: 5 },
      }),
    ).toContain('<rect width="10" height="10" transform="rotate(90 5 5)"/>');
  });

  it('deletes an element with its line', () => {
    const svg = wrap('<rect width="1" height="1"/>\n  <circle r="1"/>');
    const root = analyzeSvgMetrics(svg).tree!;
    const next = applyTextChanges(svg, [deleteElementChange(root.children[0], svg)]);
    expect(next).toBe(wrap('<circle r="1"/>').replace('\n  <circle', '\n  <circle'));
    expect(next).not.toContain('rect');
  });
});

describe('Canvas selection and geometry', () => {
  it('selects top-level first, then keeps scope and drills down', () => {
    expect(idChain('0.3.1.2')).toEqual(['0.3', '0.3.1', '0.3.1.2']);
    expect(chooseSelection('0.3.1.2', null, false)).toBe('0.3');
    expect(chooseSelection('0.3.1.2', null, true)).toBe('0.3.1.2');
    // Clicking inside the selected group keeps it, so a drag moves the group.
    expect(chooseSelection('0.3.1.2', '0.3', false)).toBe('0.3');
    // Within the selection's group, siblings at the same depth are picked.
    expect(chooseSelection('0.3.2.0', '0.3.1', false)).toBe('0.3.2');
    expect(chooseSelection('0.4', '0.3.1', false)).toBe('0.4');
    expect(drillDown('0.3.1.2', '0.3')).toBe('0.3.1');
    expect(drillDown('0.3.1.2', null)).toBe('0.3');
  });

  it('resizes from the opposite side, keeps aspect when asked, never flips', () => {
    const box = { x: 0, y: 0, width: 10, height: 20 };
    expect(resizeBox(box, 'se', { x: 20, y: 30 }, false, 1)).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 30,
    });
    expect(resizeBox(box, 'nw', { x: 5, y: 5 }, false, 1)).toEqual({
      x: 5,
      y: 5,
      width: 5,
      height: 15,
    });
    expect(resizeBox(box, 'se', { x: 20, y: 25 }, true, 1)).toEqual({
      x: 0,
      y: 0,
      width: 20,
      height: 40,
    });
    expect(resizeBox(box, 'e', { x: -50, y: 0 }, false, 1)).toEqual({
      x: 0,
      y: 0,
      width: 1,
      height: 20,
    });
  });

  it('snaps edges and centers within the threshold and reports guides', () => {
    const target = { left: 100, top: 0, right: 200, bottom: 50 };
    const snapped = snapMove({ left: 96, top: 60, right: 146, bottom: 80 }, [target], 6);
    expect(snapped.dx).toBe(4);
    expect(snapped.guides).toHaveLength(1);
    expect(snapMove({ left: 50, top: 60, right: 80, bottom: 80 }, [target], 6)).toMatchObject({
      dx: 0,
      dy: 0,
    });
  });
});
