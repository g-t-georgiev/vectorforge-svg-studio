import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vite-plus/test';
import { appVersion, stampVersion } from '../../scripts/appVersion';

const ROOT = path.resolve(__dirname, '../..');
const readJson = (file: string) => JSON.parse(fs.readFileSync(path.join(ROOT, file), 'utf8'));

describe('Release versioning', () => {
  it('keeps the manifest, both package.json files and the changelog in step', () => {
    const manifest = readJson('.release-please-manifest.json');
    const config = readJson('release-please-config.json');
    const version = manifest['.'];
    expect(readJson('package.json').version).toBe(version);
    expect(readJson('extension/package.json').version).toBe(version);
    const pkg = config.packages['.'];
    // vsce packages extension/CHANGELOG.md for the Marketplace and VS Code's Changelog tab.
    expect(pkg['changelog-path']).toBe('extension/CHANGELOG.md');
    expect(fs.readFileSync(path.join(ROOT, pkg['changelog-path']), 'utf8')).toMatch(/^# Changelog/);
    expect(pkg['extra-files']).toContainEqual(
      expect.objectContaining({ path: 'extension/package.json', jsonpath: '$.version' }),
    );
    // Plain vX.Y.Z tags: the workflow and the version stamp look for them.
    expect(config['include-component-in-tag']).toBe(false);
  });

  it('stamps non-release builds with the commit', () => {
    expect(stampVersion('1.2.0', null)).toBe('1.2.0');
    expect(stampVersion('1.2.0', { sha: 'f97b93f', tags: [] })).toBe('1.2.0+f97b93f');
    expect(stampVersion('1.2.0', { sha: 'f97b93f', tags: ['v1.1.0'] })).toBe('1.2.0+f97b93f');
    // The tagged release commit is the release.
    expect(stampVersion('1.2.0', { sha: 'f97b93f', tags: ['v1.2.0'] })).toBe('1.2.0');
    expect(appVersion(ROOT, { VF_RELEASE: '1' })).toBe(readJson('extension/package.json').version);
  });
});
