import { describe, expect, it } from 'vitest';
import { DEFAULT_RINGS, ringOf } from './ring';

describe('the ring menu setting', () => {
  it('keeps each ring’s items as set, in order, leaving out unknown ones, repeats and ones that can’t go there', () => {
    expect(ringOf({ tools: ['eraser', 'pen', 'lasso', 'pen', 'delete', 'undo'] }, 'tools')).toEqual(['eraser', 'pen', 'undo']);
    expect(ringOf({ selection: ['delete', 'zoom'] }, 'selection')).toEqual(['delete', 'zoom']);
  });
  it('with nothing set for a ring, or nothing known, is its default', () => {
    expect(ringOf(undefined, 'tools')).toEqual(['pen', 'marker', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'colour']);
    expect(ringOf({ tools: ['nothing'] }, 'tools')).toEqual(DEFAULT_RINGS.tools);
    expect(ringOf({ tools: ['pen'] }, 'graph')).toEqual(DEFAULT_RINGS.graph);
  });
  it('a lone list (as the setting was first kept) is the ring with nothing selected', () => {
    expect(ringOf(['pen', 'eraser'], 'tools')).toEqual(['pen', 'eraser']);
    expect(ringOf(['pen', 'eraser'], 'selection')).toEqual(DEFAULT_RINGS.selection);
  });
  it('the ring on a selection has no dashed, undo or redo in it to start with', () => {
    for (const id of ['dash', 'undo', 'redo'] as const) expect(DEFAULT_RINGS.selection).not.toContain(id);
  });
});
