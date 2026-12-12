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

/**
 * The markup as a `data:image/svg+xml` URI, for an <img src> and for the studio's
 * "Copy as data URI". Besides what encodeURIComponent escapes, the quotes and parentheses
 * it leaves alone are escaped too, so the result can be pasted into CSS `url(...)`, quoted
 * or not, without ending it early.
 */
export function svgToDataUri(svg: string): string {
  const encoded = encodeURIComponent(ensureSvgNamespaces(svg)).replace(
    /['()]/g,
    (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`,
  );
  return `data:image/svg+xml;charset=utf-8,${encoded}`;
}
