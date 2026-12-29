import {
  MAX_FLOAT_PRECISION,
  type OptimizationOptions,
  type OptimizationPassResult,
  type OptimizationResponse,
  type SvgAttributeSource,
  type SvgElementNode,
  type SvgMetrics,
  type SvgValidationError,
} from "./types.ts";

interface AttributeAst {
  name: string;
  value: string;
  /** Where the attribute was written in the parsed input (absent on synthesized attributes). */
  source?: SvgAttributeSource;
}

interface ElementAst {
  kind: "element";
  tag: string;
  attributes: AttributeAst[];
  children: AstNode[];
  line: number;
  /** Offset of the opening `<` in the parsed input. */
  start: number;
  /** Offset just past the opening tag's `>`. */
  openEnd: number;
  /** Offset just past the closing tag (equals openEnd when self-closing); -1 while unclosed. */
  end: number;
}

interface TextAst {
  kind: "text";
  text: string;
}

interface CommentAst {
  kind: "comment";
  text: string;
}

interface ProcessingAst {
  kind: "processing";
  text: string;
}

type AstNode = ElementAst | TextAst | CommentAst | ProcessingAst;

/**
 * Elements whose content is whitespace-sensitive (text runs, CSS, scripts). Their whole
 * subtree is serialized verbatim: trimming or dropping whitespace-only text between
 * <tspan>s would visibly merge words.
 */
const WHITESPACE_SENSITIVE_TAGS = new Set(["text", "tspan", "textpath", "style", "script"]);

/** Defaults of properties that do not inherit: always safe to drop. */
const NON_INHERITED_DEFAULTS: Record<string, string> = {
  opacity: "1",
};

/**
 * Defaults of inherited properties. Dropping one is only safe when the value the element
 * would inherit is also the default; otherwise `fill-opacity="1"` under a
 * `<g fill-opacity=".5">` is an override, not a no-op.
 */
const INHERITED_DEFAULTS: Record<string, string> = {
  "fill-opacity": "1",
  "stroke-opacity": "1",
  "fill-rule": "nonzero",
  "clip-rule": "nonzero",
  "stroke-dashoffset": "0",
  "stroke-miterlimit": "4",
};

const TAG_DEFAULTS: Record<string, Record<string, string>> = {
  svg: {
    x: "0",
    y: "0",
  },
};

function parseInlineStyle(style: string): Map<string, string> {
  const decls = new Map<string, string>();
  for (const part of style.split(";")) {
    const colon = part.indexOf(":");
    if (colon === -1) continue;
    const prop = part.slice(0, colon).trim().toLowerCase();
    const value = part
      .slice(colon + 1)
      .replace(/!important/i, "")
      .trim();
    if (prop) decls.set(prop, value);
  }
  return decls;
}

/**
 * Returns a line/column resolver that scans forward incrementally. The parser asks for
 * positions in increasing order, so the whole parse stays O(n) instead of re-scanning
 * the input from the start for every tag.
 */
function createLineColResolver(input: string): (index: number) => { line: number; column: number } {
  let scanned = 0;
  let line = 1;
  let lineStart = 0;
  return (rawIndex: number) => {
    const index = Math.max(0, Math.min(rawIndex, input.length));
    if (index < scanned) {
      scanned = 0;
      line = 1;
      lineStart = 0;
    }
    for (let i = scanned; i < index; i++) {
      if (input.charCodeAt(i) === 10) {
        line++;
        lineStart = i + 1;
      }
    }
    scanned = index;
    return { line, column: index - lineStart + 1 };
  };
}

