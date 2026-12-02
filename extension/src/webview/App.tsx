import { useCallback, useEffect, useState } from 'react';
import { FileCode2 } from 'lucide-react';
import { DEFAULT_OPTIMIZATION_OPTIONS } from '../../../src/shared/types.ts';
import { StudioHostContext, type StudioHost } from '../../../src/studio/host.ts';
import { StudioShell, type StudioUiState } from '../../../src/studio/StudioShell.tsx';
import type { ExtensionMessage, WebviewMessage } from '../shared/protocol';

interface PersistedState {
  ui?: StudioUiState;
}

declare function acquireVsCodeApi(): {
  postMessage: (message: WebviewMessage) => void;
  getState: () => PersistedState | undefined;
  setState: (state: PersistedState) => void;
};

const vscode = acquireVsCodeApi();

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

const vscodeStudioHost: StudioHost = {
  kind: 'vscode',
  exportFile: async ({ data, suggestedName }) => {
    vscode.postMessage({ type: 'file:export', suggestedName, base64: await blobToBase64(data) });
  },
};

interface OpenDocument {
  uri: string;
  fileName: string;
  initialUi: Partial<StudioUiState>;
}

export function App() {
  const [doc, setDoc] = useState<OpenDocument | null>(null);
  const [text, setText] = useState('');

  useEffect(() => {
    const onMessage = (event: MessageEvent<ExtensionMessage>) => {
      const msg = event.data;
      switch (msg.type) {
        case 'document:init': {
          // UI state saved by this webview wins over the configured defaults.
          const saved = vscode.getState()?.ui;
          setDoc({
            uri: msg.uri,
            fileName: msg.fileName,
            initialUi: saved ?? {
              layoutMode: msg.defaultLayout,
              options: { ...DEFAULT_OPTIMIZATION_OPTIONS, floatPrecision: msg.floatPrecision },
            },
          });
          setText(msg.content);
          break;
        }
        case 'document:externalChange':
          setText(msg.content);
          break;
      }
    };

    window.addEventListener('message', onMessage);
    vscode.postMessage({ type: 'webview:ready' });
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // The TextDocument is the source of truth: every change (typing, Format XML, applying
  // an optimization) goes to the extension as an edit, so VS Code undo/redo and save work.
  const handleChangeText = useCallback((next: string) => {
    setText(next);
    vscode.postMessage({ type: 'document:edit', content: next });
  }, []);

  const handleUiStateChange = useCallback((ui: StudioUiState) => {
    vscode.setState({ ui });
  }, []);

  if (!doc) {
    return null;
  }

  return (
    <StudioHostContext.Provider value={vscodeStudioHost}>
      <div className="h-full flex flex-col">
        <StudioShell
          variant="compact"
          documentKey={doc.uri}
          filename={doc.fileName}
          text={text}
          onChangeText={handleChangeText}
          initialUiState={doc.initialUi}
          onUiStateChange={handleUiStateChange}
          toolbarStart={
            <span className="px-1 text-xs font-mono text-vf-muted truncate" title={doc.fileName}>
              {doc.fileName}
            </span>
          }
          toolbarEnd={
            <button
              type="button"
              onClick={() => vscode.postMessage({ type: 'editor:openNativeText' })}
              title="Open in the VS Code text editor"
              className="inline-flex items-center gap-1.5 px-2 py-1.5 text-xs font-medium rounded border border-vf-control-border bg-vf-input text-vf-fg hover:bg-vf-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              <span className="hidden @3xl:inline">Text Editor</span>
            </button>
          }
        />
      </div>
    </StudioHostContext.Provider>
  );
}
