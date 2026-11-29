import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Check, Copy, Sparkles } from 'lucide-react';
import type { SvgValidationError } from '../shared/types';
import { highlightXmlLine } from '../shared/xmlHighlight';

interface XmlCodeEditorProps {
  value: string;
  onChange: (next: string) => void;
  validationError: SvgValidationError | null;
  onFormat: () => void;
  highlightedLine?: number | null;
}

export function XmlCodeEditor({
  value,
  onChange,
  validationError,
  onFormat,
  highlightedLine,
}: XmlCodeEditorProps) {
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const preRef = useRef<HTMLPreElement>(null);
  const gutterRef = useRef<HTMLDivElement>(null);
  const [cursorPos, setCursorPos] = useState({ line: 1, col: 1 });
  const [copied, setCopied] = useState(false);

  const lines = useMemo(() => value.split('\n'), [value]);
  const highlightedLines = useMemo(() => lines.map(highlightXmlLine), [lines]);

  const syncScroll = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    if (preRef.current) {
      preRef.current.scrollTop = ta.scrollTop;
      preRef.current.scrollLeft = ta.scrollLeft;
    }
    if (gutterRef.current) {
      gutterRef.current.scrollTop = ta.scrollTop;
    }
  };

  const updateCursor = () => {
    const ta = textareaRef.current;
    if (!ta) return;
    const before = value.slice(0, ta.selectionStart);
    const split = before.split('\n');
    setCursorPos({ line: split.length, col: split[split.length - 1].length + 1 });
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Tab') {
      e.preventDefault();
      const ta = e.currentTarget;
      // insertText goes through the browser's editing pipeline, so Ctrl+Z still works.
      // execCommand is deprecated but remains the only way to keep the native undo stack.
      if (!document.execCommand('insertText', false, '  ')) {
        const start = ta.selectionStart;
        const end = ta.selectionEnd;
        onChange(value.slice(0, start) + '  ' + value.slice(end));
        requestAnimationFrame(() => {
          ta.selectionStart = ta.selectionEnd = start + 2;
        });
      }
    }
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard fallback ignored silently
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 bg-white dark:bg-[#0D1117]">
      {/* Editor Sub-Toolbar */}
      <div className="h-10 shrink-0 px-3 border-b border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] flex items-center justify-between gap-4">
        <div className="flex items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
          <span className="font-medium text-slate-700 dark:text-slate-200">XML Source</span>
          <span aria-hidden="true">·</span>
          <span className="font-mono tabular-nums">
            Ln {cursorPos.line}, Col {cursorPos.col}
          </span>
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={onFormat}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-blue-500" />
            Format XML
          </button>
          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-slate-800 rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy
              </>
            )}
          </button>
        </div>
      </div>

      {/* Diagnostic Banner (only on XML syntax error) */}
      {validationError && (
        <div
          role="alert"
          className="shrink-0 px-3 py-2 border-b border-red-200 dark:border-red-900/60 bg-red-50 dark:bg-red-950/40 text-red-700 dark:text-red-300 flex items-center gap-2 text-xs"
        >
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span className="font-mono tabular-nums shrink-0 font-semibold">
            Line {validationError.line}:{validationError.column}
          </span>
          <span className="truncate">{validationError.message}</span>
        </div>
      )}

      {/* Code Surface */}
      <div className="relative flex-1 min-h-0 flex overflow-hidden">
        {/* Line Numbers Gutter */}
        <div
          ref={gutterRef}
          aria-hidden="true"
          className="w-12 shrink-0 py-3 pr-2.5 text-right select-none overflow-hidden border-r border-slate-200/80 dark:border-[#262C36] bg-slate-50/50 dark:bg-[#0D1117] font-mono text-[13px] leading-[1.6] text-slate-400 dark:text-slate-600 tabular-nums"
        >
          {lines.map((_, idx) => {
            const lineNum = idx + 1;
            const isError = validationError?.line === lineNum;
            const isHighlighted = highlightedLine === lineNum;
            return (
              <div
                key={lineNum}
                className={
                  isError
                    ? 'text-red-500 font-semibold'
                    : isHighlighted
                      ? 'text-blue-500 font-semibold'
                      : ''
                }
              >
                {lineNum}
              </div>
            );
          })}
        </div>

        {/* Overlay Syntax Highlight + Native Textarea */}
        <div className="relative flex-1 min-w-0 h-full overflow-hidden">
          <pre
            ref={preRef}
            aria-hidden="true"
            className="absolute inset-0 m-0 py-3 px-4 overflow-hidden pointer-events-none font-mono text-[13px] leading-[1.6] whitespace-pre text-slate-800 dark:text-slate-200"
          >
            {highlightedLines.map((html, idx) => {
              const lineNum = idx + 1;
              const isError = validationError?.line === lineNum;
              const isHighlighted = highlightedLine === lineNum;
              return (
                <div
                  key={lineNum}
                  className={
                    isError ? 'bg-red-500/10' : isHighlighted ? 'bg-blue-500/10' : undefined
                  }
                  dangerouslySetInnerHTML={{ __html: html }}
                />
              );
            })}
          </pre>

          <textarea
            ref={textareaRef}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            onScroll={syncScroll}
            onClick={updateCursor}
            onKeyUp={updateCursor}
            onKeyDown={handleKeyDown}
            spellCheck={false}
            autoCapitalize="off"
            autoComplete="off"
            autoCorrect="off"
            aria-label="SVG XML source editor"
            className="relative z-10 w-full h-full py-3 px-4 resize-none bg-transparent text-transparent caret-slate-900 dark:caret-blue-400 font-mono text-[13px] leading-[1.6] whitespace-pre overflow-auto focus:outline-none selection:bg-blue-500/25"
          />
        </div>
      </div>
    </div>
  );
}
