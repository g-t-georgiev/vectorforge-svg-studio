// @vitest-environment happy-dom
import { EditorView } from '@codemirror/view';
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vite-plus/test';
import { StudioShell } from '../../src/studio/StudioShell';
import { applyTextChanges, type TextChange } from '../../src/shared/textChanges';

// React only batches `act` updates in a test environment it is told about.
(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const CRLF = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
  '  <rect id="a" x="10" y="10" width="20" height="20"/>',
  '  <circle id="b" cx="50" cy="50" r="5"/>',
  '</svg>',
  '',
].join('\r\n');

let cleanup: (() => void) | null = null;
afterEach(() => {
  cleanup?.();
  cleanup = null;
});

/**
 * Renders the studio the way the web app does: the tab holds the file's text, and every
 * edit is applied to it with applyTextChanges.
 */
async function renderStudio(initial: string) {
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const state = { text: initial, edits: [] as TextChange[][] };
  const render = () =>
    root.render(
      createElement(StudioShell, {
        variant: 'full',
        documentKey: 'tab',
        filename: 'crlf.svg',
        text: state.text,
        onEdit: (changes: readonly TextChange[]) => {
          state.edits.push([...changes]);
          state.text = applyTextChanges(state.text, changes);
        },
      }),
    );
  await act(async () => render());
  cleanup = () => {
    root.unmount();
    host.remove();
  };
  const editor = host.querySelector<HTMLElement>('.cm-editor');
  if (!editor) throw new Error('no code editor');
  const view = EditorView.findFromDOM(editor);
  if (!view) throw new Error('no EditorView');
  return { state, view, rerender: () => act(async () => render()) };
}

describe('Studio with a CRLF document', () => {
  it('shows the document in the code editor with LF line breaks', async () => {
    const { view } = await renderStudio(CRLF);
    expect(view.state.doc.toString()).toBe(CRLF.replace(/\r\n/g, '\n'));
  });

  it('sends typing to the host at the right place, with CRLF line breaks', async () => {
    const { state, view, rerender } = await renderStudio(CRLF);
    const at = view.state.doc.toString().indexOf('r="5"') + 3;
    view.dispatch({ changes: { from: at, to: at + 1, insert: '9' }, userEvent: 'input.type' });
    await rerender();
    expect(state.text).toBe(CRLF.replace('r="5"', 'r="9"'));

    const lineEnd = view.state.doc.line(2).to;
    view.dispatch({ changes: { from: lineEnd, insert: '\n  <g/>' }, userEvent: 'input' });
    await rerender();
    expect(state.text).toBe(
      CRLF.replace('r="5"', 'r="9"').replace('height="20"/>\r\n', 'height="20"/>\r\n  <g/>\r\n'),
    );
    expect(state.text.replace(/\r\n/g, '')).not.toContain('\n');
  });

  it('maps keystrokes that arrive before the host renders again', async () => {
    const { state, view } = await renderStudio(CRLF);
    // Enter, then typing on the new line, with no render in between.
    const lineEnd = view.state.doc.line(1).to;
    view.dispatch({ changes: { from: lineEnd, insert: '\n' }, userEvent: 'input' });
    view.dispatch({ changes: { from: lineEnd + 1, insert: '<g/>' }, userEvent: 'input' });
    const at = view.state.doc.toString().indexOf('r="5"') + 3;
    view.dispatch({ changes: { from: at, to: at + 1, insert: '7' }, userEvent: 'input' });
    expect(state.text).toBe(
      CRLF.replace('100">\r\n', '100">\r\n<g/>\r\n').replace('r="5"', 'r="7"'),
    );
  });
});
