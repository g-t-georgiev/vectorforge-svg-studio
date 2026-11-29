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

  it('exports a valid PKZIP archive from GET /api/export-extension.zip', async () => {
    const res = await fetch(`${baseUrl}/api/export-extension.zip`);
    expect(res.status).toBe(200);
    expect(res.headers.get('content-type')).toContain('application/zip');

    const bytes = new Uint8Array(await res.arrayBuffer());
    expect(bytes[0]).toBe(0x50); // 'P'
    expect(bytes[1]).toBe(0x4b); // 'K'
    expect(bytes[2]).toBe(0x03);
    expect(bytes[3]).toBe(0x04);
  });
});
