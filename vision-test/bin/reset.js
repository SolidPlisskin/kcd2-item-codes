#!/usr/bin/env node
// Restore macOS display settings to how the system ships.
//
// Unlike `npm run revert`, this needs no snapshot — use it when the settings
// were applied by pasting the generated commands, or when the snapshot itself
// is not the state you want back.

import { assertMac, resetToStock } from '../lib/macos.js';

try {
  assertMac();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

console.log('Restoring macOS display defaults…\n');

const { report, restarted } = await resetToStock();

for (const [key, result] of Object.entries(report)) {
  const detail = result.detail ? ` — ${result.detail}` : '';
  const from = result.from !== undefined ? ` (was ${result.from})` : '';
  console.log(`  ${result.status.padEnd(9)} ${key}${from}${detail}`);
}

if (restarted.length > 0) console.log(`\nRestarted: ${restarted.join(', ')}`);

const failed = Object.entries(report).filter(([, r]) => r.status === 'failed');
if (failed.length > 0) {
  console.log(
    '\nSome settings could not be reset. Accessibility ones need Full Disk Access for\n' +
      'your terminal; Finder ones sometimes need Finder quit first.',
  );
}

console.log(
  '\nVS Code font sizes are not touched here — they live in settings.json.\n' +
    'Remove "editor.fontSize" and "terminal.integrated.fontSize" by hand if you changed them.',
);
