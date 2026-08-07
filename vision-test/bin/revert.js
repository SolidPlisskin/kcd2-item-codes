#!/usr/bin/env node
// Restore the settings captured before the most recent apply.

import { applySettings, assertMac, latestSnapshot } from '../lib/macos.js';

/** Keys that only exist as read-side context, not as things we can write back. */
const NOT_WRITABLE = new Set([
  'accessibilityWritable',
  'vscodeSettingsReadable',
  'vscodeSettingsError',
]);

try {
  assertMac();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

const snapshot = await latestSnapshot();
if (!snapshot) {
  console.error('No snapshots found — nothing to revert.');
  process.exit(1);
}

console.log(`Reverting to snapshot from ${snapshot.savedAt}`);
console.log(`  ${snapshot.file}\n`);

// A null in the snapshot means the key had never been written. There is no
// honest way to restore "unset" via `defaults write`, so those are reported
// rather than guessed at.
const restorable = {};
const unset = [];
for (const [key, value] of Object.entries(snapshot.settings)) {
  if (NOT_WRITABLE.has(key)) continue;
  if (value === null || value === undefined) unset.push(key);
  else restorable[key] = value;
}

const { report, restarted } = await applySettings(restorable);

for (const [key, result] of Object.entries(report)) {
  const detail = result.detail ? ` — ${result.detail}` : '';
  const value = result.value !== undefined ? ` -> ${result.value}` : '';
  console.log(`  ${result.status.padEnd(9)} ${key}${value}${detail}`);
}

if (unset.length > 0) {
  console.log(
    `\nThese had no value before and were left as-is (macOS has no "unset" write):\n  ${unset.join(', ')}`,
  );
  console.log('  To clear one by hand: defaults delete <domain> <key>');
}

if (restarted.length > 0) console.log(`\nRestarted: ${restarted.join(', ')}`);
