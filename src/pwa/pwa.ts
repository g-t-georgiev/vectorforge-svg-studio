/**
 * Web app only (the VS Code webview has its own entry point): service worker
 * registration, the browser's install prompt, and .svg files the operating system opens
 * with the installed app.
 */
import { useEffect, useState } from 'react';

/** Registers the build's sw.js (production builds only; the dev server has none). */
export function registerServiceWorker(): void {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  window.addEventListener('load', () => {
    // Relative, so each GitHub Pages branch build gets a worker scoped to its own folder.
    navigator.serviceWorker.register('./sw.js').catch((error: unknown) => {
      console.warn('Service worker registration failed', error);
    });
  });
}

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

function isStandalone(): boolean {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.matchMedia('(display-mode: window-controls-overlay)').matches
  );
}

/**
 * The browser's install offer, when it has one: `install` shows the native prompt.
 * Null when the app is already installed or the browser does not offer installation.
 */
export function useInstallPrompt(): { install: () => Promise<void> } | null {
  const [event, setEvent] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    if (isStandalone()) return;
    const onPrompt = (e: Event) => {
      // Keep the browser's mini-infobar away; the app shows its own button.
      e.preventDefault();
      setEvent(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => setEvent(null);
    window.addEventListener('beforeinstallprompt', onPrompt);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onPrompt);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  if (!event) return null;
  return {
    install: async () => {
      await event.prompt();
      await event.userChoice;
      // A prompt can only be used once.
      setEvent(null);
    },
  };
}

interface LaunchParams {
  files: Array<{ getFile: () => Promise<File> }>;
}

interface LaunchQueue {
  setConsumer: (consumer: (params: LaunchParams) => void) => void;
}

/**
 * Files opened with the installed app (manifest `file_handlers`, e.g. "Open with
 * VectorForge" on an .svg). Supported in Chromium-based browsers; a no-op elsewhere.
 */
export function useLaunchedFiles(onFile: (file: File) => void): void {
  useEffect(() => {
    const queue = (window as unknown as { launchQueue?: LaunchQueue }).launchQueue;
    if (!queue) return;
    queue.setConsumer((params) => {
      for (const handle of params.files) {
        void handle.getFile().then(onFile);
      }
    });
    // The consumer is set once; launches are delivered to the first one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}
