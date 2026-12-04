/**
 * Renders the PWA's PNG icons from the SVG sources in public/icons/.
 * Run after changing an icon:  bun run icons
 */
import fs from 'node:fs';
import path from 'node:path';
import { Resvg } from '@resvg/resvg-js';

const DIR = path.resolve(process.cwd(), 'public', 'icons');

const outputs: Array<{ source: string; file: string; size: number }> = [
  { source: 'icon.svg', file: 'icon-192.png', size: 192 },
  { source: 'icon.svg', file: 'icon-512.png', size: 512 },
  { source: 'icon-maskable.svg', file: 'icon-maskable-512.png', size: 512 },
  // iOS rounds the corners itself, so it gets the full-bleed artwork.
  { source: 'icon-maskable.svg', file: 'apple-touch-icon.png', size: 180 },
];

for (const { source, file, size } of outputs) {
  const svg = fs.readFileSync(path.join(DIR, source), 'utf8');
  const png = new Resvg(svg, { fitTo: { mode: 'width', value: size } }).render().asPng();
  fs.writeFileSync(path.join(DIR, file), png);
  console.log(`${file}  ${size}x${size}  ${png.length} bytes`);
}
