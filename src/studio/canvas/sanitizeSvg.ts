/**
 * Builds a safe, live copy of an SVG document for the editing canvas.
 *
 * The thumbnails and exports keep using `<img src="data:...">` (secure image mode). The
 * canvas needs real elements to measure and hit-test, so it renders a copy that is
 * rebuilt node by node from an allowlist, never by injecting markup:
 *
 * - only elements in the SVG namespace from ALLOWED_ELEMENTS (no script, foreignObject,
 *   iframe, animation or unknown elements),
 * - no event handler attributes and no `javascript:` values,
 * - references (href, url(...)) only to fragments in the same document or data: images,
 *   so rendering fetches nothing,
 * - <style> text and style attributes with external url() and @import removed.
 *
 * The copy is attached inside a shadow root, which also keeps the document's CSS and ids
 * from leaking into the studio UI. Host CSP (VS Code webview) is a second layer.
 *
 * Every copied element carries `data-vf-id`, the same path id `analyzeSvgMetrics` gives
 * the element (SvgElementNode.id), computed on the original tree before anything is
 * dropped, so canvas, code and inspector selections refer to the same element.
 */
import { ensureSvgNamespaces } from '../../shared/svgPreview';

export const SVG_NS = 'http://www.w3.org/2000/svg';
const XLINK_NS = 'http://www.w3.org/1999/xlink';
const XML_NS = 'http://www.w3.org/XML/1998/namespace';

/** Attribute carrying the source element id (SvgElementNode.id). */
export const SOURCE_ID_ATTR = 'data-vf-id';

const ALLOWED_ELEMENTS = new Set([
  'svg',
  'g',
  'defs',
  'symbol',
  'use',
  'switch',
  'a',
  'path',
  'rect',
  'circle',
  'ellipse',
  'line',
  'polyline',
  'polygon',
  'text',
  'tspan',
  'textPath',
  'title',
  'desc',
  'image',
  'style',
  'linearGradient',
  'radialGradient',
  'stop',
  'pattern',
  'clipPath',
  'mask',
  'marker',
  'filter',
  'feBlend',
  'feColorMatrix',
  'feComponentTransfer',
  'feComposite',
  'feConvolveMatrix',
  'feDiffuseLighting',
  'feDisplacementMap',
  'feDistantLight',
  'feDropShadow',
  'feFlood',
  'feFuncA',
  'feFuncB',
  'feFuncG',
  'feFuncR',
  'feGaussianBlur',
  'feImage',
  'feMerge',
  'feMergeNode',
  'feMorphology',
  'feOffset',
  'fePointLight',
  'feSpecularLighting',
  'feSpotLight',
  'feTile',
  'feTurbulence',
]);

/** Elements whose text content renders or matters (others only hold whitespace). */
const TEXT_ELEMENTS = new Set(['text', 'tspan', 'textPath', 'title', 'desc', 'style']);

const SAFE_DATA_IMAGE = /^data:image\/(png|jpe?g|gif|webp|avif|svg\+xml)[;,]/i;

/** Strips whitespace and control characters browsers ignore inside URL schemes. */
function compact(value: string): string {
  // eslint-disable-next-line no-control-regex
  return value.replace(/[\s\u0000-\u001f]+/g, '').toLowerCase();
}

function isScriptUrl(value: string): boolean {
  const v = compact(value);
  return v.includes('javascript:') || v.includes('vbscript:') || v.startsWith('data:text/html');
}

function isSafeReference(value: string, allowDataImage: boolean): boolean {
  const v = value.trim();
  if (v.startsWith('#')) return true;
  return allowDataImage && SAFE_DATA_IMAGE.test(v);
}

/** Keeps url(#fragment) references; anything else would fetch, so it becomes `none`. */
function sanitizeCss(css: string): string {
  return css
    .replace(/@import[^;]*;?/gi, '')
    .replace(/url\(\s*(['"]?)(.*?)\1\s*\)/gi, (whole, _q: string, target: string) =>
      target.trim().startsWith('#') ? whole : 'none',
    )
    .replace(/expression\s*\(/gi, 'none(');
}

/**
 * Parses SVG text into a DOM element. Strict XML first; if that fails (for example an
 * editor prefix such as `sodipodi:` used without its xmlns declaration), the HTML parser's
 * lenient foreign-content rules still produce the drawing. Neither parser runs scripts.
 */
export function parseSvgElement(text: string, parser = new DOMParser()): Element | null {
  const xml = parser.parseFromString(ensureSvgNamespaces(text), 'image/svg+xml');
  const root = xml.documentElement;
  if (
    root &&
    root.localName === 'svg' &&
    root.namespaceURI === SVG_NS &&
    xml.getElementsByTagName('parsererror').length === 0
  ) {
    return root;
  }
  const html = parser.parseFromString(text, 'text/html');
  return html.querySelector('svg');
}

function copyAttributes(source: Element, target: Element, tag: string): void {
  for (const attr of Array.from(source.attributes)) {
    const name = attr.name;
    const lower = name.toLowerCase();
    const value = attr.value;

    if (lower.startsWith('on') || isScriptUrl(value)) continue;

    if (lower === 'href' || lower === 'xlink:href') {
      const allowDataImage = tag === 'image' || tag === 'feImage';
      if (tag === 'a' || !isSafeReference(value, allowDataImage)) continue;
      if (lower === 'xlink:href') target.setAttributeNS(XLINK_NS, 'xlink:href', value);
      else target.setAttribute('href', value);
      continue;
    }

    if (name.includes(':')) {
      // Editor metadata (inkscape:, sodipodi:) and xmlns declarations are not needed to
      // render; only keep xml:space, which changes text layout.
      if (lower === 'xml:space') target.setAttributeNS(XML_NS, 'xml:space', value);
      continue;
    }
    if (lower === 'xmlns' || lower === SOURCE_ID_ATTR) continue;

    target.setAttribute(
      name,
      lower === 'style' || value.includes('url(') ? sanitizeCss(value) : value,
    );
  }
}

function copyElement(source: Element, id: string, doc: Document): Element | null {
  const tag = source.localName;
  if (source.namespaceURI !== SVG_NS || !ALLOWED_ELEMENTS.has(tag)) return null;

  // <a> keeps its children but never navigates.
  const target = doc.createElementNS(SVG_NS, tag === 'a' ? 'g' : tag);
  copyAttributes(source, target, tag);
  target.setAttribute(SOURCE_ID_ATTR, id);

  let childIndex = 0;
  for (const node of Array.from(source.childNodes)) {
    if (node.nodeType === 1) {
      // Ids count every element child, kept or not, to match the source tree.
      const copy = copyElement(node as Element, `${id}.${childIndex++}`, doc);
      if (copy) target.appendChild(copy);
    } else if ((node.nodeType === 3 || node.nodeType === 4) && TEXT_ELEMENTS.has(tag)) {
      const text = node.nodeValue ?? '';
      target.appendChild(doc.createTextNode(tag === 'style' ? sanitizeCss(text) : text));
    }
  }
  return target;
}

/**
 * Returns a sanitized copy of the document's root <svg>, created in `doc`, or null when
 * the text has no renderable <svg> root.
 */
export function sanitizeSvgForCanvas(text: string, doc: Document = document): SVGSVGElement | null {
  const root = parseSvgElement(text);
  if (!root || root.localName !== 'svg') return null;
  return copyElement(root, '0', doc) as SVGSVGElement | null;
}
