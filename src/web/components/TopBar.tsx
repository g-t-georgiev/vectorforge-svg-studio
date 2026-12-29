import { Download } from "lucide-react";
import type { AppSection } from "../../shared/types";
import { APP_VERSION } from "../../studio/version";

interface TopBarProps {
  activeSection: AppSection;
  onSelectSection: (section: AppSection) => void;
  /** Shown when the browser offers to install the app. */
  onInstall?: () => void;
}

const NAV_ITEMS: Array<{ id: AppSection; label: string }> = [
  { id: "studio", label: "Workbench" },
  { id: "extension", label: "Extension Source" },
  { id: "architecture", label: "Architecture" },
];

export function TopBar({ activeSection, onSelectSection, onInstall }: TopBarProps) {
  return (
    <header className="h-14 shrink-0 border-b border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#0D1117] px-6 flex items-center justify-between gap-8">
      <a
        href="#workbench"
        onClick={(e) => {
          e.preventDefault();
          onSelectSection("studio");
        }}
        className="text-base font-bold tracking-tight text-slate-900 dark:text-[#E6EDF3] whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 rounded-sm"
      >
        VectorForge
        <span className="ml-2 text-xs font-normal font-mono text-slate-400 dark:text-slate-500">
          v{APP_VERSION}
        </span>
      </a>

      <nav className="flex items-center gap-6 overflow-x-auto" aria-label="Primary navigation">
        {NAV_ITEMS.map((item) => {
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectSection(item.id)}
              className={`relative py-4 text-sm font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500 ${
                active
                  ? "text-slate-950 dark:text-white"
                  : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200"
              }`}
            >
              {item.label}
              {active && (
                <span
                  aria-hidden="true"
                  className="absolute inset-x-0 bottom-0 h-0.5 bg-blue-600 dark:bg-blue-500"
                />
              )}
            </button>
          );
        })}
      </nav>

      {onInstall && (
        <button
          type="button"
          onClick={onInstall}
          title="Install VectorForge as an app (works offline, opens .svg files)"
          className="ml-auto inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-md bg-blue-600 hover:bg-blue-500 text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
        >
          <Download className="w-3.5 h-3.5" />
          Install app
        </button>
      )}
    </header>
  );
}
