import { describe, expect, it } from 'vitest';
import { decode, deserialize, encode, OLD_INK_SHIFT, rawInk, serialize, type FileParts } from './format';
import { block, ch, chars, cmd, math, sym, type Doc } from './model';
import { boxShape, inkShape } from './sketch/shapes';

function sample(): Doc {
  const frac = cmd('frac', [[sym('a')], [sym('b')]]);
  const m = math([sym('x'), sym('='), frac]);
  const b0 = block([...chars('see '), m, ...chars(' here')]);
  const b1 = block(chars('## second'), 'h2');
  const word = b0.items.slice(-4).map((i) => i.id);
  return {
    blocks: [b0, b1, block([math([sym('y')], true)])],
    arrows: [
      { id: 'a1', from: [frac.id], to: word, bend: 0.3, head: 'end', dash: true, boxed: false, label: 'hi' },
      { id: 'a2', from: [b1.id], to: [m.id], bend: -0.2, head: 'both', dash: false, boxed: true, label: '' },
    ],
    marks: [{ id: 'k1', kind: 'circle', at: [b0.items[0].id, b0.items[1].id, frac.id], dash: false, label: 'look', color: 'red' }],
  };
}

const text = (doc: Doc) => doc.blocks.map((b) => b.items.map((i) => (i.t === 'c' ? i.ch : `[${i.id}]`)).join(''));

describe('note format', () => {
  it('keeps a line going on in a list item', () => {
    const d: Doc = { blocks: [block(chars('a'), 'li'), Object.assign(block(chars('b'), 'li'), { more: true as const })], arrows: [], marks: [] };
    expect(decode(encode(d)).blocks.map((b) => b.more)).toEqual([undefined, true]);
  });
  it('stores text as plain strings', () => {
    const f = encode(sample());
    expect(f.blocks[0].content[0]).toBe('see ');
    expect(f.blocks[0].content[2]).toBe(' here');
    // (a heading is its text: the kind is read from it)
    expect(f.blocks[1]).toEqual({ kind: 'p', content: ['## second'] });
  });

  it('writes the same file when blocks it has written before are reused, and writes anew a block that changed', () => {
    const doc = sample();
    const parts: FileParts = new WeakMap();
    const first = serialize(doc, parts);
    expect(first).toBe(serialize(doc));
    // the same blocks again (as autosave's snapshots share unchanged blocks): their parts reused
    const again = encode(doc, parts);
    expect(again.blocks[0]).toBe(encode(doc, parts).blocks[0]);
    // a changed block is a new block (snapshots are never changed in place): written anew,
    // and the arrows to the characters after it still find them
    const b0 = doc.blocks[0];
    const changed: Doc = { ...doc, blocks: [{ ...b0, items: [...chars('>> '), ...b0.items] }, ...doc.blocks.slice(1)] };
    expect(serialize(changed, parts)).toBe(serialize(changed));
    expect(encode(changed, parts).arrows[0].to).toEqual(['c0.9', 'c0.10', 'c0.11', 'c0.12']);
  });

  it('round-trips text and math', () => {
    const doc = sample();
    const back = deserialize(serialize(doc));
    expect(text(back)).toEqual(text(doc));
    expect((back.blocks[2].items[0] as any).display).toBe(true);
  });

  it('re-attaches arrows to the same characters, blocks and math nodes', () => {
    const doc = sample();
    const back = decode(encode(doc));
    const [a1, a2] = back.arrows;
    const b0 = back.blocks[0].items;
    expect(a1.to).toEqual(b0.slice(-4).map((i) => i.id));
    expect(a1.from).toEqual(doc.arrows[0].from); // math node ids are kept
    expect(a2.from).toEqual([back.blocks[1].id]);
    expect(a2.to).toEqual([b0[4].id]);
    expect(a1).toMatchObject({ bend: 0.3, head: 'end', dash: true, label: 'hi' });
  });

  it('re-attaches marks', () => {
    const doc = sample();
    const back = decode(encode(doc));
    const b0 = back.blocks[0].items;
    expect(back.marks[0]).toMatchObject({ kind: 'circle', label: 'look', color: 'red' });
    expect(back.marks[0].at).toEqual([b0[0].id, b0[1].id, doc.marks[0].at[2]]);
  });

  it('keeps where a note was moved by hand, and whether the lines make room for it', () => {
    const doc = sample();
    doc.marks[0].note = { dx: 12, dy: -30, room: true };
    doc.arrows[0].note = { dx: -4, dy: 20 };
    const back = deserialize(serialize(doc));
    expect(back.marks[0].note).toEqual({ dx: 12, dy: -30, room: true });
    expect(back.arrows[0].note).toEqual({ dx: -4, dy: 20 });
  });

  it('omits marks when there are none and reads files without them', () => {
    const doc = { ...sample(), marks: [] };
    const f = encode(doc);
    expect('marks' in f).toBe(false);
    expect(decode(f).marks).toEqual([]);
  });

  it('still reads raw in-memory documents', () => {
    const doc = sample();
    expect(text(deserialize(JSON.stringify(doc)))).toEqual(text(doc));
  });

  it('is much smaller than the in-memory form', () => {
    const doc = sample();
    doc.blocks.push(block(chars('a typical paragraph of prose that goes on for a while. '.repeat(10))));
    expect(serialize(doc).length).toBeLessThan(JSON.stringify(doc).length / 2);
  });
});

