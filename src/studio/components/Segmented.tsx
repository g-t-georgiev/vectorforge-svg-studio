import type { ComponentType } from "react";

export interface Segment<T extends string> {
  id: T;
  label: string;
  icon?: ComponentType<{ className?: string }>;
}

/**
 * One choice out of a few, side by side: the layout, the inspector's tabs, the canvas
 * background, the optimizer's presets. `value` is null when none of them applies.
 */
export function Segmented<T extends string>({
  label,
  items,
  value,
  onChange,
  tabs = false,
  stretch = false,
  labelClassName = "",
}: {
  /** What the choice is about, for assistive technology. */
  label: string;
  items: readonly Segment<T>[];
  value: T | null;
  onChange: (id: T) => void;
  /** The segments switch views (tabs) rather than set an option. */
  tabs?: boolean;
  /** Fill the width, in equal parts. */
  stretch?: boolean;
  /** Hides the labels in a narrow container when every item has an icon. */
  labelClassName?: string;
}) {
  return (
    <div
      role={tabs ? "tablist" : "group"}
      aria-label={label}
      className={`flex items-center gap-0.5 p-0.5 rounded bg-vf-segment ${stretch ? "w-full" : "shrink-0"}`}
    >
      {items.map(({ id, label: text, icon: Icon }) => {
        const active = value === id;
        return (
          <button
            key={id}
            type="button"
            {...(tabs ? { role: "tab", "aria-selected": active } : { "aria-pressed": active })}
            title={Icon ? text : undefined}
            onClick={() => onChange(id)}
            className={`inline-flex items-center justify-center gap-1.5 px-2 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap cursor-pointer ${
              stretch ? "flex-1" : "shrink-0"
            } ${
              active
                ? "bg-vf-segment-active text-vf-fg shadow-xs outline outline-(--vf-segment-outline) -outline-offset-1"
                : "text-vf-muted hover:text-vf-fg"
            }`}
          >
            {Icon && <Icon className="w-3.5 h-3.5" />}
            <span className={labelClassName}>{text}</span>
          </button>
        );
      })}
    </div>
  );
}
