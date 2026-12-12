/**
 * Runs the generated service worker against an in-memory origin (see serviceWorkerHarness)
 * instead of only reading its text. GitHub Pages serves every branch build from one origin
 * under b/<branch>/, so most of these cases are about workers with different scopes sharing
 * one CacheStorage without touching each other's caches.
 */
import { describe, expect, it } from 'vite-plus/test';
import { workerSource } from '../../scripts/vite/serviceWorker';
import { bodyOf, FakeOrigin } from './serviceWorkerHarness';

const SITE = 'https://example.github.io/vectorforge/';
const PRECACHE = [
  './',
  'index.html',
  'assets/app-abc.js',
  'assets/app-abc.css',
  'manifest.webmanifest',
];

/** Puts one branch build on the origin's network, with `tag` in every file. */
function deploy(origin: FakeOrigin, scope: string, tag: string): void {
  origin.serve(scope, `<html>${tag} root</html>`, { type: 'text/html' });
  origin.serve(`${scope}index.html`, `<html>${tag} index</html>`, { type: 'text/html' });
  origin.serve(`${scope}assets/app-abc.js`, `${tag} js`);
  origin.serve(`${scope}assets/app-abc.css`, `${tag} css`);
  origin.serve(`${scope}manifest.webmanifest`, `${tag} manifest`);
}

function shellCache(scope: string, version: string): string {
  return `vf:${SITE}${scope}:shell:${version}`;
}

function setup(scope = 'b/main/', version = 'v1') {
  const origin = new FakeOrigin(SITE);
  deploy(origin, scope, scope);
  const worker = origin.install(workerSource(PRECACHE, version), scope);
  return { origin, worker };
}

describe('Service worker: install and activate', () => {
  it('precaches the shell under a scope-specific, versioned cache', async () => {
    const { origin, worker } = setup();
    await worker.start();
    expect(origin.caches.names()).toEqual([shellCache('b/main/', 'v1')]);
    const shell = await origin.caches.open(shellCache('b/main/', 'v1'));
    expect(shell.urls()).toEqual(PRECACHE.map((p) => origin.url(`b/main/${p}`)).sort());
    expect(await (await shell.match(origin.url('b/main/assets/app-abc.js')))?.text()).toBe(
      'b/main/ js',
    );
    expect(worker.skippedWaiting).toBe(true);
    expect(worker.claimedClients).toBe(true);
  });

  it('fails the install when a shell file is missing, so a broken deploy never takes over', async () => {
    const { origin, worker } = setup();
    origin.files.delete(origin.url('b/main/assets/app-abc.css'));
    await expect(worker.install()).rejects.toThrow(/app-abc\.css/);
    expect(worker.skippedWaiting).toBe(false);
  });

  it("deletes only this scope's old shell caches on activate", async () => {
    const { origin, worker } = setup('b/main/', 'v2');
    const keep = [
      // Another branch's shell and runtime caches.
      shellCache('b/dev/', 'v1'),
      `vf:${SITE}b/dev/:runtime`,
      // A branch whose scope starts with this one's path.
      shellCache('b/main/x/', 'v1'),
      // This scope's runtime cache and the shared fonts cache.
      `vf:${SITE}b/main/:runtime`,
      'vf:fonts',
      // Something that is not ours at all.
      'other-app-cache',
    ];
    for (const name of [...keep, shellCache('b/main/', 'v0'), shellCache('b/main/', 'v1')]) {
      await origin.caches.open(name);
    }
    await worker.start();
    expect(origin.caches.names()).toEqual([...keep, shellCache('b/main/', 'v2')].sort());
  });

  it('replaces the old shell cache when a new version takes over', async () => {
    const origin = new FakeOrigin(SITE);
    deploy(origin, 'b/main/', 'old');
    const v1 = await origin.install(workerSource(PRECACHE, 'v1'), 'b/main/').start();
    deploy(origin, 'b/main/', 'new');
    const v2 = await origin.install(workerSource(PRECACHE, 'v2'), 'b/main/').start();
    expect(origin.caches.names()).toEqual([shellCache('b/main/', 'v2')]);

    origin.online = false;
    expect(bodyOf(await v2.navigate('b/main/'))).toBe('<html>new index</html>');
    expect(bodyOf(await v2.fetch('b/main/assets/app-abc.js'))).toBe('new js');
    // An old page still open answers from the new shell too: the old cache is gone.
    expect(bodyOf(await v1.fetch('b/main/assets/app-abc.js'))).toBe('new js');
  });
});

