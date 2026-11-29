import * as assert from 'assert';
import * as vscode from 'vscode';

suite('VectorForge Extension Host Suite', () => {
  test('Registers SVG Studio commands cleanly', async () => {
    const commands = await vscode.commands.getCommands(true);
    assert.ok(commands.includes('vectorforge.openSplitStudio'));
    assert.ok(commands.includes('vectorforge.openNativeText'));
    assert.ok(commands.includes('vectorforge.optimizeActiveSvg'));
  });
});
