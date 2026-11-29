import type {
  OptimizationOptions,
  OptimizationPassResult,
  OptimizationResponse,
  SvgElementNode,
  SvgMetrics,
  SvgValidationError,
} from './types.ts';

interface ElementAst {
  kind: 'element';
  tag: string;
  attributes: Array<{ name: string; value: string }>;
  children: AstNode[];
  line: number;
}

interface TextAst {
  kind: 'text';
  text: string;
}

interface CommentAst {
  kind: 'comment';
  text: string;
}

interface ProcessingAst {
  kind: 'processing';
  text: string;
}

type AstNode = ElementAst | TextAst | CommentAst | ProcessingAst;

const VOID_OR_INLINE_PRESERVE = new Set(['text', 'tspan', 'style', 'script']);

const DEFAULT_ATTR_VALUES: Record<string, Record<string, string>> = {
  '*': {
    opacity: '1',
    'fill-opacity': '1',
    'stroke-opacity': '1',
    'fill-rule': 'nonzero',
    'clip-rule': 'nonzero',
    'stroke-dashoffset': '0',
    'stroke-miterlimit': '4',
  },
  svg: {
    x: '0',
    y: '0',
    'xml:space': 'preserve',
  },
};

function getLineCol(input: string, index: number): { line: number; column: number } {
  const slice = input.slice(0, Math.max(0, index));
  const lines = slice.split('\n');
  return {
    line: lines.length,
    column: lines[lines.length - 1].length + 1,
  };
}

export function utf8Bytes(str: string): number {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str).length;
  }
  return Buffer.byteLength(str, 'utf8');
}

function parseAttributes(raw: string): {
  attrs: Array<{ name: string; value: string }>;
  selfClosing: boolean;
} {
  let trimmed = raw.trim();
  let selfClosing = false;
  if (trimmed.endsWith('/')) {
    selfClosing = true;
    trimmed = trimmed.slice(0, -1).trim();
  }

  const attrs: Array<{ name: string; value: string }> = [];
  const attrRegex = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let match: RegExpExecArray | null;
  while ((match = attrRegex.exec(trimmed)) !== null) {
    const name = match[1];
    if (!name) continue;
    const value = match[2] ?? match[3] ?? match[4] ?? '';
    attrs.push({ name, value });
  }
  return { attrs, selfClosing };
}

