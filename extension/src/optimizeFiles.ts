import * as vscode from "vscode";
import { diffText } from "../../src/shared/textChanges.ts";
import { optimizeSvgSource } from "./optimizer";
import type { OptimizationSettings } from "../../src/shared/protocol.ts";

/** The passes both optimize commands run; the precision comes from the user's settings. */
export function optimizationSettings(): OptimizationSettings {
  const config = vscode.workspace.getConfiguration("vectorforge");
  return {
    removeComments: true,
    stripMetadata: true,
    roundPrecision: true,
    floatPrecision: config.get<number>("optimization.floatPrecision", 2),
    minifyPaths: true,
    preferViewBox: false,
  };
}

export type DocumentOptimization =
  | { status: "optimized"; originalBytes: number; optimizedBytes: number }
  | { status: "unchanged" }
  | { status: "invalid"; error: string };

/**
 * Optimizes a TextDocument in place with a WorkspaceEdit that replaces only the span that
 * changed, so undo works and the rest of the document keeps its markers.
 */
export async function optimizeDocument(
  document: vscode.TextDocument,
  settings: OptimizationSettings,
): Promise<DocumentOptimization> {
  const original = document.getText();
  const result = optimizeSvgSource(original, settings);
  if (!result.valid) {
    return { status: "invalid", error: result.error ?? "invalid XML" };
  }
  const change = diffText(original, result.optimizedSvg);
  if (!change) {
    return { status: "unchanged" };
  }
  const edit = new vscode.WorkspaceEdit();
  edit.replace(
    document.uri,
    new vscode.Range(document.positionAt(change.from), document.positionAt(change.to)),
    change.insert,
  );
  if (!(await vscode.workspace.applyEdit(edit))) {
    throw new Error("VS Code rejected the edit");
  }
  return {
    status: "optimized",
    originalBytes: result.originalBytes,
    optimizedBytes: result.optimizedBytes,
  };
}

/** What `vectorforge.optimizeSvgFiles` did; also its return value, for tests. */
export interface OptimizeFilesSummary {
  optimized: string[];
  unchanged: string[];
  failed: { file: string; error: string }[];
  /** Files written to disk because no editor showed them. */
  saved: string[];
  bytesSaved: number;
}

function isSvgUri(uri: unknown): uri is vscode.Uri {
  return uri instanceof vscode.Uri && uri.path.toLowerCase().endsWith(".svg");
}

/** Whether any editor tab (text, studio or diff) shows the document. */
function isShownInTab(uri: vscode.Uri): boolean {
  const key = uri.toString();
  return vscode.window.tabGroups.all.some((group) =>
    group.tabs.some((tab) => {
      const input = tab.input;
      if (input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom) {
        return input.uri.toString() === key;
      }
      if (input instanceof vscode.TabInputTextDiff) {
        return input.original.toString() === key || input.modified.toString() === key;
      }
      return false;
    }),
  );
}

/**
 * The URIs an Explorer context-menu command receives: the clicked item and the whole
 * selection. Keeps the `.svg` files once each, in selection order.
 */
export function selectedSvgUris(uri: unknown, uris: unknown): vscode.Uri[] {
  const candidates = Array.isArray(uris) && uris.length > 0 ? uris : [uri];
  const seen = new Set<string>();
  return candidates.filter(isSvgUri).filter((candidate) => {
    const key = candidate.toString();
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

function fileLabel(uri: vscode.Uri): string {
  return vscode.workspace.asRelativePath(uri, false);
}

/**
 * Optimizes SVG files picked in the Explorer, open or not. A file no editor shows is saved
 * right away: otherwise its change would sit in a hidden, unsaved document. A file open in
 * an editor is left modified, like `Optimize Active SVG`, so it can be reviewed, undone
 * and saved there.
 */
export async function optimizeSvgFiles(uris: vscode.Uri[]): Promise<OptimizeFilesSummary> {
  const summary: OptimizeFilesSummary = {
    optimized: [],
    unchanged: [],
    failed: [],
    saved: [],
    bytesSaved: 0,
  };
  const settings = optimizationSettings();

  await vscode.window.withProgress(
    { location: vscode.ProgressLocation.Window, title: "Optimizing SVG files" },
    async (progress) => {
      for (const uri of uris) {
        const file = fileLabel(uri);
        progress.report({ message: file });
        try {
          const shown = isShownInTab(uri);
          const document = await vscode.workspace.openTextDocument(uri);
          // Never save unsaved changes someone else made to a hidden document.
          const saveAfter = !shown && !document.isDirty;
          const outcome = await optimizeDocument(document, settings);
          if (outcome.status === "invalid") {
            summary.failed.push({ file, error: outcome.error });
            continue;
          }
          if (outcome.status === "unchanged") {
            summary.unchanged.push(file);
            continue;
          }
          summary.optimized.push(file);
          summary.bytesSaved += Math.max(0, outcome.originalBytes - outcome.optimizedBytes);
          if (saveAfter) {
            if (!(await document.save())) {
              throw new Error("could not save the file");
            }
            summary.saved.push(file);
          }
        } catch (error) {
          summary.failed.push({
            file,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    },
  );

  return summary;
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

/** Reports a summary: one information message, plus a warning naming any failures. */
export function reportOptimizeFilesSummary(summary: OptimizeFilesSummary): void {
  const { optimized, unchanged, failed, bytesSaved } = summary;
  const parts: string[] = [];
  if (optimized.length > 0) {
    const what = optimized.length === 1 ? optimized[0] : plural(optimized.length, "SVG file");
    parts.push(`Optimized ${what}: saved ${bytesSaved} bytes.`);
  }
  if (unchanged.length > 0) {
    parts.push(
      unchanged.length === 1 && optimized.length === 0 && failed.length === 0
        ? `${unchanged[0]} is already optimized.`
        : `${plural(unchanged.length, "file")} already optimized.`,
    );
  }
  if (parts.length > 0) {
    void vscode.window.showInformationMessage(parts.join(" "));
  }
  if (failed.length > 0) {
    const details = failed.map(({ file, error }) => `${file} (${error})`).join("; ");
    void vscode.window.showWarningMessage(
      `${plural(failed.length, "SVG file")} not optimized: ${details}`,
    );
  }
}
