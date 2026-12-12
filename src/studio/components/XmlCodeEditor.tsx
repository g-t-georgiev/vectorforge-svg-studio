import { useEffect, useRef, useState, type MutableRefObject } from 'react';
import { isolateHistory, redo, undo } from '@codemirror/commands';
import { EditorState } from '@codemirror/state';
import { EditorView, type ViewUpdate } from '@codemirror/view';
import { AlertTriangle, Check, Copy, Link, Sparkles } from 'lucide-react';
import { svgToDataUri } from '../../shared/svgPreview';
import { diffText, type TextChange } from '../../shared/textChanges';
import type { SvgValidationError } from '../../shared/types';
import { externalSync, setLineMarks, studioEditorExtensions } from '../codemirror/studioCodeMirror';

/** Undo/redo of the editor's history (web host), for shortcuts pressed elsewhere. */
export interface EditorCommands {
  undo: () => void;
  redo: () => void;
}

/** A source range to select and scroll to; `nonce` re-triggers the same range. */
export interface RevealRequest {
  from: number;
  to: number;
  nonce: number;
}

interface XmlCodeEditorProps {
  /** Identity of the open document; a new one starts a fresh editor state (and history). */
  documentKey: string;
  value: string;
  onEdit: (changes: TextChange[]) => void;
  validationError: SvgValidationError | null;
  onFormat: () => void;
  reveal: RevealRequest | null;
  onCursorChange?: (offset: number) => void;
  undoHistory: boolean;
  commandsRef?: MutableRefObject<EditorCommands | null>;
}