export function parseSvgAst(input: string): { nodes: AstNode[]; error: SvgValidationError | null } {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      nodes: [],
      error: { message: 'Document is empty. Add an <svg> root element.', line: 1, column: 1 },
    };
  }

  const rootChildren: AstNode[] = [];
  const stack: ElementAst[] = [];
  let cursor = 0;

  const pushNode = (node: AstNode) => {
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      rootChildren.push(node);
    }
  };

  while (cursor < input.length) {
    const lt = input.indexOf('<', cursor);
    if (lt === -1) {
      const tail = input.slice(cursor);
      if (tail) pushNode({ kind: 'text', text: tail });
      break;
    }

    if (lt > cursor) {
      pushNode({ kind: 'text', text: input.slice(cursor, lt) });
    }

    // Comment
    if (input.startsWith('<!--', lt)) {
      const end = input.indexOf('-->', lt + 4);
      if (end === -1) {
        const pos = getLineCol(input, lt);
        return { nodes: rootChildren, error: { message: 'Unclosed XML comment <!--', ...pos } };
      }
      pushNode({ kind: 'comment', text: input.slice(lt + 4, end) });
      cursor = end + 3;
      continue;
    }

    // CDATA
    if (input.startsWith('<![CDATA[', lt)) {
      const end = input.indexOf(']]>', lt + 9);
      if (end === -1) {
        const pos = getLineCol(input, lt);
        return { nodes: rootChildren, error: { message: 'Unclosed CDATA section', ...pos } };
      }
      pushNode({ kind: 'text', text: input.slice(lt, end + 3) });
      cursor = end + 3;
      continue;
    }

    // Processing instruction or DOCTYPE
    if (input.startsWith('<?', lt) || input.startsWith('<!', lt)) {
      const endChar = input.startsWith('<?', lt) ? '?>' : '>';
      const end = input.indexOf(endChar, lt + 2);
      if (end === -1) {
        const pos = getLineCol(input, lt);
        return {
          nodes: rootChildren,
          error: { message: 'Unclosed XML declaration or DOCTYPE', ...pos },
        };
      }
      pushNode({ kind: 'processing', text: input.slice(lt, end + endChar.length) });
      cursor = end + endChar.length;
      continue;
    }

    // Find closing '>' respecting quotes
    let gt = -1;
    let quote: string | null = null;
    for (let i = lt + 1; i < input.length; i++) {
      const ch = input[i];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === '>') {
        gt = i;
        break;
      }
    }

    if (gt === -1) {
      const pos = getLineCol(input, lt);
      return {
        nodes: rootChildren,
        error: { message: 'Unclosed tag bracket < without matching >', ...pos },
      };
    }

    const inside = input.slice(lt + 1, gt);
    const pos = getLineCol(input, lt);

    // Closing tag
    if (inside.trim().startsWith('/')) {
      const closeTag = inside.trim().slice(1).trim();
      if (stack.length === 0) {
        return {
          nodes: rootChildren,
          error: {
            message: `Unexpected closing tag </${closeTag}> with no matching opening tag`,
            ...pos,
          },
        };
      }
      const top = stack.pop()!;
      if (top.tag !== closeTag) {
        return {
          nodes: rootChildren,
          error: {
            message: `Mismatched closing tag </${closeTag}>; expected </${top.tag}> (opened on line ${top.line})`,
            ...pos,
          },
        };
      }
      cursor = gt + 1;
      continue;
    }

    // Opening tag
    const spaceIdx = inside.search(/\s|\/$/);
    const tag = spaceIdx === -1 ? inside.trim() : inside.slice(0, spaceIdx).trim();
    if (!tag || !/^[A-Za-z_][\w:.-]*$/.test(tag)) {
      return {
        nodes: rootChildren,
        error: { message: `Invalid XML tag name near "<${inside.slice(0, 20)}"`, ...pos },
      };
    }

    const attrRaw = spaceIdx === -1 ? '' : inside.slice(spaceIdx);
    const { attrs, selfClosing } = parseAttributes(attrRaw);
    const el: ElementAst = {
      kind: 'element',
      tag,
      attributes: attrs,
      children: [],
      line: pos.line,
    };

    pushNode(el);
    if (!selfClosing) {
      stack.push(el);
    }
    cursor = gt + 1;
  }

  if (stack.length > 0) {
    const unclosed = stack[stack.length - 1];
    return {
      nodes: rootChildren,
      error: {
        message: `Unclosed element <${unclosed.tag}> opened on line ${unclosed.line}`,
        line: unclosed.line,
        column: 1,
      },
    };
  }

  const rootSvg = rootChildren.find(
    (n): n is ElementAst => n.kind === 'element' && n.tag.toLowerCase() === 'svg',
  );
  if (!rootSvg) {
    return {
      nodes: rootChildren,
      error: { message: 'Missing root <svg> element.', line: 1, column: 1 },
    };
  }

  return { nodes: rootChildren, error: null };
}

function serializeAst(nodes: AstNode[], pretty: boolean, indentSize = 2, depth = 0): string {
  const pad = pretty ? ' '.repeat(depth * indentSize) : '';
  const parts: string[] = [];

  for (const node of nodes) {
    if (node.kind === 'processing') {
      parts.push(`${pad}${node.text.trim()}`);
      continue;
    }
    if (node.kind === 'comment') {
      parts.push(`${pad}<!--${node.text}-->`);
      continue;
    }
    if (node.kind === 'text') {
      const cleaned = pretty ? node.text.trim() : node.text;
      if (cleaned) {
        parts.push(pretty ? `${pad}${cleaned}` : cleaned);
      }
      continue;
    }

    const attrString = node.attributes.map((a) => `${a.name}="${a.value}"`).join(' ');
    const open = attrString ? `<${node.tag} ${attrString}` : `<${node.tag}`;

    if (node.children.length === 0) {
      parts.push(`${pad}${open}/>`);
      continue;
    }

    const hasOnlyText = node.children.every((c) => c.kind === 'text');
    if (hasOnlyText || VOID_OR_INLINE_PRESERVE.has(node.tag)) {
      const inner = node.children
        .map((c) =>
          c.kind === 'text' ? (pretty ? c.text.trim() : c.text) : serializeAst([c], false),
        )
        .join('');
      parts.push(`${pad}${open}>${inner}</${node.tag}>`);
      continue;
    }

    const meaningfulChildren = node.children.filter(
      (c) => c.kind !== 'text' || c.text.trim().length > 0,
    );
    if (meaningfulChildren.length === 0) {
      parts.push(`${pad}${open}/>`);
      continue;
    }

    if (pretty) {
      const inner = serializeAst(meaningfulChildren, true, indentSize, depth + 1);
      parts.push(`${pad}${open}>\n${inner}\n${pad}</${node.tag}>`);
    } else {
      const inner = serializeAst(meaningfulChildren, false);
      parts.push(`${open}>${inner}</${node.tag}>`);
    }
  }

  return pretty ? parts.join('\n') : parts.join('');
}

