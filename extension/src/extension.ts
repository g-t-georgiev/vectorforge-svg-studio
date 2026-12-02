import * as vscode from 'vscode';
import { diffText } from '../../src/shared/textChanges.ts';
import { optimizeSvgSource } from './optimizer';
import { SvgStudioEditorProvider } from './svgEditorProvider';

/**
 * The document behind the focused editor tab. `activeTextEditor` is undefined while a
 * custom editor (such as SVG Studio, the default for *.svg) has focus, so read the tab.
 */
function activeDocumentUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  if (input instanceof vscode.TabInputCustom || input instanceof vscode.TabInputText) {
    return input.uri;
  }
  return vscode.window.activeTextEditor?.document.uri;
}

function isSvg(uri: vscode.Uri | undefined): uri is vscode.Uri {
  return !!uri && uri.path.toLowerCase().endsWith('.svg');
}

export function activate(context: vscode.ExtensionContext): void {
  const provider = new SvgStudioEditorProvider(context);

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider(SvgStudioEditorProvider.viewType, provider, {
      webviewOptions: {
        retainContextWhenHidden: true,
      },
      supportsMultipleEditorsPerDocument: false,
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('vectorforge.openSplitStudio', async (uri?: vscode.Uri) => {
      const targetUri = uri ?? activeDocumentUri();
      if (!isSvg(targetUri)) {
        void vscode.window.showInformationMessage('Open an SVG file first.');
        return;
      }
      await vscode.commands.executeCommand(
        'vscode.openWith',
        targetUri,
        SvgStudioEditorProvider.viewType,
      );
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('vectorforge.openNativeText', async (uri?: vscode.Uri) => {
      const targetUri = uri ?? activeDocumentUri();
      if (!isSvg(targetUri)) {
        void vscode.window.showInformationMessage('Open an SVG file first.');
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', targetUri, 'default');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('vectorforge.optimizeActiveSvg', async () => {
      const uri = activeDocumentUri();
      if (!isSvg(uri)) {
        void vscode.window.showInformationMessage('Open an SVG file to optimize.');
        return;
      }
      // Returns the same TextDocument the custom editor is bound to, so the studio
      // receives the change through onDidChangeTextDocument.
      const document = await vscode.workspace.openTextDocument(uri);

      const config = vscode.workspace.getConfiguration('vectorforge');
      const precision = config.get<number>('optimization.floatPrecision', 2);
      const original = document.getText();
      const result = optimizeSvgSource(original, {
        removeComments: true,
        stripMetadata: true,
        roundPrecision: true,
        floatPrecision: precision,
        minifyPaths: true,
        preferViewBox: false,
      });

      if (!result.valid) {
        void vscode.window.showWarningMessage(
          `SVG not optimized: ${result.error ?? 'invalid XML'}`,
        );
        return;
      }

      // Replace only the span that changed, so the rest of the document keeps its markers.
      const change = diffText(original, result.optimizedSvg);
      if (!change) {
        void vscode.window.showInformationMessage('SVG is already optimized.');
        return;
      }
      const edit = new vscode.WorkspaceEdit();
      edit.replace(
        document.uri,
        new vscode.Range(document.positionAt(change.from), document.positionAt(change.to)),
        change.insert,
      );
      await vscode.workspace.applyEdit(edit);

      const saved = Math.max(0, result.originalBytes - result.optimizedBytes);
      void vscode.window.showInformationMessage(
        `Optimized SVG: saved ${saved} bytes (${result.optimizedBytes} B total).`,
      );
    }),
  );
}

export function deactivate(): void {
  // Disposables are cleaned up via context.subscriptions
}
