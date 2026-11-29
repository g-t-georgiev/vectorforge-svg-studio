import express, { type Express } from 'express';
import { formatSvgXml, optimizeSvg } from '../shared/svgOptimizer.ts';
import { DEFAULT_OPTIMIZATION_OPTIONS, type OptimizationOptions } from '../shared/types.ts';

const BOOLEAN_OPTION_KEYS = (
  Object.keys(DEFAULT_OPTIMIZATION_OPTIONS) as Array<keyof OptimizationOptions>
).filter((key) => typeof DEFAULT_OPTIMIZATION_OPTIONS[key] === 'boolean');

/** Accepts only known keys with the right types; anything else falls back to defaults. */
function parseOptions(raw: unknown): OptimizationOptions {
  const input = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const options: OptimizationOptions = { ...DEFAULT_OPTIMIZATION_OPTIONS };
  for (const key of BOOLEAN_OPTION_KEYS) {
    if (typeof input[key] === 'boolean') {
      (options[key] as boolean) = input[key];
    }
  }
  if (typeof input.floatPrecision === 'number') {
    // optimizeSvg clamps to the supported range.
    options.floatPrecision = input.floatPrecision;
  }
  return options;
}

/**
 * HTTP API for programmatic use. The web app itself runs the optimizer locally in the
 * browser and does not call these endpoints.
 */
export function createApiApp(): Express {
  const app = express();
  app.use(express.json({ limit: '5mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok' });
  });

  app.post('/api/optimize', (req, res) => {
    const svg = typeof req.body?.svg === 'string' ? req.body.svg : '';
    res.json(optimizeSvg(svg, parseOptions(req.body?.options)));
  });

  app.post('/api/format', (req, res) => {
    const svg = typeof req.body?.svg === 'string' ? req.body.svg : '';
    const rawIndent = req.body?.indent;
    // Bounded: a huge indent would allocate huge strings per nesting level.
    const indent =
      typeof rawIndent === 'number' && Number.isFinite(rawIndent)
        ? Math.max(0, Math.min(8, Math.trunc(rawIndent)))
        : 2;
    res.json({ formatted: formatSvgXml(svg, indent) });
  });

  return app;
}
