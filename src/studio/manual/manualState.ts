/**
 * Pure helpers for the manual: which heading the reader is at (scroll spy), and the
 * reading position remembered per document for the browser session.
 */

export interface Anchor {
  id: string;
  /** Distance from the top of the scrolling content, in pixels. */
  top: number;
}

/**
 * The anchor the reader is at: the last one whose heading has reached `offset` pixels
 * below the top of the viewport. At the very bottom the last anchor wins, even if its
 * heading cannot scroll that far up.
 */
export function activeAnchor(
  anchors: readonly Anchor[],
  scrollTop: number,
  offset: number,
  atBottom: boolean,
): string | null {
  if (anchors.length === 0) return null;
  if (atBottom) return anchors[anchors.length - 1].id;
  let current = anchors[0].id;
  for (const anchor of anchors) {
    if (anchor.top <= scrollTop + offset) current = anchor.id;
    else break;
  }
  return current;
}

export interface ManualMemory {
  open: boolean;
  scrollTop: number;
  /** Section (or chapter) the reader was at. */
  anchorId: string | null;
}

const EMPTY: ManualMemory = { open: false, scrollTop: 0, anchorId: null };

function storageKey(documentKey: string): string {
  return `vf-manual:${documentKey}`;
}

/** The remembered state for a document (sessionStorage: this tab, this session). */
export function readManualMemory(documentKey: string, storage?: Storage): ManualMemory {
  try {
    const raw = (storage ?? sessionStorage).getItem(storageKey(documentKey));
    if (!raw) return EMPTY;
    const parsed = JSON.parse(raw) as Partial<ManualMemory>;
    return {
      open: parsed.open === true,
      scrollTop: typeof parsed.scrollTop === 'number' ? parsed.scrollTop : 0,
      anchorId: typeof parsed.anchorId === 'string' ? parsed.anchorId : null,
    };
  } catch {
    return EMPTY;
  }
}

export function writeManualMemory(
  documentKey: string,
  memory: ManualMemory,
  storage?: Storage,
): void {
  try {
    (storage ?? sessionStorage).setItem(storageKey(documentKey), JSON.stringify(memory));
  } catch {
    // Storage can be unavailable (private mode, sandboxed frames); memory is best effort.
  }
}

export function modifierLabel(): string {
  const platform =
    typeof navigator === 'undefined' ? '' : `${navigator.platform} ${navigator.userAgent}`;
  return /Mac|iPhone|iPad/.test(platform) ? '⌘' : 'Ctrl';
}