describe('Service worker: page loads', () => {
  it('goes to the network first and keeps the cached index up to date', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.serve('b/main/', '<html>hotfix</html>', { type: 'text/html' });
    const result = await worker.navigate('b/main/');
    expect(bodyOf(result)).toBe('<html>hotfix</html>');
    expect(origin.requests.at(-1)).toBe(origin.url('b/main/'));

    origin.online = false;
    expect(bodyOf(await worker.navigate('b/main/'))).toBe('<html>hotfix</html>');
  });

  it('falls back to the cached index.html when offline, whatever the query', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.online = false;
    for (const page of ['b/main/', 'b/main/index.html', 'b/main/?file=logo.svg']) {
      expect(bodyOf(await worker.navigate(page)), page).toBe('<html>b/main/ index</html>');
    }
  });

  it('does not replace the cached index with another page in the scope', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.serve('b/main/icons/icon.svg', '<svg/>', { type: 'image/svg+xml' });
    origin.serve('b/main/missing', 'gone', { status: 404 });
    expect(bodyOf(await worker.navigate('b/main/icons/icon.svg'))).toBe('<svg/>');
    expect(bodyOf(await worker.navigate('b/main/missing'))).toBe('gone');

    origin.online = false;
    expect(bodyOf(await worker.navigate('b/main/'))).toBe('<html>b/main/ index</html>');
  });

  it('keeps the worker alive until a fresh page is in the cache', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.serve('b/main/', '<html>hotfix</html>', { type: 'text/html' });
    await worker.navigate('b/main/');
    // `navigate` waited for the event's waitUntil promises only, nothing else.
    const shell = await origin.caches.open(shellCache('b/main/', 'v1'));
    expect(await (await shell.match(origin.url('b/main/index.html')))?.text()).toBe(
      '<html>hotfix</html>',
    );
  });

  it('serves the network response when the cache cannot be read', async () => {
    const { origin, worker } = setup();
    // Never installed: no shell cache.
    origin.online = false;
    const result = await worker.navigate('b/main/');
    expect(result.handled).toBe(true);
    expect('response' in result && result.response.type).toBe('error');
  });
});

describe('Service worker: files', () => {
  it('answers shell files from the cache without the network', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.serve('b/main/assets/app-abc.js', 'changed on the server');
    const before = origin.requests.length;
    expect(bodyOf(await worker.fetch('b/main/assets/app-abc.js'))).toBe('b/main/ js');
    expect(origin.requests.length).toBe(before);
  });

  it('caches other same-scope files at runtime and serves them offline', async () => {
    const { origin, worker } = setup();
    await worker.start();
    origin.serve('b/main/assets/lazy-def.js', 'lazy chunk');
    expect(bodyOf(await worker.fetch('b/main/assets/lazy-def.js'))).toBe('lazy chunk');
    const runtime = await origin.caches.open(`vf:${SITE}b/main/:runtime`);
    expect(runtime.urls()).toEqual([origin.url('b/main/assets/lazy-def.js')]);

    origin.online = false;
    expect(bodyOf(await worker.fetch('b/main/assets/lazy-def.js'))).toBe('lazy chunk');
  });

  it('does not cache failed responses', async () => {
    const { origin, worker } = setup();
    await worker.start();
    expect(bodyOf(await worker.fetch('b/main/assets/nope.js'))).toBe('not found');
    expect(origin.caches.names()).toEqual([shellCache('b/main/', 'v1')]);
  });

  it('serves Google Fonts stale-while-revalidate', async () => {
    const { origin, worker } = setup();
    await worker.start();
    const css = 'https://fonts.googleapis.com/css2?family=Inter';
    origin.files.set(css, { body: 'fonts v1' });
    expect(bodyOf(await worker.fetch(css))).toBe('fonts v1');
    origin.files.set(css, { body: 'fonts v2' });
    expect(bodyOf(await worker.fetch(css))).toBe('fonts v1');
    expect(bodyOf(await worker.fetch(css))).toBe('fonts v2');
    origin.online = false;
    expect(bodyOf(await worker.fetch(css))).toBe('fonts v2');
  });

  it('leaves requests outside its scope to the browser', async () => {
    const { worker } = setup();
    await worker.start();
    expect((await worker.fetch('b/dev/assets/app-abc.js')).handled).toBe(false);
    expect((await worker.navigate('b/dev/')).handled).toBe(false);
    expect((await worker.navigate('./')).handled).toBe(false);
    expect((await worker.fetch('https://cdn.example.com/lib.js')).handled).toBe(false);
    expect((await worker.fetch('b/main/api', { method: 'POST' })).handled).toBe(false);
  });
});

describe('Service worker: branch builds on one origin', () => {
  it('keeps two scopes apart through install, activate and offline use', async () => {
    const origin = new FakeOrigin(SITE);
    deploy(origin, 'b/main/', 'main');
    deploy(origin, 'b/dev/', 'dev');
    const main = await origin.install(workerSource(PRECACHE, 'm1'), 'b/main/').start();
    const dev = await origin.install(workerSource(PRECACHE, 'd1'), 'b/dev/').start();
    // A new dev deploy activates without touching main's caches.
    deploy(origin, 'b/dev/', 'dev2');
    const dev2 = await origin.install(workerSource(PRECACHE, 'd2'), 'b/dev/').start();
    expect(origin.caches.names()).toEqual(
      [shellCache('b/dev/', 'd2'), shellCache('b/main/', 'm1')].sort(),
    );

    origin.online = false;
    expect(bodyOf(await main.navigate('b/main/'))).toBe('<html>main index</html>');
    expect(bodyOf(await main.fetch('b/main/assets/app-abc.js'))).toBe('main js');
    expect(bodyOf(await dev2.navigate('b/dev/'))).toBe('<html>dev2 index</html>');
    expect(bodyOf(await dev.fetch('b/dev/assets/app-abc.css'))).toBe('dev2 css');
  });
});
