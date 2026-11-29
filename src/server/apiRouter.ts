import express, { type Express } from 'express';
import { formatSvgXml, optimizeSvg } from '../shared/svgOptimizer.ts';
import { DEFAULT_OPTIMIZATION_OPTIONS, type OptimizationOptions } from '../shared/types.ts';
import { buildZipArchive } from '../shared/zipBuilder.ts';
import { readVsCodeExtensionFiles } from './extensionCatalog.ts';

export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/optimize', (req, res) => {
    const svg = typeof req.body?.svg === 'string' ? req.body.svg : '';
    const rawOpts = req.body?.options ?? {};
    const options: OptimizationOptions = {
      ...DEFAULT_OPTIMIZATION_OPTIONS,
      ...rawOpts,
      floatPrecision:
        typeof rawOpts.floatPrecision === 'number'
          ? Math.max(0, Math.min(4, rawOpts.floatPrecision))
          : DEFAULT_OPTIMIZATION_OPTIONS.floatPrecision,
    };

    const result = optimizeSvg(svg, options);
    res.json(result);
  });

  app.post('/api/format', (req, res) => {
    const svg = typeof req.body?.svg === 'string' ? req.body.svg : '';
    const indent = typeof req.body?.indent === 'number' ? req.body.indent : 2;
    const formatted = formatSvgXml(svg, indent);
    res.json({ formatted });
  });

  app.get('/api/extension-files', (_req, res) => {
    res.json({ files: readVsCodeExtensionFiles() });
  });

  app.get('/api/export-extension.zip', (_req, res) => {
    const files = readVsCodeExtensionFiles().map((f) => ({
      path: `vectorforge-svg-studio/${f.path}`,
      content: f.content,
    }));
    const zipBytes = buildZipArchive(files);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', 'attachment; filename="vectorforge-svg-studio.zip"');
    res.send(Buffer.from(zipBytes));
  });

  return app;
}
