import { describe, expect, it } from 'vite-plus/test';
import {
  findElementAtOffset,
  findElementById,
  removeAttributeChange,
  setAttributeChange,
} from '../../src/shared/svgSource';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { applyTextChanges, diffText } from '../../src/shared/textChanges';
import type { SvgElementNode } from '../../src/shared/types';

const SOURCE = `<?xml version="1.0"?>
<!-- keep me -->
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <g id='layer' transform="translate(5 5)">
    <rect x="10" y="20"   width="30" height="40"/>
    <circle cx="50" cy="50" r="10"></circle>
  </g>
  <path d="M0 0L10 10"/>
</svg>
`;

function tree(text = SOURCE): SvgElementNode {
  const { tree: root } = analyzeSvgMetrics(text);
  if (!root) throw new Error('expected an element tree');
  return root;
}

function byTag(root: SvgElementNode, tag: string): SvgElementNode {
  const stack = [root];
  while (stack.length) {
    const node = stack.pop()!;
    if (node.tag === tag) return node;
    stack.push(...node.children);
  }
  throw new Error(`no <${tag}>`);
}

describe('Parser source positions', () => {
  it('records element ranges that slice back to the written markup', () => {
    const root = tree();
    const rect = byTag(root, 'rect');
    expect(SOURCE.slice(rect.source.start, rect.source.end)).toBe(
      '<rect x="10" y="20"   width="30" height="40"/>',
    );
    expect(rect.source.openEnd).toBe(rect.source.end);

    const circle = byTag(root, 'circle');
    expect(SOURCE.slice(circle.source.start, circle.source.openEnd)).toBe(
      '<circle cx="50" cy="50" r="10">',
    );
    expect(SOURCE.slice(circle.source.start, circle.source.end)).toBe(
      '<circle cx="50" cy="50" r="10"></circle>',
    );

    expect(SOURCE.slice(root.source.start, root.source.end).endsWith('</svg>')).toBe(true);
  });

  it('records attribute name and value offsets, including single quotes', () => {
    const g = byTag(tree(), 'g');
    for (const attr of g.source.attributes) {
      expect(SOURCE.slice(attr.nameStart, attr.nameStart + attr.name.length)).toBe(attr.name);
      expect(SOURCE.slice(attr.valueStart, attr.valueEnd)).toBe(attr.value);
    }
    expect(g.source.attributes.map((a) => a.quote)).toEqual(["'", '"']);
  });

  it('finds the innermost element at an offset', () => {
    const root = tree();
    const rect = byTag(root, 'rect');
    expect(findElementAtOffset(root, rect.source.start + 3)?.tag).toBe('rect');
    const g = byTag(root, 'g');
    // Whitespace between children belongs to the parent.
    expect(findElementAtOffset(root, rect.source.end)?.tag).toBe('g');
    expect(findElementAtOffset(root, g.source.end)?.tag).toBe('svg');
    expect(findElementAtOffset(root, 0)).toBeNull();
    expect(findElementById(root, rect.id)?.tag).toBe('rect');
  });

  it('keeps a usable range for an unclosed element', () => {
    const broken = '<svg viewBox="0 0 1 1"><g>';
    const root = analyzeSvgMetrics(broken).tree!;
    expect(root.source.end).toBeGreaterThanOrEqual(root.source.openEnd);
  });
});

describe('Source-mapped attribute edits', () => {
  it('replaces only the value of an existing attribute', () => {
    const rect = byTag(tree(), 'rect');
    const change = setAttributeChange(rect, 'width', '35.5');
    const next = applyTextChanges(SOURCE, [change]);
    expect(change.to - change.from).toBe(2);
    expect(next).toBe(SOURCE.replace('width="30"', 'width="35.5"'));
  });

  it('appends a new attribute after the last one and keeps the rest of the file', () => {
    const rect = byTag(tree(), 'rect');
    const next = applyTextChanges(SOURCE, [setAttributeChange(rect, 'fill', 'red')]);
    expect(next).toBe(SOURCE.replace('height="40"/>', 'height="40" fill="red"/>'));
    expect(next.startsWith('<?xml version="1.0"?>\n<!-- keep me -->')).toBe(true);
  });

  it('inserts after the tag name when there are no attributes', () => {
    const text = '<svg><g/></svg>';
    const g = byTag(tree(text), 'g');
    expect(applyTextChanges(text, [setAttributeChange(g, 'opacity', '.5')])).toBe(
      '<svg><g opacity=".5"/></svg>',
    );
  });

  it('escapes values for the quote style in use', () => {
    const g = byTag(tree(), 'g');
    const next = applyTextChanges(SOURCE, [setAttributeChange(g, 'id', "it's & <x>")]);
    expect(next).toContain("id='it&apos;s &amp; &lt;x>'");
    expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
  });

  it('removes an attribute with its leading whitespace', () => {
    const rect = byTag(tree(), 'rect');
    const change = removeAttributeChange(rect, 'width', SOURCE)!;
    expect(applyTextChanges(SOURCE, [change])).toContain('<rect x="10" y="20" height="40"/>');
    expect(removeAttributeChange(rect, 'missing', SOURCE)).toBeNull();
  });

  it('applies several edits computed against the same text', () => {
    const root = tree();
    const rect = byTag(root, 'rect');
    const circle = byTag(root, 'circle');
    const next = applyTextChanges(SOURCE, [
      setAttributeChange(circle, 'r', '12'),
      setAttributeChange(rect, 'x', '11'),
    ]);
    expect(next).toContain('<rect x="11" y="20"');
    expect(next).toContain('r="12"></circle>');
  });
});

describe('Text changes', () => {
  it('rejects overlapping or out-of-range changes', () => {
    expect(() =>
      applyTextChanges('abcdef', [
        { from: 1, to: 4, insert: '' },
        { from: 3, to: 5, insert: '' },
      ]),
    ).toThrow(RangeError);
    expect(() => applyTextChanges('abc', [{ from: 2, to: 9, insert: '' }])).toThrow(RangeError);
  });

  it('diffs to the minimal single change', () => {
    expect(diffText('same', 'same')).toBeNull();
    expect(diffText('<rect x="1"/>', '<rect x="12"/>')).toEqual({ from: 10, to: 10, insert: '2' });
    for (const [a, b] of [
      ['', 'abc'],
      ['abc', ''],
      ['aaa', 'aaaa'],
      ['line1\nline2', 'line1\nLINE2\nline3'],
    ]) {
      const change = diffText(a, b)!;
      expect(applyTextChanges(a, [change])).toBe(b);
    }
  });

  it('never splits a surrogate pair', () => {
    const change = diffText('a😀b', 'a😃b')!;
    expect(change.insert).toBe('😃');
    expect(applyTextChanges('a😀b', [change])).toBe('a😃b');
  });
});
