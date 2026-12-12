import { EditorState } from '@codemirror/state';
import { describe, expect, it } from 'vite-plus/test';
import { lineEndingView } from '../../src/shared/lineEndings';
import { insertChildChange, setPropertyChanges } from '../../src/shared/svgDocumentEdits';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { findElementById } from '../../src/shared/svgSource';
import { gestureChanges } from '../../src/shared/svgTransform';
import { applyTextChanges, diffText, type TextChange } from '../../src/shared/textChanges';

const LF = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="a" x="10" y="10" width="20" height="20"/>
  <g id="layer">
    <circle id="b" cx="50" cy="50" r="5"/>
  </g>
</svg>
`;
const CRLF = LF.replace(/\n/g, '\r\n');

/** What the studio does: compute changes on the view's text, map them to the source. */
function editSource(source: string, edit: (text: string) => TextChange[]): string {
  const view = lineEndingView(source);
  return applyTextChanges(source, view.toSource(edit(view.text)));
}

function node(text: string, id: string) {
  const found = findElementById(analyzeSvgMetrics(text).tree, id);
  if (!found) throw new Error(`no node ${id}`);
  return found;
}

/** Changes CodeMirror reports for a transaction, as XmlCodeEditor forwards them. */
function codeMirrorChanges(
  state: EditorState,
  spec: { from: number; to?: number; insert: string },
): TextChange[] {
  const changes: TextChange[] = [];
  state.update({ changes: spec }).changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
    changes.push({ from: fromA, to: toA, insert: inserted.toString() });
  });
  return changes;
}

describe('Line ending view', () => {
  it('passes LF text and its changes through unchanged', () => {
    const view = lineEndingView(LF);
    expect(view.text).toBe(LF);
    expect(view.eol).toBe('\n');
    const changes = [{ from: 3, to: 4, insert: 'x\ny' }];
    expect(view.toSource(changes)).toEqual(changes);
  });

  it('shows CRLF text the way CodeMirror holds it', () => {
    const view = lineEndingView(CRLF);
    expect(view.text).toBe(LF);
    expect(view.eol).toBe('\r\n');
    expect(EditorState.create({ doc: CRLF }).doc.toString()).toBe(view.text);
  });

  it('maps offsets past every CRLF before them', () => {
    const view = lineEndingView(CRLF);
    const at = view.text.indexOf('r="5"') + 3;
    const [mapped] = view.toSource([{ from: at, to: at + 1, insert: '9' }]);
    const line = LF.slice(0, at).split('\n').length - 1;
    expect(mapped).toEqual({ from: at + line, to: at + 1 + line, insert: '9' });
    expect(applyTextChanges(CRLF, [mapped])).toBe(CRLF.replace('r="5"', 'r="9"'));
  });

  it('maps positions on either side of a line break', () => {
    const view = lineEndingView('a\r\nb');
    // Before the break, after it, and a range that spans it.
    expect(view.toSource([{ from: 1, to: 1, insert: '' }])[0].from).toBe(1);
    expect(view.toSource([{ from: 2, to: 2, insert: '' }])[0].from).toBe(3);
    expect(view.toSource([{ from: 1, to: 2, insert: ' ' }])).toEqual([
      { from: 1, to: 3, insert: ' ' },
    ]);
    expect(applyTextChanges('a\r\nb', view.toSource([{ from: 1, to: 2, insert: ' ' }]))).toBe(
      'a b',
    );
  });

  it('writes inserted line breaks with the document line ending', () => {
    const view = lineEndingView(CRLF);
    const mapped = view.toSource([{ from: 0, to: 0, insert: '<!-- a -->\n<!-- b -->\r\n' }]);
    expect(mapped[0].insert).toBe('<!-- a -->\r\n<!-- b -->\r\n');
  });

  it('keeps mixed line endings it does not touch, and inserts the most common one', () => {
    const mixed = 'one\r\ntwo\nthree\r\nfour\r\nfive';
    const view = lineEndingView(mixed);
    expect(view.text).toBe('one\ntwo\nthree\nfour\nfive');
    expect(view.eol).toBe('\r\n');
    const at = view.text.indexOf('four');
    const next = applyTextChanges(mixed, view.toSource([{ from: at, to: at, insert: 'x\n' }]));
    expect(next).toBe('one\r\ntwo\nthree\r\nx\r\nfour\r\nfive');
    expect(lineEndingView('a\nb\nc\r\nd').eol).toBe('\n');
  });

  it('treats a lone CR as a line break, as CodeMirror does', () => {
    const source = 'a\rb\r\nc';
    const view = lineEndingView(source);
    expect(view.text).toBe(EditorState.create({ doc: source }).doc.toString());
    const at = view.text.indexOf('c');
    expect(applyTextChanges(source, view.toSource([{ from: at, to: at + 1, insert: 'C' }]))).toBe(
      'a\rb\r\nC',
    );
  });

  it('maps several changes of one edit, each against the same text', () => {
    const view = lineEndingView(CRLF);
    const a = view.text.indexOf('x="10"') + 3;
    const b = view.text.indexOf('r="5"') + 3;
    const next = applyTextChanges(
      CRLF,
      view.toSource([
        { from: a, to: a + 2, insert: '11' },
        { from: b, to: b + 1, insert: '6' },
      ]),
    );
    expect(next).toBe(CRLF.replace('x="10"', 'x="11"').replace('r="5"', 'r="6"'));
  });
});

describe('Editing a CRLF document', () => {
  it('lands typing in the code editor where it was typed', () => {
    const state = EditorState.create({ doc: CRLF });
    const at = state.doc.toString().indexOf('r="5"') + 3;
    const changes = codeMirrorChanges(state, { from: at, to: at + 1, insert: '9' });
    // Without the mapping the change lands 3 characters early (one per CRLF before it).
    expect(applyTextChanges(CRLF, changes)).not.toBe(CRLF.replace('r="5"', 'r="9"'));
    expect(applyTextChanges(CRLF, lineEndingView(CRLF).toSource(changes))).toBe(
      CRLF.replace('r="5"', 'r="9"'),
    );
  });

  it('writes Enter in the code editor as CRLF', () => {
    const state = EditorState.create({ doc: CRLF });
    const at = state.doc.toString().indexOf('  <g id');
    const changes = codeMirrorChanges(state, { from: at, insert: '  <path d="M0 0"/>\n' });
    expect(applyTextChanges(CRLF, lineEndingView(CRLF).toSource(changes))).toBe(
      CRLF.replace('  <g id', '  <path d="M0 0"/>\r\n  <g id'),
    );
  });

  it('changes one attribute from the properties panel and leaves every other byte', () => {
    const next = editSource(CRLF, (text) =>
      setPropertyChanges(node(text, '0.1.0'), text, 'r', '7'),
    );
    expect(next).toBe(CRLF.replace('r="5"', 'r="7"'));
  });

  it('moves an element from the canvas in place', () => {
    const next = editSource(CRLF, (text) =>
      gestureChanges(node(text, '0.0'), text, {
        kind: 'move',
        local: { x: 5, y: -2 },
        parent: { x: 5, y: -2 },
      }),
    );
    expect(next).toBe(CRLF.replace('x="10" y="10"', 'x="15" y="8"'));
    expect(next.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('inserts new elements on their own CRLF line', () => {
    const next = editSource(CRLF, (text) => [
      insertChildChange(node(text, '0.1'), text, '<rect width="1" height="1"/>').change,
    ]);
    expect(next).toContain('r="5"/>\r\n    <rect width="1" height="1"/>\r\n  </g>');
    expect(next.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('reformats the whole text without changing its line endings', () => {
    const squashed = CRLF.replace('\r\n  <rect', '<rect');
    const next = editSource(squashed, (text) => {
      const change = diffText(text, text.replace('<rect', '\n  <rect'));
      return change ? [change] : [];
    });
    expect(next).toBe(CRLF);
  });
});
