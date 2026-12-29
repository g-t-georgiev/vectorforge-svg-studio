/**
 * Renders the PWA's PNG icons and the extension icon from the SVG sources in src/web/public/.
 * Run after changing an icon:  bun run icons
 */
import fs from "node:fs";
import path from "node:path";
import { Resvg } from "@resvg/resvg-js";

const DIR = path.resolve(process.cwd(), "src", "web", "public", "icons");

const EXTENSION_ICON = path.resolve(process.cwd(), "extension", "store", "icon.png");

const outputs: Array<{ source: string; file: string; size: number }> = [
  // The Marketplace, Open VSX and VS Code's Extensions view show this one (128px minimum).
  { source: "../icon.svg", file: EXTENSION_ICON, size: 256 },
  { source: "../icon.svg", file: "icon-192.png", size: 192 },
  { source: "../icon.svg", file: "icon-512.png", size: 512 },
  { source: "icon-maskable.svg", file: "icon-maskable-512.png", size: 512 },
  // iOS rounds the corners itself, so it gets the full-bleed artwork.
  { source: "icon-maskable.svg", file: "apple-touch-icon.png", size: 180 },
];

for (const { source, file, size } of outputs) {
  const svg = fs.readFileSync(path.join(DIR, source), "utf8");
  const png = new Resvg(svg, { fitTo: { mode: "width", value: size } }).render().asPng();
  // `file` is relative to src/web/public/icons/ unless it is absolute (the extension icon).
  const out = path.resolve(DIR, file);
  fs.writeFileSync(out, png);
  console.log(`${path.relative(process.cwd(), out)}  ${size}x${size}  ${png.length} bytes`);
}
