/** Replaced at build time (scripts/appVersion.ts) with e.g. "1.2.0" or "1.2.0+f97b93f". */
declare const __VF_VERSION__: string | undefined;

export const APP_VERSION: string = typeof __VF_VERSION__ === 'string' ? __VF_VERSION__ : 'dev';
