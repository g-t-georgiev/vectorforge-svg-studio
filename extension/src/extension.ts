import * as vscode from 'vscode';
import {
  type OptimizeFilesSummary,
  optimizationSettings,
  optimizeDocument,
  optimizeSvgFiles,
  reportOptimizeFilesSummary,
  selectedSvgUris,
} from './optimizeFiles';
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
      const outcome = await optimizeDocument(document, optimizationSettings());
      if (outcome.status === 'invalid') {
        void vscode.window.showWarningMessage(`SVG not optimized: ${outcome.error}`);
      } else if (outcome.status === 'unchanged') {
        void vscode.window.showInformationMessage('SVG is already optimized.');
      } else {
        const saved = Math.max(0, outcome.originalBytes - outcome.optimizedBytes);
        void vscode.window.showInformationMessage(
          `Optimized SVG: saved ${saved} bytes (${outcome.optimizedBytes} B total).`,
        );
      }
    }),
  );

  // Explorer context menu: VS Code passes the clicked file and the whole selection.
  context.subscriptions.push(
    vscode.commands.registerCommand(
      'vectorforge.optimizeSvgFiles',
      async (uri?: unknown, uris?: unknown): Promise<OptimizeFilesSummary | undefined> => {
        const targets = selectedSvgUris(uri, uris);
        if (targets.length === 0) {
          void vscode.window.showInformationMessage('Select one or more SVG files to optimize.');
          return undefined;
        }
        const summary = await optimizeSvgFiles(targets);
        reportOptimizeFilesSummary(summary);
        return summary;
      },
    ),
  );
}

export function deactivate(): void {
  // Disposables are cleaned up via context.subscriptions
}
