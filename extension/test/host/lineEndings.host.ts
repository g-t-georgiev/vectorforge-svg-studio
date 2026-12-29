import * as assert from "assert";
import * as fs from "fs";
import * as os from "os";
import * as path from "path";
import * as vscode from "vscode";
import { lineEndingView } from "../../../src/shared/lineEndings.ts";
import { setPropertyChanges } from "../../../src/shared/svgDocumentEdits.ts";
import { analyzeSvgMetrics } from "../../../src/shared/svgOptimizer.ts";
import { findElementById } from "../../../src/shared/svgSource.ts";
import { gestureChanges } from "../../../src/shared/svgTransform.ts";
import { applyTextChanges, type TextChange } from "../../../src/shared/textChanges.ts";
import { DocumentSync } from "../../src/documentSync.ts";

const EXTENSION_ID = "g-t-georgiev.vectorforge-svg-studio";
const VIEW_TYPE = "vectorforge.svgStudio";

const LINES = [
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">',
  "  <!-- kept as written -->",
  '  <rect id="a" x="10" y="10" width="20" height="20"/>',
  '  <circle id="b" cx="50" cy="50" r="5"/>',
  "</svg>",
  "",
];
const CRLF = LINES.join("\r\n");

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

/**
 * What the webview sends for an edit made in the studio: the studio edits the document's
 * `\n` view (`edit` gets that text) and maps the changes back with `toSource`.
 */
function studioEdit(
  document: vscode.TextDocument,
  edit: (text: string) => TextChange[],
): TextChange[] {
  const view = lineEndingView(document.getText());
  return view.toSource(edit(view.text));
}

function element(text: string, id: string) {
  const node = findElementById(analyzeSvgMetrics(text).tree, id);
  assert.ok(node, `no element ${id}`);
  return node;
}

/** Applies `changes` the way the provider handles a `document:edit` message. */
async function sendEdit(document: vscode.TextDocument, changes: TextChange[]): Promise<string> {
  const before = document.getText();
  const expected = applyTextChanges(before, changes);
  const sync = new DocumentSync(document);
  assert.ok(sync.applyWebviewEdit(changes, sync.version), "edit was rejected");
  await waitFor(() => document.getText() !== before);
  assert.strictEqual(document.getText(), expected);
  return expected;
}

suite("CRLF documents", () => {
  let folder: string;
  let counter = 0;

  /** A fresh file per test, so no test sees another's edits. */
  async function openFixture(content: string): Promise<vscode.TextDocument> {
    const file = path.join(folder, `fixture-${++counter}.svg`);
    fs.writeFileSync(file, content);
    const uri = vscode.Uri.file(file);
    await vscode.commands.executeCommand("vscode.openWith", uri, VIEW_TYPE);
    await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.uri.fsPath === uri.fsPath;
    });
    return vscode.workspace.openTextDocument(uri);
  }

  suiteSetup(async () => {
    await vscode.extensions.getExtension(EXTENSION_ID)?.activate();
    folder = fs.mkdtempSync(path.join(os.tmpdir(), "vectorforge-crlf-"));
  });

  teardown(async () => {
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
  });

  suiteTeardown(() => {
    fs.rmSync(folder, { recursive: true, force: true });
  });

  test("opens a CRLF file in the studio with its line endings", async () => {
    const document = await openFixture(CRLF);
    assert.strictEqual(document.eol, vscode.EndOfLine.CRLF);
    assert.strictEqual(document.getText(), CRLF);
  });

  test("a property edit changes only that attribute and keeps CRLF on disk", async () => {
    const document = await openFixture(CRLF);
    await sendEdit(
      document,
      studioEdit(document, (text) => setPropertyChanges(element(text, "0.1"), text, "r", "7")),
    );
    assert.ok(await document.save(), "save failed");
    const onDisk = fs.readFileSync(document.uri.fsPath, "utf8");
    assert.strictEqual(onDisk, CRLF.replace('r="5"', 'r="7"'));
    assert.strictEqual(document.eol, vscode.EndOfLine.CRLF);
  });

  test("a canvas move lands on the moved element", async () => {
    const document = await openFixture(CRLF);
    const text = await sendEdit(
      document,
      studioEdit(document, (lf) =>
        gestureChanges(element(lf, "0.0"), lf, {
          kind: "move",
          local: { x: 5, y: -2 },
          parent: { x: 5, y: -2 },
        }),
      ),
    );
    assert.strictEqual(text, CRLF.replace('x="10" y="10"', 'x="15" y="8"'));
  });

  test("typing a new line in the XML pane writes CRLF", async () => {
    const document = await openFixture(CRLF);
    // CodeMirror reports offsets in its `\n` text: the end of the comment line.
    const text = await sendEdit(
      document,
      studioEdit(document, (lf) => {
        const at = lf.indexOf("-->") + 3;
        return [{ from: at, to: at, insert: "\n  <g/>" }];
      }),
    );
    assert.strictEqual(text, CRLF.replace("-->\r\n", "-->\r\n  <g/>\r\n"));
    assert.ok(!text.replace(/\r\n/g, "").includes("\n"), "a bare LF was written");
  });

  test("an edit in a file with mixed line endings leaves the other lines alone", async () => {
    const mixed = `${LINES.slice(0, 3).join("\r\n")}\n${LINES.slice(3).join("\r\n")}`;
    const document = await openFixture(mixed);
    // VS Code may normalize mixed line endings when it loads the file; edit what it holds.
    const loaded = document.getText();
    const text = await sendEdit(
      document,
      studioEdit(document, (lf) => setPropertyChanges(element(lf, "0.1"), lf, "r", "7")),
    );
    assert.strictEqual(text, loaded.replace('r="5"', 'r="7"'));
  });
});
