import { useEffect, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronRight, Eye, EyeOff } from 'lucide-react';
import { isHidden } from '../../shared/svgDocumentEdits';
import type { SvgElementNode } from '../../shared/types';

export interface LayersPanelProps {
  tree: SvgElementNode | null;
  selectedId: string | null;
  onSelect: (node: SvgElementNode) => void;
  onToggleHidden: (node: SvgElementNode) => void;
  /** -1: earlier in the document (further back); +1: later (further front). */
  onMove: (node: SvgElementNode, direction: -1 | 1) => void;
}

/** Elements that only define resources; they are listed but never drawn directly. */
const NON_RENDERED = new Set([
  'defs',
  'metadata',
  'style',
  'title',
  'desc',
  'linearGradient',
  'radialGradient',
  'stop',
  'clipPath',
  'mask',
  'pattern',
  'filter',
  'marker',
  'symbol',
]);

function LayerRow({
  node,
  depth,
  index,
  siblings,
  selectedId,
  props,
}: {
  node: SvgElementNode;
  depth: number;
  index: number;
  siblings: number;
  selectedId: string | null;
  props: LayersPanelProps;
}) {
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  const isSelected = selectedId === node.id;
  const containsSelection = selectedId?.startsWith(`${node.id}.`) ?? false;
  const rowRef = useRef<HTMLDivElement>(null);
  const hidden = isHidden(node);
  const isRoot = depth === 0;
  const drawable = !isRoot && !NON_RENDERED.has(node.tag) && !node.tag.includes(':');

  // Follow a selection made elsewhere (canvas, code cursor): open ancestors, show the row.
  useEffect(() => {
    if (containsSelection) setExpanded(true);
  }, [containsSelection]);
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: 'nearest' });
  }, [isSelected]);

  const iconButton =
    'p-0.5 rounded text-vf-muted hover:text-vf-fg hover:bg-vf-hover cursor-pointer disabled:opacity-30 disabled:cursor-default';

  return (
    <div>
      <div
        ref={rowRef}
        role="treeitem"
        aria-selected={isSelected}
        aria-expanded={hasChildren ? expanded : undefined}
        onClick={() => props.onSelect(node)}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`group pr-2 py-1 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
          isSelected
            ? 'bg-vf-accent/15 text-vf-accent-text font-medium'
            : 'text-vf-fg hover:bg-vf-hover'
        } ${hidden ? 'opacity-50' : ''}`}
      >
        <span className="flex items-center gap-1 min-w-0 font-mono">
          {hasChildren ? (
            <button
              type="button"
              aria-label={expanded ? 'Collapse' : 'Expand'}
              onClick={(e) => {
                e.stopPropagation();
                setExpanded((x) => !x);
              }}
              className="p-0.5 rounded text-vf-subtle hover:text-vf-fg cursor-pointer"
            >
              {expanded ? (
                <ChevronDown className="w-3 h-3" />
              ) : (
                <ChevronRight className="w-3 h-3" />
              )}
            </button>
          ) : (
            <span className="w-4 shrink-0" />
          )}
          <span className="truncate">&lt;{node.tag}&gt;</span>
          {node.domId && <span className="text-vf-subtle truncate">#{node.domId}</span>}
        </span>

        {drawable && (
          <span className="flex items-center gap-0.5 shrink-0">
            <span className="hidden group-hover:flex items-center gap-0.5">
              <button
                type="button"
                title="Move back (earlier in the file)"
                aria-label="Move back"
                disabled={index === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onMove(node, -1);
                }}
                className={iconButton}
              >
                <ArrowUp className="w-3 h-3" />
              </button>
              <button
                type="button"
                title="Move forward (later in the file)"
                aria-label="Move forward"
                disabled={index === siblings - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  props.onMove(node, 1);
                }}
                className={iconButton}
              >
                <ArrowDown className="w-3 h-3" />
              </button>
            </span>
            <button
              type="button"
              title={hidden ? 'Show (remove display="none")' : 'Hide (display="none")'}
              aria-label={hidden ? 'Show element' : 'Hide element'}
              aria-pressed={hidden}
              onClick={(e) => {
                e.stopPropagation();
                props.onToggleHidden(node);
              }}
              className={`${iconButton} ${hidden ? '' : 'opacity-0 group-hover:opacity-100'}`}
            >
              {hidden ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            </button>
          </span>
        )}
      </div>

      {hasChildren && expanded && (
        <div role="group">
          {node.children.map((child, i) => (
            <LayerRow
              key={child.id}
              node={child}
              depth={depth + 1}
              index={i}
              siblings={node.children.length}
              selectedId={selectedId}
              props={props}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The document's element tree in file order (later elements paint on top). Rows select,
 * hide/show with display="none", and move one step back or forward among siblings.
 */
export function LayersPanel(props: LayersPanelProps) {
  if (!props.tree) {
    return (
      <div className="p-4 text-xs text-vf-muted">
        Fix XML syntax errors to inspect the SVG element tree.
      </div>
    );
  }
  return (
    <div role="tree" aria-label="Layers" className="flex-1 min-h-0 overflow-y-auto py-1">
      <LayerRow
        node={props.tree}
        depth={0}
        index={0}
        siblings={1}
        selectedId={props.selectedId}
        props={props}
      />
    </div>
  );
}
