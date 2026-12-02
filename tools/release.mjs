// A new version for a release: `pnpm release 0.2.0` sets it everywhere the version is written
// (package.json, the desktop app's tauri.conf.json and Cargo.toml), commits that, and tags it
// v0.2.0. Pushing the tag (git push origin v0.2.0) builds the installers for Windows, macOS and
// Linux (see .github/workflows/release.yml) into a draft release, to look over and publish.

import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const version = process.argv[2];
if (!/^\d+\.\d+\.\d+$/.test(version ?? '')) {
  console.error('usage: pnpm release <version>, as pnpm release 0.2.0');
  process.exit(1);
}
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) {
  console.error('commit or put away your changes first: the release is made from what is committed');
  process.exit(1);
}
if (git('tag', '--list', `v${version}`)) {
  console.error(`v${version} is tagged already`);
  process.exit(1);
}

/** Replace the first match of `re` in a file (it must be there). */
function set(path, re, to) {
  const text = readFileSync(path, 'utf8');
  if (!re.test(text)) throw new Error(`no version found in ${path}`);
  writeFileSync(path, text.replace(re, to));
}
set('package.json', /"version": "[^"]*"/, `"version": "${version}"`);
set('src-tauri/tauri.conf.json', /"version": "[^"]*"/, `"version": "${version}"`);
set('src-tauri/Cargo.toml', /^version = "[^"]*"/m, `version = "${version}"`);
// (Cargo.lock records the app's own version too)
try {
  set('src-tauri/Cargo.lock', /(name = "notex"\nversion = )"[^"]*"/, `$1"${version}"`);
} catch {}

git('add', 'package.json', 'src-tauri/tauri.conf.json', 'src-tauri/Cargo.toml', ...(git('ls-files', 'src-tauri/Cargo.lock') ? ['src-tauri/Cargo.lock'] : []));
git('commit', '-m', `Version ${version}`);
git('tag', `v${version}`);
console.log(`v${version} committed and tagged. Push it to build the installers:\n  git push origin HEAD v${version}`);
