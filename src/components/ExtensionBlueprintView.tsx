import { useEffect, useMemo, useState } from 'react';
import { Check, Copy, Download, FileCode2 } from 'lucide-react';
import { CLIENT_EXTENSION_FILES } from '../shared/extensionClientFiles';
import type { ExtensionFileEntry } from '../shared/types';

interface ExtensionBlueprintViewProps {
  onDownloadExtension: () => void;
  isDownloading: boolean;
}

const CATEGORY_LABELS: Record<ExtensionFileEntry['category'], string> = {
  manifest: 'Manifest',
  'extension-host': 'Extension Host (Node)',
  webview: 'Webview Client (React)',
  build: 'Build & Packaging',
  tests: 'Integration Tests',
};

export function ExtensionBlueprintView({
  onDownloadExtension,
  isDownloading,
}: ExtensionBlueprintViewProps) {
  const [files, setFiles] = useState<ExtensionFileEntry[]>(CLIENT_EXTENSION_FILES);
  const [selectedPath, setSelectedPath] = useState(CLIENT_EXTENSION_FILES[0].path);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    fetch('/api/extension-files')
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { files?: ExtensionFileEntry[] } | null) => {
        if (data?.files && data.files.length > 0) {
          setFiles(data.files);
        }
      })
      .catch(() => {
        // Fallback to Vite bundled ?raw extension files
      });
  }, []);

  const activeFile = useMemo(
    () => files.find((f) => f.path === selectedPath) ?? files[0],
    [files, selectedPath],
  );

  const lines = useMemo(() => activeFile.content.split('\n'), [activeFile.content]);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Ignore clipboard permission errors
    }
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-white dark:bg-[#0D1117]">
      {/* File Tree Sidebar */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-slate-200 dark:border-[#262C36] bg-slate-50/70 dark:bg-[#11161D] flex flex-col min-h-0">
        <div className="p-4 border-b border-slate-200 dark:border-[#262C36] flex items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              VS Code Extension Project
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              vectorforge-svg-studio · {files.length} files
            </p>
          </div>
          <button
            type="button"
            onClick={onDownloadExtension}
            disabled={isDownloading}
            title="Download full VS Code extension project as .zip"
            className="p-2 rounded border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#161B22] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1F2630] transition-colors cursor-pointer"
          >
            <Download className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-y-auto py-2">
          {(['manifest', 'extension-host', 'webview', 'build', 'tests'] as const).map((cat) => {
            const group = files.filter((f) => f.category === cat);
            if (group.length === 0) return null;
            return (
              <div key={cat} className="mb-3">
                <div className="px-4 py-1 text-[11px] font-medium text-slate-500 dark:text-slate-400">
                  {CATEGORY_LABELS[cat]}
                </div>
                {group.map((file) => {
                  const active = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => setSelectedPath(file.path)}
                      className={`w-full px-4 py-1.5 text-left text-xs font-mono flex items-center gap-2 transition-colors cursor-pointer ${
                        active
                          ? 'bg-blue-600/15 text-blue-600 dark:text-blue-400 font-medium'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/50 dark:hover:bg-[#19202A]'
                      }`}
                    >
                      <FileCode2 className="w-3.5 h-3.5 shrink-0 opacity-75" />
                      <span className="truncate">{file.path}</span>
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      </aside>

      {/* Code Viewer */}
      <div className="flex-1 min-w-0 min-h-0 flex flex-col">
        <div className="px-5 py-3 border-b border-slate-200 dark:border-[#262C36] bg-slate-50/50 dark:bg-[#161B22] flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">
              {activeFile.path}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {activeFile.summary}
            </div>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-slate-200 dark:border-[#2B323D] bg-white dark:bg-[#0D1117] text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-[#1C222B] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-emerald-500" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy File
              </>
            )}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-4 font-mono text-[13px] leading-[1.6] text-slate-800 dark:text-slate-200">
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-slate-100/60 dark:hover:bg-[#161B22]/60">
                  <td className="w-10 pr-4 text-right select-none text-slate-400 dark:text-slate-600 tabular-nums align-top">
                    {i + 1}
                  </td>
                  <td className="whitespace-pre">{line || ' '}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
