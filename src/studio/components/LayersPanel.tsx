import {
  useEffect,
  useRef,
  useState,
  type DragEvent,
  type MouseEvent,
  type RefObject,
} from "react";
import {
  ArrowDown,
  ArrowUp,
  ChevronDown,
  ChevronRight,
  Eye,
  EyeOff,
  FileX2,
  Lock,
  LockOpen,
} from "lucide-react";
import { isHidden, type DropPosition } from "../../shared/svgDocumentEdits";
import { findElementById } from "../../shared/svgSource";
import type { SvgElementNode } from "../../shared/types";
import { hasFlagInChain, type EditorFlagName } from "../useEditorFlags";

export interface LayersPanelProps {
  tree: SvgElementNode | null;
  /** Selected elements; Shift- or Ctrl/Cmd-click toggles a row in or out. */
  selectedIds: readonly string[];
  /** Editor-only flags (never written to the file). */
  lockedIds: ReadonlySet<string>;
  hiddenIds: ReadonlySet<string>;
  onSelect: (node: SvgElementNode, toggle: boolean) => void;
  onToggleFlag: (node: SvgElementNode, flag: EditorFlagName) => void;
  /** Writes or removes display="none" in the file. */
  onToggleFileHidden: (node: SvgElementNode) => void;
  /** -1: earlier in the document (further back); +1: later (further front). */
  onMove: (node: SvgElementNode, direction: -1 | 1) => void;
  /** Drag-and-drop: move `node` before/after `target`, or into it when it is a group. */
  onDropMove: (node: SvgElementNode, target: SvgElementNode, position: DropPosition) => void;
}

/** Elements that only define resources; they are listed but never drawn directly. */
const NON_RENDERED = new Set([
  "defs",
  "metadata",
  "style",
  "title",
  "desc",
  "linearGradient",
  "radialGradient",
  "stop",
  "clipPath",
  "mask",
  "pattern",
  "filter",
  "marker",
  "symbol",
]);

/** Elements another element can be dropped into. */
const DROP_CONTAINERS = new Set(["svg", "g", "a", "switch", "defs", "symbol"]);

const DRAG_TYPE = "application/x-vectorforge-element";

interface DragState {
  draggingId: string | null;
  hint: { id: string; position: DropPosition } | null;
}

interface RowContext {
  props: LayersPanelProps;
  drag: DragState;
  setDrag: (next: DragState) => void;
  /** The arrow pressed from the keyboard, which keeps the focus on the element it moved. */
  refocus: RefObject<-1 | 1 | null>;
}

function dropPositionFor(
  e: DragEvent<HTMLElement>,
  target: SvgElementNode,
  isRoot: boolean,
): DropPosition {
  if (isRoot) return "inside";
  const rect = e.currentTarget.getBoundingClientRect();
  const ratio = (e.clientY - rect.top) / Math.max(1, rect.height);
  if (DROP_CONTAINERS.has(target.tag)) {
    return ratio < 0.3 ? "before" : ratio > 0.7 ? "after" : "inside";
  }
  return ratio < 0.5 ? "before" : "after";
}