export function formatSvgXml(svg: string, indent = 2): string {
  const { nodes, error } = parseSvgAst(svg);
  if (error) return svg;
  return serializeAst(nodes, true, indent, 0);
}

function roundNumberToken(numStr: string, precision: number): string {
  const num = Number(numStr);
  if (!Number.isFinite(num)) return numStr;
  const rounded = Number(num.toFixed(precision));
  if (Object.is(rounded, -0)) return '0';
  let out = String(rounded);
  if (out.startsWith('0.')) out = out.slice(1);
  if (out.startsWith('-0.')) out = '-' + out.slice(2);
  return out;
}

function roundNumericAttributes(value: string, precision: number): string {
  return value.replace(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g, (token) =>
    roundNumberToken(token, precision),
  );
}

function compactPathData(d: string): string {
  return d
    .replace(/[\r\n\t]+/g, ' ')
    .replace(/\s*,\s*/g, ',')
    .replace(/\s+/g, ' ')
    .replace(/\s*([MmLlHhVvCcSsQqTtAaZz])\s*/g, '$1')
    .replace(/(\d)-/g, '$1 -')
    .replace(/,\s*-/g, ' -')
    .trim();
}

function cloneAst(nodes: AstNode[]): AstNode[] {
  return nodes.map((n) => {
    if (n.kind !== 'element') return { ...n };
    return {
      ...n,
      attributes: n.attributes.map((a) => ({ ...a })),
      children: cloneAst(n.children),
    };
  });
}

function walkElements(nodes: AstNode[], fn: (el: ElementAst) => void) {
  for (const n of nodes) {
    if (n.kind === 'element') {
      fn(n);
      walkElements(n.children, fn);
    }
  }
}

