import { useEffect, useMemo, useState } from 'react';
import { svgToDataUri } from '../../../src/shared/svgPreview.ts';
import type { ExtensionMessage, LayoutMode, WebviewMessage } from '../shared/protocol';

declare function acquireVsCodeApi(): {
  postMessage: (message: WebviewMessage) => void;
};

const vscode = acquireVsCodeApi();

export function App() {
  const [fileName, setFileName] = useState('untitled.svg');
  const [code, setCode] = useState('');
  const [layout, setLayout] = useState<LayoutMode>('split');
  const [floatPrecision, setFloatPrecision] = useState(2);
  const [optimizedInfo, setOptimizedInfo] = useState<{
    svg: string;
    originalBytes: number;
    optimizedBytes: number;
    error: string | null;
  } | null>(null);
  // Rendered via <img>, so SVG <style>/ids cannot leak into the webview UI.
  const previewSrc = useMemo(() => svgToDataUri(code), [code]);

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'document:init':
          setFileName(msg.fileName);
          setCode(msg.content);
          setLayout(msg.defaultLayout);
          setFloatPrecision(msg.floatPrecision);
          break;
        case 'document:externalChange':
          setCode(msg.content);
          break;
        case 'optimize:result':
          setOptimizedInfo({
            svg: msg.optimizedSvg,
            originalBytes: msg.originalBytes,
            optimizedBytes: msg.optimizedBytes,
            error: msg.error,
          });
          break;
      }
    };

    window.addEventListener('message', onMessage);
    vscode.postMessage({ type: 'webview:ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  const handleCodeChange = (next: string) => {
    setCode(next);
    vscode.postMessage({ type: 'document:edit', content: next });
  };

  const requestOptimize = () => {
    vscode.postMessage({
      type: 'optimize:request',
      content: code,
      settings: {
        removeComments: true,
        stripMetadata: true,
        roundPrecision: true,
        floatPrecision,
        minifyPaths: true,
        preferViewBox: false,
      },
    });
    setLayout('diff');
  };

  return (
    <div className="h-screen w-screen flex flex-col overflow-hidden bg-(--vscode-editor-background,#0d1117) text-(--vscode-editor-foreground,#e6edf3)">
      <header className="h-10 shrink-0 px-3 border-b border-(--vscode-panel-border,#262c36) flex items-center justify-between gap-4">
        <span className="text-xs font-mono truncate">{fileName}</span>

        <div className="flex items-center gap-1">
          {(['split', 'code', 'preview', 'diff'] as LayoutMode[]).map((mode) => (
            <button
              key={mode}
              type="button"
              onClick={() => setLayout(mode)}
              className={`px-2.5 py-1 text-xs rounded capitalize cursor-pointer ${
                layout === mode
                  ? 'bg-(--vscode-button-background,#2563eb) text-(--vscode-button-foreground,#ffffff)'
                  : 'opacity-75 hover:opacity-100'
              }`}
            >
              {mode}
            </button>
          ))}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={requestOptimize}
            className="px-2.5 py-1 text-xs rounded bg-(--vscode-button-background,#2563eb) text-(--vscode-button-foreground,#ffffff) cursor-pointer"
          >
            Optimize
          </button>
          <button
            type="button"
            onClick={() => vscode.postMessage({ type: 'editor:openNativeText' })}
            className="px-2.5 py-1 text-xs rounded border border-(--vscode-panel-border,#262c36) cursor-pointer"
          >
            Native XML
          </button>
        </div>
      </header>

      <main className="flex-1 min-h-0 flex overflow-hidden">
        {(layout === 'split' || layout === 'code') && (
          <textarea
            value={code}
            onChange={(e) => handleCodeChange(e.target.value)}
            spellCheck={false}
            className="flex-1 h-full p-3 font-mono text-xs leading-relaxed bg-transparent border-r border-(--vscode-panel-border,#262c36) resize-none focus:outline-none"
          />
        )}

        {(layout === 'split' || layout === 'preview') && (
          <div className="flex-1 h-full flex items-center justify-center p-6 overflow-auto">
            <img src={previewSrc} alt={fileName} className="max-w-full max-h-full" />
          </div>
        )}

        {layout === 'diff' && (
          <div className="flex-1 h-full p-4 overflow-auto space-y-4">
            {optimizedInfo?.error ? (
              <p className="text-xs text-(--vscode-errorForeground,#f85149)">
                Cannot optimize: {optimizedInfo.error}
              </p>
            ) : optimizedInfo ? (
              <>
                <div className="flex items-center justify-between text-xs font-mono">
                  <span>
                    {optimizedInfo.originalBytes} B -&gt; {optimizedInfo.optimizedBytes} B
                  </span>
                  <button
                    type="button"
                    onClick={() =>
                      vscode.postMessage({
                        type: 'optimize:apply',
                        optimizedContent: optimizedInfo.svg,
                      })
                    }
                    className="px-3 py-1 rounded bg-(--vscode-button-background,#2563eb) text-(--vscode-button-foreground,#ffffff) cursor-pointer"
                  >
                    Apply Optimization
                  </button>
                </div>
                <pre className="p-3 rounded border border-(--vscode-panel-border,#262c36) font-mono text-xs overflow-auto">
                  {optimizedInfo.svg}
                </pre>
              </>
            ) : (
              <p className="text-xs opacity-75">Click Optimize to inspect byte savings.</p>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
