import { Layers, SlidersHorizontal, SquarePen } from 'lucide-react';
import type { SvgElementNode } from '../../shared/types';
import { LayersPanel, type LayersPanelProps } from './LayersPanel';
import { OptimizePanel, type OptimizePanelProps } from './OptimizePanel';
import { PropertiesPanel, type PropertiesPanelProps } from './PropertiesPanel';
import { SelectionPanel, type SelectionActions } from './SelectionPanel';

export type InspectorTab = 'layers' | 'properties' | 'optimize';

interface InspectorProps {
  tab: InspectorTab;
  onTabChange: (tab: InspectorTab) => void;
  elementCount: number;
  layers: Omit<LayersPanelProps, 'tree'>;
  properties: Omit<PropertiesPanelProps, 'node' | 'onUngroup' | 'ungroupBlocked'>;
  selection: SelectionActions;
  optimize: OptimizePanelProps;
  tree: SvgElementNode | null;
  /** The primary selected element. */
  selected: SvgElementNode | null;
  /** Every selected element (the primary one last). */
  selectedNodes: readonly SvgElementNode[];
}

const TABS = [
  { id: 'layers', label: 'Layers', icon: Layers },
  { id: 'properties', label: 'Properties', icon: SquarePen },
  { id: 'optimize', label: 'Optimize', icon: SlidersHorizontal },
] as const;

/** The side panel: Layers (element tree), Properties (selected element), Optimize. */
export function Inspector({
  tab,
  onTabChange,
  elementCount,
  layers,
  properties,
  optimize,
  tree,
  selected,
  selectedNodes,
  selection,
}: InspectorProps) {
  return (
    <aside className="@container h-full w-full bg-vf-surface flex flex-col min-h-0">
      <div className="h-10 shrink-0 px-2 border-b border-vf-border bg-vf-toolbar flex items-center justify-between gap-2">
        <div
          role="tablist"
          aria-label="Inspector"
          className="flex items-center gap-0.5 bg-vf-segment p-0.5 rounded"
        >
          {TABS.map(({ id, label, icon: Icon }) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              title={label}
              onClick={() => onTabChange(id)}
              className={`inline-flex items-center gap-1.5 px-2 py-1 text-xs font-medium rounded-sm transition-colors cursor-pointer whitespace-nowrap ${
                tab === id
                  ? 'bg-vf-segment-active text-vf-fg shadow-xs'
                  : 'text-vf-muted hover:text-vf-fg'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span className="hidden @[17rem]:inline">{label}</span>
            </button>
          ))}
        </div>
        <span className="hidden @[22rem]:inline text-[11px] font-mono tabular-nums text-vf-muted whitespace-nowrap">
          {elementCount} nodes
        </span>
      </div>

      {tab === 'layers' && <LayersPanel tree={tree} {...layers} />}
      {tab === 'properties' &&
        (selectedNodes.length > 1 ? (
          <SelectionPanel nodes={selectedNodes} {...selection} />
        ) : (
          <PropertiesPanel
            node={selected}
            {...properties}
            onUngroup={selected?.tag === 'g' ? selection.onUngroup : undefined}
            ungroupBlocked={selected?.tag === 'g' ? selection.ungroupBlocker(selected) : null}
          />
        ))}
      {tab === 'optimize' && <OptimizePanel {...optimize} />}
    </aside>
  );
}
