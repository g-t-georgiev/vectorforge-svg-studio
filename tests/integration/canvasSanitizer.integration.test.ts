// @vitest-environment happy-dom
import { describe, expect, it } from 'vite-plus/test';
import { SOURCE_ID_ATTR, sanitizeSvgForCanvas } from '../../src/studio/canvas/sanitizeSvg';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import type { SvgElementNode } from '../../src/shared/types';

function render(svg: string): SVGSVGElement {
  const out = sanitizeSvgForCanvas(svg, document);
  if (!out) throw new Error('expected a rendered <svg>');
  return out;
}

function markup(svg: string): string {
  return render(svg).outerHTML;
}

describe('Canvas sanitizer: active content', () => {
  it('drops script, foreignObject, animation and non-SVG elements', () => {
    const out = markup(`<svg xmlns="http://www.w3.org/2000/svg">
      <script>alert(1)</script>
      <foreignObject><div xmlns="http://www.w3.org/1999/xhtml"><iframe src="https://x"/></div></foreignObject>
      <set attributeName="href" to="javascript:alert(1)"/>
      <animate attributeName="x" values="0;10"/>
      <rect width="1" height="1"/>
    </svg>`);
    expect(out).not.toMatch(/script|foreignObject|iframe|<set|<animate|alert/i);
    expect(out).toContain('<rect');
  });

  it('drops event handlers and script URLs in any attribute', () => {
    const out = markup(`<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)">
      <rect width="1" height="1" onclick="alert(2)" ONMOUSEOVER="alert(3)"/>
      <a href="javascript:alert(4)"><circle r="1"/></a>
      <rect width="1" height="1" fill="java&#10;script:alert(5)"/>
    </svg>`);
    expect(out).not.toMatch(/onload|onclick|onmouseover|javascript|alert/i);
    // <a> becomes a plain group that keeps its drawing but never navigates.
    expect(out).toMatch(/<g[^>]*><circle/);
  });

  it('keeps fragment references and data images but drops external fetches', () => {
    const out =
      markup(`<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink">
      <defs><linearGradient id="g"><stop offset="0"/></linearGradient><path id="p" d="M0 0"/></defs>
      <use href="#p"/>
      <use xlink:href="https://evil.example/sprite.svg#icon"/>
      <image href="data:image/png;base64,AAAA" width="1" height="1"/>
      <image href="https://tracker.example/pixel.png" width="1" height="1"/>
      <rect width="1" height="1" fill="url(#g)" stroke="url(https://evil.example/x.svg#a)"/>
      <rect width="1" height="1" style="fill: url(https://evil.example/a.png); stroke: url(#g)"/>
      <style>@import url(https://evil.example/a.css); rect { fill: url('https://evil.example/b.svg#c'); }</style>
    </svg>`);
    expect(out).toContain('href="#p"');
    expect(out).toContain('data:image/png;base64,AAAA');
    expect(out).toContain('fill="url(#g)"');
    expect(out).toContain('stroke: url(#g)');
    expect(out).not.toContain('evil.example');
    expect(out).not.toContain('tracker.example');
    expect(out).not.toContain('@import');
  });

  it('drops editor metadata attributes but keeps presentation attributes', () => {
    const out = markup(
      `<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape"><g inkscape:label="Layer" fill="red" transform="translate(1 2)"/></svg>`,
    );
    expect(out).not.toContain('inkscape');
    expect(out).toContain('fill="red"');
    expect(out).toContain('transform="translate(1 2)"');
  });
});

describe('Canvas sanitizer: source ids', () => {
  const SOURCE = `<?xml version="1.0"?>
<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
  <metadata>dropped</metadata>
  <script>dropped()</script>
  <g id="layer">
    <rect width="1" height="1"/>
    <foreignObject/>
    <circle r="1"/>
  </g>
  <!-- comment -->
  <path d="M0 0"/>
</svg>`;

  function ids(node: SvgElementNode, out = new Map<string, string>()): Map<string, string> {
    out.set(node.id, node.tag);
    node.children.forEach((child) => ids(child, out));
    return out;
  }

  it('tags every kept element with the id the element tree uses', () => {
    const expected = ids(analyzeSvgMetrics(SOURCE).tree!);
    const rendered = render(SOURCE);
    const tagged = [rendered, ...Array.from(rendered.querySelectorAll(`[${SOURCE_ID_ATTR}]`))];
    expect(tagged.length).toBeGreaterThan(3);
    for (const el of tagged) {
      const id = el.getAttribute(SOURCE_ID_ATTR)!;
      expect(expected.get(id)).toBe(el.localName);
    }
    // Dropped siblings still count, so later elements keep their source position.
    expect(rendered.querySelector('circle')!.getAttribute(SOURCE_ID_ATTR)).toBe('0.2.2');
    expect(rendered.querySelector('path')!.getAttribute(SOURCE_ID_ATTR)).toBe('0.3');
  });

  it('renders a document whose root lacks the SVG namespace', () => {
    expect(
      render('<svg viewBox="0 0 1 1"><rect width="1" height="1"/></svg>').querySelector('rect'),
    ).not.toBeNull();
  });

  it('returns null when there is no <svg> root', () => {
    expect(sanitizeSvgForCanvas('<div>nope</div>', document)).toBeNull();
  });
});
