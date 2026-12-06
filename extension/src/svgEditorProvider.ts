import * as crypto from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type { SavedEditorFlags } from '../../src/shared/editorFlagRefs.ts';
import { applyTextChanges, diffText, type TextChange } from '../../src/shared/textChanges.ts';
import type { ExtensionMessage, LayoutMode, WebviewMessage } from './shared/protocol';

/**
 * Applies webview edits to the TextDocument one at a time, in order, as range edits.
 *
 * `webviewText` mirrors the text the webview shows. Incoming TextChanges are applied to it
 * right away; the queue then writes the difference between the document and that text as
 * a single minimal `WorkspaceEdit` replace, so keystrokes that arrive faster than
 * `applyEdit` resolves are coalesced and the rest of the document is never rewritten
 * (VS Code keeps markers, folding and undo granularity).
 *
 * `lastWrittenContent` holds the exact text we last wrote, which lets the change listener
 * tell our own echo apart from a real external change (undo, git, another editor) by
 * comparing content instead of relying on a shared boolean lock.
 *
 * `version` increases with every external change sent to the webview. Edits carry the
 * version they were made against; older ones are dropped, because their offsets refer to
 * text the webview has since replaced.
 */
class DocumentSync {
  private webviewText: string;
  private writing = false;
  private writeRequested = false;
  public version = 0;
  public lastWrittenContent: string | null = null;

  constructor(private readonly document: vscode.TextDocument) {
    this.webviewText = document.getText();
  }

  /** The webview was sent `content` (init or external change). */
  public reset(content: string, bumpVersion: boolean): void {
    this.webviewText = content;
    if (bumpVersion) this.version++;
  }

  /** Returns false when the edit is stale or does not fit the mirrored text. */
  public applyWebviewEdit(changes: readonly TextChange[], baseVersion: number): boolean {
    if (baseVersion !== this.version) {
      return false;
    }
    try {
      this.webviewText = applyTextChanges(this.webviewText, changes);
    } catch {
      return false;
    }
    this.writeRequested = true;
    if (!this.writing) {
      void this.drain();
    }
    return true;
  }

