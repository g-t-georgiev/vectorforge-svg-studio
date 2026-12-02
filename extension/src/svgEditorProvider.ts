import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ExtensionMessage, LayoutMode, WebviewMessage } from './shared/protocol';

/**
 * Applies webview edits to the TextDocument one at a time, in order.
 *
 * Edits arrive once per keystroke, faster than `applyEdit` resolves. Only the newest
 * pending text matters, so intermediate snapshots are coalesced. `lastWrittenContent`
 * holds the exact text we last wrote, which lets the change listener tell our own echo
 * apart from a real external change (undo, git, another editor) by comparing content
 * instead of relying on a shared boolean lock. It does not depend on whether VS Code fires
 * the change event before or after `applyEdit` resolves.
 */
class DocumentEditQueue {
  private pendingContent: string | null = null;
  private running = false;
  public lastWrittenContent: string | null = null;

  constructor(private readonly document: vscode.TextDocument) {}

  public enqueue(content: string): void {
    this.pendingContent = content;
    if (!this.running) {
      void this.drain();
    }
  }

  private async drain(): Promise<void> {
    this.running = true;
    try {
      while (this.pendingContent !== null) {
        const next = this.pendingContent;
        this.pendingContent = null;
        if (this.document.getText() === next) {
          continue;
        }
        const edit = new vscode.WorkspaceEdit();
        const fullRange = new vscode.Range(
          this.document.positionAt(0),
          this.document.positionAt(this.document.getText().length),
        );
        edit.replace(this.document.uri, fullRange, next);
        this.lastWrittenContent = next;
        const applied = await vscode.workspace.applyEdit(edit);
        if (!applied) {
          this.lastWrittenContent = null;
        }
      }
    } finally {
      this.running = false;
    }
  }
}

/**
 * Saves an SVG copy or PNG render from the webview. Webviews cannot trigger downloads,
 * so the extension asks where to save, defaulting to the document's folder.
 */
async function exportDerivedFile(
  documentUri: vscode.Uri,
  suggestedName: string,
  base64: string,
): Promise<void> {
  // The name comes from the webview; keep only a bare file name.
  const safeName = path.basename(suggestedName) || 'export.svg';
  const isPng = safeName.toLowerCase().endsWith('.png');
  const target = await vscode.window.showSaveDialog({
    defaultUri: vscode.Uri.joinPath(documentUri, '..', safeName),
    filters: isPng ? { 'PNG image': ['png'] } : { 'SVG image': ['svg'] },
  });
  if (!target) {
    return;
  }
  await vscode.workspace.fs.writeFile(target, Buffer.from(base64, 'base64'));
  void vscode.window.showInformationMessage(`Saved ${path.basename(target.fsPath)}.`);
}

export class SvgStudioEditorProvider implements vscode.CustomTextEditorProvider {
  public static readonly viewType = 'vectorforge.svgStudio';

  constructor(private readonly context: vscode.ExtensionContext) {}

  public async resolveCustomTextEditor(
    document: vscode.TextDocument,
    webviewPanel: vscode.WebviewPanel,
    _token: vscode.CancellationToken,
  ): Promise<void> {
    const webviewRoot = vscode.Uri.joinPath(this.context.extensionUri, 'dist', 'webview');

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [webviewRoot],
    };

    webviewPanel.webview.html = this.buildWebviewHtml(webviewPanel.webview, webviewRoot);

    const editQueue = new DocumentEditQueue(document);

    const postMessage = (message: ExtensionMessage): Thenable<boolean> => {
      return webviewPanel.webview.postMessage(message);
    };

    const sendInit = () => {
      const config = vscode.workspace.getConfiguration('vectorforge');
      const defaultLayout = config.get<LayoutMode>('defaultLayout', 'split');
      const floatPrecision = config.get<number>('optimization.floatPrecision', 2);

      void postMessage({
        type: 'document:init',
        uri: document.uri.toString(),
        fileName: path.basename(document.fileName),
        content: document.getText(),
        defaultLayout,
        floatPrecision,
      });
    };

    const docSubscription = vscode.workspace.onDidChangeTextDocument((event) => {
      if (event.document.uri.toString() !== document.uri.toString()) {
        return;
      }
      if (event.contentChanges.length === 0) {
        return;
      }
      const content = document.getText();
      // Our own edit echoing back: the webview already shows this text.
      if (content === editQueue.lastWrittenContent) {
        return;
      }
      // A real external change. Forget our last write so a later undo/redo that lands on
      // the same text is still forwarded.
      editQueue.lastWrittenContent = null;
      void postMessage({ type: 'document:externalChange', content });
    });

    const messageSubscription = webviewPanel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => {
        switch (message.type) {
          case 'webview:ready': {
            sendInit();
            break;
          }
          case 'document:edit': {
            editQueue.enqueue(message.content);
            break;
          }
          case 'file:export': {
            void exportDerivedFile(document.uri, message.suggestedName, message.base64);
            break;
          }
          case 'editor:openNativeText': {
            void vscode.commands.executeCommand('vscode.openWith', document.uri, 'default');
            break;
          }
        }
      },
    );

    webviewPanel.onDidDispose(() => {
      docSubscription.dispose();
      messageSubscription.dispose();
    });
  }

  private buildWebviewHtml(webview: vscode.Webview, webviewRoot: vscode.Uri): string {
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewRoot, 'webview.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(webviewRoot, 'webview.css'));
    const nonce = crypto.randomBytes(16).toString('base64');

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src ${webview.cspSource} data: blob:; style-src ${webview.cspSource} 'unsafe-inline'; script-src 'nonce-${nonce}';" />
  <link rel="stylesheet" href="${styleUri.toString()}" />
  <title>VectorForge SVG Studio</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri.toString()}"></script>
</body>
</html>`;
  }
}