export function XmlCodeEditor({
  documentKey,
  value,
  onEdit,
  validationError,
  onFormat,
  reveal,
  onCursorChange,
  undoHistory,
  commandsRef,
}: XmlCodeEditorProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  /** Which copy button last succeeded, for its brief "Copied" state. */
  const [copied, setCopied] = useState<'xml' | 'dataUri' | null>(null);
  const copiedTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(copiedTimer.current), []);

  // Latest callbacks for the long-lived CodeMirror listener.
  const onEditRef = useRef(onEdit);
  const onCursorChangeRef = useRef(onCursorChange);
  onEditRef.current = onEdit;
  onCursorChangeRef.current = onCursorChange;
  const valueRef = useRef(value);
  valueRef.current = value;

  const createState = (doc: string) =>
    EditorState.create({
      doc,
      extensions: studioEditorExtensions({
        undoHistory,
        onUpdate: (update: ViewUpdate) => {
          const fromHost = update.transactions.some((tr) => tr.annotation(externalSync));
          // Undo/redo put the cursor back where the edit was; that is not a new pick either.
          const fromHistory = update.transactions.some(
            (tr) => tr.isUserEvent('undo') || tr.isUserEvent('redo'),
          );
          if (update.docChanged) {
            if (!fromHost) {
              const changes: TextChange[] = [];
              update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
                changes.push({ from: fromA, to: toA, insert: inserted.toString() });
              });
              if (changes.length > 0) onEditRef.current(changes);
            }
          }
          if (update.docChanged || update.selectionSet) {
            const head = update.state.selection.main.head;
            const line = update.state.doc.lineAt(head);
            setCursorPos({ line: line.number, col: head - line.from + 1 });
            // A cursor carried along by an edit made elsewhere (canvas gesture, delete,
            // Format) is not the user picking an element, so it does not change selection.
            if (!fromHost && !fromHistory) onCursorChangeRef.current?.(head);
          }
        },
      }),
    });

  // One EditorView for the component's lifetime; a new document swaps in a fresh state.
  useEffect(() => {
    const view = new EditorView({ state: createState(valueRef.current), parent: hostRef.current! });
    viewRef.current = view;
    if (commandsRef) {
      // Commands read the current view, so they keep working after a document switch.
      commandsRef.current = {
        undo: () => viewRef.current && undo(viewRef.current),
        redo: () => viewRef.current && redo(viewRef.current),
      };
    }
    return () => {
      view.destroy();
      viewRef.current = null;
      if (commandsRef) commandsRef.current = null;
    };
  }, [undoHistory]);

  const lastDocumentKey = useRef(documentKey);
  useEffect(() => {
    const view = viewRef.current;
    if (!view || lastDocumentKey.current === documentKey) return;
    lastDocumentKey.current = documentKey;
    view.setState(createState(value));
    setCursorPos({ line: 1, col: 1 });
  }, [documentKey]);

  // Bring the editor in line with text changed outside it, as one minimal change.
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    const change = diffText(current, value);
    if (change) {
      view.dispatch({
        changes: change,
        // One edit from the canvas or a panel is one undo step, however quickly the next
        // one follows (CodeMirror would otherwise join changes made within 500 ms).
        annotations: [externalSync.of(true), isolateHistory.of('full')],
      });
    }
  }, [value]);

  const errorLine = validationError?.line ?? null;
  const lastReveal = useRef<RevealRequest | null>(null);
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const isNewReveal = reveal !== null && reveal !== lastReveal.current;
    lastReveal.current = reveal;
    const length = view.state.doc.length;
    const range = reveal && reveal.to <= length ? { from: reveal.from, to: reveal.to } : null;
    view.dispatch({
      effects: [
        setLineMarks.of({ errorLine, reveal: range }),
        ...(isNewReveal && range ? [EditorView.scrollIntoView(range.from, { y: 'center' })] : []),
      ],
      ...(isNewReveal && range ? { selection: { anchor: range.from } } : {}),
      // Revealing a selection made elsewhere is not the user picking an element here (it
      // would collapse a multi-element selection to one).
      annotations: externalSync.of(true),
    });
    // documentKey: a fresh editor state starts without marks.
  }, [errorLine, reveal, documentKey]);

  const copyText = async (kind: 'xml' | 'dataUri', text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(kind);
      clearTimeout(copiedTimer.current);
      copiedTimer.current = setTimeout(() => setCopied(null), 1600);
    } catch {
      // Clipboard access can be denied; nothing to recover.
    }
  };

  return (
    <div className="@container flex flex-col h-full min-h-0 bg-vf-surface">
      {/* Editor Sub-Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-vf-muted">
          <span className="hidden @sm:inline font-medium text-vf-fg">XML Source</span>
          <span aria-hidden="true" className="hidden @sm:inline">
            ·
          </span>
          <span className="font-mono tabular-nums">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onFormat}
            title="Format XML"
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-vf-accent-text" />
            <span className="hidden @md:inline">Format XML</span>
          </button>
          <button
            type="button"
            onClick={() => void copyText('xml', value)}
            title="Copy XML"
            aria-label={copied === 'xml' ? 'XML copied' : 'Copy XML'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied === 'xml' ? (
              <>
                <Check className="w-3.5 h-3.5 text-vf-success" />
                <span className="hidden @md:inline">Copied</span>
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                <span className="hidden @md:inline">Copy</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={() => void copyText('dataUri', svgToDataUri(value))}
            title="Copy as data URI (for CSS url() or an img src)"
            aria-label={copied === 'dataUri' ? 'Data URI copied' : 'Copy as data URI'}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied === 'dataUri' ? (
              <>
                <Check className="w-3.5 h-3.5 text-vf-success" />
                <span className="hidden @md:inline">Copied</span>
              </>
            ) : (
              <>
                <Link className="w-3.5 h-3.5" />
                <span className="hidden @md:inline">Data URI</span>
              </>
            )}
          </button>
        </div>
      </div>

      {/* Diagnostic Banner (only on XML syntax error) */}
      {validationError && (
        <div
          role="alert"
          className="shrink-0 px-3 py-2 border-b border-vf-danger/30 bg-vf-danger/10 text-vf-danger flex items-center gap-2 text-xs"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="font-mono tabular-nums shrink-0 font-semibold">
            Line {validationError.line}:{validationError.column}
          </span>
          <span className="truncate">{validationError.message}</span>
        </div>
      )}

      {/* CodeMirror surface */}
      <div ref={hostRef} className="relative flex-1 min-h-0 overflow-hidden" />
    </div>
  );
}
