import { describe, expect, it } from "vite-plus/test";
import { readViewUrl, viewUrlSearch } from "../../src/web/viewUrl";

const DEFAULTS = { page: "studio", path: null, file: null, layout: null, panel: null } as const;

describe("The view in the web app's URL", () => {
  it("leaves defaults out", () => {
    expect(viewUrlSearch({ ...DEFAULTS, layout: "split" })).toBe("?");
    expect(readViewUrl("")).toEqual(DEFAULTS);
  });

  it("round-trips a workbench view and a source file", () => {
    const diff = {
      ...DEFAULTS,
      file: "compass-glyph.svg",
      layout: "diff",
      panel: "optimize",
    } as const;
    expect(viewUrlSearch(diff)).toBe("?file=compass-glyph.svg&view=diff&panel=optimize");
    expect(readViewUrl(viewUrlSearch(diff))).toEqual(diff);

    const source = {
      ...DEFAULTS,
      page: "extension",
      path: "extension/src/extension.ts",
    } as const;
    expect(viewUrlSearch(source)).toBe("?page=source&path=extension/src/extension.ts");
    expect(readViewUrl(viewUrlSearch(source))).toEqual(source);
  });

  it("ignores values it does not know", () => {
    expect(readViewUrl("?page=architecture&view=x&panel=<b>")).toEqual(DEFAULTS);
  });
});
