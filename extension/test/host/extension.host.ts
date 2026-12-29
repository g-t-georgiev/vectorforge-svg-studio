import * as assert from "assert";
import * as path from "path";
import * as vscode from "vscode";

const EXTENSION_ID = "g-t-georgiev.vectorforge-svg-studio";
const VIEW_TYPE = "vectorforge.svgStudio";

function fixtureUri(): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, "tests must run with extension/test/fixtures as the workspace folder");
  return vscode.Uri.file(path.join(folder.uri.fsPath, "sample.svg"));
}

/** Scratch folder for files the Explorer optimize tests write to disk; removed after each test. */
function scratchUri(name?: string): vscode.Uri {
  const folder = vscode.Uri.file(path.join(path.dirname(fixtureUri().fsPath), "explorer-scratch"));
  return name ? vscode.Uri.joinPath(folder, name) : folder;
}

const UNOPTIMIZED_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 10 10">
  <!-- fixture comment -->
  <rect x="1.23456" y="1" width="8" height="8"/>
</svg>
`;

async function writeScratch(name: string, text: string): Promise<vscode.Uri> {
  const uri = scratchUri(name);
  await vscode.workspace.fs.createDirectory(scratchUri());
  await vscode.workspace.fs.writeFile(uri, new TextEncoder().encode(text));
  return uri;
}

async function readDisk(uri: vscode.Uri): Promise<string> {
  return new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

interface OptimizeFilesSummary {
  optimized: string[];
  unchanged: string[];
  failed: { file: string; error: string }[];
  saved: string[];
  bytesSaved: number;
}

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

suite("VectorForge Extension Host Suite", () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `${EXTENSION_ID} is not loaded`);
    await extension.activate();
  });

  teardown(async () => {
    await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    // Discard edits made by the optimizer so each test starts from the fixture on disk.
    const doc = vscode.workspace.textDocuments.find(
      (d) => d.uri.toString() === fixtureUri().toString(),
    );
    if (doc?.isDirty) {
      await vscode.window.showTextDocument(doc);
      await vscode.commands.executeCommand("workbench.action.files.revert");
      await vscode.commands.executeCommand("workbench.action.closeAllEditors");
    }
    try {
      await vscode.workspace.fs.delete(scratchUri(), { recursive: true, useTrash: false });
    } catch {
      // Only the Explorer optimize tests create it.
    }
  });

  test("registers all contributed commands", async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      "vectorforge.openSplitStudio",
      "vectorforge.openNativeText",
      "vectorforge.optimizeActiveSvg",
      "vectorforge.optimizeSvgFiles",
    ]) {
      assert.ok(commands.includes(id), `${id} is not registered`);
    }
  });

  test("opens .svg files in the custom editor", async () => {
    await vscode.commands.executeCommand("vscode.openWith", fixtureUri(), VIEW_TYPE);
    await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE;
    });
  });

  test("optimizes the active SVG from a text editor", async () => {
    const doc = await vscode.workspace.openTextDocument(fixtureUri());
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand("vectorforge.optimizeActiveSvg");
    assert.ok(!doc.getText().includes("fixture comment"), "comment was not removed");
    assert.ok(doc.getText().includes('x="1.23"'), "coordinates were not rounded");
  });

  test("optimizes the active SVG while the custom editor is focused", async () => {
    await vscode.commands.executeCommand("vscode.openWith", fixtureUri(), VIEW_TYPE);
    await waitFor(
      () =>
        vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputCustom,
    );
    await vscode.commands.executeCommand("vectorforge.optimizeActiveSvg");
    const doc = await vscode.workspace.openTextDocument(fixtureUri());
    assert.ok(!doc.getText().includes("fixture comment"), "comment was not removed");
  });

  test("optimizes a closed SVG file from the Explorer and saves it", async () => {
    const uri = await writeScratch("closed.svg", UNOPTIMIZED_SVG);

    const summary = await vscode.commands.executeCommand<OptimizeFilesSummary>(
      "vectorforge.optimizeSvgFiles",
      uri,
      [uri],
    );
    assert.deepStrictEqual(summary.optimized, ["explorer-scratch/closed.svg"]);
    assert.deepStrictEqual(summary.saved, ["explorer-scratch/closed.svg"]);
    assert.ok(summary.bytesSaved > 0, "no bytes saved");
    const onDisk = await readDisk(uri);
    assert.ok(!onDisk.includes("fixture comment"), "comment was not removed on disk");
    assert.ok(onDisk.includes('x="1.23"'), "coordinates were not rounded on disk");
    const doc = vscode.workspace.textDocuments.find((d) => d.uri.toString() === uri.toString());
    assert.ok(!doc?.isDirty, "a closed file was left with unsaved changes");

    // Running it again finds nothing to do (the single-URI form, without the selection).
    const again = await vscode.commands.executeCommand<OptimizeFilesSummary>(
      "vectorforge.optimizeSvgFiles",
      uri,
    );
    assert.deepStrictEqual(again.optimized, []);
    assert.deepStrictEqual(again.unchanged, ["explorer-scratch/closed.svg"]);
  });

  test("optimizes a multi-file Explorer selection, file by file", async () => {
    const closed = await writeScratch("a.svg", UNOPTIMIZED_SVG);
    const upper = await writeScratch("B.SVG", UNOPTIMIZED_SVG);
    const broken = await writeScratch("broken.svg", "<svg><rect></svg>");
    const text = await writeScratch("notes.txt", "not an svg");
    const open = fixtureUri();
    const openDoc = await vscode.workspace.openTextDocument(open);
    await vscode.window.showTextDocument(openDoc);

    const summary = await vscode.commands.executeCommand<OptimizeFilesSummary>(
      "vectorforge.optimizeSvgFiles",
      closed,
      [closed, upper, broken, text, open, closed],
    );

    assert.deepStrictEqual(summary.optimized, [
      "explorer-scratch/a.svg",
      "explorer-scratch/B.SVG",
      "sample.svg",
    ]);
    assert.deepStrictEqual(summary.saved, ["explorer-scratch/a.svg", "explorer-scratch/B.SVG"]);
    assert.strictEqual(summary.failed.length, 1);
    assert.strictEqual(summary.failed[0].file, "explorer-scratch/broken.svg");
    assert.strictEqual(await readDisk(broken), "<svg><rect></svg>", "invalid file was rewritten");
    assert.strictEqual(await readDisk(text), "not an svg", "non-SVG file was touched");
    assert.ok(!(await readDisk(closed)).includes("fixture comment"));
    assert.ok(!(await readDisk(upper)).includes("fixture comment"));

    // The open file is changed in its editor, left unsaved and undoable.
    assert.ok(openDoc.isDirty, "the open file should stay modified until the user saves");
    assert.ok(!openDoc.getText().includes("fixture comment"));
    assert.ok((await readDisk(open)).includes("fixture comment"), "the open file was saved");
    await vscode.commands.executeCommand("undo");
    assert.ok(openDoc.getText().includes("fixture comment"), "undo did not restore the file");
  });
});
