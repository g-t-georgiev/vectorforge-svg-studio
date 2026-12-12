import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';

const ROOT_DIR = path.resolve(__dirname, '../..');
const EXT_DIR = path.join(ROOT_DIR, 'extension');

describe('VS Code Extension Architecture & Packaging Integration', () => {
  it('enforces vscode-extension-architect manifest and activation rules', () => {
    const manifestRaw = fs.readFileSync(path.join(EXT_DIR, 'package.json'), 'utf8');
    const manifest = JSON.parse(manifestRaw) as {
      main: string;
      activationEvents?: string[];
      enabledApiProposals?: string[];
      contributes: {
        customEditors: Array<{ viewType: string; selector: Array<{ filenamePattern: string }> }>;
        commands: Array<{ command: string }>;
        menus: Record<string, Array<{ command: string; when: string }>>;
      };
    };

    expect(manifest.activationEvents).toBeUndefined();
    expect(manifest.enabledApiProposals).toBeUndefined();
    expect(manifest.main).toBe('./dist/extension.js');
    expect(manifest.contributes.customEditors[0].selector[0].filenamePattern).toBe('*.svg');

    const registeredCommands = manifest.contributes.commands.map((c) => c.command);
    const extensionTs = fs.readFileSync(path.join(EXT_DIR, 'src', 'extension.ts'), 'utf8');
    for (const cmd of registeredCommands) {
      expect(extensionTs).toContain(cmd);
    }
    for (const entries of Object.values(manifest.contributes.menus)) {
      for (const entry of entries) {
        expect(registeredCommands).toContain(entry.command);
      }
    }
  });

  it('enforces strict CSP nonce, localResourceRoots, and typed messaging in svgEditorProvider.ts', () => {
    const providerTs = fs.readFileSync(path.join(EXT_DIR, 'src', 'svgEditorProvider.ts'), 'utf8');

    expect(providerTs).toContain('enableScripts: true');
    expect(providerTs).toContain('localResourceRoots');
    expect(providerTs).toContain('Content-Security-Policy');
    expect(providerTs).toContain('nonce-');
    expect(providerTs).toContain('asWebviewUri');
    expect(providerTs).not.toContain('vscode.proposed');
  });

  it('ships multi-agent workflow SKILL files and Vite+ git hooks', () => {
    expect(
      fs.existsSync(path.join(ROOT_DIR, '.agents/skills/vscode-extension-architect/SKILL.md')),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(ROOT_DIR, '.claude/skills/vscode-extension-architect/SKILL.md')),
    ).toBe(true);
    expect(fs.existsSync(path.join(ROOT_DIR, '.vite-hooks/pre-commit'))).toBe(true);

    const read = (rel: string) =>
      fs.readFileSync(path.join(ROOT_DIR, rel), 'utf8').replace(/\r\n/g, '\n');
    expect(read('.claude/skills/vscode-extension-architect/SKILL.md')).toBe(
      read('.agents/skills/vscode-extension-architect/SKILL.md'),
    );

    const prePush = fs.readFileSync(path.join(ROOT_DIR, '.vite-hooks/pre-push'), 'utf8');
    expect(prePush).toContain('typecheck');
    expect(prePush).toContain('fmt:check');
    expect(prePush).toContain('lint');
    expect(prePush).toContain('test:integration');
  });
});