describe('lists in the file', () => {
  it('keep their kind and nesting', () => {
    const a = block(chars('one'), 'ol'), b = Object.assign(block(chars('two'), 'li'), { indent: 2 });
    const back = deserialize(serialize({ blocks: [a, b], arrows: [], marks: [] }));
    expect(back.blocks.map((x) => [x.kind, x.indent ?? 0])).toEqual([['ol', 0], ['li', 2]]);
  });
  it('keep their boxes to tick, ticked or not', () => {
    const a = Object.assign(block(chars('milk'), 'li'), { check: false }), b = Object.assign(block(chars('eggs'), 'li'), { check: true });
    const back = deserialize(serialize({ blocks: [a, b, block(chars('plain'), 'li')], arrows: [], marks: [] }));
    expect(back.blocks.map((x) => x.check)).toEqual([false, true, undefined]);
  });
});

describe('boxes, numbered formulas and references', () => {
  it('a display formula keeps its tag; one too long or on an inline formula is cut or dropped', () => {
    const t = Object.assign(math([sym('E')], true), { tag: '1a' }), n = Object.assign(math([sym('F')], true), { num: true as const });
    const back = deserialize(serialize({ blocks: [block([t]), block([n])], arrows: [], marks: [] }));
    expect(back.blocks.map((b) => (b.items[0].t === 'm' ? [b.items[0].tag, b.items[0].num] : null))).toEqual([['1a', undefined], [undefined, true]]);
    const odd = decode({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: [{ m: [], id: 'a', d: 1, tag: ' (' + 'x'.repeat(30) + ') ' }] }, { kind: 'p', content: [{ m: [], id: 'b', tag: 'q' }] }, { kind: 'p', content: [{ m: [], id: 'c', d: 1, tag: 7 as any }] }], arrows: [] });
    expect(odd.blocks.map((b) => (b.items[0].t === 'm' ? b.items[0].tag : '?'))).toEqual(['x'.repeat(20), undefined, undefined]);
  });
  it('a numbered list item keeps its style; a bullet keeps none', () => {
    const a = Object.assign(block(chars('part'), 'ol'), { marker: '(a)' as const }), b = Object.assign(block(chars('dot'), 'li'), { marker: 'a)' as const });
    const back = deserialize(serialize({ blocks: [a, b, block(chars('n'), 'ol')], arrows: [], marks: [] }));
    expect(back.blocks.map((x) => x.marker)).toEqual(['(a)', undefined, undefined]);
  });
  it('keep their alignment, and a note without any reads as before', () => {
    const a = Object.assign(block(chars('middle')), { align: 'center' as const }), img = Object.assign(block([], 'img'), { src: 'data:,', align: 'right' as const });
    const back = deserialize(serialize({ blocks: [a, img, block(chars('plain'))], arrows: [], marks: [] }));
    expect(back.blocks.map((x) => x.align)).toEqual(['center', 'right', undefined]);
    // (a value it doesn't know: none)
    expect(decode({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: ['x'], align: 'sideways' as any }], arrows: [] }).blocks[0].align).toBeUndefined();
  });
  it('keep an image in a line of text, and an image the text wraps round', () => {
    const items = [...chars('see '), Object.assign(ch('￼'), { src: 'data:image/png;base64,AA' }), ...chars(' here')];
    const img = Object.assign(block([], 'img'), { src: 'data:image/png;base64,BB', float: 'left' as const });
    const back = deserialize(serialize({ blocks: [block(items), img], arrows: [], marks: [] }));
    expect(back.blocks[0].items.map((i) => (i.t === 'c' && i.src ? 'IMG' : i.t === 'c' ? i.ch : '?')).join('')).toBe('see IMG here');
    expect(back.blocks[1].float).toBe('left');
    // (an address that isn't an image's: plain text)
    const odd = decode({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: [{ s: '￼', img: 'javascript:alert(1)' }] }], arrows: [] });
    expect((odd.blocks[0].items[0] as any).src).toBeUndefined();
  });
  it('keep coloured text, its colour by run', () => {
    const items = chars('red and plain');
    for (const it of items.slice(0, 3)) it.k = 'red';
    const file = encode({ blocks: [block(items)], arrows: [], marks: [] });
    expect(file.blocks[0].content).toEqual([{ s: 'red', k: 'red' }, ' and plain']);
    const back = decode(file).blocks[0].items;
    expect(back.map((i) => (i.t === 'c' ? (i.k ?? '-') : '?')).join(',')).toBe('red,red,red' + ',-'.repeat(10));
    // (any colour as #rrggbb, and a highlight's colour, kept by run too)
    const more = chars('ab cd');
    more[0].k = more[1].k = '#e8871e';
    more[3].hk = more[4].hk = 'green';
    const kept = decode(encode({ blocks: [block(more)], arrows: [], marks: [] })).blocks[0].items;
    expect(kept.map((i) => (i.t === 'c' ? `${i.k ?? ''}/${i.hk ?? ''}` : '?'))).toEqual(['#e8871e/', '#e8871e/', '/', '/green', '/green']);
    // (a colour it doesn't know: none)
    expect((decode({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: [{ s: 'x', k: 'chartreuse' }] }], arrows: [] }).blocks[0].items[0] as any).k).toBeUndefined();
  });
  it('keep some text in a typeface or a size of its own, by run, and none they don’t know', () => {
    const items = chars('big serif plain');
    for (const it of items.slice(0, 3)) it.fz = 'Large';
    for (const it of items.slice(4, 9)) (it.ff = 'serif'), (it.fz = 'small');
    const file = encode({ blocks: [block(items)], arrows: [], marks: [] });
    expect(file.blocks[0].content).toEqual([{ s: 'big', fz: 'Large' }, ' ', { s: 'serif', ff: 'serif', fz: 'small' }, ' plain']);
    const back = decode(file).blocks[0].items;
    expect(back.slice(0, 9).map((i) => (i.t === 'c' ? `${i.ff ?? ''}/${i.fz ?? ''}` : '?'))).toEqual(['/Large', '/Large', '/Large', '/', 'serif/small', 'serif/small', 'serif/small', 'serif/small', 'serif/small']);
    const odd = decode({ format: 'notex', version: 3, blocks: [{ kind: 'p', content: [{ s: 'x', ff: 'comic', fz: 'gigantic' }] }], arrows: [] }).blocks[0].items[0] as any;
    expect([odd.ff, odd.fz]).toEqual([undefined, undefined]);
  });
  it('keep a bulleted list’s own style of bullet, and levels numbered together', () => {
    const items = [Object.assign(block(chars('x'), 'li'), { bullet: 'dash' as const }), Object.assign(block(chars('y'), 'ol'), { marker: '1.1.' as const })];
    const back = deserialize(serialize({ blocks: items, arrows: [], marks: [] })).blocks;
    expect([back[0].bullet, back[1].marker]).toEqual(['dash', '1.1.']);
    expect(decode({ format: 'notex', version: 3, blocks: [{ kind: 'li', content: ['z'], bullet: 'heart' as never }], arrows: [] }).blocks[0].bullet).toBeUndefined();
  });
  it('keep their indent and the room above and below them', () => {
    const a = Object.assign(block(chars('in')), { indent: 2, before: 1, after: 0.5 });
    const back = deserialize(serialize({ blocks: [a, block(chars('plain'))], arrows: [], marks: [] }));
    expect(back.blocks.map((x) => [x.indent, x.before, x.after])).toEqual([[2, 1, 0.5], [undefined, undefined, undefined]]);
  });
  it('keep their kind, their box and its id, a folded heading, a formula number and a reference', () => {
    const eq = Object.assign(math([sym('E')], true), { num: true as const });
    const ref = math([{ k: 'sym', id: 'r1', v: '(1)', ref: eq.id }]);
    const t1 = Object.assign(block(chars('Let x.')), { box: { k: 'theorem' as const, id: 'bx1' } });
    const t2 = Object.assign(block(chars('Then y.')), { box: { k: 'theorem' as const, id: 'bx1' } });
    const h = Object.assign(block(chars('# A')), { fold: true as const });
    const back = deserialize(serialize({ blocks: [h, t1, t2, block([eq]), block([...chars('by '), ref])], arrows: [], marks: [] }));
    expect(back.blocks[0].fold).toBe(true);
    expect(back.blocks.slice(1, 3).map((b) => b.box)).toEqual([{ k: 'theorem', id: 'bx1' }, { k: 'theorem', id: 'bx1' }]);
    expect(back.blocks[3].items[0]).toMatchObject({ t: 'm', display: true, num: true, id: eq.id });
    expect(back.blocks[4].items[3]).toMatchObject({ t: 'm', root: [{ ref: eq.id, v: '(1)' }] });
  });
  it('keep a box pinned to the top of the screen pinned', () => {
    const p = Object.assign(block(chars('Add 1 to 10.')), { box: { k: 'problem' as const, id: 'bx1', pin: true as const } });
    const back = deserialize(serialize({ blocks: [p, block(chars('after'))], arrows: [], marks: [] }));
    expect(back.blocks.map((b) => b.box)).toEqual([{ k: 'problem', id: 'bx1', pin: true }, undefined]);
  });
});

