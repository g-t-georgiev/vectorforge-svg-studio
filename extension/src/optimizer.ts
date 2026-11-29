import type { OptimizationSettings } from './shared/protocol';

export interface OptimizeResult {
  optimizedSvg: string;
  originalBytes: number;
  optimizedBytes: number;
}

const encoder = new TextEncoder();

export function optimizeSvgSource(svg: string, settings: OptimizationSettings): OptimizeResult {
  const originalBytes = encoder.encode(svg).length;
  let out = svg;

  if (settings.removeComments) {
    out = out
      .replace(/<\?xml[\s\S]*?\?>/gi, '')
      .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
      .replace(/<!--[\s\S]*?-->/g, '');
  }

  if (settings.stripMetadata) {
    out = out
      .replace(/<metadata[\s\S]*?<\/metadata>/gi, '')
      .replace(/<sodipodi:namedview[\s\S]*?(?:\/>|<\/sodipodi:namedview>)/gi, '')
      .replace(/\s+(?:inkscape|sodipodi|sketch):[\w-]+=(?:"[^"]*"|'[^']*')/gi, '')
      .replace(/\s+xmlns:(?:inkscape|sodipodi|sketch|dc|cc|rdf)=(?:"[^"]*"|'[^']*')/gi, '')
      .replace(/\s+data-name=(?:"[^"]*"|'[^']*')/gi, '');
  }

  if (settings.roundPrecision) {
    const precision = Math.max(0, Math.min(5, settings.floatPrecision));
    out = out.replace(
      /\b(d|points|viewBox|x|y|cx|cy|r|rx|ry|width|height|stroke-width)=(["'])([^"']*)\2/gi,
      (_full, attr: string, quote: string, val: string) => {
        const rounded = val.replace(/-?(?:\d+\.?\d*|\.\d+)/g, (num) => {
          const n = Number(num);
          if (!Number.isFinite(n)) return num;
          const fixed = Number(n.toFixed(precision));
          return Object.is(fixed, -0) ? '0' : String(fixed).replace(/^(-?)0\./, '$1.');
        });
        return `${attr}=${quote}${rounded}${quote}`;
      },
    );
  }

  if (settings.minifyPaths) {
    out = out.replace(/\bd=(["'])([^"']*)\1/gi, (_full, quote: string, d: string) => {
      const compact = d
        .replace(/[\r\n\t]+/g, ' ')
        .replace(/\s*,\s*/g, ',')
        .replace(/\s+/g, ' ')
        .replace(/\s*([MmLlHhVvCcSsQqTtAaZz])\s*/g, '$1')
        .trim();
      return `d=${quote}${compact}${quote}`;
    });
  }

  if (settings.preferViewBox && /viewBox=/i.test(out)) {
    out = out.replace(/(<svg\b[^>]*?)\s+(?:width|height)=(?:"[^"]*"|'[^']*')/gi, '$1');
  }

  out = out.replace(/>\s+</g, '><').trim();

  return {
    optimizedSvg: out,
    originalBytes,
    optimizedBytes: encoder.encode(out).length,
  };
}
