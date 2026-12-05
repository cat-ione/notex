// latest.json for a rolling release (see .github/workflows/release.yml): what the desktop app's
// updater reads to find the newest build of its channel, with each system's update and its
// signature. Printed; fails (no latest.json) when the builds weren't signed.
//
//   node tools/latest-json.mjs <folder of the files> <nightly|release> <run number> <owner/repo>
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const [dir, channel, run, repo] = process.argv.slice(2);
const files = readdirSync(dir);
const base = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const version = `${base.version.replace(/-.*$/, '')}-${Number(run) % 65536}`;
const url = (f) => `https://github.com/${repo}/releases/download/${channel}/${encodeURIComponent(f)}`;

/** The update ending in `end`, with its signature, or null. */
function update(end) {
  const f = files.find((n) => n.endsWith(end));
  if (!f || !files.includes(`${f}.sig`)) return null;
  return { signature: readFileSync(join(dir, `${f}.sig`), 'utf8').trim(), url: url(f) };
}

const platforms = {};
const nsis = update('-setup.exe'), msi = update('.msi'), mac = update('.app.tar.gz'), linux = update('.AppImage');
if (nsis) Object.assign(platforms, { 'windows-x86_64': nsis, 'windows-x86_64-nsis': nsis });
if (msi) Object.assign(platforms, { 'windows-x86_64-msi': msi, ...(nsis ? {} : { 'windows-x86_64': msi }) });
// (one universal app for both kinds of Mac)
if (mac) Object.assign(platforms, { 'darwin-aarch64': mac, 'darwin-x86_64': mac });
if (linux) Object.assign(platforms, { 'linux-x86_64': linux });

if (!Object.keys(platforms).length) {
  console.error('no signed updates: latest.json left out (is the TAURI_SIGNING_PRIVATE_KEY secret set?)');
  process.exit(1);
}
console.log(JSON.stringify({ version, notes: `notex ${channel} build ${run}`, pub_date: new Date().toISOString(), platforms }, null, 2));
