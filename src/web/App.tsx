import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { FilePlus2, Moon, Sun, Upload } from "lucide-react";
import { ExtensionBlueprintView } from "./components/ExtensionBlueprintView";
import { TopBar } from "./components/TopBar";
import { readViewUrl, viewUrlSearch } from "./viewUrl";
import { useInstallPrompt, useLaunchedFiles } from "./pwa/pwa";
import { SAMPLE_SVGS } from "../shared/sampleSvgs";
import { applyTextChanges, type TextChange } from "../shared/textChanges";
import type { AppSection } from "../shared/types";
import type { InspectorTab } from "../studio/components/Inspector";
import { StudioHostContext, webStudioHost } from "../studio/host";
import { StudioShell, type StudioUiState } from "../studio/StudioShell";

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

/** Whether the inspector starts open (StudioShell docks it from this width). */
const inspectorStartsOpen = window.innerWidth >= 900;

/** The inspector in the URL, or null when it is as a new visit would show it. */
function panelInUrl(open: boolean | undefined, tab: InspectorTab = "layers") {
  if (open === undefined) return null;
  if (!open) return inspectorStartsOpen ? "none" : null;
  return tab === "layers" && inspectorStartsOpen ? null : tab;
}

export default function App() {
  const [opened] = useState(() => readViewUrl(window.location.search));
  const [section, setSection] = useState<AppSection>(opened.page);
  const [sourcePath, setSourcePath] = useState(opened.path);
  const [tabs, setTabs] = useState<WorkspaceTab[]>(INITIAL_TABS);
  const [activeTabId, setActiveTabId] = useState<string>(
    () => (INITIAL_TABS.find((t) => t.filename === opened.file) ?? INITIAL_TABS[0]).id,
  );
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

  // The studio's layout, kept while another page is open (which unmounts the studio).
  const [uiState, setUiState] = useState<Partial<StudioUiState>>(() => ({
    layoutMode: opened.layout ?? undefined,
    inspectorOpen: opened.panel ? opened.panel !== "none" : undefined,
    inspectorTab: opened.panel && opened.panel !== "none" ? opened.panel : undefined,
  }));

  // The URL follows the view. Switching pages adds a history entry (see selectSection).
  const { layoutMode, inspectorOpen, inspectorTab } = uiState;
  const sample = INITIAL_TABS.find((t) => t.id === activeTab.id);
  const search = viewUrlSearch({
    page: section,
    path: sourcePath,
    file: sample && sample !== INITIAL_TABS[0] ? sample.filename : null,
    layout: layoutMode ?? null,
    panel: panelInUrl(inspectorOpen, inspectorTab),
  });
  useEffect(() => {
    if (search !== (window.location.search || "?")) window.history.replaceState(null, "", search);
  }, [search]);
  useEffect(() => {
    const onBack = () => {
      const view = readViewUrl(window.location.search);
      setSection(view.page);
      if (view.page === "extension") setSourcePath(view.path);
    };
    window.addEventListener("popstate", onBack);
    return () => window.removeEventListener("popstate", onBack);
  }, []);
  const selectSection = (next: AppSection) => {
    if (next === section) return;
    window.history.pushState(null, "", window.location.search || "?");
    setSection(next);
  };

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
        className="inline-flex items-center gap-1.5 px-2.5 py-1 ml-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
      >
        <FilePlus2 className="w-3.5 h-3.5" />
        New
      </button>

      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium text-vf-fg hover:bg-vf-hover rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
      className="h-screen w-screen overflow-hidden flex flex-col bg-vf-app text-vf-fg"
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
        onSelectSection={selectSection}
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
            initialUiState={uiState}
            onUiStateChange={setUiState}
            toolbarStart={documentTabs}
            toolbarEnd={themeToggle}
          />
        </StudioHostContext.Provider>
      )}

      {section === "extension" && (
        <ExtensionBlueprintView path={sourcePath} onSelectPath={setSourcePath} />
      )}

      {/* Drag & Drop File Overlay */}
      {isDraggingFile && (
        <div className="fixed inset-0 z-50 bg-vf-app/80 flex items-center justify-center pointer-events-none">
          <p className="px-8 py-6 rounded-lg border border-vf-border bg-vf-surface text-base font-semibold">
            Drop the .svg file to open it
          </p>
        </div>
      )}
    </div>
  );
}