function applyPass(
  nodes: AstNode[],
  passId: keyof Omit<OptimizationOptions, 'floatPrecision'>,
  floatPrecision: number,
): AstNode[] {
  const cloned = cloneAst(nodes);

  switch (passId) {
    case 'removeCommentsAndDoctype': {
      const filterRec = (list: AstNode[]): AstNode[] =>
        list
          .filter((n) => n.kind !== 'comment' && n.kind !== 'processing')
          .map((n) => (n.kind === 'element' ? { ...n, children: filterRec(n.children) } : n));
      return filterRec(cloned);
    }

    case 'stripEditorMetadata': {
      const editorPrefixes = ['inkscape:', 'sodipodi:', 'sketch:', 'illustrator:'];
      const editorAttrNames = new Set([
        'xmlns:inkscape',
        'xmlns:sodipodi',
        'xmlns:sketch',
        'xmlns:dc',
        'xmlns:cc',
        'xmlns:rdf',
        'data-name',
        'enable-background',
      ]);
      const editorTags = new Set(['metadata', 'sodipodi:namedview', 'title', 'desc']);
      const filterRec = (list: AstNode[]): AstNode[] =>
        list
          .filter((n) => !(n.kind === 'element' && editorTags.has(n.tag.toLowerCase())))
          .map((n) => {
            if (n.kind !== 'element') return n;
            const filteredAttrs = n.attributes.filter((a) => {
              const lower = a.name.toLowerCase();
              if (editorAttrNames.has(lower)) return false;
              if (editorPrefixes.some((p) => lower.startsWith(p))) return false;
              return true;
            });
            return { ...n, attributes: filteredAttrs, children: filterRec(n.children) };
          });
      return filterRec(cloned);
    }

    case 'removeHiddenAndEmpty': {
      const isHidden = (el: ElementAst): boolean => {
        const map = new Map(
          el.attributes.map((a) => [a.name.toLowerCase(), a.value.trim().toLowerCase()]),
        );
        if (map.get('display') === 'none' || map.get('visibility') === 'hidden') return true;
        if (map.get('opacity') === '0') return true;
        return false;
      };
      const emptyContainers = new Set(['g', 'defs', 'style', 'clippath', 'mask']);
      const filterRec = (list: AstNode[]): AstNode[] => {
        const result: AstNode[] = [];
        for (const n of list) {
          if (n.kind !== 'element') {
            result.push(n);
            continue;
          }
          if (isHidden(n)) continue;
          const nextChildren = filterRec(n.children);
          const meaningful = nextChildren.filter(
            (c) => c.kind !== 'text' || c.text.trim().length > 0,
          );
          if (emptyContainers.has(n.tag.toLowerCase()) && meaningful.length === 0) {
            continue;
          }
          result.push({ ...n, children: nextChildren });
        }
        return result;
      };
      return filterRec(cloned);
    }

    case 'collapseRedundantGroups': {
      const collapseRec = (list: AstNode[]): AstNode[] => {
        const out: AstNode[] = [];
        for (const n of list) {
          if (n.kind !== 'element') {
            out.push(n);
            continue;
          }
          const nextChildren = collapseRec(n.children);
          if (n.tag.toLowerCase() === 'g' && n.attributes.length === 0) {
            out.push(...nextChildren);
          } else {
            out.push({ ...n, children: nextChildren });
          }
        }
        return out;
      };
      return collapseRec(cloned);
    }

    case 'roundNumericPrecision': {
      const numericAttrs = new Set([
        'd',
        'points',
        'viewbox',
        'x',
        'y',
        'x1',
        'y1',
        'x2',
        'y2',
        'cx',
        'cy',
        'r',
        'rx',
        'ry',
        'width',
        'height',
        'stroke-width',
        'transform',
      ]);
      walkElements(cloned, (el) => {
        el.attributes = el.attributes.map((a) => {
          if (!numericAttrs.has(a.name.toLowerCase())) return a;
          return { ...a, value: roundNumericAttributes(a.value, floatPrecision) };
        });
      });
      return cloned;
    }

    case 'minifyPathData': {
      walkElements(cloned, (el) => {
        el.attributes = el.attributes.map((a) => {
          if (a.name.toLowerCase() !== 'd') return a;
          return { ...a, value: compactPathData(a.value) };
        });
      });
      return cloned;
    }

    case 'minifyWhitespaceAndStyles': {
      walkElements(cloned, (el) => {
        const tag = el.tag.toLowerCase();
        const globalDefaults = DEFAULT_ATTR_VALUES['*'];
        const tagDefaults = DEFAULT_ATTR_VALUES[tag] ?? {};
        el.attributes = el.attributes
          .filter((a) => {
            const name = a.name.toLowerCase();
            const val = a.value.trim();
            if (globalDefaults[name] === val || tagDefaults[name] === val) return false;
            return true;
          })
          .map((a) => {
            if (a.name.toLowerCase() === 'style') {
              const cleanedStyle = a.value
                .replace(/\s*:\s*/g, ':')
                .replace(/\s*;\s*/g, ';')
                .replace(/;+$/, '')
                .trim();
              return { ...a, value: cleanedStyle };
            }
            return a;
          });

        if (tag === 'style') {
          el.children = el.children.map((c) =>
            c.kind === 'text'
              ? {
                  ...c,
                  text: c.text
                    .replace(/\/\*[\s\S]*?\*\//g, '')
                    .replace(/\s+/g, ' ')
                    .replace(/\s*([{}:;,])\s*/g, '$1')
                    .replace(/;}/g, '}')
                    .trim(),
                }
              : c,
          );
        }
      });
      return cloned;
    }

    case 'preferViewBox': {
      walkElements(cloned, (el) => {
        if (el.tag.toLowerCase() !== 'svg') return;
        const hasViewBox = el.attributes.some((a) => a.name.toLowerCase() === 'viewbox');
        if (hasViewBox) {
          el.attributes = el.attributes.filter((a) => {
            const name = a.name.toLowerCase();
            return name !== 'width' && name !== 'height';
          });
        }
      });
      return cloned;
    }
  }
}

