import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { createApiApp } from '../../src/server/apiRouter';
import { SAMPLE_SVGS } from '../../src/shared/sampleSvgs';
import { DEFAULT_OPTIMIZATION_OPTIONS, type OptimizationResponse } from '../../src/shared/types';

describe('Express Backend API Integration', () => {
  let server: Server;
  let baseUrl: string;

  beforeAll(async () => {
    const app = createApiApp();
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => {
        const addr = server.address() as AddressInfo;
        baseUrl = `http://127.0.0.1:${addr.port}`;
        resolve();
      });
    });
  });

  afterAll(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  it('serves health status', async () => {
    const res = await fetch(`${baseUrl}/api/health`);
    expect(res.status).toBe(200);
    const body = (await res.json()) as { status: string };
    expect(body.status).toBe('ok');
  });

  it('optimizes SVG payloads over POST /api/optimize', async () => {
    const res = await fetch(`${baseUrl}/api/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        svg: SAMPLE_SVGS[0].svg,
        options: DEFAULT_OPTIMIZATION_OPTIONS,
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as OptimizationResponse;
    expect(data.originalMetrics.valid).toBe(true);
    expect(data.optimizedMetrics.bytes).toBeLessThan(data.originalMetrics.bytes);
    expect(data.passes.length).toBeGreaterThan(0);
  });

  it('formats XML over POST /api/format', async () => {
    const res = await fetch(`${baseUrl}/api/format`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        svg: '<svg viewBox="0 0 10 10"><rect width="10" height="10"/></svg>',
        indent: 2,
      }),
    });

    expect(res.status).toBe(200);
    const data = (await res.json()) as { formatted: string };
    expect(data.formatted).toContain('\n  <rect');
  });

  it('bounds the indent accepted by POST /api/format', async () => {
    for (const indent of [-5, 1e9, 'x']) {
      const res = await fetch(`${baseUrl}/api/format`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ svg: '<svg><g><rect/></g></svg>', indent }),
      });
      expect(res.status).toBe(200);
      const data = (await res.json()) as { formatted: string };
      expect(data.formatted.length).toBeLessThan(200);
    }
  });

  it('ignores unknown or mistyped optimization options', async () => {
    const res = await fetch(`${baseUrl}/api/optimize`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        svg: '<svg viewBox="0 0 9 9"><!-- c --><rect x="1.23456"/></svg>',
        options: { removeCommentsAndDoctype: 'no', floatPrecision: 99, bogus: true },
      }),
    });
    const data = (await res.json()) as OptimizationResponse;
    expect(data.optimizedSvg).not.toContain('<!--');
    expect(data.optimizedSvg).toContain('x="1.23456"');
  });

  it('no longer serves the removed extension ZIP export', async () => {
    expect((await fetch(`${baseUrl}/api/export-extension.zip`)).status).toBe(404);
    expect((await fetch(`${baseUrl}/api/extension-files`)).status).toBe(404);
  });
});
