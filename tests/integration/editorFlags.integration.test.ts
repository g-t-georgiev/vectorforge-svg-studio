import { describe, expect, it } from 'vite-plus/test';
import { restoreFlags, saveFlags, type EditorFlags } from '../../src/shared/editorFlagRefs';
import { analyzeSvgMetrics } from '../../src/shared/svgOptimizer';
import { findElementById } from '../../src/shared/svgSource';

const SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">
  <rect id="back" width="100" height="100" fill="#eee"/>
  <circle cx="20" cy="20" r="5"/>
  <circle cx="80" cy="20" r="5"/>
  <g id="logo"><path d="M0 0h10v10z"/></g>
</svg>
`;

const tree = (text: string) => analyzeSvgMetrics(text).tree;

/** Flags by element id (as in the Layers panel) -> flags by source offset. */
function flagsOn(text: string, byId: Record<string, Partial<EditorFlags>>) {
  const map = new Map<number, EditorFlags>();
  for (const [id, f] of Object.entries(byId)) {
    const node = findElementById(tree(text), id);
    if (!node) throw new Error(`no node ${id}`);
    map.set(node.source.start, { locked: false, hidden: false, ...f });
  }
  return map;
}

/** Restored flags as element ids, to compare. */
function restoredIds(text: string, saved: ReturnType<typeof saveFlags>) {
  const flags = restoreFlags(saved, tree(text), text);
  const out: Record<string, EditorFlags> = {};
  const walk = (node: NonNullable<ReturnType<typeof tree>>) => {
    const f = flags.get(node.source.start);
    if (f) out[node.id] = f;
    node.children.forEach(walk);
  };
  walk(tree(text)!);
  return out;
}

const save = (byId: Record<string, Partial<EditorFlags>>, text = SVG) =>
  saveFlags(flagsOn(text, byId), tree(text), text);

describe('Saving lock and hide', () => {
  it('describes flagged elements only, by offset, path, tag, id and opening tag', () => {
    const saved = save({ '0.0': { locked: true }, '0.2': { hidden: true } });
    expect(saved.version).toBe(1);
    expect(saved.refs.map((r) => [r.path, r.tag, r.domId, r.locked, r.hidden])).toEqual([
      ['0.0', 'rect', 'back', true, false],
      ['0.2', 'circle', undefined, false, true],
    ]);
    expect(saved.refs[0].sig).toMatch(/^[0-9a-f]{8}$/);
  });

  it('restores on the same text', () => {
    const saved = save({ '0.0': { locked: true }, '0.3.0': { hidden: true, locked: true } });
    expect(restoredIds(SVG, saved)).toEqual({
      '0.0': { locked: true, hidden: false },
      '0.3.0': { locked: true, hidden: true },
    });
  });
});

describe('Restoring after the file changed elsewhere', () => {
  it('follows elements whose offset moved', () => {
    const saved = save({ '0.2': { hidden: true }, '0.3': { locked: true } });
    const edited = SVG.replace('<rect id="back"', '<title>Icon</title>\n  <rect id="back"');
    // A new first child shifts every path by one as well.
    expect(restoredIds(edited, saved)).toEqual({
      '0.3': { locked: false, hidden: true },
      '0.4': { locked: true, hidden: false },
    });
  });

  it('finds an element by its id when it moved and changed', () => {
    const saved = save({ '0.3': { locked: true } });
    const moved = SVG.replace('  <g id="logo"><path d="M0 0h10v10z"/></g>\n', '').replace(
      '  <rect',
      '  <g id="logo" opacity="0.5"><path d="M0 0h10v10z"/></g>\n  <rect',
    );
    expect(restoredIds(moved, saved)).toEqual({ '0.0': { locked: true, hidden: false } });
  });

  it('tells identical-looking siblings apart by offset, then by unique opening tag', () => {
    const saved = save({ '0.2': { hidden: true } });
    expect(restoredIds(SVG, saved)).toEqual({ '0.2': { locked: false, hidden: true } });
    // Swapped circles: the opening tag still matches the one at its new place.
    const swapped = SVG.replace(
      '<circle cx="20" cy="20" r="5"/>\n  <circle cx="80" cy="20" r="5"/>',
      '<circle cx="80" cy="20" r="5"/>\n  <circle cx="20" cy="20" r="5"/>',
    );
    expect(restoredIds(swapped, saved)).toEqual({ '0.1': { locked: false, hidden: true } });
  });

  it('falls back to the same path and tag when the element was edited', () => {
    const saved = save({ '0.1': { locked: true } });
    const edited = SVG.replace(
      '<circle cx="20" cy="20" r="5"/>',
      '<circle cx="25" cy="20" r="6"/>',
    );
    expect(restoredIds(edited, saved)).toEqual({ '0.1': { locked: true, hidden: false } });
  });

  it('drops flags whose element is gone, and ignores bad or empty data', () => {
    const saved = save({ '0.3.0': { locked: true } });
    const gone = SVG.replace('<path d="M0 0h10v10z"/>', '');
    expect(restoredIds(gone, saved)).toEqual({});
    expect(restoreFlags(null, tree(SVG), SVG).size).toBe(0);
    expect(restoreFlags({ version: 2 } as never, tree(SVG), SVG).size).toBe(0);
    expect(restoreFlags(saved, null, SVG).size).toBe(0);
  });

  it('gives each element at most one saved flag', () => {
    const saved = save({ '0.1': { locked: true }, '0.2': { hidden: true } });
    // Both circles now look the same and sit elsewhere: neither is unique, paths decide.
    const same = SVG.replace('cx="80"', 'cx="20"').replace('<svg', '<svg data-x="1"');
    const restored = restoredIds(same, saved);
    expect(Object.keys(restored).sort()).toEqual(['0.1', '0.2']);
  });
});