function buildElementTree(el: ElementAst, prefix = '0'): SvgElementNode {
  const attributes: Record<string, string> = {};
  let domId: string | undefined;
  for (const attr of el.attributes) {
    attributes[attr.name] = attr.value;
    if (attr.name === 'id') domId = attr.value;
  }

  let childIndex = 0;
  const children: SvgElementNode[] = [];
  for (const child of el.children) {
    if (child.kind === 'element') {
      children.push(buildElementTree(child, `${prefix}.${childIndex++}`));
    }
  }

  return {
    id: prefix,
    tag: el.tag,
    domId,
    attributes,
    children,
    line: el.line,
  };
}

export function analyzeSvgMetrics(svg: string): {
  metrics: SvgMetrics;
  tree: SvgElementNode | null;
} {
  const { nodes, error } = parseSvgAst(svg);
  const bytes = utf8Bytes(svg);
  const lines = svg.split('\n').length;

  let elementCount = 0;
  let pathCount = 0;
  let hasComments = false;
  let hasMetadata = false;
  let viewBox: string | null = null;
  let width: string | null = null;
  let height: string | null = null;

  const inspect = (list: AstNode[]) => {
    for (const n of list) {
      if (n.kind === 'comment') {
        hasComments = true;
        continue;
      }
      if (n.kind === 'element') {
        elementCount++;
        const tag = n.tag.toLowerCase();
        if (tag === 'path') pathCount++;
        if (tag === 'metadata' || tag.startsWith('sodipodi:')) hasMetadata = true;
        if (
          n.attributes.some(
            (a) =>
              a.name.startsWith('inkscape:') ||
              a.name.startsWith('sodipodi:') ||
              a.name === 'data-name',
          )
        ) {
          hasMetadata = true;
        }
        if (tag === 'svg') {
          for (const a of n.attributes) {
            if (a.name.toLowerCase() === 'viewbox') viewBox = a.value;
            if (a.name.toLowerCase() === 'width') width = a.value;
            if (a.name.toLowerCase() === 'height') height = a.value;
          }
        }
        inspect(n.children);
      }
    }
  };
  inspect(nodes);

  const rootSvg = nodes.find(
    (n): n is ElementAst => n.kind === 'element' && n.tag.toLowerCase() === 'svg',
  );
  const tree = rootSvg ? buildElementTree(rootSvg) : null;

  return {
    metrics: {
      bytes,
      characters: svg.length,
      lines,
      elementCount,
      pathCount,
      viewBox,
      width,
      height,
      hasComments,
      hasMetadata,
      valid: error === null,
      error,
    },
    tree,
  };
}

const PASS_DESCRIPTIONS: Array<{
  id: keyof Omit<OptimizationOptions, 'floatPrecision'>;
  label: string;
  description: string;
}> = [
  {
    id: 'removeCommentsAndDoctype',
    label: 'Strip comments & XML declarations',
    description: 'Removes <!-- comments -->, <?xml?> headers, and DOCTYPE lines.',
  },
  {
    id: 'stripEditorMetadata',
    label: 'Remove design tool metadata',
    description: 'Strips Inkscape, Sketch, Illustrator, <metadata>, and data-name attributes.',
  },
  {
    id: 'removeHiddenAndEmpty',
    label: 'Prune hidden & empty nodes',
    description: 'Drops display="none", opacity="0", and empty <g>/<defs>/<style> containers.',
  },
  {
    id: 'collapseRedundantGroups',
    label: 'Collapse unattributed <g> wrappers',
    description: 'Unwraps redundant <g> elements that have no attributes.',
  },
  {
    id: 'roundNumericPrecision',
    label: 'Round coordinate precision',
    description: 'Truncates coordinates, path decimals, and transforms cleanly.',
  },
  {
    id: 'minifyPathData',
    label: 'Compact path data strings',
    description: 'Removes redundant spaces and separators inside d="..." attributes.',
  },
  {
    id: 'minifyWhitespaceAndStyles',
    label: 'Minify whitespace & default attributes',
    description: 'Strips default opacity/fill-rule attributes and compacts CSS rules.',
  },
  {
    id: 'preferViewBox',
    label: 'Responsive viewBox mode',
    description: 'Removes fixed width/height on root <svg> when viewBox is present.',
  },
];

