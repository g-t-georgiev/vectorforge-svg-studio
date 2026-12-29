/**
 * What the web app shows, kept in the URL so a view can be bookmarked and shared:
 *
 *   ?page=source&path=extension/src/extension.ts   the extension's source, at a file
 *   ?file=compass-glyph.svg&view=diff&panel=optimize   a sample, a layout, an inspector tab
 *
 * Defaults are left out. Opened files are never named: a link cannot carry them.
 */
import type { AppSection, EditorLayoutMode } from "../shared/types";
import type { InspectorTab } from "../studio/components/Inspector";

export interface ViewUrl {
  page: AppSection;
  /** The file shown on the source page. */
  path: string | null;
  /** The sample shown in the workbench, by file name. */
  file: string | null;
  layout: EditorLayoutMode | null;
  /** The inspector tab, or `none` when the inspector is closed. */
  panel: InspectorTab | "none" | null;
}

const LAYOUTS: readonly EditorLayoutMode[] = ["split", "code", "preview", "diff"];
const PANELS: readonly (InspectorTab | "none")[] = ["layers", "properties", "optimize", "none"];

function oneOf<T extends string>(value: string | null, allowed: readonly T[]): T | null {
  return allowed.find((v) => v === value) ?? null;
}

/** Reads a query string; anything unknown counts as not given. */
export function readViewUrl(search: string): ViewUrl {
  const params = new URLSearchParams(search);
  return {
    page: params.get("page") === "source" ? "extension" : "studio",
    path: params.get("path"),
    file: params.get("file"),
    layout: oneOf(params.get("view"), LAYOUTS),
    panel: oneOf(params.get("panel"), PANELS),
  };
}

/** The query string for a view (`?` when everything is at its default). */
export function viewUrlSearch(view: ViewUrl): string {
  const params = new URLSearchParams();
  if (view.page === "extension") {
    params.set("page", "source");
    if (view.path) params.set("path", view.path);
  } else {
    if (view.file) params.set("file", view.file);
    if (view.layout && view.layout !== "split") params.set("view", view.layout);
    if (view.panel) params.set("panel", view.panel);
  }
  // `/` is allowed in a query and keeps paths readable.
  return `?${params.toString().replace(/%2F/g, "/")}`;
}
