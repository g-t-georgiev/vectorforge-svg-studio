import { describe, expect, it } from 'vite-plus/test';
import {
  deleteNode,
  insertNode,
  modelAttributes,
  modelPoints,
  moveNode,
  nodeModelFor,
  toggleNode,
  type NodeModel,
} from '../../src/shared/nodeEditing';
import {
  parsePathData,
  patchNumbers,
  patchPathData,
  scalePathData,
} from '../../src/shared/pathData';
import { fromAbsolute, toAbsolute } from '../../src/shared/pathEditing';

const path = (d: string) => nodeModelFor('path', { d }) as NodeModel;
const d = (model: NodeModel) => modelAttributes(model).d;

describe('Formatting-preserving path writes', () => {
  it('replaces only the numbers that changed', () => {
    const src = 'M 120.0000 18.0000 L 208.3346 69.0000 Z';
    const segs = parsePathData(src)!;
    expect(patchPathData(src, segs, scalePathData(segs, 1, 1, 2, 0)!)).toBe(
      'M 122 18.0000 L 210.335 69.0000 Z',
    );
  });

  it('treats float noise below the written precision as unchanged', () => {
    const model = path('M 120.0000 44.0000 L 188.0000 84.0000');
    expect(d(moveNode(model, '1:anchor', { x: 203.282, y: 84.0000000001 }))).toBe(
      'M 120.0000 44.0000 L 203.282 84.0000',
    );
  });

  it('keeps neighbouring tokens apart when the new text would merge', () => {
    // "M10-20": replacing -20 with 5 must not produce "M105".
    expect(patchNumbers('M10-20', [{ from: 3, to: 6, text: '5' }])).toBe('M10 5');
    // "30.5.5": replacing 30.5 with 31 must not produce "31.5".
    expect(patchNumbers('L30.5.5', [{ from: 1, to: 5, text: '31' }])).toBe('L31 .5');
  });

  it('round-trips relative paths through absolute coordinates', () => {
    const src = 'm10 10 l5 0 c1 1 2 2 3 3 s4 4 5 5 h-2 v3 a2 2 0 0 1 4 0 z m1 1 l1 1';
    const segs = parsePathData(src)!;
    expect(patchPathData(src, segs, fromAbsolute(toAbsolute(segs)))).toBe(src);
  });
});

describe('Path node editing', () => {
  it('lists anchors and curve handles with the anchors they attach to', () => {
    const points = modelPoints(path('M0 0 C10 0 20 10 20 20 Q30 30 40 20'));
    expect(points.map((p) => p.key)).toEqual([
      '0:anchor',
      '1:c1',
      '1:c2',
      '1:anchor',
      '2:c1',
      '2:anchor',
    ]);
    expect(points.find((p) => p.key === '1:c1')!.attachedTo).toEqual({ x: 0, y: 0 });
    expect(points.find((p) => p.key === '1:c2')!.attachedTo).toEqual({ x: 20, y: 20 });
  });

  it('moves an anchor with its attached handles and keeps formatting', () => {
    const model = path('M 0 0 C 10 0 20 10 20 20 C 20 30 10 40 0 40');
    expect(d(moveNode(model, '1:anchor', { x: 25, y: 20 }))).toBe(
      'M 0 0 C 10 0 25 10 25 20 C 25 30 10 40 0 40',
    );
    expect(d(moveNode(model, '1:c1', { x: 12, y: 2 }))).toBe(
      'M 0 0 C 12 2 20 10 20 20 C 20 30 10 40 0 40',
    );
  });

  it('keeps later relative segments in place when an anchor moves', () => {
    const model = path('m0 0 l10 0 l0 10');
    // Moving the middle node changes the next relative segment so its end stays put.
    expect(d(moveNode(model, '1:anchor', { x: 12, y: 1 }))).toBe('m0 0 l12 1 l-2 9');
  });

  it('turns a dragged H/V into a lineto', () => {
    expect(d(moveNode(path('M0 0 H10'), '1:anchor', { x: 10, y: 5 }))).toBe('M0 0 L10 5');
  });

  it('inserts a node on a line or splits a curve without changing its shape', () => {
    const line = insertNode(path('M0 0 L10 0'), { x: 4, y: 0.2 }, 1)!;
    expect(d(line.model)).toBe('M0 0 L4 0 L10 0');
    expect(line.key).toBe('1:anchor');
    const curve = insertNode(path('M0 0 C0 10 10 10 10 0'), { x: 5, y: 7.5 }, 1)!;
    expect(d(curve.model)).toBe('M0 0 C0 5 2.5 7.5 5 7.5 C7.5 7.5 10 5 10 0');
    expect(insertNode(path('M0 0 L10 0'), { x: 5, y: 9 }, 1)).toBeNull();
  });

  it('adds a node on the closing line of a closed path', () => {
    expect(d(insertNode(path('M0 0 L10 0 L10 10 Z'), { x: 5, y: 5 }, 1)!.model)).toBe(
      'M0 0 L10 0 L10 10 L5 5 Z',
    );
  });

  it('deletes nodes, handing the start to the next node, and refuses an empty path', () => {
    expect(d(deleteNode(path('M0 0 L10 0 L10 10'), '1:anchor')!)).toBe('M0 0 L10 10');
    expect(d(deleteNode(path('M0 0 L10 0 L10 10'), '0:anchor')!)).toBe('M10 0 L10 10');
    expect(deleteNode(path('M0 0 L10 0'), '1:anchor')).toBeNull();
  });

  it('toggles a segment between line and curve, materializing a dependent S', () => {
    expect(d(toggleNode(path('M0 0 L9 0'), '1:anchor')!)).toBe('M0 0 C3 0 6 0 9 0');
    expect(d(toggleNode(path('M0 0 C3 3 6 3 9 0'), '1:anchor')!)).toBe('M0 0 L9 0');
    // The S after the toggled curve reflected its handle; it becomes an explicit C.
    expect(d(toggleNode(path('M0 0 C0 5 5 5 5 0 S10 -5 10 0'), '1:anchor')!)).toBe(
      'M0 0 L5 0 C5 -5 10 -5 10 0',
    );
  });
});

describe('Polygon, polyline and line nodes', () => {
  it('moves a vertex and keeps the rest of the list as written', () => {
    const model = nodeModelFor('polygon', { points: '0,0  10,0 5,8' })!;
    expect(modelAttributes(moveNode(model, '2:anchor', { x: 5, y: 9.5 }))).toEqual({
      points: '0,0  10,0 5,9.5',
    });
  });

  it('inserts on the nearest edge (including the closing edge) and deletes down to the minimum', () => {
    const polygon = nodeModelFor('polygon', { points: '0,0 10,0 10,10' })!;
    expect(modelAttributes(insertNode(polygon, { x: 5, y: 5 }, 1)!.model)).toEqual({
      points: '0,0 10,0 10,10 5,5',
    });
    expect(deleteNode(polygon, '0:anchor')).toBeNull();
    const polyline = nodeModelFor('polyline', { points: '0 0 10 0 10 10' })!;
    expect(modelAttributes(deleteNode(polyline, '1:anchor')!)).toEqual({ points: '0,0 10,10' });
  });

  it('moves line ends through their own attributes only', () => {
    const line = nodeModelFor('line', { x1: '0', y1: '0', x2: '10', y2: '10' })!;
    expect(modelAttributes(moveNode(line, '1:anchor', { x: 12, y: 10 }))).toEqual({ x2: '12' });
  });
});