export function optimizeSvg(svg: string, options: OptimizationOptions): OptimizationResponse {
  const { metrics: originalMetrics, tree } = analyzeSvgMetrics(svg);
  const parsed = parseSvgAst(svg);

  if (parsed.error) {
    return {
      originalSvg: svg,
      optimizedSvg: svg,
      originalMetrics,
      optimizedMetrics: originalMetrics,
      passes: PASS_DESCRIPTIONS.map((p) => ({
        ...p,
        enabled: options[p.id],
        bytesSaved: 0,
      })),
      tree,
    };
  }

  let currentNodes = parsed.nodes;
  let currentOutput = serializeAst(currentNodes, !options.minifyWhitespaceAndStyles, 2, 0);
  const initialSerializedBytes = utf8Bytes(svg);
  let prevBytes = initialSerializedBytes;

  const passes: OptimizationPassResult[] = [];

  for (const meta of PASS_DESCRIPTIONS) {
    const enabled = options[meta.id];
    if (!enabled) {
      passes.push({ ...meta, enabled: false, bytesSaved: 0 });
      continue;
    }

    currentNodes = applyPass(currentNodes, meta.id, options.floatPrecision);
    const pretty = !options.minifyWhitespaceAndStyles;
    currentOutput = serializeAst(currentNodes, pretty, 2, 0);
    const nextBytes = utf8Bytes(currentOutput);
    const delta = Math.max(0, prevBytes - nextBytes);
    prevBytes = nextBytes;
    passes.push({ ...meta, enabled: true, bytesSaved: delta });
  }

  // Final pass serialization
  const optimizedSvg = serializeAst(currentNodes, !options.minifyWhitespaceAndStyles, 2, 0);
  const { metrics: optimizedMetrics } = analyzeSvgMetrics(optimizedSvg);

  return {
    originalSvg: svg,
    optimizedSvg,
    originalMetrics,
    optimizedMetrics,
    passes,
    tree,
  };
}

/**
 * Sanitizes SVG markup for safe preview rendering in the browser (strips <script> and inline event handlers).
 */
export function sanitizeSvgForPreview(svg: string): string {
  return svg
    .replace(/<script[\s\S]*?>[\s\S]*?<\/script>/gi, '')
    .replace(/<script[^>]*\/>/gi, '')
    .replace(/\son[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '');
}

export interface DiffLine {
  type: 'equal' | 'add' | 'remove';
  lineNumberOld: number | null;
  lineNumberNew: number | null;
  text: string;
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split('\n');
  const b = afterText.split('\n');
  const n = a.length;
  const m = b.length;

  // Guard for very large SVGs: fall back to compact summary diff if > 400 lines
  if (n * m > 160_000) {
    const out: DiffLine[] = [];
    a.forEach((line, idx) =>
      out.push({ type: 'remove', lineNumberOld: idx + 1, lineNumberNew: null, text: line }),
    );
    b.forEach((line, idx) =>
      out.push({ type: 'add', lineNumberOld: null, lineNumberNew: idx + 1, text: line }),
    );
    return out;
  }

  const dp: number[][] = Array.from({ length: n + 1 }, () =>
    Array.from({ length: m + 1 }, () => 0),
  );
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      if (a[i] === b[j]) {
        dp[i][j] = dp[i + 1][j + 1] + 1;
      } else {
        dp[i][j] = Math.max(dp[i + 1][j], dp[i][j + 1]);
      }
    }
  }

  const result: DiffLine[] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) {
      result.push({ type: 'equal', lineNumberOld: i + 1, lineNumberNew: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: 'remove', lineNumberOld: i + 1, lineNumberNew: null, text: a[i] });
      i++;
    } else {
      result.push({ type: 'add', lineNumberOld: null, lineNumberNew: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < n) {
    result.push({ type: 'remove', lineNumberOld: i + 1, lineNumberNew: null, text: a[i] });
    i++;
  }
  while (j < m) {
    result.push({ type: 'add', lineNumberOld: null, lineNumberNew: j + 1, text: b[j] });
    j++;
  }
  return result;
}
