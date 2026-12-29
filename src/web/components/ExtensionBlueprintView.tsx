import { useMemo, useState } from "react";
import { Check, Copy } from "lucide-react";
import { CLIENT_EXTENSION_FILES } from "./extensionClientFiles.ts";
import type { ExtensionFileEntry } from "../../shared/types";

const CATEGORY_LABELS: Record<ExtensionFileEntry["category"], string> = {
  manifest: "Manifest",
  "extension-host": "Extension host",
  webview: "Webview",
  build: "Build",
  tests: "Tests",
  shared: "Shared with the web app",
};

const CATEGORY_ORDER = [
  "manifest",
  "extension-host",
  "shared",
  "webview",
  "build",
  "tests",
] as const;

// Read-only source browser. The sources are bundled at build time with Vite `?raw`
// imports. To get an installable extension, run `bun run build:extension` (see README).
export function ExtensionBlueprintView({
  path,
  onSelectPath,
}: {
  /** The open file; the first one when null or unknown. */
  path: string | null;
  onSelectPath: (path: string) => void;
}) {
  const files: ExtensionFileEntry[] = CLIENT_EXTENSION_FILES;
  const [copied, setCopied] = useState(false);

  const activeFile = useMemo(() => files.find((f) => f.path === path) ?? files[0], [files, path]);

  const lines = useMemo(() => activeFile.content.split("\n"), [activeFile.content]);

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
    <div className="flex-1 min-h-0 flex flex-col lg:flex-row bg-vf-surface">
      {/* File Tree Sidebar */}
      <aside className="w-full lg:w-72 shrink-0 border-b lg:border-b-0 lg:border-r border-vf-border bg-vf-chrome flex flex-col min-h-0">
        <div className="flex-1 min-h-0 overflow-y-auto py-2">
          {CATEGORY_ORDER.map((cat) => {
            const group = files.filter((f) => f.category === cat);
            if (group.length === 0) return null;
            return (
              <div key={cat} className="mb-3">
                <div className="px-4 py-1 text-[11px] font-medium text-vf-muted">
                  {CATEGORY_LABELS[cat]}
                </div>
                {group.map((file) => {
                  const active = file.path === activeFile.path;
                  return (
                    <button
                      key={file.path}
                      type="button"
                      onClick={() => onSelectPath(file.path)}
                      className={`w-full px-4 py-1.5 text-left text-xs font-mono flex items-center gap-2 transition-colors cursor-pointer ${
                        active
                          ? "bg-vf-accent/15 text-vf-accent-text font-medium"
                          : "text-vf-fg hover:bg-vf-hover"
                      }`}
                    >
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
        <div className="px-5 py-3 border-b border-vf-border bg-vf-toolbar flex flex-wrap items-center justify-between gap-4">
          <div className="min-w-0">
            <div className="font-mono text-sm font-semibold text-vf-fg">{activeFile.path}</div>
            <div className="text-xs text-vf-muted mt-0.5">{activeFile.summary}</div>
          </div>

          <button
            type="button"
            onClick={handleCopy}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded border border-vf-control-border bg-vf-input text-vf-fg hover:bg-vf-hover transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            {copied ? (
              <>
                <Check className="w-3.5 h-3.5 text-vf-success" />
                Copied
              </>
            ) : (
              <>
                <Copy className="w-3.5 h-3.5" />
                Copy file
              </>
            )}
          </button>
        </div>

        <div className="flex-1 min-h-0 overflow-auto p-4 font-mono text-[13px] leading-[1.6] text-vf-fg">
          <table className="w-full border-collapse">
            <tbody>
              {lines.map((line, i) => (
                <tr key={i} className="hover:bg-vf-hover">
                  <td className="w-10 pr-4 text-right select-none text-vf-subtle tabular-nums align-top">
                    {i + 1}
                  </td>
                  <td className="whitespace-pre">{line || " "}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
