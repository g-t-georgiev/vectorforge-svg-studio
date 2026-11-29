import { ArrowRight, Code2, Cpu, LayoutPanelLeft, ShieldCheck } from 'lucide-react';

export function ArchitectureGuideView() {
  return (
    <div className="flex-1 min-h-0 overflow-y-auto bg-slate-50 dark:bg-[#0D1117]">
      <div className="max-w-5xl mx-auto px-6 py-10 space-y-10">
        {/* Intro */}
        <section className="space-y-3 border-b border-slate-200 dark:border-[#262C36] pb-8">
          <h1 className="text-2xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
            VS Code Custom Editor Architecture & Stack Guide
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400 max-w-3xl leading-relaxed">
            How to replace the manual{' '}
            <code className="font-mono text-xs px-1 py-0.5 rounded bg-slate-200/70 dark:bg-[#1C222B]">
              .xml
            </code>{' '}
            rename workflow with a native VS Code CustomTextEditor, and how the Extension Host
            backend pairs with a sandboxed React Webview.
          </p>
        </section>

        {/* 1. UX Recommendation */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <LayoutPanelLeft className="w-4 h-4 text-blue-500" />
            <h2>01. Recommended UX: Unified CustomTextEditor + Markdown-Style Quick Switch</h2>
          </div>

          <div className="grid md:grid-cols-3 gap-4">
            <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#11161D] space-y-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Split View by Default
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Registering <code className="font-mono">CustomTextEditorProvider</code> for{' '}
                <code className="font-mono">*.svg</code> binds directly to VS Code&apos;s underlying{' '}
                <code className="font-mono">TextDocument</code>. Edits in the XML pane update the
                live canvas immediately with zero temporary files.
              </p>
            </div>

            <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#11161D] space-y-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Markdown-Style Title Action
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Adding <code className="font-mono">editor/title</code> icons scoped to{' '}
                <code className="font-mono">resourceExtname == .svg</code> lets you toggle between
                Split Studio and VS Code&apos;s native text editor in one click without changing
                your file extension.
              </p>
            </div>

            <div className="p-5 rounded-lg border border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#11161D] space-y-2">
              <div className="text-sm font-semibold text-slate-900 dark:text-white">
                Integrated Optimization Diff
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                Instead of external CLI tools, an inline Diff mode lets you inspect XML line changes
                and byte savings side-by-side with the rendered graphic before applying a{' '}
                <code className="font-mono">WorkspaceEdit</code>.
              </p>
            </div>
          </div>
        </section>

        {/* 2. Stack Classification */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Cpu className="w-4 h-4 text-blue-500" />
            <h2>02. Classifying the Architecture: Extension Host + Sandboxed Webview</h2>
          </div>

          <div className="p-6 rounded-lg border border-slate-200 dark:border-[#262C36] bg-white dark:bg-[#11161D] space-y-4">
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              A VS Code extension is a split-process architecture. Server-rendered frameworks
              (Next.js App Router / SSR) do not fit webviews: VS Code renders them inside isolated{' '}
              <code className="font-mono">vscode-webview://</code> iframes with no HTTP server or
              SSR runtime behind the panel, so the webview UI is a static client bundle.
            </p>

            <div className="grid md:grid-cols-[1fr_auto_1fr] items-center gap-4 pt-2">
              <div className="p-4 rounded border border-slate-200 dark:border-[#262C36] bg-slate-50 dark:bg-[#0D1117] space-y-1.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Backend: Extension Host (Node.js)
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Reads <code className="font-mono">vscode.TextDocument</code>, runs pure TypeScript
                  SVG AST optimization passes, persists{' '}
                  <code className="font-mono">WorkspaceEdit</code> changes, and enforces workspace
                  settings.
                </p>
              </div>

              <div className="flex items-center justify-center text-slate-400">
                <ArrowRight className="w-5 h-5 rotate-90 md:rotate-0" />
              </div>

              <div className="p-4 rounded border border-slate-200 dark:border-[#262C36] bg-slate-50 dark:bg-[#0D1117] space-y-1.5">
                <div className="text-xs font-semibold text-slate-900 dark:text-white">
                  Frontend: Webview Client (React + Tailwind)
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                  Single-bundle client app communicating exclusively via typed{' '}
                  <code className="font-mono">postMessage</code> unions, locked down by a{' '}
                  <code className="font-mono">Content-Security-Policy</code> meta tag with a
                  per-render <code className="font-mono">nonce</code>.
                </p>
              </div>
            </div>
          </div>
        </section>

        {/* 3. Tooling & Verification */}
        <section className="space-y-4">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-blue-500" />
            <h2>03. Recommended Stack & VS Code Compliance Checklist</h2>
          </div>

          <div className="border border-slate-200 dark:border-[#262C36] rounded-lg overflow-hidden bg-white dark:bg-[#11161D]">
            <table className="w-full text-left text-xs border-collapse">
              <thead className="bg-slate-50 dark:bg-[#161B22] border-b border-slate-200 dark:border-[#262C36] text-slate-600 dark:text-slate-300">
                <tr>
                  <th className="py-2.5 px-4 font-semibold">Layer</th>
                  <th className="py-2.5 px-4 font-semibold">Tooling</th>
                  <th className="py-2.5 px-4 font-semibold">Purpose</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-[#262C36] text-slate-700 dark:text-slate-300">
                <tr>
                  <td className="py-2.5 px-4 font-medium">Runtime & Bundler</td>
                  <td className="py-2.5 px-4 font-mono">Bun + Vite+</td>
                  <td className="py-2.5 px-4">
                    Single-file CJS Extension Host bundle (
                    <code className="font-mono">neverBundle: [&apos;vscode&apos;]</code>) via{' '}
                    <code className="font-mono">vite-plus/pack</code> + Vite+ Webview bundle.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Webview UI</td>
                  <td className="py-2.5 px-4 font-mono">TypeScript + React + Tailwind</td>
                  <td className="py-2.5 px-4">
                    Zero-latency SVG canvas, XML editor, element inspector, and VS Code theme
                    synchronization.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Unit Tests</td>
                  <td className="py-2.5 px-4 font-mono">Vitest (vp test)</td>
                  <td className="py-2.5 px-4">
                    Tests the pure TypeScript optimizer and other modules that do not import{' '}
                    <code className="font-mono">vscode</code>.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Packaging</td>
                  <td className="py-2.5 px-4 font-mono">@vscode/vsce</td>
                  <td className="py-2.5 px-4">
                    Validates the manifest, applies <code className="font-mono">.vscodeignore</code>{' '}
                    and writes the <code className="font-mono">.vsix</code>; install with{' '}
                    <code className="font-mono">code --install-extension</code>.
                  </td>
                </tr>
                <tr>
                  <td className="py-2.5 px-4 font-medium">Host Integration Tests</td>
                  <td className="py-2.5 px-4 font-mono">
                    @vscode/test-cli + @vscode/test-electron
                  </td>
                  <td className="py-2.5 px-4">
                    Mocha suite run by <code className="font-mono">vscode-test</code> inside a
                    downloaded VS Code: command registration, custom editor and optimization.
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        {/* 4. Security & Sync Pattern */}
        <section className="space-y-3 pb-6">
          <div className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white">
            <Code2 className="w-4 h-4 text-blue-500" />
            <h2>04. Echo-Loop Prevention Pattern</h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            When syncing <code className="font-mono">TextDocument</code> and webview state in both
            directions, apply webview edits through an ordered queue that only writes the newest
            pending text, and remember the exact text last written. In{' '}
            <code className="font-mono">onDidChangeTextDocument</code>, skip changes whose content
            equals that text (your own echo) and forward everything else (undo, git, other editors).
            A boolean <code className="font-mono">isApplying</code> flag is not enough: overlapping{' '}
            <code className="font-mono">applyEdit</code> calls clear it early, and the stale echo
            resets the user&apos;s cursor.
          </p>
        </section>
      </div>
    </div>
  );
}