function LayerRow({
  node,
  depth,
  index,
  siblings,
  ctx,
}: {
  node: SvgElementNode;
  depth: number;
  index: number;
  siblings: number;
  ctx: RowContext;
}) {
  const { props, drag, setDrag, refocus } = ctx;
  const [expanded, setExpanded] = useState(depth < 2);
  const hasChildren = node.children.length > 0;
  const isSelected = props.selectedIds.includes(node.id);
  const containsSelection = props.selectedIds.some((id) => id.startsWith(`${node.id}.`));
  const rowRef = useRef<HTMLDivElement>(null);
  const isRoot = depth === 0;
  const drawable = !isRoot && !NON_RENDERED.has(node.tag) && !node.tag.includes(":");

  const hiddenInFile = isHidden(node);
  const lockedHere = props.lockedIds.has(node.id);
  const lockedAbove = !lockedHere && hasFlagInChain(props.lockedIds, node.id);
  const hiddenHere = props.hiddenIds.has(node.id);
  const hiddenAbove = !hiddenHere && hasFlagInChain(props.hiddenIds, node.id);
  const dimmed = hiddenInFile || hiddenHere || hiddenAbove;

  // Follow a selection made elsewhere (canvas, code cursor): open ancestors, show the row.
  useEffect(() => {
    if (containsSelection) setExpanded(true);
  }, [containsSelection]);
  useEffect(() => {
    if (isSelected) rowRef.current?.scrollIntoView({ block: "nearest" });
  }, [isSelected]);
  // Rows are keyed by position, so after a move the focus would stay on another element.
  useEffect(() => {
    if (!isSelected || refocus.current === null) return;
    const [back, forward] =
      rowRef.current?.querySelectorAll<HTMLButtonElement>("button[data-move]") ?? [];
    const pressed = refocus.current < 0 ? back : forward;
    refocus.current = null;
    (pressed?.disabled ? (pressed === back ? forward : back) : pressed)?.focus();
  });
  const move = (e: MouseEvent, direction: -1 | 1) => {
    e.stopPropagation();
    // `detail` is 0 when a button is pressed from the keyboard.
    refocus.current = e.detail === 0 ? direction : null;
    props.onMove(node, direction);
  };

  const draggingThis = drag.draggingId === node.id;
  const hint = drag.hint?.id === node.id ? drag.hint.position : null;

  const canDropHere = (draggingId: string | null) =>
    draggingId !== null && draggingId !== node.id && !node.id.startsWith(`${draggingId}.`);

  const iconButton =
    "p-0.5 rounded text-vf-muted hover:text-vf-fg hover:bg-vf-hover cursor-pointer disabled:opacity-30 disabled:cursor-default";
  // Always laid out, so nothing shifts. Shown on the selected row (also the way to them by
  // touch), and on the row that is pointed at or holds the keyboard focus.
  const quiet = isSelected
    ? ""
    : "opacity-0 group-hover:opacity-100 group-has-focus-visible:opacity-100";

  return (
    <div>
      <div
        ref={rowRef}
        role="treeitem"
        aria-selected={isSelected}
        aria-expanded={hasChildren ? expanded : undefined}
        draggable={!isRoot}
        onClick={(e) => props.onSelect(node, e.shiftKey || e.ctrlKey || e.metaKey)}
        onDragStart={(e) => {
          e.dataTransfer.setData(DRAG_TYPE, node.id);
          e.dataTransfer.effectAllowed = "move";
          setDrag({ draggingId: node.id, hint: null });
        }}
        onDragOver={(e) => {
          if (!canDropHere(drag.draggingId)) return;
          e.preventDefault();
          e.dataTransfer.dropEffect = "move";
          const position = dropPositionFor(e, node, isRoot);
          if (hint !== position) setDrag({ ...drag, hint: { id: node.id, position } });
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node)) return;
          if (drag.hint?.id === node.id) setDrag({ ...drag, hint: null });
        }}
        onDrop={(e) => {
          e.preventDefault();
          const draggedId = e.dataTransfer.getData(DRAG_TYPE) || drag.draggingId;
          const position = dropPositionFor(e, node, isRoot);
          setDrag({ draggingId: null, hint: null });
          if (!canDropHere(draggedId) || !props.tree || !draggedId) return;
          const dragged = findElementById(props.tree, draggedId);
          if (dragged) props.onDropMove(dragged, node, position);
        }}
        onDragEnd={() => setDrag({ draggingId: null, hint: null })}
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
        className={`group relative pr-2 py-1 text-xs flex items-center justify-between gap-2 cursor-pointer transition-colors ${
          isSelected || hint === "inside"
            ? "bg-vf-accent/15 text-vf-accent-text font-medium"
            : "text-vf-fg hover:bg-vf-hover"
        } ${dimmed ? "opacity-50" : ""} ${draggingThis ? "opacity-40" : ""}`}
      >
        {hint === "before" && (
          <span aria-hidden="true" className="absolute left-0 right-0 top-0 h-0.5 bg-vf-accent" />
        )}
        {hint === "after" && (
          <span
            aria-hidden="true"
            className="absolute left-0 right-0 bottom-0 h-0.5 bg-vf-accent"
          />
        )}

        <span className="flex items-center gap-1 min-w-0 font-mono">
          {hasChildren ? (
            <button
              type="button"
              aria-label={expanded ? "Collapse" : "Expand"}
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

        {!isRoot && (
          <span className="flex items-center gap-0.5 shrink-0">
            {drawable && (
              <span className={`flex items-center gap-0.5 ${quiet}`}>
                <button
                  type="button"
                  title="Move back (earlier in the file)"
                  aria-label="Move back"
                  disabled={index === 0}
                  data-move="back"
                  onClick={(e) => move(e, -1)}
                  className={iconButton}
                >
                  <ArrowUp className="w-3 h-3" />
                </button>
                <button
                  type="button"
                  title="Move forward (later in the file)"
                  aria-label="Move forward"
                  disabled={index === siblings - 1}
                  data-move="forward"
                  onClick={(e) => move(e, 1)}
                  className={iconButton}
                >
                  <ArrowDown className="w-3 h-3" />
                </button>
              </span>
            )}
            {hiddenInFile && (
              <button
                type="button"
                title='Hidden in the file (display="none"). Click to show it in the file.'
                aria-label="Show in the file"
                onClick={(e) => {
                  e.stopPropagation();
                  props.onToggleFileHidden(node);
                }}
                className={`${iconButton} text-vf-warning`}
              >
                <FileX2 className="w-3 h-3" />
              </button>
            )}
            {drawable && (
              <>
                <button
                  type="button"
                  title={
                    lockedAbove
                      ? "Locked by a group above"
                      : lockedHere
                        ? "Unlock (editor only)"
                        : "Lock: cannot be picked or changed on the canvas (editor only)"
                  }
                  aria-label={lockedHere ? "Unlock element" : "Lock element"}
                  aria-pressed={lockedHere}
                  disabled={lockedAbove}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onToggleFlag(node, "locked");
                  }}
                  className={`${iconButton} ${lockedHere || lockedAbove ? "" : quiet}`}
                >
                  {lockedHere || lockedAbove ? (
                    <Lock className="w-3 h-3" />
                  ) : (
                    <LockOpen className="w-3 h-3" />
                  )}
                </button>
                <button
                  type="button"
                  title={
                    hiddenAbove
                      ? "Hidden by a group above"
                      : hiddenHere
                        ? "Show on the canvas"
                        : "Hide on the canvas (editor only; the file is unchanged)"
                  }
                  aria-label={hiddenHere ? "Show element" : "Hide element"}
                  aria-pressed={hiddenHere}
                  disabled={hiddenAbove}
                  onClick={(e) => {
                    e.stopPropagation();
                    props.onToggleFlag(node, "hidden");
                  }}
                  className={`${iconButton} ${hiddenHere || hiddenAbove ? "" : quiet}`}
                >
                  {hiddenHere || hiddenAbove ? (
                    <EyeOff className="w-3 h-3" />
                  ) : (
                    <Eye className="w-3 h-3" />
                  )}
                </button>
              </>
            )}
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
              ctx={ctx}
            />
          ))}
        </div>
      )}
    </div>
  );
}

/**
 * The document's element tree in file order (later elements paint on top). Rows select,
 * lock or hide on the canvas only (editor flags), show what the file itself hides
 * (display="none"), reorder with the arrows, and move by drag-and-drop: drop on the top or
 * bottom edge of a row to place before or after it, or onto a group to move inside it.
 */
export function LayersPanel(props: LayersPanelProps) {
  const [drag, setDrag] = useState<DragState>({ draggingId: null, hint: null });
  const refocus = useRef<-1 | 1 | null>(null);

  if (!props.tree) {
    return (
      <div className="p-4 text-xs text-vf-muted">Fix the error in the code to see the layers.</div>
    );
  }
  return (
    <div
      role="tree"
      aria-label="Layers"
      aria-multiselectable="true"
      className="flex-1 min-h-0 overflow-y-auto py-1"
    >
      <LayerRow
        node={props.tree}
        depth={0}
        index={0}
        siblings={1}
        ctx={{ props, drag, setDrag, refocus }}
      />
    </div>
  );
}
