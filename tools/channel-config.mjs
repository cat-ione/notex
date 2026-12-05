// The desktop build's settings for its channel, merged over src-tauri/tauri.conf.json by
// `tauri build --config` (see .github/workflows/release.yml), printed as JSON:
//
//   node tools/channel-config.mjs <nightly|release|''> <run number>
//
// A rolling build is numbered (0.1.0-57: the version and the workflow's run), so the updater
// finds each newer one; it's signed for updates when the signing key is there
// (TAURI_SIGNING_PRIVATE_KEY). The nightly is an app of its own ("notex nightly", its own id and
// so its own notes and settings) that looks for updates in the nightly release.
import { readFileSync } from 'node:fs';

const [channel = '', run = '0'] = process.argv.slice(2);
const base = JSON.parse(readFileSync(new URL('../src-tauri/tauri.conf.json', import.meta.url), 'utf8'));
const out = {};
if (channel === 'nightly' || channel === 'release') {
  // (MSI wants a number after the dash, at most 65535)
  out.version = `${base.version.replace(/-.*$/, '')}-${Number(run) % 65536}`;
  if (process.env.TAURI_SIGNING_PRIVATE_KEY) out.bundle = { createUpdaterArtifacts: true };
}
if (channel === 'nightly') {
  out.productName = 'notex nightly';
  out.identifier = `${base.identifier}.nightly`;
  out.plugins = { updater: { endpoints: base.plugins.updater.endpoints.map((u) => u.replace('/download/release/', '/download/nightly/')) } };
}
console.log(JSON.stringify(out, null, 2));
