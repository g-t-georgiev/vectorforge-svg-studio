import type { SampleSvgItem } from './types.ts';

export const SAMPLE_SVGS: SampleSvgItem[] = [
  {
    id: 'vectorforge-emblem',
    name: 'Isometric Vector Crest',
    filename: 'vector-crest.svg',
    category: 'Brand Mark',
    svg: `<?xml version="1.0" encoding="UTF-8"?>
<!-- Created with Inkscape 1.3 - Demo metadata included for optimizer testing -->
<svg xmlns="http://www.w3.org/2000/svg" xmlns:inkscape="http://www.inkscape.org/namespaces/inkscape" xmlns:sodipodi="http://sodipodi.sourceforge.net/DTD/sodipodi-0.dtd" width="240" height="240" viewBox="0 0 240 240" fill="none">
  <metadata id="metadata-1">Exported from design studio</metadata>
  <sodipodi:namedview pagecolor="#ffffff" bordercolor="#666666" />
  <defs>
    <linearGradient id="crestGrad" x1="24.0000" y1="20.0000" x2="216.0000" y2="220.0000" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#3B82F6" />
      <stop offset="100%" stop-color="#0EA5E9" />
    </linearGradient>
    <linearGradient id="innerFacet" x1="72.000" y1="54.000" x2="168.000" y2="186.000" gradientUnits="userSpaceOnUse">
      <stop offset="0%" stop-color="#93C5FD" />
      <stop offset="100%" stop-color="#1D4ED8" />
    </linearGradient>
  </defs>
  <g id="outer-shell" opacity="1">
    <g>
      <path data-name="hex-frame" d="M 120.0000 18.0000 L 208.3346 69.0000 L 208.3346 171.0000 L 120.0000 222.0000 L 31.6654 171.0000 L 31.6654 69.0000 Z" fill="#0F172A" stroke="url(#crestGrad)" stroke-width="4.0000" stroke-linejoin="round" fill-opacity="1" />
    </g>
    <g id="hidden-guide" display="none">
      <rect x="0" y="0" width="240" height="240" stroke="#EF4444" />
    </g>
    <path id="left-plane" d="M 52.0000 84.0000 L 120.0000 124.0000 L 120.0000 192.0000 L 52.0000 152.0000 Z" fill="url(#innerFacet)" fill-rule="nonzero" />
    <path id="right-plane" d="M 188.0000 84.0000 L 120.0000 124.0000 L 120.0000 192.0000 L 188.0000 152.0000 Z" fill="#1E3A8A" opacity="0.92" />
    <path id="top-plane" d="M 120.0000 44.0000 L 188.0000 84.0000 L 120.0000 124.0000 L 52.0000 84.0000 Z" fill="#DBEAFE" />
    <circle id="center-node" cx="120.0000" cy="124.0000" r="10.5000" fill="#0F172A" stroke="#60A5FA" stroke-width="3.0000" />
  </g>
</svg>`,
  },
  {
    id: 'telemetry-gauge',
    name: 'Precision Telemetry Dial',
    filename: 'telemetry-dial.svg',
    category: 'UI Component',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="280" height="200" viewBox="0 0 280 200" fill="none">
  <!-- Background bezel -->
  <rect x="12" y="12" width="256" height="176" rx="16" fill="#0F172A" stroke="#334155" stroke-width="2" />
  <g id="grid-lines" stroke="#1E293B" stroke-width="1">
    <line x1="32" y1="60" x2="248" y2="60" />
    <line x1="32" y1="100" x2="248" y2="100" />
    <line x1="32" y1="140" x2="248" y2="140" />
  </g>
  <path id="signal-area" d="M 32.00 148.00 L 68.00 124.00 L 104.00 132.00 L 140.00 76.00 L 176.00 94.00 L 212.00 48.00 L 248.00 64.00 L 248.00 160.00 L 32.00 160.00 Z" fill="#3B82F6" fill-opacity="0.18" />
  <path id="signal-line" d="M 32.00 148.00 L 68.00 124.00 L 104.00 132.00 L 140.00 76.00 L 176.00 94.00 L 212.00 48.00 L 248.00 64.00" stroke="#38BDF8" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" />
  <g id="sample-dots" fill="#F8FAFC" stroke="#0284C7" stroke-width="2.5">
    <circle cx="68" cy="124" r="4.5" />
    <circle cx="140" cy="76" r="4.5" />
    <circle cx="212" cy="48" r="4.5" />
  </g>
</svg>`,
  },
  {
    id: 'architecture-nodes',
    name: 'Extension IPC Diagram',
    filename: 'ipc-topology.svg',
    category: 'Diagram',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="180" viewBox="0 0 320 180" fill="none">
  <rect x="16" y="48" width="96" height="84" rx="10" fill="#1E293B" stroke="#475569" stroke-width="1.5" />
  <rect x="208" y="48" width="96" height="84" rx="10" fill="#1E293B" stroke="#3B82F6" stroke-width="1.5" />
  <path d="M 112 76 L 204 76" stroke="#38BDF8" stroke-width="2" stroke-dasharray="4 3" />
  <path d="M 196 71 L 205 76 L 196 81" stroke="#38BDF8" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  <path d="M 208 104 L 116 104" stroke="#10B981" stroke-width="2" stroke-dasharray="4 3" />
  <path d="M 124 99 L 115 104 L 124 109" stroke="#10B981" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
  <text x="64" y="86" text-anchor="middle" fill="#E2E8F0" font-family="sans-serif" font-size="11" font-weight="600">Extension Host</text>
  <text x="64" y="102" text-anchor="middle" fill="#94A3B8" font-family="monospace" font-size="9">TextDocument</text>
  <text x="256" y="86" text-anchor="middle" fill="#E2E8F0" font-family="sans-serif" font-size="11" font-weight="600">Webview UI</text>
  <text x="256" y="102" text-anchor="middle" fill="#60A5FA" font-family="monospace" font-size="9">React + Canvas</text>
</svg>`,
  },
  {
    id: 'compass-icon',
    name: 'Navigation Compass Glyph',
    filename: 'compass-glyph.svg',
    category: 'Iconography',
    svg: `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128" fill="none">
  <circle cx="64" cy="64" r="52" stroke="#64748B" stroke-width="6" />
  <circle cx="64" cy="64" r="38" stroke="#334155" stroke-width="2" stroke-dasharray="3 4" />
  <polygon points="64,22 76,64 64,56 52,64" fill="#3B82F6" />
  <polygon points="64,106 76,64 64,72 52,64" fill="#94A3B8" />
  <circle cx="64" cy="64" r="5" fill="#F8FAFC" />
</svg>`,
  },
];
