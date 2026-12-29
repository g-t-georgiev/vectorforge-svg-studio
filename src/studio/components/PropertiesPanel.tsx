import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Plus, Trash2, Ungroup, X } from "lucide-react";
import { readProperty } from "../../shared/svgDocumentEdits";
import { gradientCss, paintReference, type PaintProperty } from "../../shared/svgGradients";
import { GradientEditor, type GradientActions } from "./GradientEditor";
import { FONT_FAMILIES, FONT_WEIGHTS } from "../../shared/svgText";
import { modifierLabel } from "../manual/manualState";
import type { SvgElementNode } from "../../shared/types";

export interface PropertiesPanelProps {
  node: SvgElementNode | null;
  /** Presentation property (fill, stroke, ...): written where the element defines it. */
  onSetProperty: (prop: string, value: string | null) => void;
  /** Plain attribute; `null` removes it. */
  onSetAttribute: (name: string, value: string | null) => void;
  onDelete: () => void;
  /** For a group: replaces it with its contents. */
  onUngroup?: () => void;
  /** Why the group cannot be ungrouped, if it cannot. */
  ungroupBlocked?: string | null;
  /** The characters of a plain <text> (null when it has parts such as <tspan>). */
  textContent?: string | null;
  onSetText?: (value: string) => void;
  /** The document's gradients, for the paint pickers and the stop editor. */
  gradients?: GradientActions;
}

/** Geometry attributes shown as quick fields, per element. */
const GEOMETRY: Record<string, string[]> = {
  rect: ["x", "y", "width", "height", "rx", "ry"],
  image: ["x", "y", "width", "height"],
  use: ["x", "y", "width", "height"],
  svg: ["x", "y", "width", "height", "viewBox"],
  circle: ["cx", "cy", "r"],
  ellipse: ["cx", "cy", "rx", "ry"],
  line: ["x1", "y1", "x2", "y2"],
  text: ["x", "y"],
};

/** Shapes the appearance section applies to. */
const PAINTED = new Set([
  "g",
  "path",
  "rect",
  "circle",
  "ellipse",
  "line",
  "polyline",
  "polygon",
  "text",
  "tspan",
  "use",
  "svg",
  "a",
]);

/** Elements with the Text section. */
const TEXTUAL = new Set(["text", "tspan", "textPath"]);

