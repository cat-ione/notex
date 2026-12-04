import { describe, expect, it } from 'vitest';
import { DEFAULT_RING, ringOf } from './ring';

describe('the ring menu setting', () => {
  it('keeps the items as set, in order, leaving out unknown ones and repeats', () => {
    expect(ringOf(['eraser', 'pen', 'lasso', 'pen', 'undo'])).toEqual(['eraser', 'pen', 'undo']);
  });
  it('with nothing set, or nothing known, is the default: pen, highlighter, arrow, box, ellipse, graph, eraser, colour', () => {
    expect(ringOf(undefined)).toEqual(DEFAULT_RING);
    expect(ringOf(['nothing'])).toEqual(DEFAULT_RING);
    expect(DEFAULT_RING).toEqual(['pen', 'marker', 'arrow', 'rect', 'ellipse', 'plot', 'eraser', 'colour']);
  });
});
