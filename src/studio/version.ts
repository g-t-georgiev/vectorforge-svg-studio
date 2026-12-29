/**
 * The version the studio shows, e.g. "1.2.0" or "1.2.0+f97b93f" (scripts/versions.ts). The web
 * build replaces the constant; the extension, whose version is only known when it is packaged,
 * puts it on the webview page's <html data-app-version>.
 */
declare const __APP_VERSION__: string | undefined;

export const APP_VERSION: string =
  typeof __APP_VERSION__ === "string"
    ? __APP_VERSION__
    : ((typeof document === "undefined" ? null : document.documentElement.dataset.appVersion) ??
      "dev");
