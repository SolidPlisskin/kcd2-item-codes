#!/usr/bin/env node
// Assembles dist/Vision Test.app — a double-clickable macOS bundle.
//
// This deliberately does NOT compile a single-file executable. Node's SEA
// support works by injecting a blob into the node binary, which invalidates its
// code signature; on Apple Silicon an unsigned binary will not execute at all
// until it is re-signed. Copying the signed node binary unmodified sidesteps
// that: the signature stays intact and there is nothing to re-sign.
//
// Build it on the Mac you intend to run it on. A bundle downloaded from the
// internet carries com.apple.quarantine and Gatekeeper will refuse to open it;
// one you built locally has no quarantine attribute and just runs.

import fs from 'node:fs/promises';
import path from 'node:path';
import { homedir } from 'node:os';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const APP = path.join(ROOT, 'dist', 'Vision Test.app');
const CONTENTS = path.join(APP, 'Contents');
const MACOS = path.join(CONTENTS, 'MacOS');
const RESOURCES = path.join(CONTENTS, 'Resources');
const PAYLOAD = path.join(RESOURCES, 'app');

/** Everything the server needs at runtime. */
const PAYLOAD_ENTRIES = ['server.js', 'lib', 'public', 'package.json', 'node_modules'];

const INFO_PLIST = `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleName</key><string>Vision Test</string>
  <key>CFBundleDisplayName</key><string>Vision Test</string>
  <key>CFBundleIdentifier</key><string>local.vision-test</string>
  <key>CFBundleVersion</key><string>1.0.0</string>
  <key>CFBundleShortVersionString</key><string>1.0.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>launch</string>
  <key>LSMinimumSystemVersion</key><string>11.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`;

// Resolves its own location so the bundle can be moved anywhere, and picks a
// free port so a second copy does not collide with a running one.
const LAUNCHER = `#!/bin/sh
set -e
here=$(cd "$(dirname "$0")/../Resources" && pwd)
export VISION_TEST_AUTOQUIT=1
exec "$here/node" "$here/app/server.js"
`;

async function copyInto(source, destination) {
  await fs.cp(source, destination, { recursive: true, dereference: true });
}

const nodeBinary = process.execPath;

if (process.platform !== 'darwin') {
  console.warn(
    `Warning: building on ${process.platform}. The bundle will contain a ${process.platform} node binary\n` +
      '         and will not run on macOS. Useful for checking the layout; rebuild on the Mac to use it.\n',
  );
}

await fs.rm(APP, { recursive: true, force: true });
await fs.mkdir(MACOS, { recursive: true });
await fs.mkdir(PAYLOAD, { recursive: true });

for (const entry of PAYLOAD_ENTRIES) {
  const source = path.join(ROOT, entry);
  try {
    await copyInto(source, path.join(PAYLOAD, entry));
  } catch (error) {
    if (error.code !== 'ENOENT') throw error;
    if (entry === 'node_modules') {
      throw new Error('node_modules is missing — run `npm install` before building the app.');
    }
    throw error;
  }
}

// Copying preserves the embedded signature, so the bundled node stays valid.
await fs.copyFile(nodeBinary, path.join(RESOURCES, 'node'));
await fs.chmod(path.join(RESOURCES, 'node'), 0o755);

await fs.writeFile(path.join(CONTENTS, 'Info.plist'), INFO_PLIST);
await fs.writeFile(path.join(MACOS, 'launch'), LAUNCHER);
await fs.chmod(path.join(MACOS, 'launch'), 0o755);

// PkgInfo is legacy but cheap, and some Finder paths still look for it.
await fs.writeFile(path.join(CONTENTS, 'PkgInfo'), 'APPL????');

const size = await directorySize(APP);
console.log(`Built ${path.relative(process.cwd(), APP)} (${(size / 1024 / 1024).toFixed(0)} MB)`);

if (process.argv.includes('--desktop')) {
  await copyToDesktop();
} else {
  console.log('Double-click it. Closing the browser tab quits the app.');
  if (process.platform === 'darwin') {
    console.log('Pass --desktop to drop a copy on your Desktop, or move it to /Applications.');
  }
}

async function copyToDesktop() {
  const desktop = path.join(homedir(), 'Desktop');
  try {
    await fs.access(desktop);
  } catch {
    console.error(`No Desktop folder at ${desktop} — leaving the bundle in dist/.`);
    return;
  }

  const target = path.join(desktop, 'Vision Test.app');
  // Replace wholesale: copying over a stale bundle can leave orphaned files
  // from a previous build mixed in with the new ones.
  await fs.rm(target, { recursive: true, force: true });
  await copyInto(APP, target);

  console.log(`\n  ->  ${target}\n`);
  console.log('Double-click it. Closing the browser tab quits the app.');

  // Reveal it rather than leaving you to find it — a Desktop full of icons is
  // exactly where a new one goes unnoticed.
  if (process.platform === 'darwin') {
    const { execFile } = await import('node:child_process');
    execFile('open', ['-R', target], () => {});
  }
}

async function directorySize(dir) {
  let total = 0;
  for (const entry of await fs.readdir(dir, { withFileTypes: true, recursive: true })) {
    if (!entry.isFile()) continue;
    const stat = await fs.lstat(path.join(entry.parentPath ?? entry.path, entry.name));
    total += stat.size;
  }
  return total;
}