/** Size of `str` in UTF-8. Counted here: this code has neither TextEncoder nor Buffer types. */
export function utf8Bytes(str: string): number {
  let bytes = 0;
  // By code point, so a surrogate pair is one 4-byte character; a lone half encodes as U+FFFD.
  for (const char of str) {
    const code = char.codePointAt(0)!;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/**
 * Parses the attribute section of an opening tag. `base` is the offset of `raw` in the
 * whole input, so every attribute records where its name and value were written.
 */
function parseAttributes(
  raw: string,
  base: number,
): {
  attrs: AttributeAst[];
  selfClosing: boolean;
} {
  let body = raw;
  let selfClosing = false;
  const trimmedEnd = body.trimEnd();
  if (trimmedEnd.endsWith("/")) {
    selfClosing = true;
    body = trimmedEnd.slice(0, -1);
  }

  const attrs: AttributeAst[] = [];
  // The `d` flag records group offsets, which give each value's exact position.
  const attrRegex = /([^\s=/>]+)\s*(?:=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/dg;
  for (const match of body.matchAll(attrRegex)) {
    const name = match[1];
    if (!name) continue;
    const group =
      match[2] !== undefined ? 2 : match[3] !== undefined ? 3 : match[4] !== undefined ? 4 : 0;
    const value = group ? match[group] : "";
    const nameStart = base + match.index;
    const indices = group ? match.indices?.[group] : undefined;
    const valueStart = indices ? base + indices[0] : nameStart + match[0].length;
    const valueEnd = indices ? base + indices[1] : valueStart;
    attrs.push({
      name,
      value,
      source: {
        name,
        value,
        nameStart,
        valueStart,
        valueEnd,
        quote: group === 2 ? '"' : group === 3 ? "'" : null,
      },
    });
  }
  return { attrs, selfClosing };
}

export function parseSvgAst(input: string): { nodes: AstNode[]; error: SvgValidationError | null } {
  const trimmed = input.trim();
  if (!trimmed) {
    return {
      nodes: [],
      error: { message: "Document is empty. Add an <svg> root element.", line: 1, column: 1 },
    };
  }

  const rootChildren: AstNode[] = [];
  const stack: ElementAst[] = [];
  const getLineCol = createLineColResolver(input);
  let cursor = 0;

  const pushNode = (node: AstNode) => {
    if (stack.length > 0) {
      stack[stack.length - 1].children.push(node);
    } else {
      rootChildren.push(node);
    }
  };

  while (cursor < input.length) {
    const lt = input.indexOf("<", cursor);
    if (lt === -1) {
      const tail = input.slice(cursor);
      if (tail) pushNode({ kind: "text", text: tail });
      break;
    }

    if (lt > cursor) {
      pushNode({ kind: "text", text: input.slice(cursor, lt) });
    }

    // Comment
    if (input.startsWith("<!--", lt)) {
      const end = input.indexOf("-->", lt + 4);
      if (end === -1) {
        const pos = getLineCol(lt);
        return { nodes: rootChildren, error: { message: "Unclosed XML comment <!--", ...pos } };
      }
      pushNode({ kind: "comment", text: input.slice(lt + 4, end) });
      cursor = end + 3;
      continue;
    }

    // CDATA
    if (input.startsWith("<![CDATA[", lt)) {
      const end = input.indexOf("]]>", lt + 9);
      if (end === -1) {
        const pos = getLineCol(lt);
        return { nodes: rootChildren, error: { message: "Unclosed CDATA section", ...pos } };
      }
      pushNode({ kind: "text", text: input.slice(lt, end + 3) });
      cursor = end + 3;
      continue;
    }

    // Processing instruction or DOCTYPE
    if (input.startsWith("<?", lt) || input.startsWith("<!", lt)) {
      const endChar = input.startsWith("<?", lt) ? "?>" : ">";
      const end = input.indexOf(endChar, lt + 2);
      if (end === -1) {
        const pos = getLineCol(lt);
        return {
          nodes: rootChildren,
          error: { message: "Unclosed XML declaration or DOCTYPE", ...pos },
        };
      }
      pushNode({ kind: "processing", text: input.slice(lt, end + endChar.length) });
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
      } else if (ch === ">") {
        gt = i;
        break;
      }
    }

    if (gt === -1) {
      const pos = getLineCol(lt);
      return {
        nodes: rootChildren,
        error: { message: "Unclosed tag bracket < without matching >", ...pos },
      };
    }

    const inside = input.slice(lt + 1, gt);
    const pos = getLineCol(lt);

    // Closing tag
    if (inside.trim().startsWith("/")) {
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
      top.end = gt + 1;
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

    const attrRaw = spaceIdx === -1 ? "" : inside.slice(spaceIdx);
    const { attrs, selfClosing } = parseAttributes(attrRaw, lt + 1 + spaceIdx);
    const el: ElementAst = {
      kind: "element",
      tag,
      attributes: attrs,
      children: [],
      line: pos.line,
      start: lt,
      openEnd: gt + 1,
      end: selfClosing ? gt + 1 : -1,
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
    (n): n is ElementAst => n.kind === "element" && n.tag.toLowerCase() === "svg",
  );
  if (!rootSvg) {
    return {
      nodes: rootChildren,
      error: { message: "Missing root <svg> element.", line: 1, column: 1 },
    };
  }

  return { nodes: rootChildren, error: null };
}

/** Values are kept as written (entities included); only the delimiter needs escaping. */
function escapeAttrValue(value: string): string {
  return value.replace(/"/g, "&quot;");
}

function openTag(node: ElementAst): string {
  const attrString = node.attributes
    .map((a) => `${a.name}="${escapeAttrValue(a.value)}"`)
    .join(" ");
  return attrString ? `<${node.tag} ${attrString}` : `<${node.tag}`;
}

function serializeVerbatim(node: AstNode): string {
  switch (node.kind) {
    case "processing":
    case "text":
      return node.text;
    case "comment":
      return `<!--${node.text}-->`;
    case "element": {
      const open = openTag(node);
      if (node.children.length === 0) return `${open}/>`;
      return `${open}>${node.children.map(serializeVerbatim).join("")}</${node.tag}>`;
    }
  }
}

function serializeAst(nodes: AstNode[], pretty: boolean, indentSize = 2, depth = 0): string {
  const pad = pretty ? " ".repeat(depth * indentSize) : "";
  const parts: string[] = [];

  for (const node of nodes) {
    if (node.kind === "processing") {
      parts.push(`${pad}${node.text.trim()}`);
      continue;
    }
    if (node.kind === "comment") {
      parts.push(`${pad}<!--${node.text}-->`);
      continue;
    }
    if (node.kind === "text") {
      const cleaned = pretty ? node.text.trim() : node.text;
      if (cleaned) {
        parts.push(pretty ? `${pad}${cleaned}` : cleaned);
      }
      continue;
    }

    if (WHITESPACE_SENSITIVE_TAGS.has(node.tag.toLowerCase())) {
      parts.push(`${pad}${serializeVerbatim(node)}`);
      continue;
    }

    const open = openTag(node);

    if (node.children.length === 0) {
      parts.push(`${pad}${open}/>`);
      continue;
    }

    const hasOnlyText = node.children.every((c) => c.kind === "text");
    if (hasOnlyText) {
      const inner = node.children
        .map((c) => (c.kind === "text" && pretty ? c.text.trim() : serializeVerbatim(c)))
        .join("");
      parts.push(`${pad}${open}>${inner}</${node.tag}>`);
      continue;
    }

    const meaningfulChildren = node.children.filter(
      (c) => c.kind !== "text" || c.text.trim().length > 0,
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

  return pretty ? parts.join("\n") : parts.join("");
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
  if (Object.is(rounded, -0)) return "0";
  let out = String(rounded);
  if (out.startsWith("0.")) out = out.slice(1);
  if (out.startsWith("-0.")) out = "-" + out.slice(2);
  return out;
}

function roundNumericAttributes(value: string, precision: number): string {
  return value.replace(/-?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/g, (token) =>
    roundNumberToken(token, precision),
  );
}

const PATH_COMMANDS = "MmLlHhVvCcSsQqTtAaZz";
const PATH_NUMBER = /[+-]?(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/y;

/**
 * Rounds path coordinates with a real tokenizer. Arc flags (the 4th and 5th arc
 * parameters) are single 0/1 characters that may be written without separators
 * ("a5 5 0 015 5" means flags 0,1 then x=5), so a plain number regex would corrupt them.
 * Returns the input unchanged if it cannot be tokenized.
 */
export function roundPathData(d: string, precision: number): string {
  let out = "";
  let cmd = "";
  let argIndex = 0;
  let needsSeparator = false;
  let i = 0;
  while (i < d.length) {
    const ch = d[i];
    if (ch === " " || ch === "," || ch === "\n" || ch === "\r" || ch === "\t") {
      i++;
      continue;
    }
    if (PATH_COMMANDS.includes(ch)) {
      cmd = ch;
      argIndex = 0;
      out += ch;
      needsSeparator = false;
      i++;
      continue;
    }
    if (!cmd) return d;
    const isArcFlag = (cmd === "A" || cmd === "a") && (argIndex % 7 === 3 || argIndex % 7 === 4);
    let token: string;
    if (isArcFlag) {
      if (ch !== "0" && ch !== "1") return d;
      token = ch;
      i++;
    } else {
      PATH_NUMBER.lastIndex = i;
      const m = PATH_NUMBER.exec(d);
      if (!m) return d;
      token = roundNumberToken(m[0], precision);
      i += m[0].length;
    }
    out += (needsSeparator ? " " : "") + token;
    needsSeparator = true;
    argIndex++;
  }
  return out;
}

function compactPathData(d: string): string {
  return d
    .replace(/[\r\n\t]+/g, " ")
    .replace(/\s*,\s*/g, ",")
    .replace(/\s+/g, " ")
    .replace(/\s*([MmLlHhVvCcSsQqTtAaZz])\s*/g, "$1")
    .replace(/(\d)-/g, "$1 -")
    .replace(/,\s*-/g, " -")
    .trim();
}

function cloneAst(nodes: AstNode[]): AstNode[] {
  return nodes.map((n) => {
    if (n.kind !== "element") return { ...n };
    return {
      ...n,
      attributes: n.attributes.map((a) => ({ ...a })),
      children: cloneAst(n.children),
    };
  });
}

function walkElements(nodes: AstNode[], fn: (el: ElementAst) => void) {
  for (const n of nodes) {
    if (n.kind === "element") {
      fn(n);
      walkElements(n.children, fn);
    }
  }
}

function applyPass(
  nodes: AstNode[],
  passId: keyof Omit<OptimizationOptions, "floatPrecision">,
  floatPrecision: number,
): AstNode[] {
  const cloned = cloneAst(nodes);

  switch (passId) {
    case "removeCommentsAndDoctype": {
      const filterRec = (list: AstNode[]): AstNode[] =>
        list
          .filter((n) => n.kind !== "comment" && n.kind !== "processing")
          .map((n) => (n.kind === "element" ? { ...n, children: filterRec(n.children) } : n));
      return filterRec(cloned);
    }

    case "stripEditorMetadata": {
      const editorPrefixes = ["inkscape:", "sodipodi:", "sketch:", "illustrator:"];
      const editorAttrNames = new Set([
        "xmlns:inkscape",
        "xmlns:sodipodi",
        "xmlns:sketch",
        "xmlns:dc",
        "xmlns:cc",
        "xmlns:rdf",
        "data-name",
        "enable-background",
      ]);
      // <title>/<desc> are kept: they provide the accessible name and description.
      const editorTags = new Set(["metadata", "sodipodi:namedview"]);
      const filterRec = (list: AstNode[]): AstNode[] =>
        list
          .filter((n) => !(n.kind === "element" && editorTags.has(n.tag.toLowerCase())))
          .map((n) => {
            if (n.kind !== "element") return n;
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

    case "removeHiddenAndEmpty": {
      const isHidden = (el: ElementAst): boolean => {
        const map = new Map(
          el.attributes.map((a) => [a.name.toLowerCase(), a.value.trim().toLowerCase()]),
        );
        if (map.get("display") === "none" || map.get("visibility") === "hidden") return true;
        if (map.get("opacity") === "0") return true;
        return false;
      };
      const emptyContainers = new Set(["g", "defs", "style", "clippath", "mask"]);
      const filterRec = (list: AstNode[]): AstNode[] => {
        const result: AstNode[] = [];
        for (const n of list) {
          if (n.kind !== "element") {
            result.push(n);
            continue;
          }
          if (isHidden(n)) continue;
          const nextChildren = filterRec(n.children);
          const meaningful = nextChildren.filter(
            (c) => c.kind !== "text" || c.text.trim().length > 0,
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

    case "collapseRedundantGroups": {
      const collapseRec = (list: AstNode[]): AstNode[] => {
        const out: AstNode[] = [];
        for (const n of list) {
          if (n.kind !== "element") {
            out.push(n);
            continue;
          }
          const nextChildren = collapseRec(n.children);
          if (n.tag.toLowerCase() === "g" && n.attributes.length === 0) {
            out.push(...nextChildren);
          } else {
            out.push({ ...n, children: nextChildren });
          }
        }
        return out;
      };
      return collapseRec(cloned);
    }

    case "roundNumericPrecision": {
      const numericAttrs = new Set([
        "d",
        "points",
        "viewbox",
        "x",
        "y",
        "x1",
        "y1",
        "x2",
        "y2",
        "cx",
        "cy",
        "r",
        "rx",
        "ry",
        "width",
        "height",
        "stroke-width",
        // 'transform' is deliberately excluded: rounding matrix/rotate/scale factors
        // to coordinate precision (0.7071 -> .71) visibly distorts the drawing.
      ]);
      walkElements(cloned, (el) => {
        el.attributes = el.attributes.map((a) => {
          const name = a.name.toLowerCase();
          if (name === "d") return { ...a, value: roundPathData(a.value, floatPrecision) };
          if (!numericAttrs.has(name)) return a;
          return { ...a, value: roundNumericAttributes(a.value, floatPrecision) };
        });
      });
      return cloned;
    }

    case "minifyPathData": {
      walkElements(cloned, (el) => {
        el.attributes = el.attributes.map((a) => {
          if (a.name.toLowerCase() !== "d") return a;
          return { ...a, value: compactPathData(a.value) };
        });
      });
      return cloned;
    }

    case "minifyWhitespaceAndStyles": {
      // A <style> sheet can set inherited properties on ancestors via selectors we do not
      // evaluate, so inherited defaults are only dropped when there is no stylesheet.
      let hasStylesheet = false;
      walkElements(cloned, (el) => {
        if (el.tag.toLowerCase() === "style") hasStylesheet = true;
      });

      const visit = (list: AstNode[], inherited: Record<string, string>) => {
        for (const el of list) {
          if (el.kind !== "element") continue;
          const tag = el.tag.toLowerCase();
          const tagDefaults = TAG_DEFAULTS[tag] ?? {};
          const styleAttr = el.attributes.find((a) => a.name.toLowerCase() === "style");
          const styleDecls = styleAttr
            ? parseInlineStyle(styleAttr.value)
            : new Map<string, string>();

          // Effective inherited values passed down: inline style > attribute > parent.
          const childInherited = { ...inherited };
          for (const prop of Object.keys(INHERITED_DEFAULTS)) {
            const attr = el.attributes.find((a) => a.name.toLowerCase() === prop);
            const value = styleDecls.get(prop) ?? attr?.value.trim();
            if (value !== undefined) childInherited[prop] = value;
          }

          el.attributes = el.attributes.filter((a) => {
            const name = a.name.toLowerCase();
            const val = a.value.trim();
            if (NON_INHERITED_DEFAULTS[name] === val || tagDefaults[name] === val) return false;
            const inheritedDefault = INHERITED_DEFAULTS[name];
            if (
              !hasStylesheet &&
              inheritedDefault === val &&
              (inherited[name] ?? inheritedDefault) === inheritedDefault
            ) {
              return false;
            }
            return true;
          });
          visit(el.children, childInherited);
        }
      };
      visit(cloned, {});

      walkElements(cloned, (el) => {
        const tag = el.tag.toLowerCase();
        el.attributes = el.attributes.map((a) => {
          if (a.name.toLowerCase() === "style") {
            const cleanedStyle = a.value
              .replace(/\s*:\s*/g, ":")
              .replace(/\s*;\s*/g, ";")
              .replace(/;+$/, "")
              .trim();
            return { ...a, value: cleanedStyle };
          }
          return a;
        });

        if (tag === "style") {
          el.children = el.children.map((c) =>
            c.kind === "text"
              ? {
                  ...c,
                  text: c.text
                    .replace(/\/\*[\s\S]*?\*\//g, "")
                    .replace(/\s+/g, " ")
                    .replace(/\s*([{}:;,])\s*/g, "$1")
                    .replace(/;}/g, "}")
                    .trim(),
                }
              : c,
          );
        }
      });
      return cloned;
    }

    case "preferViewBox": {
      walkElements(cloned, (el) => {
        if (el.tag.toLowerCase() !== "svg") return;
        const hasViewBox = el.attributes.some((a) => a.name.toLowerCase() === "viewbox");
        if (hasViewBox) {
          el.attributes = el.attributes.filter((a) => {
            const name = a.name.toLowerCase();
            return name !== "width" && name !== "height";
          });
        }
      });
      return cloned;
    }
  }
}

function buildElementTree(el: ElementAst, prefix = "0"): SvgElementNode {
  const attributes: Record<string, string> = {};
  let domId: string | undefined;
  for (const attr of el.attributes) {
    attributes[attr.name] = attr.value;
    if (attr.name === "id") domId = attr.value;
  }

  let childIndex = 0;
  const children: SvgElementNode[] = [];
  for (const child of el.children) {
    if (child.kind === "element") {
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
    source: {
      start: el.start,
      openEnd: el.openEnd,
      // An unclosed element (the document has a syntax error) ends where its tag ends.
      end: el.end >= 0 ? el.end : el.openEnd,
      attributes: el.attributes.flatMap((a) => (a.source ? [a.source] : [])),
    },
  };
}

export function analyzeSvgMetrics(svg: string): {
  metrics: SvgMetrics;
  tree: SvgElementNode | null;
} {
  const { nodes, error } = parseSvgAst(svg);
  const bytes = utf8Bytes(svg);
  const lines = svg.split("\n").length;

  let elementCount = 0;
  let pathCount = 0;
  let hasComments = false;
  let hasMetadata = false;
  let viewBox: string | null = null;
  let width: string | null = null;
  let height: string | null = null;

  const inspect = (list: AstNode[]) => {
    for (const n of list) {
      if (n.kind === "comment") {
        hasComments = true;
        continue;
      }
      if (n.kind === "element") {
        elementCount++;
        const tag = n.tag.toLowerCase();
        if (tag === "path") pathCount++;
        if (tag === "metadata" || tag.startsWith("sodipodi:")) hasMetadata = true;
        if (
          n.attributes.some(
            (a) =>
              a.name.startsWith("inkscape:") ||
              a.name.startsWith("sodipodi:") ||
              a.name === "data-name",
          )
        ) {
          hasMetadata = true;
        }
        if (tag === "svg") {
          for (const a of n.attributes) {
            if (a.name.toLowerCase() === "viewbox") viewBox = a.value;
            if (a.name.toLowerCase() === "width") width = a.value;
            if (a.name.toLowerCase() === "height") height = a.value;
          }
        }
        inspect(n.children);
      }
    }
  };
  inspect(nodes);

  const rootSvg = nodes.find(
    (n): n is ElementAst => n.kind === "element" && n.tag.toLowerCase() === "svg",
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
  id: keyof Omit<OptimizationOptions, "floatPrecision">;
  label: string;
  description: string;
}> = [
  {
    id: "removeCommentsAndDoctype",
    label: "Remove comments and XML declarations",
    description: "Removes <!-- comments -->, <?xml?> headers, and DOCTYPE lines.",
  },
  {
    id: "stripEditorMetadata",
    label: "Remove design tool metadata",
    description: "Strips Inkscape, Sketch, Illustrator, <metadata>, and data-name attributes.",
  },
  {
    id: "removeHiddenAndEmpty",
    label: "Remove hidden and empty elements",
    description: 'Drops display="none", opacity="0", and empty <g>/<defs>/<style> containers.',
  },
  {
    id: "collapseRedundantGroups",
    label: "Unwrap groups without attributes",
    description: "Replaces a <g> that has no attributes with its contents.",
  },
  {
    id: "roundNumericPrecision",
    label: "Round numbers",
    description: "Rounds coordinates and path data. Transforms stay as they are.",
  },
  {
    id: "minifyPathData",
    label: "Compact path data",
    description: 'Removes redundant spaces and separators inside d="..." attributes.',
  },
  {
    id: "minifyWhitespaceAndStyles",
    label: "Remove whitespace and default attributes",
    description:
      "Removes line breaks, indentation, and default opacity and fill-rule attributes, and compacts CSS rules.",
  },
  {
    id: "preferViewBox",
    label: "Remove fixed width and height",
    description: "Lets the drawing scale with the space it is shown in. Needs a viewBox.",
  },
];

export function optimizeSvg(
  svg: string,
  requestedOptions: OptimizationOptions,
): OptimizationResponse {
  const precision = Math.round(requestedOptions.floatPrecision);
  const options: OptimizationOptions = {
    ...requestedOptions,
    floatPrecision: Number.isFinite(precision)
      ? Math.max(0, Math.min(MAX_FLOAT_PRECISION, precision))
      : 2,
  };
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

export interface DiffLine {
  type: "equal" | "add" | "remove";
  lineNumberOld: number | null;
  lineNumberNew: number | null;
  text: string;
}

export function computeLineDiff(beforeText: string, afterText: string): DiffLine[] {
  const a = beforeText.split("\n");
  const b = afterText.split("\n");
  const n = a.length;
  const m = b.length;

  // Guard for very large SVGs: fall back to compact summary diff if > 400 lines
  if (n * m > 160_000) {
    const out: DiffLine[] = [];
    a.forEach((line, idx) =>
      out.push({ type: "remove", lineNumberOld: idx + 1, lineNumberNew: null, text: line }),
    );
    b.forEach((line, idx) =>
      out.push({ type: "add", lineNumberOld: null, lineNumberNew: idx + 1, text: line }),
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
      result.push({ type: "equal", lineNumberOld: i + 1, lineNumberNew: j + 1, text: a[i] });
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      result.push({ type: "remove", lineNumberOld: i + 1, lineNumberNew: null, text: a[i] });
      i++;
    } else {
      result.push({ type: "add", lineNumberOld: null, lineNumberNew: j + 1, text: b[j] });
      j++;
    }
  }
  while (i < n) {
    result.push({ type: "remove", lineNumberOld: i + 1, lineNumberNew: null, text: a[i] });
    i++;
  }
  while (j < m) {
    result.push({ type: "add", lineNumberOld: null, lineNumberNew: j + 1, text: b[j] });
    j++;
  }
  return result;
}
