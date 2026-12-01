// Working a formula out (ctrl+enter in it): 2^{10} = gives 1024, and with what the note
// defines earlier (a = 2, f(x) = x^2, A = a matrix), f(a) + 1 = gives 5 and A^{-1} = its
// inverse. Read by math/read.ts; the value is written back as LaTeX, a fraction when it's one.

import { readTokens, relations, tokens, type Defs, type Mat, type Tok, type Value } from './read';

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

/** An expression worked out with the note's definitions: its value, or what's wrong. */
export function evaluate(tex: string, defs: Defs): { value: Value } | { error: string } {
  try {
    const ts = tokens(plain(tex));
    if (!ts.length) return { error: 'nothing to work out' };
    const r = readTokens(ts, 0, ts.length, { defs, eval: true });
    const value = r.m ? r.m({}) : r.f({});
    const bad = typeof value === 'number' ? Number.isNaN(value) : value.flat().some(Number.isNaN);
    if (bad) return { error: 'it has no value (not a number there)' };
    return { value };
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/** A number as LaTeX: whole, a fraction when it's one with a small bottom (unless `decimal`), else ten significant figures. */
export function numberTex(x: number, decimal = false): string {
  if (!Number.isFinite(x)) return x > 0 ? '\\infty' : '-\\infty';
  const near = (a: number, b: number) => Math.abs(a - b) <= 1e-10 * Math.max(1, Math.abs(a));
  if (Math.abs(x) < 1e-14) return '0';
  if (Math.abs(x) < 1e15 && Math.round(x) !== 0 && near(x, Math.round(x))) return String(Math.round(x));
  if (!decimal && Math.abs(x) < 1e6)
    for (let q = 2; q <= 1000; q++) {
      const p = Math.round(x * q);
      if (p && near(x, p / q)) return `${p < 0 ? '-' : ''}\\frac{${Math.abs(p)}}{${q}}`;
    }
  const s = x.toPrecision(10);
  const [m, e] = s.split('e');
  const mant = m.includes('.') ? m.replace(/0+$/, '').replace(/\.$/, '') : m;
  return e ? `${mant}\\times 10^{${Number(e)}}` : mant;
}

/** Whether LaTeX is a value as valueTex writes one (a formula's value worked out before: 5, -\frac{3}{4}, a matrix of them). */
export function isValueTex(tex: string): boolean {
  const t = tex.replace(/\s+/g, '');
  const num = /^-?(\d+(\.\d+)?(\\times10\^\{-?\d+\})?|\\frac\{\d+\}\{\d+\}|\\infty)$/;
  const m = /^\\begin\{pmatrix\}(.*)\\end\{pmatrix\}$/.exec(t);
  return m ? m[1].split(/\\\\|&/).every((x) => num.test(x)) : num.test(t);
}

/** A value as LaTeX: a number (see numberTex), or a matrix written out. */
export function valueTex(v: Value, decimal = false): string {
  if (typeof v === 'number') return numberTex(v, decimal);
  const m = v as Mat;
  return `\\begin{pmatrix}${m.map((r) => r.map((x) => numberTex(x, decimal)).join(' & ')).join(' \\\\ ')}\\end{pmatrix}`;
}
