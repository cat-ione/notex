// `pnpm test:e2e:quiet [files…]`: the browser tests with fewer browsers at once and at a low
// priority (see playwright.config.ts), to run in the background while the machine is in use.
import { spawn } from 'node:child_process';

const run = spawn('pnpm', ['exec', 'playwright', 'test', ...process.argv.slice(2)], {
  stdio: 'inherit',
  shell: true,
  env: { ...process.env, QUIET: '1' },
});
run.on('exit', (code) => process.exit(code ?? 1));