describe("a note's own settings", () => {
  const doc = (settings?: Doc['settings']): Doc => ({ blocks: [block(chars('x'))], arrows: [], marks: [], ...(settings ? { settings } : {}) });
  it('are saved with it and opened again', () => {
    expect(deserialize(serialize(doc({ numbering: 'heading' }))).settings).toEqual({ numbering: 'heading' });
  });
  it('are left out of the file when they are the defaults, and a note without them has the defaults', () => {
    expect(encode(doc({})).settings).toBeUndefined();
    expect(encode(doc()).settings).toBeUndefined();
    expect(deserialize(serialize(doc())).settings).toBeUndefined();
  });
});

describe('notes from before the markdown was text', () => {
  const v1 = (blocks: unknown[]) => JSON.stringify({ format: 'notex', version: 1, blocks, arrows: [] });
  it('get markers for their styles', () => {
    const back = deserialize(v1([{ kind: 'p', content: ['plain ', { s: 'bold', b: 1 }, ' and ', { s: 'it ', i: 1 }, { s: 'x`y', c: 1 }] }]));
    expect(text(back)).toEqual(['plain **bold** and *it* ``x`y``']);
  });
  it('get #s for their headings and fences for their code', () => {
    const back = deserialize(v1([
      { kind: 'h2', content: ['Title'] },
      { kind: 'code', lang: 'py', content: ['x = 1'] },
      { kind: 'code', content: ['  y'] },
      { kind: 'p', content: ['after'] },
    ]));
    expect(text(back)).toEqual(['## Title', '```py', 'x = 1', '  y', '```', 'after']);
  });
  it('keep their drawings on the same characters', () => {
    const f = { format: 'notex', version: 1, blocks: [{ kind: 'p', content: ['a ', { s: 'bold', b: 1 }] }], arrows: [], marks: [{ kind: 'circle', at: ['c0.2', 'c0.5'], dash: false, label: '' }] };
    const back = deserialize(JSON.stringify(f));
    const items = back.blocks[0].items;
    expect(back.marks[0].at).toEqual([items[4].id, items[7].id]); // b and d, past the opening **
  });
  it('are left alone once they are markdown', () => {
    const doc = sample();
    expect(text(deserialize(serialize(deserialize(serialize(doc)))))).toEqual(text(doc));
  });
});

