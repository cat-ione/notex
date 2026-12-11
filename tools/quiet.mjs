// `pnpm test:quiet`, `pnpm test:e2e:quiet [files…]`, `node tools/quiet.mjs <command…>`: a command
// at the lowest priority, so the machine stays usable while it runs. What it starts (the build,
// the browsers, the test workers) inherits the priority: on Windows from an idle-priority parent,
// elsewhere by niceness. QUIET also means fewer at once (see playwright.config.ts, vite.config.js).
import { spawn } from 'node:child_process';
import os from 'node:os';

try {
  os.setPriority(os.constants.priority.PRIORITY_LOW);
} catch {}
// (one line for the shell, an argument with a space in quotes)
const args = process.argv.slice(2).map((a) => (/[\s"]/.test(a) ? JSON.stringify(a) : a));
const run = spawn(['pnpm', 'exec', ...args].join(' '), {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, QUIET: '1' },
});
run.on('exit', (code) => process.exit(code ?? 1));
