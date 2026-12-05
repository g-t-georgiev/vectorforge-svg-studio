import { Group, Trash2, Ungroup } from 'lucide-react';
import { readProperty } from '../../shared/svgDocumentEdits';
import { parentOf } from '../../shared/svgSelectionEdits';
import type { SvgElementNode } from '../../shared/types';
import { modifierLabel } from '../manual/manualState';
import { DraftInput, PaintField, Section } from './PropertiesPanel';

export interface SelectionActions {
  /** Sets (or removes) a presentation property on every selected element: one edit. */
  onSetPropertyAll: (prop: string, value: string | null) => void;
  onGroup: () => void;
  onUngroup: () => void;
  onDelete: () => void;
  /** Why a group cannot be ungrouped, or null. */
  ungroupBlocker: (node: SvgElementNode) => string | null;
}

/** The shared value of a property, or null when the elements differ (or none sets it). */
function shared(
  nodes: readonly SvgElementNode[],
  prop: string,
): { value: string | null; mixed: boolean } {
  const values = nodes.map((n) => readProperty(n, prop));
  const first = values[0];
  const mixed = values.some((v) => v !== first);
  return { value: mixed ? null : first, mixed };
}

/** Properties for several selected elements: what they share, and group actions. */
export function SelectionPanel({
  nodes,
  onSetPropertyAll,
  onGroup,
  onUngroup,
  onDelete,
  ungroupBlocker,
}: SelectionActions & { nodes: readonly SvgElementNode[] }) {
  const mod = modifierLabel();
  const parent = parentOf(nodes[0].id);
  const siblings = parent !== null && nodes.every((n) => parentOf(n.id) === parent);
  const groups = nodes.filter((n) => n.tag === 'g');
  const ungroupable = groups.filter((g) => ungroupBlocker(g) === null);
  const fill = shared(nodes, 'fill');
  const stroke = shared(nodes, 'stroke');
  const strokeWidth = shared(nodes, 'stroke-width');
  const tags = [...new Set(nodes.map((n) => n.tag))];

  const button =
    'inline-flex items-center gap-1 h-6 px-1.5 text-[11px] rounded cursor-pointer disabled:opacity-40 disabled:cursor-default';

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="px-3 py-2 border-b border-vf-border flex items-center gap-1">
        <span className="mr-auto text-xs font-semibold text-vf-fg truncate">
          {nodes.length} elements
          <span className="ml-2 font-normal font-mono text-[11px] text-vf-subtle">
            {tags.map((t) => `<${t}>`).join(' ')}
          </span>
        </span>
        <button
          type="button"
          onClick={onDelete}
          title="Delete the selected elements"
          className={`${button} text-vf-danger hover:bg-vf-danger/10`}
        >
          <Trash2 className="w-3.5 h-3.5" />
          Delete
        </button>
      </div>

      <Section title="Arrange">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={onGroup}
            disabled={!siblings}
            title={
              siblings
                ? `Group (${mod}+G)`
                : 'Only elements in the same group (or all at the top level) can be grouped.'
            }
            className={`${button} border border-vf-control-border text-vf-fg hover:bg-vf-hover`}
          >
            <Group className="w-3.5 h-3.5" />
            Group
          </button>
          {groups.length > 0 && (
            <button
              type="button"
              onClick={onUngroup}
              disabled={ungroupable.length === 0}
              title={
                ungroupable.length > 0
                  ? `Ungroup (${mod}+Shift+G)`
                  : (ungroupBlocker(groups[0]) ?? undefined)
              }
              className={`${button} border border-vf-control-border text-vf-fg hover:bg-vf-hover`}
            >
              <Ungroup className="w-3.5 h-3.5" />
              Ungroup
            </button>
          )}
        </div>
      </Section>

      <Section title="Appearance (all selected)">
        <PaintField
          label="Fill"
          value={fill.value}
          placeholder={fill.mixed ? 'mixed' : 'not set'}
          onCommit={(v) => onSetPropertyAll('fill', v)}
        />
        <PaintField
          label="Stroke"
          value={stroke.value}
          placeholder={stroke.mixed ? 'mixed' : 'not set'}
          onCommit={(v) => onSetPropertyAll('stroke', v)}
        />
        <div className="flex items-center gap-1.5">
          <span className="w-16 shrink-0 text-[11px] text-vf-muted">Stroke width</span>
          <DraftInput
            label="Stroke width"
            value={strokeWidth.value ?? ''}
            placeholder={strokeWidth.mixed ? 'mixed' : '1'}
            onCommit={(v) => onSetPropertyAll('stroke-width', v.trim() === '' ? null : v.trim())}
            className="flex-1"
          />
        </div>
        {(fill.mixed || stroke.mixed) && (
          <p className="text-[10px] leading-snug text-vf-subtle">
            Empty fields differ between the selected elements; a new value applies to all of them.
          </p>
        )}
      </Section>
    </div>
  );
}
