// Syntax highlighter for the XML editor overlay. The output is injected with
// dangerouslySetInnerHTML, so every byte of input must pass through escapeHtml.

export function escapeHtml(text: string): string {
  return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

const ATTR_PATTERN = /([A-Za-z_:][\w:.-]*)(\s*=\s*)("[^"]*"|'[^']*')/g;
const TAG_PATTERN = /^(<\/?|<\?|<!)([A-Za-z_][\w:.-]*)?([\s\S]*?)(\/?>|\?>)?$/;

function highlightAttributes(rest: string): string {
  let out = '';
  let last = 0;
  for (const m of rest.matchAll(ATTR_PATTERN)) {
    const index = m.index ?? 0;
    out += escapeHtml(rest.slice(last, index));
    out += `<span class="text-sky-600 dark:text-sky-300">${escapeHtml(m[1])}</span>${escapeHtml(m[2])}<span class="text-amber-700 dark:text-amber-300">${escapeHtml(m[3])}</span>`;
    last = index + m[0].length;
  }
  return out + escapeHtml(rest.slice(last));
}

function highlightTag(rawTag: string): string {
  const m = TAG_PATTERN.exec(rawTag);
  if (!m) return escapeHtml(rawTag);
  const [, openBracket, tagName = '', rest = '', closeBracket = ''] = m;
  return `<span class="text-slate-400 dark:text-slate-500">${escapeHtml(openBracket)}</span><span class="text-blue-700 dark:text-blue-400 font-medium">${escapeHtml(tagName)}</span>${highlightAttributes(rest)}<span class="text-slate-400 dark:text-slate-500">${escapeHtml(closeBracket)}</span>`;
}

export function highlightXmlLine(line: string): string {
  if (!line) return ' ';
  // Tokenize comments, tags, attribute names, and quoted values cleanly
  const tokens: string[] = [];
  let idx = 0;

  while (idx < line.length) {
    if (line.startsWith('<!--', idx)) {
      const end = line.indexOf('-->', idx + 4);
      const slice = end === -1 ? line.slice(idx) : line.slice(idx, end + 3);
      tokens.push(`<span class="text-slate-500 italic">${escapeHtml(slice)}</span>`);
      idx += slice.length;
      continue;
    }

    if (line[idx] === '<') {
      const gt = line.indexOf('>', idx);
      const rawTag = gt === -1 ? line.slice(idx) : line.slice(idx, gt + 1);

      tokens.push(highlightTag(rawTag));
      idx += rawTag.length;
      continue;
    }

    const nextLt = line.indexOf('<', idx);
    const plain = nextLt === -1 ? line.slice(idx) : line.slice(idx, nextLt);
    tokens.push(escapeHtml(plain));
    idx += plain.length;
  }

  return tokens.join('');
}
