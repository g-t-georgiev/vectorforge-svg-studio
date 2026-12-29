import * as vscode from "vscode";
import { applyTextChanges, diffText, type TextChange } from "../../src/shared/textChanges.ts";

/**
 * Applies webview edits to the TextDocument one at a time, in order, as range edits.
 *
 * `webviewText` mirrors the text the webview shows. Incoming TextChanges are applied to it
 * right away; the queue then writes the difference between the document and that text as
 * a single minimal `WorkspaceEdit` replace, so keystrokes that arrive faster than
 * `applyEdit` resolves are coalesced and the rest of the document is never rewritten
 * (VS Code keeps markers, folding and undo granularity).
 *
 * Offsets refer to the document's own text, line endings included: the studio edits a
 * `\n`-only view of it and maps its changes back (`lineEndingView` in
 * src/shared/lineEndings.ts), so `\r\n` files keep their line endings.
 *
 * `lastWrittenContent` holds the exact text we last wrote, which lets the change listener
 * tell our own echo apart from a real external change (undo, git, another editor) by
 * comparing content instead of relying on a shared boolean lock.
 *
 * `version` increases with every external change sent to the webview. Edits carry the
 * version they were made against; older ones are dropped, because their offsets refer to
 * text the webview has since replaced.
 */
export class DocumentSync {
  private webviewText: string;
  private writing = false;
  private writeRequested = false;
  public version = 0;
  public lastWrittenContent: string | null = null;

  private readonly document: vscode.TextDocument;

  constructor(document: vscode.TextDocument) {
    this.document = document;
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
