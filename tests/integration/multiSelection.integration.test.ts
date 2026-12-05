import { describe, expect, it } from 'vite-plus/test';
import {
  deleteElementsChanges,
  groupChanges,
  normalizeSelection,
  parentOf,
  reorderElementsChanges,
  toggleInSelection,
  ungroupBlocker,
  ungroupChanges,
} from '../../src/shared/svgSelectionEdits';
import { findElementAtOffset, findElementById } from '../../src/shared/svgSource';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { gestureChanges } from '../../src/shared/svgTransform';
import { prependMatrix } from '../../src/shared/transformList';
import { applyTextChanges, type TextChange } from '../../src/shared/textChanges';
import type { SvgElementNode } from '../../src/shared/types';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="a" width="10" height="10"/>
  <circle id="b" r="5"/>
  <ellipse id="c" rx="4" ry="2"/>
  <g id="layer" transform="translate(5 5)" fill="red">
    <rect id="d" width="1" height="1"/>
    <path id="e" d="M0 0 L1 1" fill="blue" transform="scale(2)"/>
  </g>
</svg>
`;

const tree = (text: string) => analyzeSvgMetrics(text).tree;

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

const domId = (text: string, id: string) => node(id, text).attributes.id;

describe('Selection rules', () => {
  it('drops duplicates and elements whose group is also selected', () => {
    expect(normalizeSelection(['0.1', '0.3.0', '0.1', '0.3'])).toEqual(['0.1', '0.3']);
  });

  it('toggles an element, replacing its ancestors and descendants', () => {
    expect(toggleInSelection(['0.1', '0.2'], '0.1')).toEqual(['0.2']);
    expect(toggleInSelection(['0.1'], '0.2')).toEqual(['0.1', '0.2']);
    expect(toggleInSelection(['0.3', '0.1'], '0.3.0')).toEqual(['0.1', '0.3.0']);
    expect(toggleInSelection(['0.3.0', '0.3.1'], '0.3')).toEqual(['0.3']);
    expect(parentOf('0.3.1')).toBe('0.3');
    expect(parentOf('0')).toBeNull();
  });
});

describe('Deleting several elements', () => {
  it('removes each element and its line in one change list', () => {
    const next = apply(deleteElementsChanges([node('0.0'), node('0.2'), node('0.3.0')], SVG));
    expect(next).not.toContain('id="a"');
    expect(next).not.toContain('id="c"');
    expect(next).not.toContain('id="d"');
    expect(next).toContain('viewBox="0 0 100 100">\n  <circle id="b" r="5"/>\n  <g id="layer"');
  });

  it('never deletes the root, and a group covers its children', () => {
    expect(deleteElementsChanges([node('0')], SVG)).toEqual([]);
    const next = apply(deleteElementsChanges([node('0.3'), node('0.3.1')], SVG));
    expect(next).not.toContain('id="layer"');
  });
});

describe('Reordering several elements', () => {
  it('moves a run of siblings back as a block, keeping their order', () => {
    const result = reorderElementsChanges(
      (n) => findElementById(tree(SVG), parentOf(n.id)!),
      [node('0.1'), node('0.2')],
      -1,
      SVG,
    )!;
    const next = apply(result.changes);
    const order = tree(next)!.children.map((c) => c.attributes.id);
    expect(order).toEqual(['b', 'c', 'a', 'layer']);
    // The neighbor that moved past the block is found at its new offset.
    expect(findElementAtOffset(tree(next), result.neighbors[0].newStart)?.attributes.id).toBe('a');
  });

  it('moves separate runs forward independently', () => {
    const result = reorderElementsChanges(
      (n) => findElementById(tree(SVG), parentOf(n.id)!),
      [node('0.0'), node('0.2')],
      1,
      SVG,
    )!;
    const next = apply(result.changes);
    expect(tree(next)!.children.map((c) => c.attributes.id)).toEqual(['b', 'a', 'layer', 'c']);
    for (const { node: moved, newStart } of result.neighbors) {
      expect(findElementAtOffset(tree(next), newStart)?.attributes.id).toBe(moved.attributes.id);
    }
  });

  it('does nothing when the block is already at the end', () => {
    expect(
      reorderElementsChanges(
        (n) => findElementById(tree(SVG), parentOf(n.id)!),
        [node('0.0')],
        -1,
        SVG,
      ),
    ).toBeNull();
  });
});

describe('Grouping', () => {
  it('wraps siblings in a <g> where the frontmost one was, re-indented', () => {
    const result = groupChanges([node('0.2'), node('0.0')], SVG)!;
    const next = apply(result.changes);
    expect(next).toContain(
      '  <circle id="b" r="5"/>\n  <g>\n    <rect id="a" width="10" height="10"/>\n    <ellipse id="c" rx="4" ry="2"/>\n  </g>\n  <g id="layer"',
    );
    expect(result.groupId).toBe('0.1');
    expect(node('0.1', next).children.map((c) => c.attributes.id)).toEqual(['a', 'c']);
  });

  it('works on single-line documents and refuses elements of different groups', () => {
    const inline = '<svg><rect id="a"/><rect id="b"/></svg>';
    const result = groupChanges([node('0.0', inline), node('0.1', inline)], inline)!;
    expect(apply(result.changes, inline)).toBe('<svg><g><rect id="a"/><rect id="b"/></g></svg>');
    expect(groupChanges([node('0.0'), node('0.3.0')], SVG)).toBeNull();
  });
});

describe('Ungrouping', () => {
  it('hands the transform and inherited paint down to the children', () => {
    const result = ungroupChanges(node('0.3'), SVG)!;
    const next = apply(result.changes);
    expect(next).toContain(
      '  <ellipse id="c" rx="4" ry="2"/>\n  <rect id="d" width="1" height="1" transform="translate(5 5)" fill="red"/>\n  <path id="e" d="M0 0 L1 1" fill="blue" transform="translate(5 5) scale(2)"/>\n</svg>',
    );
    expect(result.childIds).toEqual(['0.3', '0.4']);
    expect(domId(next, '0.3')).toBe('d');
  });

  it('refuses groups whose look depends on being a group', () => {
    const svg = (attrs: string, rest = '') => `<svg><g ${attrs}><rect/></g>${rest}</svg>`;
    expect(ungroupBlocker(node('0.0', svg('opacity="0.5"')), svg('opacity="0.5"'))).toMatch(
      /opacity/,
    );
    expect(
      ungroupBlocker(node('0.0', svg('style="filter:blur(1px)"')), svg('style="filter:blur(1px)"')),
    ).toMatch(/filter/);
    const referenced = svg('id="g1"', '<use href="#g1"/>');
    expect(ungroupBlocker(node('0.0', referenced), referenced)).toMatch(/g1/);
    expect(
      ungroupBlocker(node('0.0', svg('id="g2" fill="red"')), svg('id="g2" fill="red"')),
    ).toBeNull();
    expect(ungroupChanges(node('0.0', svg('opacity="0.5"')), svg('opacity="0.5"'))).toBeNull();
  });
});

describe('Matrix gestures', () => {
  it('prepends a matrix, composes with an earlier one, and keeps translations simple', () => {
    expect(prependMatrix([], [1, 0, 0, 1, 3, 4])).toEqual([{ name: 'translate', args: [3, 4] }]);
    const once = prependMatrix([{ name: 'scale', args: [2] }], [0, 1, -1, 0, 0, 0]);
    expect(once).toEqual([
      { name: 'matrix', args: [0, 1, -1, 0, 0, 0] },
      { name: 'scale', args: [2] },
    ]);
    const twice = prependMatrix(once, [0, 1, -1, 0, 0, 0]);
    expect(twice[0].name).toBe('matrix');
    // (+ 0 turns -0 into 0.)
    expect(twice[0].args.map((v) => v + 0)).toEqual([-1, 0, 0, -1, 0, 0]);
  });

  it('writes the matrix in front of the element transform', () => {
    const changes = gestureChanges(node('0.3.1'), SVG, {
      kind: 'matrix',
      parent: [0.5, 0, 0, 2, 1, 1],
    });
    expect(apply(changes)).toContain('transform="matrix(0.5 0 0 2 1 1) scale(2)"');
  });
});
