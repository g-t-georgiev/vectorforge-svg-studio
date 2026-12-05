import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

/**
 * The version the studio shows. Releases (built with VF_RELEASE=1, or from the commit
 * tagged v<version>) show the plain package version; every other build adds the commit,
 * e.g. "1.2.0+f97b93f", so a preview or local build is never mistaken for the release.
 * release-please keeps package.json and extension/package.json in step.
 */
export function appVersion(root: string, env: NodeJS.ProcessEnv = process.env): string {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, 'extension', 'package.json'), 'utf8')) as {
    version: string;
  };
  return stampVersion(pkg.version, env.VF_RELEASE === '1' ? null : gitInfo(root));
}

export interface GitInfo {
  sha: string;
  /** Tags pointing at HEAD. */
  tags: string[];
}

export function stampVersion(version: string, git: GitInfo | null): string {
  if (!git || git.tags.includes(`v${version}`)) return version;
  return `${version}+${git.sha}`;
}

function gitInfo(root: string): GitInfo | null {
  try {
    const run = (...args: string[]) =>
      execFileSync('git', args, {
        cwd: root,
        encoding: 'utf8',
        stdio: ['ignore', 'pipe', 'ignore'],
      }).trim();
    const sha = run('rev-parse', '--short=7', 'HEAD');
    const tags = run('tag', '--points-at', 'HEAD').split('\n').filter(Boolean);
    return { sha, tags };
  } catch {
    // No git (e.g. a source archive): the package version alone.
    return null;
  }
}
