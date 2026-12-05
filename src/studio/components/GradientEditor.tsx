import { useEffect, useRef, type PointerEvent as ReactPointerEvent } from 'react';
import { Plus, X } from 'lucide-react';
import {
  gradientCss,
  type GradientKind,
  type PaintProperty,
  type ResolvedGradient,
} from '../../shared/svgGradients';
import { formatNumber } from '../../shared/svgNumber';
import type { SvgElementNode } from '../../shared/types';
import { DraftInput } from './PropertiesPanel';

/** What the panels need to show and edit the document's gradients. */
export interface GradientActions {
  /** Every gradient with an id, in document order. */
  list: ReadonlyArray<ResolvedGradient<SvgElementNode>>;
  resolve: (domId: string) => ResolvedGradient<SvgElementNode> | null;
  /** How many elements (and gradients) use it. */
  users: (domId: string) => number;
  /** Creates a gradient from the current color and points the paint at it. */
  onCreate: (prop: PaintProperty, kind: GradientKind) => void;
  onStop: (
    stop: SvgElementNode,
    patch: { offset?: number; color?: string | null; opacity?: number | null },
  ) => void;
  onAddStop: (gradient: ResolvedGradient<SvgElementNode>, offset: number) => void;
  onRemoveStop: (stop: SvgElementNode) => void;
}

/** #rgb / #rrggbb as #rrggbb, or null (for named and functional colors). */
function hexColor(value: string): string | null {
  const v = value.trim().toLowerCase();
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return null;
}

const percent = (fraction: number) => formatNumber(Math.round(fraction * 1000) / 10);

/** Parses "40", "40%" or "0.4" (a value below 1 without %) as a fraction. */
function parsePercent(text: string): number | null {
  const v = text.trim().replace(/%$/, '');
  if (v === '') return null;
  const n = Number(v);
  if (!Number.isFinite(n)) return null;
  return Math.min(1, Math.max(0, text.includes('%') || n > 1 ? n / 100 : n));
}

/** One color input whose picker changes are coalesced into one edit. */
function StopColor({ color, onCommit }: { color: string; onCommit: (next: string) => void }) {
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const hex = hexColor(color);
  return (
    <label
      className="relative w-6 h-6 shrink-0 rounded border border-vf-control-border overflow-hidden cursor-pointer"
      style={{ background: color }}
      title={`Stop color ${color}`}
    >
      <input
        type="color"
        aria-label="Stop color"
        value={hex ?? '#000000'}
        onChange={(e) => {
          const next = e.target.value;
          window.clearTimeout(timer.current);
          timer.current = window.setTimeout(() => onCommit(next), 250);
        }}
        className="absolute inset-0 opacity-0 cursor-pointer"
      />
    </label>
  );
}

/** The stops of the gradient a paint uses: a preview bar and one row per stop. */
export function GradientEditor({
  label,
  gradient,
  users,
  actions,
}: {
  label: string;
  gradient: ResolvedGradient<SvgElementNode>;
  users: number;
  actions: GradientActions;
}) {
  const borrowed = gradient.stopsOwner && gradient.stopsOwner !== gradient.node;
  const addAtPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    actions.onAddStop(gradient, (e.clientX - rect.left) / rect.width);
  };
  const largestGap = () => {
    const offsets = [0, ...gradient.stops.map((s) => s.offset), 1];
    let best = { at: 0.5, size: -1 };
    for (let i = 1; i < offsets.length; i++) {
      const size = offsets[i] - offsets[i - 1];
      if (size > best.size) best = { at: (offsets[i] + offsets[i - 1]) / 2, size };
    }
    return best.at;
  };

  return (
    <div className="space-y-1.5 rounded border border-vf-border p-2">
      <div className="flex items-baseline gap-1.5 text-[11px]">
        <span className="font-medium text-vf-fg">{label}</span>
        <span className="font-mono text-vf-accent-text truncate">#{gradient.domId}</span>
        <span className="ml-auto shrink-0 text-vf-subtle">
          {gradient.kind}
          {users > 1 ? ` · used by ${users}` : ''}
        </span>
      </div>
      <div
        role="button"
        tabIndex={-1}
        aria-label={`${label} preview: click to add a stop`}
        title="Click to add a stop here"
        onPointerDown={addAtPointer}
        className="relative h-4 rounded border border-vf-control-border vf-checkerboard cursor-copy overflow-hidden"
      >
        <div className="absolute inset-0" style={{ background: gradientCss(gradient) }} />
        {gradient.stops.map((s, i) => (
          <span
            key={i}
            aria-hidden="true"
            className="absolute top-0 bottom-0 w-px bg-vf-fg/70"
            style={{ left: `${s.offset * 100}%` }}
          />
        ))}
      </div>
      {borrowed && (
        <p className="text-[10px] leading-snug text-vf-subtle">
          The stops belong to #{gradient.stopsOwner!.attributes.id ?? 'another gradient'}; editing
          them changes every gradient built on it.
        </p>
      )}
      <ul className="space-y-1">
        {gradient.stops.map((stop, i) => (
          <li key={`${stop.node.id}`} className="flex items-center gap-1.5">
            <StopColor
              color={stop.color}
              onCommit={(color) => actions.onStop(stop.node, { color })}
            />
            <DraftInput
              label={`Stop ${i + 1} color`}
              value={stop.color}
              onCommit={(v) => actions.onStop(stop.node, { color: v.trim() || null })}
              className="flex-1"
            />
            <DraftInput
              label={`Stop ${i + 1} position (%)`}
              value={`${percent(stop.offset)}%`}
              onCommit={(v) => {
                const offset = parsePercent(v);
                if (offset !== null) actions.onStop(stop.node, { offset });
              }}
              className="w-14"
            />
            <DraftInput
              label={`Stop ${i + 1} opacity (%)`}
              value={`${percent(stop.opacity)}%`}
              onCommit={(v) => {
                const opacity = parsePercent(v);
                actions.onStop(stop.node, { opacity });
              }}
              className="w-14"
            />
            <button
              type="button"
              title="Remove this stop"
              aria-label={`Remove stop ${i + 1}`}
              disabled={gradient.stops.length <= 2}
              onClick={() => actions.onRemoveStop(stop.node)}
              className="p-1 rounded text-vf-muted hover:text-vf-danger hover:bg-vf-hover cursor-pointer disabled:opacity-30 disabled:cursor-default"
            >
              <X className="w-3 h-3" />
            </button>
          </li>
        ))}
      </ul>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => actions.onAddStop(gradient, largestGap())}
          className="shrink-0 whitespace-nowrap inline-flex items-center gap-1 h-6 px-1.5 text-[11px] rounded border border-vf-control-border text-vf-fg hover:bg-vf-hover cursor-pointer"
        >
          <Plus className="w-3 h-3" />
          Add stop
        </button>
        <span className="text-[10px] leading-snug text-vf-subtle">
          Position and opacity in %. Drag the handles on the canvas with the Gradient tool (G).
        </span>
      </div>
    </div>
  );
}