  private async drain(): Promise<void> {
    this.writing = true;
    try {
      while (this.writeRequested) {
        this.writeRequested = false;
        const target = this.webviewText;
        const change = diffText(this.document.getText(), target);
        if (!change) {
          continue;
        }
        const edit = new vscode.WorkspaceEdit();
        edit.replace(
          this.document.uri,
          new vscode.Range(
            this.document.positionAt(change.from),
            this.document.positionAt(change.to),
          ),
          change.insert,
        );
        this.lastWrittenContent = target;
        const applied = await vscode.workspace.applyEdit(edit);
        if (!applied) {
          this.lastWrittenContent = null;
        }
      }
    } finally {
      this.writing = false;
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
  // The name comes from the webview; keep only a bare file name. A copy proposed under
  // the document's own name would replace the file being edited, so suggest "-copy".
  let safeName = path.basename(suggestedName) || 'export.svg';
  if (safeName.toLowerCase() === path.basename(documentUri.path).toLowerCase()) {
    const ext = path.extname(safeName);
    safeName = `${safeName.slice(0, safeName.length - ext.length)}-copy${ext}`;
  }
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

const DEFAULT_PROMPT_KEY = 'vectorforge.defaultEditorPrompt';

/**
 * VS Code's built-in Image Preview also claims *.svg and wins over this editor, and an
 * extension cannot change `workbench.editorAssociations` through `configurationDefaults`.
 * So the first time the studio opens, offer to make it the default (a user setting the
 * user approves); "Don't Ask Again" is remembered.
 */
async function offerDefaultEditor(context: vscode.ExtensionContext): Promise<void> {
  if (context.globalState.get(DEFAULT_PROMPT_KEY) === 'dismissed') return;
  const workbench = vscode.workspace.getConfiguration('workbench');
  const associations = workbench.get<Record<string, string>>('editorAssociations') ?? {};
  if (associations['*.svg'] === SvgStudioEditorProvider.viewType) return;

  const makeDefault = 'Make Default';
  const never = "Don't Ask Again";
  const choice = await vscode.window.showInformationMessage(
    'Open .svg files in SVG Studio by default? (VS Code otherwise opens them in Image Preview.)',
    makeDefault,
    never,
  );
  if (choice === makeDefault) {
    await workbench.update(
      'editorAssociations',
      { ...associations, '*.svg': SvgStudioEditorProvider.viewType },
      vscode.ConfigurationTarget.Global,
    );
  } else if (choice === never) {
    await context.globalState.update(DEFAULT_PROMPT_KEY, 'dismissed');
  }
}

/**
 * Lock and canvas-only hide are editor state, not file content: they are kept per document
 * in workspace storage (this workspace only) and never written to the SVG.
 */
const editorFlagsKey = (uri: vscode.Uri) => `vectorforge.editorFlags:${uri.toString()}`;

function readEditorFlags(
  context: vscode.ExtensionContext,
  uri: vscode.Uri,
): SavedEditorFlags | null {
  const saved = context.workspaceState.get<SavedEditorFlags>(editorFlagsKey(uri));
  return saved && saved.version === 1 && Array.isArray(saved.refs) ? saved : null;
}

function writeEditorFlags(
  context: vscode.ExtensionContext,
  uri: vscode.Uri,
  flags: SavedEditorFlags,
): Thenable<void> {
  // Nothing locked or hidden: forget the document instead of storing an empty list.
  return context.workspaceState.update(
    editorFlagsKey(uri),
    flags.refs.length > 0 ? flags : undefined,
  );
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
    void offerDefaultEditor(this.context);

    webviewPanel.webview.options = {
      enableScripts: true,
      localResourceRoots: [webviewRoot],
    };

    webviewPanel.webview.html = this.buildWebviewHtml(webviewPanel.webview, webviewRoot);

    const sync = new DocumentSync(document);

    const postMessage = (message: ExtensionMessage): Thenable<boolean> => {
      return webviewPanel.webview.postMessage(message);
    };

    const sendInit = () => {
      const config = vscode.workspace.getConfiguration('vectorforge');
      const defaultLayout = config.get<LayoutMode>('defaultLayout', 'split');
      const floatPrecision = config.get<number>('optimization.floatPrecision', 2);

      const content = document.getText();
      sync.reset(content, false);
      void postMessage({
        type: 'document:init',
        uri: document.uri.toString(),
        fileName: path.basename(document.fileName),
        content,
        version: sync.version,
        defaultLayout,
        floatPrecision,
        editorFlags: readEditorFlags(this.context, document.uri),
      });
    };

    const sendExternalChange = () => {
      const content = document.getText();
      sync.reset(content, true);
      void postMessage({ type: 'document:externalChange', content, version: sync.version });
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
      if (content === sync.lastWrittenContent) {
        return;
      }
      // A real external change. Forget our last write so a later undo/redo that lands on
      // the same text is still forwarded.
      sync.lastWrittenContent = null;
      sendExternalChange();
    });

    const messageSubscription = webviewPanel.webview.onDidReceiveMessage(
      (message: WebviewMessage) => {
        switch (message.type) {
          case 'webview:ready': {
            sendInit();
            break;
          }
          case 'document:edit': {
            const accepted = sync.applyWebviewEdit(message.changes, message.baseVersion);
            // A current-version edit that does not fit means the webview drifted from the
            // document; resend the document. Stale edits need nothing: the webview already
            // has (or is about to get) the newer text.
            if (!accepted && message.baseVersion === sync.version) {
              sendExternalChange();
            }
            break;
          }
          case 'file:export': {
            void exportDerivedFile(document.uri, message.suggestedName, message.base64);
            break;
          }
          case 'editorFlags:save': {
            void writeEditorFlags(this.context, document.uri, message.flags);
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
