import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { optimizeSvgSource } from './optimizer';
import type { ExtensionMessage, LayoutMode, WebviewMessage } from './shared/protocol';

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

    let isApplyingFromWebview = false;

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
      if (isApplyingFromWebview) {
        return;
      }
      void postMessage({
        type: 'document:externalChange',
        content: document.getText(),
      });
    });

    const messageSubscription = webviewPanel.webview.onDidReceiveMessage(
      async (message: WebviewMessage) => {
        switch (message.type) {
          case 'webview:ready': {
            sendInit();
            break;
          }
          case 'document:edit': {
            await this.replaceDocumentText(document, message.content, (active) => {
              isApplyingFromWebview = active;
            });
            break;
          }
          case 'optimize:request': {
            const result = optimizeSvgSource(message.content, message.settings);
            void postMessage({
              type: 'optimize:result',
              optimizedSvg: result.optimizedSvg,
              originalBytes: result.originalBytes,
              optimizedBytes: result.optimizedBytes,
            });
            break;
          }
          case 'optimize:apply': {
            await this.replaceDocumentText(document, message.optimizedContent, (active) => {
              isApplyingFromWebview = active;
            });
            break;
          }
          case 'editor:openNativeText': {
            await vscode.commands.executeCommand('vscode.openWith', document.uri, 'default');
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

  private async replaceDocumentText(
    document: vscode.TextDocument,
    nextContent: string,
    setLock: (active: boolean) => void,
  ): Promise<void> {
    if (document.getText() === nextContent) {
      return;
    }

    const edit = new vscode.WorkspaceEdit();
    const fullRange = new vscode.Range(
      document.positionAt(0),
      document.positionAt(document.getText().length),
    );
    edit.replace(document.uri, fullRange, nextContent);

    setLock(true);
    try {
      await vscode.workspace.applyEdit(edit);
    } finally {
      setLock(false);
    }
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