describe('images', () => {
  it('keep their picture, width and caption', () => {
    const img = Object.assign(block(chars('Fig. 1'), 'img'), { src: 'data:image/png;base64,AAAA', w: 320 });
    const back = decode(encode({ blocks: [img], arrows: [], marks: [] }));
    expect(back.blocks[0]).toMatchObject({ kind: 'img', src: 'data:image/png;base64,AAAA', w: 320 });
    expect(back.blocks[0].items.length).toBe(6);
  });
});

describe('diagrams and drawing on the note', () => {
  const diagramDoc = (): Doc => {
    const p = block(chars('above'));
    const d = Object.assign(block(chars('fig 1'), 'diagram'), {
      w: 600,
      h: 300,
      shapes: [
        boxShape('rect', { x: 10, y: 10, w: 100, h: 50 }, { label: '$x^2$' }),
        inkShape([0, 0, 0.4, 10, 12, 0.8], true, { color: 'red' }),
      ],
    });
    const after = block(chars('below'));
    return { blocks: [p, d, after], arrows: [], marks: [], ink: [{ ...inkShape([1, 2, 0.5, 3, 4, 0.5], false), at: after.id }] };
  };

  it('a diagram keeps its shapes, size and caption', () => {
    const back = deserialize(serialize(diagramDoc()));
    const d = back.blocks[1];
    expect(d.kind).toBe('diagram');
    expect(d).toMatchObject({ w: 600, h: 300 });
    expect(d.shapes).toHaveLength(2);
    expect(d.shapes![0]).toMatchObject({ k: 'rect', label: '$x^2$' });
    expect(d.shapes![1]).toMatchObject({ k: 'ink', pen: true, color: 'red' });
    expect(text(back)[1]).toBe('fig 1');
  });

  it('what is drawn on the note stays pinned to its block', () => {
    const doc = diagramDoc();
    const f = encode(doc);
    expect(f.ink![0].at).toBe('b2');
    const back = decode(f);
    expect(back.ink).toHaveLength(1);
    expect(back.ink![0].at).toBe(back.blocks[2].id);
    expect(back.ink![0]).toMatchObject({ k: 'ink', pts: [1, 2, 0.5, 3, 4, 0.5] });
  });

  it('ink in an older note, placed from the page’s edge, is moved to be placed from the text’s', () => {
    const f = encode(diagramDoc());
    expect(f.version).toBe(3);
    expect(decode({ ...f, version: 2 }).ink![0]).toMatchObject({ pts: [1 - OLD_INK_SHIFT, 2, 0.5, 3 - OLD_INK_SHIFT, 4, 0.5] });
    // a backup (the in-memory form): moved unless it says it's from the text's edge
    const ink = diagramDoc().ink!;
    expect(rawInk({ ink })![0]).toMatchObject({ pts: [1 - OLD_INK_SHIFT, 2, 0.5, 3 - OLD_INK_SHIFT, 4, 0.5] });
    expect(rawInk({ ink, inkFrom: 'text' })![0]).toMatchObject({ pts: [1, 2, 0.5, 3, 4, 0.5] });
    expect(deserialize(JSON.stringify({ ...diagramDoc(), inkFrom: 'text' })).ink![0]).toMatchObject({ pts: [1, 2, 0.5, 3, 4, 0.5] });
  });

  it('a drawing whose block is gone is not saved; a note without drawings has no ink', () => {
    const doc = diagramDoc();
    doc.ink![0].at = 'nowhere';
    expect(encode(doc).ink).toBeUndefined();
    expect(decode(encode(sample())).ink).toBeUndefined();
  });
});

describe('the preset a note was made from', () => {
  const doc = (kind?: string): Doc => ({ blocks: [block(chars('x'))], arrows: [], marks: [], ...(kind !== undefined ? { kind } : {}) });
  it('is kept in the file, and a note without one has none', () => {
    expect(deserialize(serialize(doc('lecture notes'))).kind).toBe('lecture notes');
    expect(encode(doc()).kind).toBeUndefined();
    expect(deserialize(serialize(doc())).kind).toBeUndefined();
  });
  it('is left out when it isn’t a name', () => {
    expect(decode({ ...encode(doc()), kind: 5 as unknown as string }).kind).toBeUndefined();
  });
});
