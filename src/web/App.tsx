import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, Moon, Sun, Upload } from "lucide-react";
import { ArchitectureGuideView } from "./components/ArchitectureGuideView";
import { ExtensionBlueprintView } from "./components/ExtensionBlueprintView";
import { TopBar } from "./components/TopBar";
import { useInstallPrompt, useLaunchedFiles } from "./pwa/pwa";
import { SAMPLE_SVGS } from "../shared/sampleSvgs";
import { applyTextChanges, type TextChange } from "../shared/textChanges";
import type { AppSection } from "../shared/types";
import { StudioHostContext, webStudioHost } from "../studio/host";
import { StudioShell } from "../studio/StudioShell";

interface WorkspaceTab {
  id: string;
  filename: string;
  svg: string;
  initialSvg: string;
}

const INITIAL_TABS: WorkspaceTab[] = SAMPLE_SVGS.map((s) => ({
  id: s.id,
  filename: s.filename,
  svg: s.svg,
  initialSvg: s.svg,
}));

const BLANK_SVG = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none">\n  <rect x="20" y="20" width="120" height="120" rx="20" fill="#1E293B" stroke="#3B82F6" stroke-width="4" />\n  <circle cx="80" cy="80" r="28" fill="#60A5FA" />\n</svg>`;

export default function App() {
  const [section, setSection] = useState<AppSection>("studio");
  const [tabs, setTabs] = useState<WorkspaceTab[]>(INITIAL_TABS);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_TABS[0].id);
  const [isDark, setIsDark] = useState(true);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  // Sync Tailwind dark mode class on <html>; the studio tokens switch with it.
  useEffect(() => {
    document.documentElement.classList.toggle("dark", isDark);
  }, [isDark]);

  const editActiveSvg = useCallback(
    (changes: readonly TextChange[]) => {
      setTabs((prev) =>
        prev.map((t) =>
          t.id === activeTab.id ? { ...t, svg: applyTextChanges(t.svg, changes) } : t,
        ),
      );
    },
    [activeTab.id],
  );

  const openTab = (filename: string, svg: string, idPrefix: string) => {
    const id = `${idPrefix}-${Date.now()}`;
    setTabs((prev) => [...prev, { id, filename, svg, initialSvg: svg }]);
    setActiveTabId(id);
    setSection("studio");
  };

  const loadSvgFile = async (file: File) => {
    openTab(file.name || "imported.svg", await file.text(), "file");
  };

  // Installed app: .svg files opened with VectorForge from the operating system.
  useLaunchedFiles((file) => void loadSvgFile(file));
  const installPrompt = useInstallPrompt();

  const documentTabs = (
    <>
      {tabs.map((tab) => {
        const isActive = tab.id === activeTab.id;
        const isDirty = tab.svg !== tab.initialSvg;
        return (
          <button
            key={tab.id}
            type="button"
            onClick={() => setActiveTabId(tab.id)}
            className={`h-8 px-3 rounded-t text-xs font-mono flex items-center gap-2 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              isActive
                ? "bg-vf-surface border-vf-border border-b-transparent text-vf-fg font-medium"
                : "border-transparent text-vf-muted hover:text-vf-fg hover:bg-vf-hover"
            }`}
          >
            <span className="truncate max-w-[140px]">{tab.filename}</span>
            {isDirty && <span className="text-[10px] text-vf-warning font-sans">Modified</span>}
          </button>
        );
      })}

      <button
        type="button"
        onClick={() => openTab(`untitled-${tabs.length + 1}.svg`, BLANK_SVG, "new")}
        title="New SVG file"
        className="p-1.5 ml-1 text-vf-muted hover:text-vf-fg rounded hover:bg-vf-hover cursor-pointer shrink-0"
      >
        <FilePlus2 className="w-3.5 h-3.5" />
      </button>

      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 ml-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <Upload className="w-3.5 h-3.5" />
        Open .svg
      </button>
      <input
        ref={fileInputRef}
        type="file"
        accept=".svg,image/svg+xml"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file) void loadSvgFile(file);
          e.target.value = "";
        }}
      />
    </>
  );

  const themeToggle = (
    <button
      type="button"
      onClick={() => setIsDark((d) => !d)}
      aria-label={isDark ? "Switch to light theme" : "Switch to dark theme"}
      className="p-1.5 rounded border border-vf-control-border bg-vf-input text-vf-muted hover:bg-vf-hover transition-colors cursor-pointer"
    >
      {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
    </button>
  );

  return (
    <div
      className="h-screen w-screen overflow-hidden flex flex-col bg-slate-50 dark:bg-[#0D1117] text-slate-900 dark:text-[#E6EDF3]"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDraggingFile(true);
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget as Node)) return;
        setIsDraggingFile(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setIsDraggingFile(false);
        const file = e.dataTransfer.files?.[0];
        if (file && (file.name.endsWith(".svg") || file.type === "image/svg+xml")) {
          void loadSvgFile(file);
        }
      }}
    >
      <TopBar
        activeSection={section}
        onSelectSection={setSection}
        onInstall={installPrompt ? () => void installPrompt.install() : undefined}
      />

      {section === "studio" && (
        <StudioHostContext.Provider value={webStudioHost}>
          <StudioShell
            variant="full"
            documentKey={activeTab.id}
            filename={activeTab.filename}
            text={activeTab.svg}
            onEdit={editActiveSvg}
            toolbarStart={documentTabs}
            toolbarEnd={themeToggle}
          />
        </StudioHostContext.Provider>
      )}

      {section === "extension" && <ExtensionBlueprintView />}

      {section === "architecture" && <ArchitectureGuideView />}

      {/* Drag & Drop File Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-blue-950/60 backdrop-blur-xs flex items-center justify-center pointer-events-none">
          <div className="px-8 py-6 rounded-lg border border-blue-400/50 bg-[#0D1117] text-white text-center shadow-xl">
            <p className="text-base font-semibold">Drop .svg file to open in Workbench</p>
            <p className="text-xs text-slate-400 mt-1">
              Opens immediately in Split Preview & XML Editor
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
