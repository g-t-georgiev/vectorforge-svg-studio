import { describe, expect, it } from 'vite-plus/test';
import { optimizeSvgSource } from '../../extension/src/optimizer';
import { ensureSvgNamespaces, svgToDataUri } from '../../src/shared/svgPreview';
import { highlightXmlLine } from '../../src/studio/xmlHighlight';

const EXT_SETTINGS = {
  removeComments: true,
  stripMetadata: true,
  roundPrecision: true,
  floatPrecision: 2,
  minifyPaths: true,
  preferViewBox: true,
};

/** Strips the highlighter's own <span class="..."> wrappers; anything left that looks like a tag is injected markup. */
function injectedTags(html: string): string[] {
  return html.replace(/<span class="[^"]*">|<\/span>/g, '').match(/<[a-z!/?]/gi) ?? [];
}

describe('XML editor highlighter escaping', () => {
  it.each([
    '<a <img src=x onerror=alert(1)// >',
    '<svg <script>alert(1)</script>',
    '<rect x=1 <iframe srcdoc=x>',
    '<!-- <img src=x onerror=alert(1)> -->',
    'text <b>bold</b> & more',
  ])('never emits raw markup for %s', (line) => {
    expect(injectedTags(highlightXmlLine(line))).toEqual([]);
  });

  it('still highlights attributes', () => {
    const html = highlightXmlLine('<rect width="10"/>');
    expect(html).toContain('text-vf-syn-attr');
    expect(html).toContain('"10"');
  });
});

describe('Isolated <img> preview', () => {
  it('adds missing svg/xlink namespaces so <img> can parse the document', () => {
    const out = ensureSvgNamespaces('<svg viewBox="0 0 1 1"><use xlink:href="#a"/></svg>');
    expect(out).toContain('xmlns="http://www.w3.org/2000/svg"');
    expect(out).toContain('xmlns:xlink="http://www.w3.org/1999/xlink"');
    const untouched = '<svg xmlns="http://www.w3.org/2000/svg"><rect/></svg>';
    expect(ensureSvgNamespaces(untouched)).toBe(untouched);
  });

  it('encodes markup into a data URI', () => {
    expect(svgToDataUri('<svg/>')).toMatch(/^data:image\/svg\+xml;charset=utf-8,%3Csvg/);
  });
});

describe('Extension optimizer (shared AST engine)', () => {
  it('removes an Inkscape namedview that has children without leaving orphan tags', () => {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" xmlns:sodipodi="s" xmlns:inkscape="i" viewBox="0 0 1 1" width="10" height="10"><sodipodi:namedview id="n"><inkscape:grid id="g"/></sodipodi:namedview><rect width="1" height="1"/></svg>`;
    const result = optimizeSvgSource(svg, EXT_SETTINGS);
    expect(result.valid).toBe(true);
    expect(result.optimizedSvg).not.toContain('namedview');
    expect(result.optimizedSvg).not.toMatch(/\swidth="10"|\sheight="10"/);
  });

  it('does not round unrelated attributes such as data-x', () => {
    const result = optimizeSvgSource(
      `<svg viewBox="0 0 9 9"><rect data-x="1.23456" x="1.23456"/></svg>`,
      EXT_SETTINGS,
    );
    expect(result.optimizedSvg).toContain('data-x="1.23456"');
    expect(result.optimizedSvg).toContain('x="1.23"');
  });

  it('keeps spaces between tspans', () => {
    const result = optimizeSvgSource(
      `<svg viewBox="0 0 9 9"><text><tspan>Hello</tspan> <tspan>World</tspan></text></svg>`,
      EXT_SETTINGS,
    );
    expect(result.optimizedSvg).toContain('<tspan>Hello</tspan> <tspan>World</tspan>');
  });

  it('refuses to rewrite malformed XML', () => {
    const broken = '<svg><g></svg>';
    const result = optimizeSvgSource(broken, EXT_SETTINGS);
    expect(result.valid).toBe(false);
    expect(result.error).toContain('Mismatched closing tag');
    expect(result.optimizedSvg).toBe(broken);
  });
});
