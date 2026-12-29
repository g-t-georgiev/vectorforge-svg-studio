import { withCore } from "./template/vite.ts";

// The project's Vite+ config; the shared lint, format and pre-commit settings come from
// template/vite.ts. The web app's build is web.config.ts, the webview's extension/webview.config.ts.
export default withCore({
  test: {
    // Host tests (`*.host.ts`) run in VS Code instead.
    include: [
      "tests/integration/**/*.test.ts",
      "extension/src/**/*.test.ts",
      "scripts/**/*.test.ts",
      "template/**/*.test.ts",
    ],
  },
});
