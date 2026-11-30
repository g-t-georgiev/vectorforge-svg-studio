import * as assert from 'assert';
import * as path from 'path';
import * as vscode from 'vscode';

const EXTENSION_ID = 'g-t-georgiev.vectorforge-svg-studio';
const VIEW_TYPE = 'vectorforge.svgStudio';

function fixtureUri(): vscode.Uri {
  const folder = vscode.workspace.workspaceFolders?.[0];
  assert.ok(folder, 'tests must run with src/test/fixtures as the workspace folder');
  return vscode.Uri.file(path.join(folder.uri.fsPath, 'sample.svg'));
}

async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const start = Date.now();
  while (!check()) {
    if (Date.now() - start > timeoutMs) {
      throw new Error('Timed out waiting for condition');
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

suite('VectorForge Extension Host Suite', () => {
  suiteSetup(async () => {
    const extension = vscode.extensions.getExtension(EXTENSION_ID);
    assert.ok(extension, `${EXTENSION_ID} is not loaded`);
    await extension.activate();
  });

  teardown(async () => {
    await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    // Discard edits made by the optimizer so each test starts from the fixture on disk.
    const doc = vscode.workspace.textDocuments.find(
      (d) => d.uri.toString() === fixtureUri().toString(),
    );
    if (doc?.isDirty) {
      await vscode.window.showTextDocument(doc);
      await vscode.commands.executeCommand('workbench.action.files.revert');
      await vscode.commands.executeCommand('workbench.action.closeAllEditors');
    }
  });

  test('registers all contributed commands', async () => {
    const commands = await vscode.commands.getCommands(true);
    for (const id of [
      'vectorforge.openSplitStudio',
      'vectorforge.openNativeText',
      'vectorforge.optimizeActiveSvg',
    ]) {
      assert.ok(commands.includes(id), `${id} is not registered`);
    }
  });

  test('opens .svg files in the custom editor', async () => {
    await vscode.commands.executeCommand('vscode.openWith', fixtureUri(), VIEW_TYPE);
    await waitFor(() => {
      const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
      return input instanceof vscode.TabInputCustom && input.viewType === VIEW_TYPE;
    });
  });

  test('optimizes the active SVG from a text editor', async () => {
    const doc = await vscode.workspace.openTextDocument(fixtureUri());
    await vscode.window.showTextDocument(doc);
    await vscode.commands.executeCommand('vectorforge.optimizeActiveSvg');
    assert.ok(!doc.getText().includes('fixture comment'), 'comment was not removed');
    assert.ok(doc.getText().includes('x="1.23"'), 'coordinates were not rounded');
  });

  test('optimizes the active SVG while the custom editor is focused', async () => {
    await vscode.commands.executeCommand('vscode.openWith', fixtureUri(), VIEW_TYPE);
    await waitFor(
      () =>
        vscode.window.tabGroups.activeTabGroup.activeTab?.input instanceof vscode.TabInputCustom,
    );
    await vscode.commands.executeCommand('vectorforge.optimizeActiveSvg');
    const doc = await vscode.workspace.openTextDocument(fixtureUri());
    assert.ok(!doc.getText().includes('fixture comment'), 'comment was not removed');
  });
});