/** #rgb / #rrggbb as #rrggbb for <input type="color">, or null for anything else. */
function toHexColor(value: string | null): string | null {
  const v = value?.trim().toLowerCase() ?? "";
  if (/^#[0-9a-f]{6}$/.test(v)) return v;
  if (/^#[0-9a-f]{3}$/.test(v)) return `#${v[1]}${v[1]}${v[2]}${v[2]}${v[3]}${v[3]}`;
  return null;
}

/**
 * A text field that edits a draft and commits on Enter or blur (Escape reverts), so each
 * committed value is one edit and one undo step.
 */
export function DraftInput({
  value,
  onCommit,
  label,
  placeholder,
  list,
  className = "",
}: {
  value: string;
  onCommit: (next: string) => void;
  label: string;
  placeholder?: string;
  /** Id of a <datalist> of suggestions. */
  list?: string;
  className?: string;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = () => {
    if (draft !== value) onCommit(draft);
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      commit();
      e.currentTarget.blur();
    } else if (e.key === "Escape") {
      setDraft(value);
      e.currentTarget.blur();
    }
  };
  return (
    <input
      aria-label={label}
      title={label}
      value={draft}
      placeholder={placeholder}
      list={list}
      spellCheck={false}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={commit}
      onKeyDown={onKeyDown}
      className={`min-w-0 h-6 px-1.5 rounded border border-vf-control-border bg-vf-input text-vf-fg text-[11px] font-mono focus:outline-none focus:border-vf-focus ${className}`}
    />
  );
}

/**
 * Color swatch + text value. Picker changes are coalesced into one commit. With
 * `gradients`, a menu also offers none, the document's gradients and new ones.
 */
export function PaintField({
  label,
  value,
  onCommit,
  placeholder = "not set",
  gradients,
  prop,
}: {
  label: string;
  value: string | null;
  onCommit: (next: string | null) => void;
  placeholder?: string;
  gradients?: GradientActions;
  prop?: PaintProperty;
}) {
  const hex = toHexColor(value);
  const ref = paintReference(value);
  const referenced = ref ? (gradients?.resolve(ref) ?? null) : null;
  const timer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  return (
    <div className="flex items-center gap-1.5">
      <span className="w-20 shrink-0 text-[11px] text-vf-muted whitespace-nowrap">{label}</span>
      <label
        className={`relative w-6 h-6 shrink-0 rounded border border-vf-control-border overflow-hidden cursor-pointer ${hex ? "" : "vf-checkerboard"}`}
        style={
          hex
            ? { backgroundColor: hex }
            : referenced
              ? { backgroundImage: gradientCss(referenced) }
              : undefined
        }
        title={`${label} color`}
      >
        <input
          type="color"
          aria-label={`${label} color`}
          value={hex ?? "#000000"}
          onChange={(e) => {
            const next = e.target.value;
            window.clearTimeout(timer.current);
            timer.current = window.setTimeout(() => onCommit(next), 250);
          }}
          className="absolute inset-0 opacity-0 cursor-pointer"
        />
      </label>
      <DraftInput
        label={label}
        value={value ?? ""}
        placeholder={placeholder}
        onCommit={(next) => onCommit(next.trim() === "" ? null : next.trim())}
        className="flex-1"
      />
      {gradients && prop ? (
        <select
          aria-label={`${label} paint`}
          title={`${label}: color, none or a gradient`}
          value={ref ? `ref:${ref}` : value?.trim() === "none" ? "none" : "color"}
          onChange={(e) => {
            const choice = e.target.value;
            if (choice === "none") onCommit("none");
            else if (choice === "color") onCommit(referenced?.stops[0]?.color ?? "#000000");
            else if (choice.startsWith("ref:")) onCommit(`url(#${choice.slice(4)})`);
            else if (choice === "new:linear" || choice === "new:radial") {
              gradients.onCreate(prop, choice === "new:linear" ? "linear" : "radial");
            }
          }}
          className="w-16 shrink-0 h-6 px-0.5 rounded border border-vf-control-border bg-vf-input text-vf-fg text-[10px] focus:outline-none focus:border-vf-focus cursor-pointer"
        >
          <option value="color">Color</option>
          <option value="none">None</option>
          {ref && !referenced && <option value={`ref:${ref}`}>#{ref} (missing)</option>}
          {gradients.list.length > 0 && (
            <optgroup label="Gradients">
              {gradients.list.map((g) => (
                <option key={g.domId} value={`ref:${g.domId}`}>
                  #{g.domId}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="New">
            <option value="new:linear">Linear gradient</option>
            <option value="new:radial">Radial gradient</option>
          </optgroup>
        </select>
      ) : (
        <button
          type="button"
          title={`Set ${label.toLowerCase()} to none`}
          onClick={() => onCommit("none")}
          className="h-6 px-1.5 text-[10px] rounded border border-vf-control-border text-vf-muted hover:text-vf-fg hover:bg-vf-hover cursor-pointer"
        >
          none
        </button>
      )}
    </div>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="px-3 py-2.5 border-b border-vf-border space-y-1.5">
      <h3 className="text-[11px] font-semibold text-vf-fg">{title}</h3>
      {children}
    </section>
  );
}

/** Appearance, geometry and the full attribute list of the selected element. */
export function PropertiesPanel({
  node,
  onSetProperty,
  onSetAttribute,
  onDelete,
  onUngroup,
  ungroupBlocked,
  textContent = null,
  onSetText,
  gradients,
}: PropertiesPanelProps) {
  const [newName, setNewName] = useState("");
  const [newValue, setNewValue] = useState("");

  if (!node) {
    return (
      <div className="p-4 text-xs text-vf-muted">
        Select an element on the canvas, in the code or in Layers to edit its properties.
      </div>
    );
  }

  const geometry = GEOMETRY[node.tag] ?? [];
  const opacity = readProperty(node, "opacity");
  const opacityNumber = opacity === null ? 1 : Math.min(1, Math.max(0, Number(opacity) || 0));
  const isRoot = !node.id.includes(".");

  const hiddenInFile = readProperty(node, "display")?.trim() === "none";

  // Attributes with a field of their own above are not listed a second time.
  const covered = new Set(geometry);
  if (PAINTED.has(node.tag)) {
    for (const name of ["fill", "stroke", "stroke-width", "opacity"]) covered.add(name);
    if (hiddenInFile && !isRoot) covered.add("display");
  }
  if (TEXTUAL.has(node.tag)) {
    for (const name of ["font-family", "font-size", "font-weight", "text-anchor"])
      covered.add(name);
    if (readProperty(node, "font-style")?.trim() === "italic") covered.add("font-style");
  }
  const listed = Object.entries(node.attributes).filter(
    ([name, value]) =>
      name !== "id" &&
      // The field shows what counts; an attribute that `style` overrides stays in the list.
      (!covered.has(name) || (!geometry.includes(name) && readProperty(node, name) !== value)),
  );

  const addAttribute = () => {
    const name = newName.trim();
    if (!/^[A-Za-z_][\w:.-]*$/.test(name)) return;
    onSetAttribute(name, newValue);
    setNewName("");
    setNewValue("");
  };

  return (
    <div className="flex-1 min-h-0 overflow-y-auto">
      <div className="px-3 py-2 border-b border-vf-border flex items-center justify-between gap-2">
        <span className="font-mono text-xs font-semibold text-vf-fg truncate">
          &lt;{node.tag}&gt;
          <span className="ml-2 font-normal font-sans text-[11px] text-vf-subtle">
            line {node.line}
          </span>
        </span>
        {!isRoot && onUngroup && (
          <button
            type="button"
            onClick={onUngroup}
            disabled={!!ungroupBlocked}
            title={ungroupBlocked ?? `Ungroup (${modifierLabel()}+Shift+G)`}
            className="ml-auto inline-flex items-center gap-1 h-6 px-1.5 text-[11px] rounded text-vf-fg hover:bg-vf-hover cursor-pointer disabled:opacity-40 disabled:cursor-default"
          >
            <Ungroup className="w-3.5 h-3.5" />
            Ungroup
          </button>
        )}
        {!isRoot && (
          <button
            type="button"
            onClick={onDelete}
            title="Delete element"
            className="inline-flex items-center gap-1 h-6 px-1.5 text-[11px] rounded text-vf-danger hover:bg-vf-danger/10 cursor-pointer"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Delete
          </button>
        )}
      </div>

      {TEXTUAL.has(node.tag) && (
        <TextSection
          node={node}
          textContent={textContent}
          onSetText={onSetText}
          onSetProperty={onSetProperty}
        />
      )}

      {PAINTED.has(node.tag) && (
        <Section title="Appearance">
          <PaintField
            label="Fill"
            value={readProperty(node, "fill")}
            onCommit={(v) => onSetProperty("fill", v)}
            gradients={gradients}
            prop="fill"
          />
          <PaintField
            label="Stroke"
            value={readProperty(node, "stroke")}
            onCommit={(v) => onSetProperty("stroke", v)}
            gradients={gradients}
            prop="stroke"
          />
          {gradients &&
            (["fill", "stroke"] as const).map((prop) => {
              const id = paintReference(readProperty(node, prop));
              const gradient = id ? gradients.resolve(id) : null;
              return gradient ? (
                <GradientEditor
                  key={prop}
                  label={prop === "fill" ? "Fill gradient" : "Stroke gradient"}
                  gradient={gradient}
                  users={gradients.users(gradient.domId)}
                  actions={gradients}
                />
              ) : null;
            })}

          <div className="flex items-center gap-1.5">
            <span className="w-20 shrink-0 text-[11px] text-vf-muted whitespace-nowrap">
              Stroke width
            </span>
            <DraftInput
              label="Stroke width"
              value={readProperty(node, "stroke-width") ?? ""}
              placeholder="1"
              onCommit={(v) => onSetProperty("stroke-width", v.trim() === "" ? null : v.trim())}
              className="flex-1"
            />
          </div>
          <div className="flex items-center gap-1.5">
            <span className="w-20 shrink-0 text-[11px] text-vf-muted whitespace-nowrap">
              Opacity
            </span>
            <input
              type="range"
              aria-label="Opacity"
              min={0}
              max={1}
              step={0.05}
              defaultValue={opacityNumber}
              key={`${node.id}:${opacity ?? ""}`}
              // Commit once, when the slider is released, so a drag is one undo step.
              onPointerUp={(e) => {
                const v = Number(e.currentTarget.value);
                onSetProperty("opacity", v === 1 ? null : String(v));
              }}
              onKeyUp={(e) => {
                const v = Number(e.currentTarget.value);
                onSetProperty("opacity", v === 1 ? null : String(v));
              }}
              className="flex-1 accent-(--vf-accent) cursor-pointer"
            />
            <span className="w-8 text-right text-[11px] tabular-nums text-vf-muted">
              {Math.round(opacityNumber * 100)}%
            </span>
          </div>
          {!isRoot && (
            <label
              title='Sets display="none", which hides it everywhere the SVG is used. To hide it only while editing, use the eye in Layers.'
              className="flex items-center gap-2 text-[11px] text-vf-fg cursor-pointer"
            >
              <input
                type="checkbox"
                checked={hiddenInFile}
                onChange={(e) => onSetProperty("display", e.target.checked ? "none" : null)}
                className="accent-(--vf-accent) cursor-pointer"
              />
              Hidden in the file
            </label>
          )}
        </Section>
      )}

      {geometry.length > 0 && (
        <Section title="Geometry">
          <div className="grid grid-cols-2 gap-1.5">
            {geometry.map((name) => (
              <label key={name} className="flex items-center gap-1.5 min-w-0">
                <span className="w-10 shrink-0 text-[11px] text-vf-muted font-mono">{name}</span>
                <DraftInput
                  label={name}
                  value={node.attributes[name] ?? ""}
                  placeholder="—"
                  onCommit={(v) => onSetAttribute(name, v.trim() === "" ? null : v.trim())}
                  className="flex-1"
                />
              </label>
            ))}
          </div>
        </Section>
      )}

      <Section title="Attributes">
        <div className="flex items-center gap-1.5">
          <span className="w-24 shrink-0 text-[11px] font-mono text-vf-syn-attr">id</span>
          <DraftInput
            label="id"
            value={node.attributes.id ?? ""}
            placeholder="none"
            onCommit={(next) => onSetAttribute("id", next.trim() === "" ? null : next.trim())}
            className="flex-1"
          />
        </div>
        {listed.map(([name, value]) => (
          <div key={name} className="flex items-center gap-1.5">
            <span
              className="w-24 shrink-0 truncate text-[11px] font-mono text-vf-syn-attr"
              title={name}
            >
              {name}
            </span>
            <DraftInput
              label={name}
              value={value}
              onCommit={(v) => onSetAttribute(name, v)}
              className="flex-1"
            />
            <button
              type="button"
              title={`Remove ${name}`}
              aria-label={`Remove ${name}`}
              onClick={() => onSetAttribute(name, null)}
              className="p-1 rounded text-vf-muted hover:text-vf-danger hover:bg-vf-hover cursor-pointer"
            >
              <X className="w-3 h-3" />
            </button>
          </div>
        ))}
        <div className="flex items-center gap-1.5 pt-1">
          <input
            aria-label="New attribute name"
            placeholder="name"
            value={newName}
            spellCheck={false}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addAttribute()}
            className="w-24 shrink-0 h-6 px-1.5 rounded border border-vf-control-border bg-vf-input text-vf-fg text-[11px] font-mono focus:outline-none focus:border-vf-focus"
          />
          <input
            aria-label="New attribute value"
            placeholder="value"
            value={newValue}
            spellCheck={false}
            onChange={(e) => setNewValue(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && addAttribute()}
            className="flex-1 min-w-0 h-6 px-1.5 rounded border border-vf-control-border bg-vf-input text-vf-fg text-[11px] font-mono focus:outline-none focus:border-vf-focus"
          />
          <button
            type="button"
            title="Add attribute"
            aria-label="Add attribute"
            onClick={addAttribute}
            className="p-1 rounded text-vf-muted hover:text-vf-fg hover:bg-vf-hover cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
          </button>
        </div>
      </Section>
    </div>
  );
}

const selectClass =
  "flex-1 min-w-0 h-6 px-1 rounded border border-vf-control-border bg-vf-input text-vf-fg text-[11px] focus:outline-none focus:border-vf-focus cursor-pointer";

/** Content and font of a text element; each field is one edit. */
function TextSection({
  node,
  textContent,
  onSetText,
  onSetProperty,
}: {
  node: SvgElementNode;
  textContent: string | null;
  onSetText?: (value: string) => void;
  onSetProperty: (prop: string, value: string | null) => void;
}) {
  const weight = readProperty(node, "font-weight");
  const anchor = readProperty(node, "text-anchor");
  const italic = readProperty(node, "font-style")?.trim() === "italic";
  const optional = (v: string) => (v.trim() === "" ? null : v.trim());
  const row = (label: string, field: ReactNode) => (
    <div className="flex items-center gap-1.5">
      <span className="w-20 shrink-0 text-[11px] text-vf-muted whitespace-nowrap">{label}</span>
      {field}
    </div>
  );
  return (
    <Section title="Text">
      {node.tag === "text" &&
        (textContent !== null && onSetText ? (
          row(
            "Content",
            <DraftInput
              label="Text content"
              value={textContent}
              placeholder="empty"
              onCommit={onSetText}
              className="flex-1 font-sans"
            />,
          )
        ) : (
          <p className="text-[10px] leading-snug text-vf-subtle">
            This text is made of parts (such as &lt;tspan&gt;); edit its content in the code.
          </p>
        ))}
      {row(
        "Font",
        <>
          <DraftInput
            label="Font family"
            value={readProperty(node, "font-family") ?? ""}
            placeholder="inherited"
            list="vf-font-families"
            onCommit={(v) => onSetProperty("font-family", optional(v))}
            className="flex-1"
          />
          <datalist id="vf-font-families">
            {FONT_FAMILIES.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </>,
      )}
      {row(
        "Size",
        <DraftInput
          label="Font size"
          value={readProperty(node, "font-size") ?? ""}
          placeholder="inherited"
          onCommit={(v) => onSetProperty("font-size", optional(v))}
          className="flex-1"
        />,
      )}
      {row(
        "Weight",
        <select
          aria-label="Font weight"
          value={weight ?? ""}
          onChange={(e) => onSetProperty("font-weight", e.target.value || null)}
          className={selectClass}
        >
          <option value="">Inherited</option>
          {weight !== null && !FONT_WEIGHTS.some((w) => w.value === weight) && (
            <option value={weight}>{weight}</option>
          )}
          {FONT_WEIGHTS.map((w) => (
            <option key={w.value} value={w.value}>
              {w.label}
            </option>
          ))}
        </select>,
      )}
      {row(
        "Align",
        <select
          aria-label="Text anchor"
          value={anchor ?? ""}
          onChange={(e) => onSetProperty("text-anchor", e.target.value || null)}
          className={selectClass}
        >
          <option value="">Start (inherited)</option>
          <option value="start">Start</option>
          <option value="middle">Middle</option>
          <option value="end">End</option>
        </select>,
      )}
      <label className="flex items-center gap-2 text-[11px] text-vf-fg cursor-pointer">
        <input
          type="checkbox"
          checked={italic}
          onChange={(e) => onSetProperty("font-style", e.target.checked ? "italic" : null)}
          className="accent-(--vf-accent) cursor-pointer"
        />
        Italic
      </label>
    </Section>
  );
}
