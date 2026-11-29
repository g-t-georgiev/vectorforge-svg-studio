import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Code2,
  Columns2,
  Eye,
  FilePlus2,
  GitCompareArrows,
  Moon,
  PanelRightClose,
  PanelRightOpen,
  Sun,
  Upload,
} from 'lucide-react';
import { ArchitectureGuideView } from './components/ArchitectureGuideView';
import { DiffViewerPane } from './components/DiffViewerPane';
import { ExtensionBlueprintView } from './components/ExtensionBlueprintView';
import { OptimizerInspector } from './components/OptimizerInspector';
import { SvgPreviewCanvas } from './components/SvgPreviewCanvas';
import { TopBar } from './components/TopBar';
import { XmlCodeEditor } from './components/XmlCodeEditor';
import { CLIENT_EXTENSION_FILES } from './shared/extensionClientFiles';
import { SAMPLE_SVGS } from './shared/sampleSvgs';
import { formatSvgXml, optimizeSvg } from './shared/svgOptimizer';
import {
  DEFAULT_OPTIMIZATION_OPTIONS,
  type AppSection,
  type EditorLayoutMode,
  type OptimizationOptions,
  type OptimizationResponse,
} from './shared/types';
import { buildZipArchive } from './shared/zipBuilder';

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

export default function App() {
  const [section, setSection] = useState<AppSection>('studio');
  const [tabs, setTabs] = useState<WorkspaceTab[]>(INITIAL_TABS);
  const [activeTabId, setActiveTabId] = useState<string>(INITIAL_TABS[0].id);
  const [layoutMode, setLayoutMode] = useState<EditorLayoutMode>('split');
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [isDark, setIsDark] = useState(true);
  const [options, setOptions] = useState<OptimizationOptions>(DEFAULT_OPTIMIZATION_OPTIONS);
  const [splitPercent, setSplitPercent] = useState(48);
  const [isDraggingSplit, setIsDraggingSplit] = useState(false);
  const [isDraggingFile, setIsDraggingFile] = useState(false);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [undoSnapshot, setUndoSnapshot] = useState<{ tabId: string; svg: string } | null>(null);
  const [isDownloadingZip, setIsDownloadingZip] = useState(false);
  const [serverSyncResult, setServerSyncResult] = useState<OptimizationResponse | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const splitContainerRef = useRef<HTMLDivElement>(null);

  const activeTab = useMemo(
    () => tabs.find((t) => t.id === activeTabId) ?? tabs[0],
    [tabs, activeTabId],
  );

  // Sync Tailwind dark mode class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // Immediate local AST optimization + metrics for 0ms typing latency
  const localAnalysis = useMemo(
    () => optimizeSvg(activeTab.svg, options),
    [activeTab.svg, options],
  );

  // Synchronize with Express backend /api/optimize cleanly on settle
  useEffect(() => {
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch('/api/optimize', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ svg: activeTab.svg, options }),
        });
        if (res.ok) {
          const data: OptimizationResponse = await res.json();
          setServerSyncResult(data);
        }
      } catch {
        // Local AST engine keeps workbench responsive if offline
      }
    }, 180);

    return () => window.clearTimeout(timer);
  }, [activeTab.svg, options]);

  const effectiveAnalysis =
    serverSyncResult && serverSyncResult.originalSvg === activeTab.svg
      ? serverSyncResult
      : localAnalysis;

  const updateActiveSvg = useCallback(
    (nextSvg: string) => {
      setTabs((prev) => prev.map((t) => (t.id === activeTab.id ? { ...t, svg: nextSvg } : t)));
    },
    [activeTab.id],
  );

  const handleFormatXml = async () => {
    try {
      const res = await fetch('/api/format', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ svg: activeTab.svg, indent: 2 }),
      });
      if (res.ok) {
        const data: { formatted: string } = await res.json();
        updateActiveSvg(data.formatted);
        return;
      }
    } catch {
      // Fallback to local formatter
    }
    updateActiveSvg(formatSvgXml(activeTab.svg, 2));
  };

  const handleApplyOptimization = () => {
    if (!effectiveAnalysis.originalMetrics.valid) return;
    if (effectiveAnalysis.optimizedSvg === activeTab.svg) return;
    setUndoSnapshot({ tabId: activeTab.id, svg: activeTab.svg });
    updateActiveSvg(effectiveAnalysis.optimizedSvg);
  };

  const handleRevertOptimization = () => {
    if (!undoSnapshot || undoSnapshot.tabId !== activeTab.id) return;
    updateActiveSvg(undoSnapshot.svg);
    setUndoSnapshot(null);
  };

  const loadSvgFile = async (file: File) => {
    const text = await file.text();
    const id = `file-${Date.now()}`;
    const nextTab: WorkspaceTab = {
      id,
      filename: file.name || 'imported.svg',
      svg: text,
      initialSvg: text,
    };
    setTabs((prev) => [...prev, nextTab]);
    setActiveTabId(id);
    setSection('studio');
  };

  const handleCreateBlankSvg = () => {
    const id = `new-${Date.now()}`;
    const starter = `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="160" viewBox="0 0 160 160" fill="none">\n  <rect x="20" y="20" width="120" height="120" rx="20" fill="#1E293B" stroke="#3B82F6" stroke-width="4" />\n  <circle cx="80" cy="80" r="28" fill="#60A5FA" />\n</svg>`;
    const nextTab: WorkspaceTab = {
      id,
      filename: `untitled-${tabs.length + 1}.svg`,
      svg: starter,
      initialSvg: starter,
    };
    setTabs((prev) => [...prev, nextTab]);
    setActiveTabId(id);
  };

  const handleDownloadExtension = async () => {
    setIsDownloadingZip(true);
    try {
      const res = await fetch('/api/export-extension.zip');
      if (res.ok) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = 'vectorforge-svg-studio.zip';
        a.click();
        URL.revokeObjectURL(url);
        return;
      }
      throw new Error('Server ZIP export unavailable');
    } catch {
      const files = CLIENT_EXTENSION_FILES.map((f) => ({
        path: `vectorforge-svg-studio/${f.path}`,
        content: f.content,
      }));
      const zipBytes = buildZipArchive(files);
      const blob = new Blob([zipBytes.buffer as ArrayBuffer], { type: 'application/zip' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = 'vectorforge-svg-studio.zip';
      a.click();
      URL.revokeObjectURL(url);
    } finally {
      setIsDownloadingZip(false);
    }
  };

  // Resizable split drag handling
  useEffect(() => {
    if (!isDraggingSplit) return;
    const onMove = (e: MouseEvent) => {
      const container = splitContainerRef.current;
      if (!container) return;
      const rect = container.getBoundingClientRect();
      const raw = ((e.clientX - rect.left) / rect.width) * 100;
      setSplitPercent(Math.min(72, Math.max(28, raw)));
    };
    const onUp = () => setIsDraggingSplit(false);

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [isDraggingSplit]);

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
        if (file && (file.name.endsWith('.svg') || file.type === 'image/svg+xml')) {
          void loadSvgFile(file);
        }
      }}
    >
      <TopBar
        activeSection={section}
        onSelectSection={setSection}
        onDownloadExtension={handleDownloadExtension}
        isDownloading={isDownloadingZip}
      />

      {section === 'studio' && (
        <div className="flex-1 min-h-0 flex flex-col">
          {/* VS Code Editor Tab Strip & Workspace Mode Toolbar */}
          <div className="h-11 shrink-0 border-b border-slate-200 dark:border-[#262C36] bg-slate-100/80 dark:bg-[#11161D] px-3 flex items-center justify-between gap-4 overflow-x-auto">
            {/* Left: Open SVG Document Tabs */}
            <div className="flex items-center gap-1 min-w-0">
              {tabs.map((tab) => {
                const isActive = tab.id === activeTab.id;
                const isDirty = tab.svg !== tab.initialSvg;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => {
                      setActiveTabId(tab.id);
                      setHighlightedLine(null);
                    }}
                    className={`h-8 px-3 rounded-t text-xs font-mono flex items-center gap-2 border transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                      isActive
                        ? 'bg-white dark:bg-[#0D1117] border-slate-200 dark:border-[#262C36] border-b-transparent text-slate-900 dark:text-white font-medium'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 hover:bg-slate-200/50 dark:hover:bg-[#161B22]'
                    }`}
                  >
                    <span className="truncate max-w-[140px]">{tab.filename}</span>
                    {isDirty && (
                      <span className="text-[10px] text-amber-600 dark:text-amber-400 font-sans">
                        Modified
                      </span>
                    )}
                  </button>
                );
              })}

              <button
                type="button"
                onClick={handleCreateBlankSvg}
                title="New SVG file"
                className="p-1.5 ml-1 text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white rounded hover:bg-slate-200/60 dark:hover:bg-[#1C222B] cursor-pointer shrink-0"
              >
                <FilePlus2 className="w-3.5 h-3.5" />
              </button>

              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 ml-1 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-[#1C222B] rounded transition-colors whitespace-nowrap shrink-0 cursor-pointer"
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
                  e.target.value = '';
                }}
              />
            </div>

            {/* Right: Layout Mode Switcher + Theme + Inspector Toggle */}
            <div className="flex items-center gap-2 shrink-0">
              <div
                className="flex items-center p-0.5 rounded-md border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#0D1117]"
                role="tablist"
                aria-label="Editor layout mode"
              >
                {(
                  [
                    { id: 'split', label: 'Split', icon: Columns2 },
                    { id: 'code', label: 'Code', icon: Code2 },
                    { id: 'preview', label: 'Preview', icon: Eye },
                    { id: 'diff', label: 'Diff', icon: GitCompareArrows },
                  ] as const
                ).map((mode) => {
                  const Icon = mode.icon;
                  const active = layoutMode === mode.id;
                  return (
                    <button
                      key={mode.id}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => setLayoutMode(mode.id)}
                      className={`inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-sm transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                        active
                          ? 'bg-blue-600 text-white'
                          : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5" />
                      {mode.label}
                    </button>
                  );
                })}
              </div>

              <button
                type="button"
                onClick={() => setIsDark((d) => !d)}
                aria-label={isDark ? 'Switch to light theme' : 'Switch to dark theme'}
                className="p-1.5 rounded border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#0D1117] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-[#1C222B] transition-colors cursor-pointer"
              >
                {isDark ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
              </button>

              <button
                type="button"
                onClick={() => setInspectorOpen((o) => !o)}
                aria-label={inspectorOpen ? 'Hide optimizer panel' : 'Show optimizer panel'}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C222B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                {inspectorOpen ? (
                  <PanelRightClose className="w-3.5 h-3.5" />
                ) : (
                  <PanelRightOpen className="w-3.5 h-3.5" />
                )}
                Inspector
              </button>
            </div>
          </div>

          {/* Main Workspace Area */}
          <div className="flex-1 min-h-0 flex flex-col lg:flex-row overflow-hidden">
            {/* Primary Editor / Preview / Diff Container */}
            <div
              ref={splitContainerRef}
              className="flex-1 min-w-0 min-h-0 flex flex-col md:flex-row overflow-hidden"
            >
              {layoutMode === 'split' && (
                <>
                  <div
                    style={{ width: `${splitPercent}%` }}
                    className="hidden md:flex flex-col min-w-0 h-full"
                  >
                    <XmlCodeEditor
                      value={activeTab.svg}
                      onChange={updateActiveSvg}
                      validationError={effectiveAnalysis.originalMetrics.error}
                      onFormat={handleFormatXml}
                      highlightedLine={highlightedLine}
                    />
                  </div>

                  {/* Mobile stacked code pane */}
                  <div className="flex md:hidden flex-col h-1/2 min-h-0 border-b border-slate-200 dark:border-[#262C36]">
                    <XmlCodeEditor
                      value={activeTab.svg}
                      onChange={updateActiveSvg}
                      validationError={effectiveAnalysis.originalMetrics.error}
                      onFormat={handleFormatXml}
                      highlightedLine={highlightedLine}
                    />
                  </div>

                  {/* Resizable Sash */}
                  <div
                    role="separator"
                    aria-orientation="vertical"
                    aria-label="Resize XML editor and preview panes"
                    onMouseDown={() => setIsDraggingSplit(true)}
                    className={`hidden md:block w-1 shrink-0 cursor-col-resize transition-colors ${
                      isDraggingSplit
                        ? 'bg-blue-500'
                        : 'bg-slate-200 dark:bg-[#262C36] hover:bg-blue-500/70'
                    }`}
                  />

                  <div className="flex-1 min-w-0 h-1/2 md:h-full">
                    <SvgPreviewCanvas
                      svg={activeTab.svg}
                      filename={activeTab.filename}
                      metrics={effectiveAnalysis.originalMetrics}
                    />
                  </div>
                </>
              )}

              {layoutMode === 'code' && (
                <div className="flex-1 min-w-0 h-full">
                  <XmlCodeEditor
                    value={activeTab.svg}
                    onChange={updateActiveSvg}
                    validationError={effectiveAnalysis.originalMetrics.error}
                    onFormat={handleFormatXml}
                    highlightedLine={highlightedLine}
                  />
                </div>
              )}

              {layoutMode === 'preview' && (
                <div className="flex-1 min-w-0 h-full">
                  <SvgPreviewCanvas
                    svg={activeTab.svg}
                    filename={activeTab.filename}
                    metrics={effectiveAnalysis.originalMetrics}
                  />
                </div>
              )}

              {layoutMode === 'diff' && (
                <div className="flex-1 min-w-0 h-full">
                  <DiffViewerPane
                    originalSvg={activeTab.svg}
                    optimizedSvg={effectiveAnalysis.optimizedSvg}
                    originalMetrics={effectiveAnalysis.originalMetrics}
                    optimizedMetrics={effectiveAnalysis.optimizedMetrics}
                    onApplyOptimized={handleApplyOptimization}
                  />
                </div>
              )}
            </div>

            {/* Docked Optimization & Elements Inspector */}
            {inspectorOpen && (
              <OptimizerInspector
                options={options}
                onChangeOptions={setOptions}
                passes={effectiveAnalysis.passes}
                originalMetrics={effectiveAnalysis.originalMetrics}
                optimizedMetrics={effectiveAnalysis.optimizedMetrics}
                canApply={
                  effectiveAnalysis.originalMetrics.valid &&
                  effectiveAnalysis.optimizedSvg !== activeTab.svg
                }
                canRevert={undoSnapshot?.tabId === activeTab.id}
                onApply={handleApplyOptimization}
                onRevert={handleRevertOptimization}
                tree={effectiveAnalysis.tree}
                onSelectElementLine={(line) => {
                  setHighlightedLine(line);
                  if (layoutMode === 'preview') setLayoutMode('split');
                }}
              />
            )}
          </div>
        </div>
      )}

      {section === 'extension' && (
        <ExtensionBlueprintView
          onDownloadExtension={handleDownloadExtension}
          isDownloading={isDownloadingZip}
        />
      )}

      {section === 'architecture' && <ArchitectureGuideView />}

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
