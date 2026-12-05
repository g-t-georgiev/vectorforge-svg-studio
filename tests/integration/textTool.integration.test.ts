import { describe, expect, it } from 'vite-plus/test';
import { insertChildChange, setPropertyChanges } from '../../src/shared/svgDocumentEdits';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { findElementById } from '../../src/shared/svgSource';
import {
  decodeXmlText,
  escapeXmlText,
  readTextContent,
  setTextContentChanges,
  textMarkup,
} from '../../src/shared/svgText';
import { gestureChanges } from '../../src/shared/svgTransform';
import { applyTextChanges, type TextChange } from '../../src/shared/textChanges';
import { textSizeFor } from '../../src/studio/canvas/drawTools';
import type { SvgElementNode } from '../../src/shared/types';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <text id="plain" x="10" y="20" font-size="8">Fish &amp; chips</text>
  <text id="parts" x="10" y="40">A <tspan font-weight="bold">bold</tspan> word</text>
  <text id="empty" x="10" y="60"/>
  <text id="glyphs" x="1 2 3" y="80">abc</text>
</svg>
`;

function node(id: string, text = SVG): SvgElementNode {
  const found = findElementById(analyzeSvgMetrics(text).tree, id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
}

function apply(changes: TextChange[], text = SVG): string {
  const next = applyTextChanges(text, changes);
  expect(analyzeSvgMetrics(next).metrics.valid).toBe(true);
  return next;
}

describe('Text markup', () => {
  it('escapes what XML text cannot hold, and decodes references', () => {
    expect(escapeXmlText('a < b & c > d')).toBe('a &lt; b &amp; c &gt; d');
    expect(decodeXmlText('&lt;&#65;&#x42;&amp;amp;&quot;&unknown;')).toBe('<AB&amp;"&unknown;');
  });

  it('builds a new <text> that inserts as a valid last child', () => {
    const markup = textMarkup({ x: '5', y: '6', 'font-size': '12' }, 'Tom & "Jerry" <3');
    expect(markup).toBe('<text x="5" y="6" font-size="12">Tom &amp; "Jerry" &lt;3</text>');
    const { change, childId } = insertChildChange(node('0'), SVG, markup);
    const next = apply([change]);
    expect(readTextContent(node(childId, next), next)).toBe('Tom & "Jerry" <3');
  });

  it('picks a tidy font size that shows at about 24 screen pixels', () => {
    expect(textSizeFor(1)).toBe(24);
    expect(textSizeFor(1.31)).toBe(18);
    expect(textSizeFor(10)).toBe(2.5);
    expect(textSizeFor(200)).toBe(0.12);
  });
});

describe('Text content', () => {
  it('reads and replaces plain text, keeping everything else as written', () => {
    expect(readTextContent(node('0.0'), SVG)).toBe('Fish & chips');
    const next = apply(setTextContentChanges(node('0.0'), SVG, 'Salt & <vinegar>')!);
    expect(next).toContain(
      '<text id="plain" x="10" y="20" font-size="8">Salt &amp; &lt;vinegar&gt;</text>',
    );
    expect(setTextContentChanges(node('0.0'), SVG, 'Fish & chips')).toEqual([]);
  });

  it('opens a self-closing <text>', () => {
    expect(readTextContent(node('0.2'), SVG)).toBe('');
    const next = apply(setTextContentChanges(node('0.2'), SVG, 'Hi')!);
    expect(next).toContain('<text id="empty" x="10" y="60">Hi</text>');
  });

  it('leaves text made of parts to the code editor', () => {
    expect(readTextContent(node('0.1'), SVG)).toBeNull();
    expect(setTextContentChanges(node('0.1'), SVG, 'x')).toBeNull();
    expect(readTextContent(node('0'), SVG)).toBeNull();
  });
});

describe('Text on the canvas', () => {
  it('moves plain text by its x and y', () => {
    const changes = gestureChanges(node('0.0'), SVG, {
      kind: 'move',
      local: { x: 5, y: -2 },
      parent: { x: 5, y: -2 },
    });
    expect(apply(changes)).toContain('<text id="plain" x="15" y="18" font-size="8">');
  });

  it('moves per-glyph positions and text with parts by transform', () => {
    const move = { kind: 'move' as const, local: { x: 1, y: 1 }, parent: { x: 1, y: 1 } };
    expect(apply(gestureChanges(node('0.3'), SVG, move))).toContain(
      '<text id="glyphs" x="1 2 3" y="80" transform="translate(1 1)">',
    );
    expect(apply(gestureChanges(node('0.1'), SVG, move))).toContain(
      '<text id="parts" x="10" y="40" transform="translate(1 1)">',
    );
  });

  it('sets font properties as attributes, or inside style where the element uses it', () => {
    const styled = '<svg><text style="font-weight:bold;fill:red">x</text></svg>';
    const next = apply(
      setPropertyChanges(node('0.0', styled), styled, 'font-weight', null),
      styled,
    );
    expect(next).toBe('<svg><text style="fill:red">x</text></svg>');
    expect(apply(setPropertyChanges(node('0.0'), SVG, 'font-style', 'italic'))).toContain(
      'font-size="8" font-style="italic">',
    );
  });
});
