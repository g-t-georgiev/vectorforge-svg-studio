import type { MouseEvent } from "react";
import { Download } from "lucide-react";
import type { AppSection } from "../../shared/types";
import { APP_VERSION } from "../../studio/version";

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  /** Shown when the browser offers to install the app. */
  onInstall?: () => void;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string; href: string }> = [
  { id: "studio", label: "Workbench", href: "?" },
  { id: "extension", label: "Extension Source", href: "?page=source" },
];

export function TopBar({ activeSection, onSelectSection, onInstall }: TopBarProps) {
  /** Plain clicks switch in place; the rest (new tab, copy link) is the browser's. */
  const follow = (section: AppSection) => (e: MouseEvent) => {
    if (e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    onSelectSection(section);
  };
  return (
    <header className="h-14 shrink-0 border-b border-vf-border bg-vf-surface px-6 flex items-center justify-between gap-8">
      <a
        href="?"
        onClick={follow("studio")}
        className="text-base font-bold tracking-tight text-vf-fg whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vf-focus rounded-sm"
      >
        VectorForge
        <span className="ml-2 text-xs font-normal font-mono text-vf-subtle">v{APP_VERSION}</span>
      </a>

      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <a
              key={item.id}
              href={item.href}
              aria-current={active ? "page" : undefined}
              onClick={follow(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vf-focus ${
                active ? "text-vf-fg" : "text-vf-muted hover:text-vf-fg"
              }`}
            >
              {item.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-vf-accent"
                />
              )}
            </a>
          );
        })}
      </nav>

      {onInstall && (
        <button
          type="button"
          onClick={onInstall}
          title="Works offline and opens .svg files"
          className="ml-auto inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-vf-control-border bg-vf-input text-vf-fg hover:bg-vf-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vf-focus"
        >
          <Download className="w-3.5 h-3.5" />
          Install app
        </button>
      )}
    </header>
  );
}
