import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';
import { xml } from '@codemirror/lang-xml';
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  indentOnInput,
  syntaxHighlighting,
} from '@codemirror/language';
import { highlightSelectionMatches, searchKeymap } from '@codemirror/search';
import {
  Annotation,
  EditorState,
  StateEffect,
  StateField,
  type Extension,
} from '@codemirror/state';
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  highlightSpecialChars,
  keymap,
  lineNumbers,
  type DecorationSet,
  type ViewUpdate,
} from '@codemirror/view';
import { tags as t } from '@lezer/highlight';

/**
 * Marks transactions that bring the editor in line with text changed elsewhere (Format,
 * Apply Optimization, VS Code undo). The editor does not report those back as edits.
 */
export const externalSync = Annotation.define<boolean>();

/** Colors come from the studio tokens, so the editor follows the web or VS Code theme. */
const studioTheme = EditorView.theme({
  '&': {
    height: '100%',
    backgroundColor: 'var(--vf-surface)',
    color: 'var(--vf-fg)',
    fontSize: '13px',
  },
  '&.cm-focused': { outline: 'none' },
  '.cm-scroller': { fontFamily: 'var(--font-mono)', lineHeight: '1.6' },
  '.cm-content': { caretColor: 'var(--vf-fg)', padding: '12px 0' },
  '.cm-cursor, .cm-dropCursor': { borderLeftColor: 'var(--vf-fg)' },
  '.cm-gutters': {
    backgroundColor: 'var(--vf-surface)',
    color: 'var(--vf-subtle)',
    borderRight: '1px solid var(--vf-border)',
  },
  '.cm-lineNumbers .cm-gutterElement': { padding: '0 10px 0 12px' },
  '.cm-activeLineGutter': { backgroundColor: 'transparent', color: 'var(--vf-fg)' },
  '.cm-activeLine': {
    backgroundColor: 'color-mix(in srgb, var(--vf-accent) 7%, transparent)',
  },
  '.cm-selectionBackground, &.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground':
    {
      backgroundColor: 'color-mix(in srgb, var(--vf-accent) 30%, transparent)',
    },
  '.cm-selectionMatch': {
    backgroundColor: 'color-mix(in srgb, var(--vf-accent) 16%, transparent)',
  },
  '&.cm-focused .cm-matchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--vf-accent) 22%, transparent)',
    outline: '1px solid color-mix(in srgb, var(--vf-accent) 50%, transparent)',
  },
  '&.cm-focused .cm-nonmatchingBracket': {
    backgroundColor: 'color-mix(in srgb, var(--vf-danger) 22%, transparent)',
  },
  '.cm-searchMatch': {
    backgroundColor: 'color-mix(in srgb, var(--vf-warning) 28%, transparent)',
  },
  '.cm-searchMatch.cm-searchMatch-selected': {
    backgroundColor: 'color-mix(in srgb, var(--vf-warning) 50%, transparent)',
  },
  '.cm-foldPlaceholder': {
    backgroundColor: 'var(--vf-hover)',
    border: '1px solid var(--vf-control-border)',
    color: 'var(--vf-muted)',
  },
  '.cm-panels': {
    backgroundColor: 'var(--vf-toolbar)',
    color: 'var(--vf-fg)',
    fontFamily: 'var(--font-sans)',
    fontSize: '12px',
  },
  '.cm-panels.cm-panels-top': { borderBottom: '1px solid var(--vf-border)' },
  '.cm-panels.cm-panels-bottom': { borderTop: '1px solid var(--vf-border)' },
  '.cm-textfield': {
    backgroundColor: 'var(--vf-input)',
    border: '1px solid var(--vf-control-border)',
    borderRadius: '3px',
    color: 'var(--vf-fg)',
  },
  '.cm-button': {
    backgroundImage: 'none',
    backgroundColor: 'var(--vf-input)',
    border: '1px solid var(--vf-control-border)',
    borderRadius: '3px',
    color: 'var(--vf-fg)',
  },
  '.cm-tooltip': {
    backgroundColor: 'var(--vf-toolbar)',
    border: '1px solid var(--vf-border)',
    color: 'var(--vf-fg)',
  },
  '.cm-vf-error-line': {
    backgroundColor: 'color-mix(in srgb, var(--vf-danger) 12%, transparent)',
  },
  '.cm-vf-reveal': {
    backgroundColor: 'color-mix(in srgb, var(--vf-accent) 10%, transparent)',
  },
});

const studioHighlight = HighlightStyle.define([
  { tag: t.tagName, color: 'var(--vf-syn-tag)', fontWeight: '500' },
  { tag: t.attributeName, color: 'var(--vf-syn-attr)' },
  { tag: [t.attributeValue, t.string], color: 'var(--vf-syn-value)' },
  { tag: [t.angleBracket, t.definitionOperator, t.punctuation], color: 'var(--vf-syn-punct)' },
  { tag: t.comment, color: 'var(--vf-syn-comment)', fontStyle: 'italic' },
  { tag: [t.processingInstruction, t.documentMeta], color: 'var(--vf-syn-comment)' },
  { tag: t.character, color: 'var(--vf-syn-attr)' },
  { tag: t.invalid, color: 'var(--vf-danger)' },
]);

/** Line marks: the syntax error line and the source of the element selected elsewhere. */
export const setLineMarks = StateEffect.define<{
  errorLine: number | null;
  reveal: { from: number; to: number } | null;
}>();

const errorLineDeco = Decoration.line({ class: 'cm-vf-error-line' });
const revealDeco = Decoration.mark({ class: 'cm-vf-reveal' });

const lineMarks = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(marks, tr) {
    let next = marks.map(tr.changes);
    for (const effect of tr.effects) {
      if (!effect.is(setLineMarks)) continue;
      const ranges = [];
      const { errorLine, reveal } = effect.value;
      const doc = tr.state.doc;
      if (errorLine !== null && errorLine >= 1 && errorLine <= doc.lines) {
        ranges.push(errorLineDeco.range(doc.line(errorLine).from));
      }
      if (reveal && reveal.to > reveal.from && reveal.to <= doc.length) {
        ranges.push(revealDeco.range(reveal.from, reveal.to));
      }
      next = Decoration.set(ranges, true);
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

export interface StudioEditorOptions {
  /**
   * Keep an undo history in the editor (web). Off in VS Code: undo/redo there belongs to
   * the TextDocument, and without the history keymap Ctrl+Z falls through to VS Code.
   */
  undoHistory: boolean;
  onUpdate: (update: ViewUpdate) => void;
}

export function studioEditorExtensions({
  undoHistory,
  onUpdate,
}: StudioEditorOptions): Extension[] {
  return [
    lineNumbers(),
    highlightActiveLineGutter(),
    highlightSpecialChars(),
    foldGutter(),
    drawSelection(),
    indentOnInput(),
    bracketMatching(),
    highlightActiveLine(),
    highlightSelectionMatches(),
    EditorState.tabSize.of(2),
    ...(undoHistory ? [history()] : []),
    keymap.of([
      indentWithTab,
      ...defaultKeymap,
      ...searchKeymap,
      ...foldKeymap,
      ...(undoHistory ? historyKeymap : []),
    ]),
    xml(),
    syntaxHighlighting(studioHighlight),
    studioTheme,
    lineMarks,
    EditorView.contentAttributes.of({ 'aria-label': 'SVG XML source editor' }),
    EditorView.updateListener.of(onUpdate),
  ];
}
