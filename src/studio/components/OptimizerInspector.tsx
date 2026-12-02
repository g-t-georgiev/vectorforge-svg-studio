import { useEffect, useRef, useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, SlidersHorizontal, Layers } from 'lucide-react';
import {
  MAX_FLOAT_PRECISION,
  type OptimizationOptions,
  type OptimizationPassResult,
  type SvgElementNode,
  type SvgMetrics,
} from '../../shared/types';

interface OptimizerInspectorProps {
  options: OptimizationOptions;
  onChangeOptions: (next: OptimizationOptions) => void;
  passes: OptimizationPassResult[];
  originalMetrics: SvgMetrics;
  optimizedMetrics: SvgMetrics;
  canApply: boolean;
  canRevert: boolean;
  onApply: () => void;
  onRevert: () => void;
  tree: SvgElementNode | null;
  /** Selected in this tree or under the code editor's cursor. */
  selectedElement: SvgElementNode | null;
  onSelectElement: (node: SvgElementNode) => void;
}

type InspectorTab = 'optimize' | 'elements';

function ElementTreeRow({
  node,
  depth,
  selectedId,
  onSelect,
}: {
  node: SvgElementNode;
  depth: number;
  selectedId: string | null;
  onSelect: (node: SvgElementNode) => void;
}) {
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  const isSelected = selectedId === node.id;
  const containsSelection = selectedId?.startsWith(`${node.id}.`) ?? false;
  const rowRef = useRef<HTMLButtonElement>(null);

  // Follow a selection made elsewhere (the code cursor): open ancestors, show the row.
  useEffect(() => {
    if (containsSelection) setExpanded(true);
  }, [containsSelection]);
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);

  return (
    <div>
      <button
        ref={rowRef}
        type="button"
        aria-current={isSelected ? 'true' : undefined}
        onClick={() => {
          onSelect(node);
          if (hasChildren) setExpanded((e) => !e);
        }}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          isSelected
            ? 'bg-vf-accent/15 text-vf-accent-text font-medium'
            : 'text-vf-fg hover:bg-vf-hover'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate font-mono">
          {hasChildren ? (
            expanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-vf-subtle" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-vf-subtle" />
            )
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <span className="truncate">&lt;{node.tag}&gt;</span>
          {node.domId && <span className="text-vf-subtle truncate">#{node.domId}</span>}
        </span>
        <span className="font-mono text-[11px] text-vf-subtle tabular-nums shrink-0">
          L{node.line}
        </span>
      </button>

      {hasChildren && expanded && (
        <div>
          {node.children.map((child) => (
            <ElementTreeRow
              key={child.id}
              node={child}
              depth={depth + 1}
              selectedId={selectedId}
              onSelect={onSelect}
            />
          ))}
        </div>
      )}
    </div>
  );
}

export function OptimizerInspector({
  options,
  onChangeOptions,
  passes,
  originalMetrics,
  optimizedMetrics,
  canApply,
  canRevert,
  onApply,
  onRevert,
  tree,
  selectedElement: selectedNode,
  onSelectElement,
}: OptimizerInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('optimize');

  const bytesSaved = Math.max(0, originalMetrics.bytes - optimizedMetrics.bytes);
  const percentSaved =
    originalMetrics.bytes > 0 ? ((bytesSaved / originalMetrics.bytes) * 100).toFixed(1) : '0.0';

  const applyPreset = (preset: 'safe' | 'balanced' | 'aggressive') => {
    if (preset === 'safe') {
      onChangeOptions({
        removeCommentsAndDoctype: true,
        stripEditorMetadata: true,
        removeHiddenAndEmpty: true,
        collapseRedundantGroups: false,
        roundNumericPrecision: false,
        floatPrecision: 3,
        minifyPathData: false,
        minifyWhitespaceAndStyles: false,
        preferViewBox: false,
      });
    } else if (preset === 'balanced') {
      onChangeOptions({
        removeCommentsAndDoctype: true,
        stripEditorMetadata: true,
        removeHiddenAndEmpty: true,
        collapseRedundantGroups: true,
        roundNumericPrecision: true,
        floatPrecision: 2,
        minifyPathData: true,
        minifyWhitespaceAndStyles: true,
        preferViewBox: false,
      });
    } else {
      onChangeOptions({
        removeCommentsAndDoctype: true,
        stripEditorMetadata: true,
        removeHiddenAndEmpty: true,
        collapseRedundantGroups: true,
        roundNumericPrecision: true,
        floatPrecision: 1,
        minifyPathData: true,
        minifyWhitespaceAndStyles: true,
        preferViewBox: true,
      });
    }
  };

  return (
    <aside className="h-full w-full bg-vf-surface flex flex-col min-h-0">
      {/* Inspector Tab Switcher */}
      <div className="h-10 shrink-0 px-3 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-vf-segment p-0.5 rounded">
          <button
            type="button"
            onClick={() => setTab('optimize')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'optimize'
                ? 'bg-vf-segment-active text-vf-fg shadow-xs'
                : 'text-vf-muted hover:text-vf-fg'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            Optimize
          </button>
          <button
            type="button"
            onClick={() => setTab('elements')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'elements'
                ? 'bg-vf-segment-active text-vf-fg shadow-xs'
                : 'text-vf-muted hover:text-vf-fg'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Elements
          </button>
        </div>

        <span className="text-[11px] font-mono tabular-nums text-vf-muted">
          {originalMetrics.elementCount} nodes
        </span>
      </div>

      {tab === 'optimize' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Metrics Summary */}
          <div className="p-4 border-b border-vf-border">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs text-vf-muted">Projected Output</div>
                <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-xl font-semibold text-vf-fg">
                    {optimizedMetrics.bytes.toLocaleString()} B
                  </span>
                  <span className="text-xs text-vf-subtle">
                    from {originalMetrics.bytes.toLocaleString()} B
                  </span>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-vf-muted">Saved</div>
                <div className="mt-1 text-base font-semibold text-vf-success">-{percentSaved}%</div>
              </div>
            </div>

            {/* Presets */}
            <div className="mt-4 grid grid-cols-3 gap-1.5">
              {(['safe', 'balanced', 'aggressive'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="py-1.5 px-2 text-xs font-medium capitalize rounded border border-vf-control-border text-vf-fg hover:bg-vf-hover transition-colors cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Precision & Pass Toggles */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-vf-border/70">
            <div className="px-4 py-3">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-medium text-vf-fg">Float Precision</span>
                <span className="font-mono tabular-nums text-vf-accent-text">
                  {options.floatPrecision} decimals
                </span>
              </div>
              <input
                type="range"
                min={0}
                max={MAX_FLOAT_PRECISION}
                step={1}
                value={options.floatPrecision}
                disabled={!options.roundNumericPrecision}
                onChange={(e) =>
                  onChangeOptions({
                    ...options,
                    floatPrecision: Number(e.target.value),
                  })
                }
                aria-label="Float decimal precision"
                className="w-full accent-(--vf-accent) cursor-pointer disabled:opacity-40"
              />
            </div>

            {passes.map((pass) => (
              <label
                key={pass.id}
                className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-vf-hover cursor-pointer transition-colors"
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <input
                    type="checkbox"
                    checked={pass.enabled}
                    onChange={(e) =>
                      onChangeOptions({
                        ...options,
                        [pass.id]: e.target.checked,
                      })
                    }
                    className="mt-0.5 rounded border-vf-control-border accent-(--vf-accent) cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-vf-fg">{pass.label}</div>
                    <div className="text-[11px] text-vf-muted leading-snug mt-0.5">
                      {pass.description}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-vf-muted shrink-0">
                  {pass.bytesSaved > 0 ? `-${pass.bytesSaved} B` : '0 B'}
                </span>
              </label>
            ))}
          </div>

          {/* Primary Apply Footer */}
          <div className="p-3 border-t border-vf-border bg-vf-toolbar flex items-center gap-2">
            <button
              type="button"
              onClick={onApply}
              disabled={!canApply}
              className="flex-1 py-2 px-3 text-xs font-semibold rounded-md bg-vf-accent hover:bg-vf-accent-hover disabled:opacity-45 text-vf-accent-fg transition-colors cursor-pointer"
            >
              Apply to Editor
            </button>
            {canRevert && (
              <button
                type="button"
                onClick={onRevert}
                title="Revert last optimization"
                className="p-2 rounded-md border border-vf-control-border text-vf-fg hover:bg-vf-hover transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          <div className="flex-1 min-h-0 overflow-y-auto py-1">
            {tree ? (
              <ElementTreeRow
                node={tree}
                depth={0}
                selectedId={selectedNode?.id ?? null}
                onSelect={onSelectElement}
              />
            ) : (
              <div className="p-4 text-xs text-vf-muted">
                Fix XML syntax errors to inspect the SVG element tree.
              </div>
            )}
          </div>

          {selectedNode && (
            <div className="shrink-0 max-h-48 overflow-y-auto border-t border-vf-border bg-vf-toolbar p-3">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-mono font-semibold text-vf-fg">
                  &lt;{selectedNode.tag}&gt;
                </span>
                <span className="font-mono text-[11px] text-vf-subtle tabular-nums">
                  Line {selectedNode.line}
                </span>
              </div>
              {Object.keys(selectedNode.attributes).length === 0 ? (
                <div className="text-[11px] text-vf-muted">No attributes on this node.</div>
              ) : (
                <dl className="space-y-1 text-[11px] font-mono">
                  {Object.entries(selectedNode.attributes).map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-2">
                      <dt className="text-vf-syn-attr shrink-0">{k}</dt>
                      <dd className="text-vf-muted truncate text-right" title={v}>
                        {v}
                      </dd>
                    </div>
                  ))}
                </dl>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
