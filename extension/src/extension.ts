import * as vscode from 'vscode';
import { optimizeSvgSource } from './optimizer';
import { SvgStudioEditorProvider } from './svgEditorProvider';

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
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!targetUri) {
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
      const targetUri = uri ?? vscode.window.activeTextEditor?.document.uri;
      if (!targetUri) {
        return;
      }
      await vscode.commands.executeCommand('vscode.openWith', targetUri, 'default');
    }),
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('vectorforge.optimizeActiveSvg', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || !editor.document.fileName.toLowerCase().endsWith('.svg')) {
        vscode.window.showInformationMessage('Open an SVG file to optimize.');
        return;
      }

      const config = vscode.workspace.getConfiguration('vectorforge');
      const precision = config.get<number>('optimization.floatPrecision', 2);
      const original = editor.document.getText();
      const result = optimizeSvgSource(original, {
        removeComments: true,
        stripMetadata: true,
        roundPrecision: true,
        floatPrecision: precision,
        minifyPaths: true,
        preferViewBox: false,
      });

      if (!result.valid) {
        vscode.window.showWarningMessage(`SVG not optimized: ${result.error ?? 'invalid XML'}`);
        return;
      }

      const fullRange = new vscode.Range(
        editor.document.positionAt(0),
        editor.document.positionAt(original.length),
      );
      const edit = new vscode.WorkspaceEdit();
      edit.replace(editor.document.uri, fullRange, result.optimizedSvg);
      await vscode.workspace.applyEdit(edit);

      const saved = Math.max(0, result.originalBytes - result.optimizedBytes);
      vscode.window.showInformationMessage(
        `Optimized SVG: saved ${saved} bytes (${result.optimizedBytes} B total).`,
      );
    }),
  );
}

export function deactivate(): void {
  // Disposables are cleaned up via context.subscriptions
}
