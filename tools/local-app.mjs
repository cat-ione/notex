// "notex local" (Windows): an installed app that is always built from this folder, uncommitted
// changes included.
//
//   pnpm local            open it, built again first if the source changed since the last time
//   pnpm local --install  build it and put "notex local" in the Start menu, which does the same
//
// It's an app of its own, like the nightly (its own id, and so its own notes and settings). It
// builds in folders of its own too, so opening it doesn't disturb a dev server or a test run. If
// the source doesn't build just now, the last build that worked opens instead.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFileSync, existsSync, mkdirSync, readFileSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

if (process.platform !== 'win32') {
  console.error('notex local is for Windows only; use pnpm tauri build');
  process.exit(1);
}

const NAME = 'notex local';
const root = fileURLToPath(new URL('..', import.meta.url));
process.chdir(root);
const home = join(process.env.LOCALAPPDATA, NAME);
const exe = join(home, `${NAME}.exe`);
const stamp = join(home, 'built-from.txt');
// (the real file: a version manager's node is a link that goes away with its terminal)
const node = realpathSync(process.execPath);

/** A hash of everything the app is built from, as it is on disk now. */
function source() {
  const files = execFileSync(
    'git',
    ['ls-files', '-z', '-co', '--exclude-standard', '--', 'src', 'static', 'src-tauri', 'patches', 'package.json', 'pnpm-lock.yaml', 'pnpm-workspace.yaml', 'svelte.config.js', 'vite.config.*', 'tsconfig.json', 'tools/local-app.mjs'],
    { encoding: 'utf8', maxBuffer: 1 << 26 },
  );
  const hash = createHash('sha256');
  for (const f of [...new Set(files.split('\0'))].sort()) {
    // (a deleted file is still listed until that's committed)
    if (!f || f.endsWith('.test.ts') || !existsSync(f)) continue;
    const bytes = readFileSync(f);
    hash.update(`${f}\0${bytes.length}\0`).update(bytes);
  }
  return hash.digest('hex');
}

/** Build the app into `home`; false if it didn't build. */
function build() {
  const base = JSON.parse(readFileSync('src-tauri/tauri.conf.json', 'utf8'));
  const target = join(root, 'src-tauri', 'target', 'local');
  const config = join(home, 'tauri.local.conf.json');
  writeFileSync(
    config,
    JSON.stringify({
      productName: NAME,
      identifier: `${base.identifier}.local`,
      build: { beforeBuildCommand: 'node node_modules/vite/bin/vite.js build', frontendDist: '../.svelte-kit/local/site' },
      app: { windows: base.app.windows.map((w) => ({ ...w, title: NAME })) },
    }),
  );
  const run = spawnSync(node, ['node_modules/@tauri-apps/cli/tauri.js', 'build', '--no-bundle', '--config', config], {
    stdio: 'inherit',
    env: {
      ...process.env,
      PATH: dirname(node) + delimiter + process.env.PATH,
      VITE_CHANNEL: '',
      VITE_LOCAL: '1',
      BASE_PATH: '',
      KIT_OUT: '.svelte-kit/local',
      CARGO_TARGET_DIR: target,
      // (quick to build again, rather than as small as a release)
      CARGO_PROFILE_RELEASE_LTO: 'off',
      CARGO_PROFILE_RELEASE_CODEGEN_UNITS: '16',
      CARGO_PROFILE_RELEASE_INCREMENTAL: 'true',
    },
  });
  if (run.status !== 0) return false;
  // a running exe can't be overwritten, but it can be moved aside
  const old = join(home, 'old.exe');
  const next = join(home, 'next.exe');
  copyFileSync(join(target, 'release', 'notex.exe'), next);
  rmSync(old, { force: true });
  if (existsSync(exe)) renameSync(exe, old);
  renameSync(next, exe);
  return true;
}

/** Whether notex local is open; its window is brought to the front if so. */
function showRunning() {
  const script = `$p = Get-Process -Name '${NAME}','old' -ErrorAction Ignore | Where-Object { $_.Path -like "$env:LOCALAPPDATA\\${NAME}\\*" -and $_.MainWindowHandle -ne 0 } | Select-Object -First 1
if ($p) { [void](New-Object -ComObject WScript.Shell).AppActivate($p.Id); 'open' }`;
  return spawnSync('powershell', ['-NoProfile', '-Command', script], { encoding: 'utf8' }).stdout?.includes('open');
}

/**
 * "notex local" in the Start menu: this script, run by node in the plain Windows console. (Started
 * by itself, node would wait for Windows Terminal to open first, which can take many seconds.)
 */
function addShortcut() {
  const script = `$s = (New-Object -ComObject WScript.Shell).CreateShortcut((Join-Path ([Environment]::GetFolderPath('Programs')) '${NAME}.lnk'))
$s.TargetPath = "$env:SystemRoot\\System32\\conhost.exe"; $s.Arguments = '"' + $env:NX_NODE + '" "' + $env:NX_SCRIPT + '" --shortcut'; $s.WorkingDirectory = $env:NX_ROOT
$s.IconLocation = $env:NX_EXE + ',0'; $s.Description = 'notex, built from its source folder'; $s.Save()`;
  execFileSync('powershell', ['-NoProfile', '-Command', script], {
    stdio: 'inherit',
    env: { ...process.env, NX_NODE: node, NX_SCRIPT: fileURLToPath(import.meta.url), NX_ROOT: root, NX_EXE: exe },
  });
  console.log(`"${NAME}" is in the Start menu.`);
}

const install = process.argv.includes('--install');
mkdirSync(home, { recursive: true });

const now = source();
const stale = !existsSync(exe) || !existsSync(stamp) || readFileSync(stamp, 'utf8') !== now;
// (two copies open at once would share the same notes: close it to get a newer build)
if (!install && showRunning()) {
  if (stale) console.log(`${NAME} is already open. Close it and open it again to get your latest changes.`);
  process.exit(0);
}

let failed = false;
if (stale) {
  console.log('The source has changed: building notex…\n');
  failed = !build();
  if (!failed) writeFileSync(stamp, now);
}
if (install && !failed) addShortcut();
if (!install && existsSync(exe)) spawn(exe, [], { detached: true, stdio: 'ignore' }).unref();
if (failed) {
  console.error(existsSync(exe) ? '\nThe build failed (see above). The last build that worked is used instead.' : '\nThe build failed (see above).');
  // (from the shortcut, the window would close before the error could be read)
  if (process.argv.includes('--shortcut')) spawnSync('cmd', ['/c', 'pause'], { stdio: 'inherit' });
  process.exit(1);
}
