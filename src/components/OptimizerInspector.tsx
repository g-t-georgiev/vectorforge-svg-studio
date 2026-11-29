import { useState } from 'react';
import { ChevronDown, ChevronRight, RotateCcw, SlidersHorizontal, Layers } from 'lucide-react';
import {
  MAX_FLOAT_PRECISION,
  type OptimizationOptions,
  type OptimizationPassResult,
  type SvgElementNode,
  type SvgMetrics,
} from '../shared/types';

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
  onSelectElementLine: (line: number) => void;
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

  return (
    <div>
      <button
        type="button"
        onClick={() => {
          onSelect(node);
          if (hasChildren) setExpanded((e) => !e);
        }}
        style={{ paddingLeft: `${depth * 14 + 10}px` }}
        className={`w-full pr-3 py-1.5 text-left text-xs flex items-center justify-between gap-2 transition-colors cursor-pointer ${
          isSelected
            ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 font-medium'
            : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C222B]'
        }`}
      >
        <span className="flex items-center gap-1.5 min-w-0 truncate font-mono">
          {hasChildren ? (
            expanded ? (
              <ChevronDown className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            ) : (
              <ChevronRight className="w-3.5 h-3.5 shrink-0 text-slate-400" />
            )
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          <span className="truncate">&lt;{node.tag}&gt;</span>
          {node.domId && (
            <span className="text-slate-400 dark:text-slate-500 truncate">#{node.domId}</span>
          )}
        </span>
        <span className="font-mono text-[11px] text-slate-400 dark:text-slate-500 tabular-nums shrink-0">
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
  onSelectElementLine,
}: OptimizerInspectorProps) {
  const [tab, setTab] = useState<InspectorTab>('optimize');
  const [selectedNode, setSelectedNode] = useState<SvgElementNode | null>(null);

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
    <aside className="w-full lg:w-80 shrink-0 border-t lg:border-t-0 lg:border-l border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#0D1117] flex flex-col min-h-0">
      {/* Inspector Tab Switcher */}
      <div className="h-10 shrink-0 px-3 border-b border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 bg-slate-200/70 dark:bg-[#0D1117] p-0.5 rounded">
          <button
            type="button"
            onClick={() => setTab('optimize')}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
              tab === 'optimize'
                ? 'bg-white dark:bg-[#1F2630] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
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
                ? 'bg-white dark:bg-[#1F2630] text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            Elements
          </button>
        </div>

        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
          {originalMetrics.elementCount} nodes
        </span>
      </div>

      {tab === 'optimize' ? (
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {/* Metrics Summary */}
          <div className="p-4 border-b border-slate-200 dark:border-[#262C36]">
            <div className="flex items-baseline justify-between gap-2">
              <div>
                <div className="text-xs text-slate-500 dark:text-slate-400">Projected Output</div>
                <div className="mt-1 flex items-baseline gap-2 font-mono tabular-nums">
                  <span className="text-xl font-semibold text-slate-900 dark:text-white">
                    {optimizedMetrics.bytes.toLocaleString()} B
                  </span>
                  <span className="text-xs text-slate-400 dark:text-slate-500">
                    from {originalMetrics.bytes.toLocaleString()} B
                  </span>
                </div>
              </div>
              <div className="text-right font-mono tabular-nums">
                <div className="text-xs text-slate-500 dark:text-slate-400">Saved</div>
                <div className="mt-1 text-base font-semibold text-emerald-600 dark:text-emerald-400">
                  -{percentSaved}%
                </div>
              </div>
            </div>

            {/* Presets */}
            <div className="mt-4 grid grid-cols-3 gap-1.5">
              {(['safe', 'balanced', 'aggressive'] as const).map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => applyPreset(preset)}
                  className="py-1.5 px-2 text-xs font-medium capitalize rounded border border-slate-200 dark:border-[#2B323D] text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C222B] transition-colors cursor-pointer"
                >
                  {preset}
                </button>
              ))}
            </div>
          </div>

          {/* Precision & Pass Toggles */}
          <div className="flex-1 min-h-0 overflow-y-auto divide-y divide-slate-200/70 dark:divide-[#262C36]/70">
            <div className="px-4 py-3">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-medium text-slate-700 dark:text-slate-200">
                  Float Precision
                </span>
                <span className="font-mono tabular-nums text-blue-600 dark:text-blue-400">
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
                className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
              />
            </div>

            {passes.map((pass) => (
              <label
                key={pass.id}
                className="flex items-start justify-between gap-3 px-4 py-3 hover:bg-slate-50 dark:hover:bg-[#141920] cursor-pointer transition-colors"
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
                    className="mt-0.5 rounded border-slate-300 dark:border-slate-600 accent-blue-600 cursor-pointer"
                  />
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-800 dark:text-slate-200">
                      {pass.label}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                      {pass.description}
                    </div>
                  </div>
                </div>
                <span className="font-mono text-[11px] tabular-nums text-slate-500 dark:text-slate-400 shrink-0">
                  {pass.bytesSaved > 0 ? `-${pass.bytesSaved} B` : '0 B'}
                </span>
              </label>
            ))}
          </div>

          {/* Primary Apply Footer */}
          <div className="p-3 border-t border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] flex items-center gap-2">
            <button
              type="button"
              onClick={onApply}
              disabled={!canApply}
              className="flex-1 py-2 px-3 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 disabled:opacity-45 text-white transition-colors cursor-pointer"
            >
              Apply to Editor
            </button>
            {canRevert && (
              <button
                type="button"
                onClick={onRevert}
                title="Revert last optimization"
                className="p-2 rounded-md border border-slate-200 dark:border-[#2B323D] text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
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
                onSelect={(node) => {
                  setSelectedNode(node);
                  onSelectElementLine(node.line);
                }}
              />
            ) : (
              <div className="p-4 text-xs text-slate-500 dark:text-slate-400">
                Fix XML syntax errors to inspect the SVG element tree.
              </div>
            )}
          </div>

          {selectedNode && (
            <div className="shrink-0 max-h-48 overflow-y-auto border-t border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#161B22] p-3">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-mono font-semibold text-slate-800 dark:text-slate-200">
                  &lt;{selectedNode.tag}&gt;
                </span>
                <span className="font-mono text-[11px] text-slate-400 tabular-nums">
                  Line {selectedNode.line}
                </span>
              </div>
              {Object.keys(selectedNode.attributes).length === 0 ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  No attributes on this node.
                </div>
              ) : (
                <dl className="space-y-1 text-[11px] font-mono">
                  {Object.entries(selectedNode.attributes).map(([k, v]) => (
                    <div key={k} className="flex items-start justify-between gap-2">
                      <dt className="text-sky-700 dark:text-sky-400 shrink-0">{k}</dt>
                      <dd
                        className="text-slate-600 dark:text-slate-300 truncate text-right"
                        title={v}
                      >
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
