import { describe, expect, it } from 'vite-plus/test';
import { manualChapters } from '../../src/studio/manual/manualContent';
import {
  activeAnchor,
  readManualMemory,
  writeManualMemory,
} from '../../src/studio/manual/manualState';

/** A Storage stand-in (the tests run in Node). */
function memoryStorage(): Storage {
  const map = new Map<string, string>();
  return {
    get length() {
      return map.size;
    },
    clear: () => map.clear(),
    getItem: (k) => map.get(k) ?? null,
    key: (i) => [...map.keys()][i] ?? null,
    removeItem: (k) => void map.delete(k),
    setItem: (k, v) => void map.set(k, String(v)),
  };
}

describe('Manual scroll spy', () => {
  const anchors = [
    { id: 'start', top: 0 },
    { id: 'start-layout', top: 120 },
    { id: 'canvas', top: 600 },
    { id: 'canvas-select', top: 700 },
  ];

  it('tracks the last heading that reached the top band', () => {
    expect(activeAnchor(anchors, 0, 72, false)).toBe('start');
    expect(activeAnchor(anchors, 60, 72, false)).toBe('start-layout');
    expect(activeAnchor(anchors, 540, 72, false)).toBe('canvas');
    expect(activeAnchor(anchors, 650, 72, false)).toBe('canvas-select');
  });

  it('picks the last anchor at the bottom, and the first before any heading', () => {
    expect(activeAnchor(anchors, 300, 72, true)).toBe('canvas-select');
    expect(activeAnchor([{ id: 'a', top: 400 }], 0, 72, false)).toBe('a');
    expect(activeAnchor([], 0, 72, false)).toBeNull();
  });
});

describe('Manual memory', () => {
  it('remembers the open state and position per document', () => {
    const storage = memoryStorage();
    writeManualMemory('doc-a', { open: true, scrollTop: 840, anchorId: 'canvas-move' }, storage);
    expect(readManualMemory('doc-a', storage)).toEqual({
      open: true,
      scrollTop: 840,
      anchorId: 'canvas-move',
    });
    // Another document starts closed at the top.
    expect(readManualMemory('doc-b', storage)).toEqual({
      open: false,
      scrollTop: 0,
      anchorId: null,
    });
  });

  it('ignores damaged entries', () => {
    const storage = memoryStorage();
    storage.setItem('vf-manual:doc', '{"open":"yes","scrollTop":"x"}');
    expect(readManualMemory('doc', storage)).toEqual({ open: false, scrollTop: 0, anchorId: null });
    storage.setItem('vf-manual:doc', 'not json');
    expect(readManualMemory('doc', storage).open).toBe(false);
  });
});

describe('Manual content', () => {
  it('has unique ids, and every chapter has sections', () => {
    for (const host of ['web', 'vscode'] as const) {
      const chapters = manualChapters({ host, mod: 'Ctrl' });
      const ids = chapters.flatMap((c) => [c.id, ...c.sections.map((s) => s.id)]);
      expect(new Set(ids).size).toBe(ids.length);
      for (const chapter of chapters) expect(chapter.sections.length).toBeGreaterThan(0);
    }
  });

  it('describes the host it runs in', () => {
    const files = (host: 'web' | 'vscode') =>
      manualChapters({ host, mod: 'Ctrl' })
        .find((c) => c.id === 'start')!
        .sections.find((s) => s.id === 'start-files')!.title;
    expect(files('web')).toBe('Opening files');
    expect(files('vscode')).toContain('VS Code');
  });
});
