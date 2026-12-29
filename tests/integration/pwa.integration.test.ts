import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { describe, expect, it } from "vite-plus/test";
import { workerSource } from "../../scripts/vite/serviceWorker";

const ROOT = path.resolve(__dirname, "../..");

describe("Installable web app", () => {
  it("has a manifest that browsers accept for installation", () => {
    const manifest = JSON.parse(
      fs.readFileSync(path.join(ROOT, "src/web/public", "manifest.webmanifest"), "utf8"),
    );
    expect(manifest.name).toBeTruthy();
    expect(manifest.short_name).toBeTruthy();
    // Relative, so every GitHub Pages branch build is its own app in its own folder.
    expect(manifest.start_url).toBe("./");
    expect(manifest.scope).toBe("./");
    expect(manifest.display).toBe("standalone");
    const sizes = manifest.icons.map((i: { sizes: string }) => i.sizes);
    expect(sizes).toContain("192x192");
    expect(sizes).toContain("512x512");
    expect(manifest.icons.some((i: { purpose?: string }) => i.purpose === "maskable")).toBe(true);
    for (const icon of manifest.icons) {
      expect(fs.existsSync(path.join(ROOT, "src/web/public", icon.src)), icon.src).toBe(true);
    }
    expect(manifest.file_handlers[0].accept["image/svg+xml"]).toContain(".svg");
  });

  it("links the manifest and icons from index.html", () => {
    const html = fs.readFileSync(path.join(ROOT, "src/web/index.html"), "utf8");
    expect(html).toContain('rel="manifest"');
    expect(html).toContain('rel="apple-touch-icon"');
    expect(html).toContain('name="theme-color"');
  });

  it("generates a worker that precaches the shell under a scope-specific, versioned cache", () => {
    const source = workerSource(["./", "index.html", "assets/app-abc.js"], "v123");
    // Compiles (not run).
    expect(() => new vm.Script(source)).not.toThrow();
    expect(source).toContain('"assets/app-abc.js"');
    expect(source).toContain('const VERSION = "v123"');
    // Branch builds share an origin: cache names carry the registration scope.
    expect(source).toContain("'vf:' + self.registration.scope");
    // Pages: network first with an offline fallback to the cached index.
    expect(source).toContain("request.mode === 'navigate'");
    expect(source).toContain("caches.match(INDEX)");
  });
});
