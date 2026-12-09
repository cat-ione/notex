import { expect, it } from 'vitest';

// No module imports itself through others: a loop makes the order modules start in depend on
// which is imported first, and a value used before its module has run is undefined.
const sources = import.meta.glob<string>(['./**/*.ts', './**/*.svelte', '!./**/*.test.ts'], { query: '?raw', import: 'default', eager: true });

/** The modules a source imports values from (`import type` is gone once built). */
function imports(path: string, text: string): string[] {
  const out: string[] = [];
  for (const [, names, spec] of text.matchAll(/^\s*import\s+(?!type\b)([^;]*?)\s+from\s+'([^']+)'/gm)) {
    const inner = names.replace(/[{}\s]/g, '');
    if (inner && inner.split(',').every((n) => n.startsWith('type'))) continue;
    const at = spec.startsWith('$lib/') ? './' + spec.slice(5) : spec.startsWith('.') ? join(path, spec) : null;
    const found = at && [at, at + '.ts', at + '.svelte.ts', at + '/index.ts'].find((p) => p in sources);
    if (found) out.push(found);
  }
  return out;
}

/** `spec` from the module at `from`, as a path from here (./a/b.ts). */
function join(from: string, spec: string): string {
  const parts = from.split('/').slice(0, -1);
  for (const p of spec.split('/')) {
    if (p === '..') parts.pop();
    else if (p !== '.') parts.push(p);
  }
  return parts.join('/');
}

it('no module imports itself through others', () => {
  const graph = new Map(Object.entries(sources).map(([p, text]) => [p, imports(p, text)]));
  expect(graph.size).toBeGreaterThan(100);
  const done = new Set<string>(), path: string[] = [], loops: string[] = [];
  const visit = (p: string) => {
    if (path.includes(p)) return void loops.push([...path.slice(path.indexOf(p)), p].join(' → '));
    if (done.has(p)) return;
    path.push(p);
    for (const q of graph.get(p) ?? []) visit(q);
    path.pop();
    done.add(p);
  };
  for (const p of graph.keys()) visit(p);
  expect(loops).toEqual([]);
});
