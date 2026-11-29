/**
 * Preview isolation: SVG markup is rendered through <img src="data:image/svg+xml,...">,
 * never injected into the page DOM. Browsers run SVG loaded as an image in "secure
 * animated mode": no scripts, no event handlers, no external fetches, and no CSS bleed
 * into the host page. This replaces regex sanitizing, which could be bypassed.
 */

const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';

/**
 * An <img> parses SVG as strict XML, so a root <svg> without xmlns (fine when inlined
 * into HTML) would not render. Add the default and xlink namespaces when missing.
 */
export function ensureSvgNamespaces(svg: string): string {
  return svg.replace(/<svg\b([^>]*)>/i, (full: string, attrs: string) => {
    let extra = '';
    if (!/\sxmlns\s*=/.test(attrs)) extra += ` xmlns="${SVG_NS}"`;
    if (/\bxlink:/.test(svg) && !/\sxmlns:xlink\s*=/.test(attrs)) {
      extra += ` xmlns:xlink="${XLINK_NS}"`;
    }
    return extra ? `<svg${extra}${attrs}>` : full;
  });
}

export function svgToDataUri(svg: string): string {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(ensureSvgNamespaces(svg))}`;
}
