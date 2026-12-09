// What a note defines (a = 2, f(x) = x^2, A = a matrix), for its graphs to use. Read by
// math/read.ts.

import { readTokens, relations, tokens, type Defs, type Tok, type Value } from './read';

/** A formula's LaTeX, with := and \coloneqq read as = (a definition). */
const plain = (tex: string) => tex.replace(/:=|\\coloneqq\b/g, '=');

/** No definitions. */
export const noDefs = (): Defs => ({ vals: new Map(), fns: new Map() });

/** A name as written at the start of a definition: a, a_1, a_{12}, \alpha, \text{speed}; where it ends (null: none there). */
function nameAt(ts: Tok[], k: number): { name: string; end: number } | null {
  const t = ts[k];
  let name: string;
  if (t?.t === 'id' && /^[a-zA-Z][a-zA-Z0-9]*$/.test(t.v)) name = t.v;
  else if (t?.t === 'cmd' && /^[a-zA-Z]+$/.test(t.v) && !['pi', 'infty', 'left', 'frac', 'sqrt'].includes(t.v)) name = `\\${t.v}`;
  else return null;
  k++;
  // a subscript: part of the name
  const op = (j: number, v: string) => ts[j]?.t === 'op' && (ts[j] as { v: string }).v === v;
  const simple = (j: number) => ts[j]?.t === 'num' || (ts[j]?.t === 'id' && String(ts[j].v).length === 1);
  if (op(k, '_') && simple(k + 1)) return { name: `${name}_${ts[k + 1].v}`, end: k + 2 };
  if (op(k, '_') && op(k + 1, '{')) {
    let j = k + 2, sub = '';
    for (; simple(j); j++) sub += String(ts[j].v);
    if (sub && op(j, '}')) return { name: `${name}_${sub}`, end: j + 1 };
  }
  return { name, end: k };
}

/**
 * What a formula defines, added to `defs`: name = value (a = 2, v_1 = \begin{pmatrix}…), or
 * a function, f(x) = … or f(x, y) = …. One that gives no value (y = 2x + 1, with x unknown)
 * defines nothing. Whether it defined something.
 */
export function define(tex: string, defs: Defs): boolean {
  let ts: Tok[];
  try {
    ts = tokens(plain(tex));
  } catch {
    return false;
  }
  const { sides, rels } = relations(ts);
  // (a = 2 + 3 = 5, worked out: a is what's after its first =)
  if (!rels.length || rels.some((r) => r !== '=')) return false;
  const [[a, b], [c, d]] = sides;
  const head = nameAt(ts, a);
  if (!head) return false;
  const op = (j: number, v: string) => ts[j]?.t === 'op' && (ts[j] as { v: string }).v === v;
  try {
    if (head.end === b) {
      const r = readTokens(ts, c, d, { defs, eval: true });
      const v: Value = r.m ? r.m({}) : r.f({});
      if (typeof v === 'number' ? Number.isNaN(v) : v.flat().some(Number.isNaN)) return false;
      defs.vals.set(head.name, v);
      defs.fns.delete(head.name);
      return true;
    }
    // f(x) = …, f(x, y) = …: its letters, between brackets
    let k = head.end;
    const left = op(k, '(') ? 1 : ts[k]?.t === 'cmd' && (ts[k] as { v: string }).v === 'left' && op(k + 1, '(') ? 2 : 0;
    if (!left) return false;
    k += left;
    const params: string[] = [];
    for (;;) {
      const p = nameAt(ts, k);
      if (!p) return false;
      params.push(p.name);
      k = p.end;
      if (op(k, ',')) k++;
      else break;
    }
    const close = left === 2 ? ts[k]?.t === 'cmd' && (ts[k] as { v: string }).v === 'right' && op(k + 1, ')') : op(k, ')');
    if (!close || k + left !== b) return false;
    const body = readTokens(ts, c, d, { defs, eval: true, bound: params });
    defs.fns.set(head.name, { params, body });
    defs.vals.delete(head.name);
    return true;
  } catch {
    return false;
  }
}

/** The note's definitions, from its formulas in order (each as LaTeX): a later one overrides an earlier. */
export function definitions(formulas: string[]): Defs {
  const defs = noDefs();
  for (const tex of formulas) define(tex, defs);
  sources.set(defs, formulas);
  return defs;
}

/** The formulas each set of definitions was made from (to make them again elsewhere, as in a worker). */
const sources = new WeakMap<Defs, string[]>();
export const definedFrom = (defs: Defs | null | undefined): string[] | null => (defs && sources.get(defs)) ?? null;
