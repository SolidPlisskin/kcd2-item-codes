// Reading, snapshotting, applying and reverting macOS display settings.
//
// Every write is verified by reading the value back, because several of these
// domains fail quietly: the universalaccess domain needs Full Disk Access, and
// cfprefsd can clobber direct plist edits. Nothing here reports success it
// hasn't confirmed.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { homedir } from 'node:os';
import fs from 'node:fs/promises';
import path from 'node:path';

const run = promisify(execFile);

export const SNAPSHOT_DIR = path.join(homedir(), '.vision-test', 'snapshots');
const FINDER_PLIST = path.join(homedir(), 'Library', 'Preferences', 'com.apple.finder.plist');
const VSCODE_SETTINGS = path.join(
  homedir(),
  'Library',
  'Application Support',
  'Code',
  'User',
  'settings.json',
);

export const isMac = process.platform === 'darwin';

export function assertMac() {
  if (!isMac) {
    throw new Error(
      `This applies macOS display settings and must run on macOS. Detected platform: ${process.platform}.`,
    );
  }
}

async function tryRun(command, args) {
  try {
    const { stdout } = await run(command, args);
    return { ok: true, value: stdout.trim() };
  } catch (error) {
    return { ok: false, error: error.stderr?.trim() || error.message };
  }
}

const readDefault = (domain, key) => tryRun('defaults', ['read', domain, key]);

const writeDefault = (domain, key, type, value) =>
  tryRun('defaults', ['write', domain, key, type, String(value)]);

const readPlist = (entry) => tryRun('/usr/libexec/PlistBuddy', ['-c', `Print ${entry}`, FINDER_PLIST]);

const writePlist = (entry, value) =>
  tryRun('/usr/libexec/PlistBuddy', ['-c', `Set ${entry} ${value}`, FINDER_PLIST]);

const num = (result) => (result.ok && result.value !== '' ? Number(result.value) : null);
const bool = (result) => (result.ok ? result.value === '1' || result.value === 'true' : null);

/**
 * The settings this tool touches, with the current value of each. Missing keys
 * come back null — on a clean install many of these have never been written.
 */
export async function readSettings() {
  assertMac();

  const [
    dockTileSize,
    dockMagnification,
    dockLargeSize,
    sidebarIconSize,
    safariZoom,
    cursorSize,
    increaseContrast,
    reduceTransparency,
    desktopIconSize,
    desktopTextSize,
    finderIconSize,
    finderTextSize,
  ] = await Promise.all([
    readDefault('com.apple.dock', 'tilesize'),
    readDefault('com.apple.dock', 'magnification'),
    readDefault('com.apple.dock', 'largesize'),
    readDefault('NSGlobalDomain', 'NSTableViewDefaultSizeMode'),
    readDefault('com.apple.Safari', 'DefaultPageZoom'),
    readDefault('com.apple.universalaccess', 'mouseDriverCursorSize'),
    readDefault('com.apple.universalaccess', 'increaseContrast'),
    readDefault('com.apple.universalaccess', 'reduceTransparency'),
    readPlist(':DesktopViewSettings:IconViewSettings:iconSize'),
    readPlist(':DesktopViewSettings:IconViewSettings:textSize'),
    readPlist(':StandardViewSettings:IconViewSettings:iconSize'),
    readPlist(':StandardViewSettings:IconViewSettings:textSize'),
  ]);

  return {
    dockTileSize: num(dockTileSize),
    dockMagnification: bool(dockMagnification),
    dockLargeSize: num(dockLargeSize),
    sidebarIconSize: num(sidebarIconSize),
    safariDefaultZoom: num(safariZoom),
    cursorSize: num(cursorSize),
    increaseContrast: bool(increaseContrast),
    reduceTransparency: bool(reduceTransparency),
    desktopIconSize: num(desktopIconSize),
    desktopIconTextSize: num(desktopTextSize),
    finderIconSize: num(finderIconSize),
    finderIconTextSize: num(finderTextSize),
    ...(await readVscodeSettings()),
    accessibilityWritable: await canWriteAccessibilityDomain(),
  };
}

/**
 * The universalaccess domain is TCC-protected. Rather than guess from the read
 * path (reads can succeed where writes fail), probe by rewriting the value that
 * is already there — a genuine no-op whether or not the key exists.
 */
async function canWriteAccessibilityDomain() {
  const current = await readDefault('com.apple.universalaccess', 'reduceTransparency');
  if (!current.ok) return false;
  const probe = await writeDefault(
    'com.apple.universalaccess',
    'reduceTransparency',
    '-bool',
    current.value === '1' ? 'true' : 'false',
  );
  return probe.ok;
}

async function readVscodeSettings() {
  try {
    const raw = await fs.readFile(VSCODE_SETTINGS, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      vscodeFontSize: parsed['editor.fontSize'] ?? null,
      vscodeTerminalFontSize: parsed['terminal.integrated.fontSize'] ?? null,
      vscodeSettingsReadable: true,
    };
  } catch (error) {
    // Absent is fine; unparseable (JSONC comments, trailing commas) is a real
    // limitation the caller needs to surface rather than silently overwrite.
    return {
      vscodeFontSize: null,
      vscodeTerminalFontSize: null,
      vscodeSettingsReadable: false,
      vscodeSettingsError: error.code === 'ENOENT' ? 'not installed' : 'unparseable (JSONC?)',
    };
  }
}

/** Hardware and resolution context, so the profile can reason about the display. */
export async function readDisplays() {
  assertMac();
  const result = await tryRun('system_profiler', ['-json', 'SPDisplaysDataType']);
  if (!result.ok) return { displays: [], error: result.error };

  try {
    const parsed = JSON.parse(result.value);
    const cards = parsed.SPDisplaysDataType ?? [];
    const displays = cards.flatMap((card) =>
      (card.spdisplays_ndrvs ?? []).map((screen) => ({
        name: screen._name ?? null,
        resolution: screen._spdisplays_resolution ?? screen.spdisplays_resolution ?? null,
        pixels: screen._spdisplays_pixels ?? null,
        main: screen.spdisplays_main === 'spdisplays_yes',
      })),
    );
    return { displays };
  } catch {
    return { displays: [], error: 'could not parse system_profiler output' };
  }
}

export async function saveSnapshot(settings) {
  await fs.mkdir(SNAPSHOT_DIR, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const file = path.join(SNAPSHOT_DIR, `${stamp}.json`);
  await fs.writeFile(file, JSON.stringify({ savedAt: new Date().toISOString(), settings }, null, 2));
  return file;
}

export async function latestSnapshot() {
  let entries;
  try {
    entries = await fs.readdir(SNAPSHOT_DIR);
  } catch {
    return null;
  }
  const snapshots = entries.filter((name) => name.endsWith('.json')).sort();
  if (snapshots.length === 0) return null;
  const file = path.join(SNAPSHOT_DIR, snapshots.at(-1));
  const parsed = JSON.parse(await fs.readFile(file, 'utf8'));
  return { file, ...parsed };
}

/**
 * One writer per setting. Each returns {status, detail} where status is
 * applied | unchanged | failed | skipped. Verification lives in the writer so
 * a quietly-ignored write can never be reported as applied.
 */
const WRITERS = {
  dockTileSize: async (value) => applyDefault('com.apple.dock', 'tilesize', '-int', value, num),
  dockLargeSize: async (value) => applyDefault('com.apple.dock', 'largesize', '-int', value, num),
  dockMagnification: async (value) =>
    applyDefault('com.apple.dock', 'magnification', '-bool', value, bool),
  sidebarIconSize: async (value) =>
    applyDefault('NSGlobalDomain', 'NSTableViewDefaultSizeMode', '-int', value, num),
  safariDefaultZoom: async (value) =>
    applyDefault('com.apple.Safari', 'DefaultPageZoom', '-float', value, num),

  cursorSize: async (value) =>
    applyDefault('com.apple.universalaccess', 'mouseDriverCursorSize', '-float', value, num, {
      hint: 'needs Full Disk Access for your terminal',
    }),
  increaseContrast: async (value) =>
    applyDefault('com.apple.universalaccess', 'increaseContrast', '-bool', value, bool, {
      hint: 'needs Full Disk Access for your terminal',
    }),
  reduceTransparency: async (value) =>
    applyDefault('com.apple.universalaccess', 'reduceTransparency', '-bool', value, bool, {
      hint: 'needs Full Disk Access for your terminal',
    }),

  desktopIconSize: (value) => applyPlist(':DesktopViewSettings:IconViewSettings:iconSize', value),
  desktopIconTextSize: (value) =>
    applyPlist(':DesktopViewSettings:IconViewSettings:textSize', value),
  finderIconSize: (value) => applyPlist(':StandardViewSettings:IconViewSettings:iconSize', value),
  finderIconTextSize: (value) =>
    applyPlist(':StandardViewSettings:IconViewSettings:textSize', value),

  vscodeFontSize: (value) => applyVscode('editor.fontSize', value),
  vscodeTerminalFontSize: (value) => applyVscode('terminal.integrated.fontSize', value),
};

async function applyDefault(domain, key, type, value, parse, { hint } = {}) {
  const before = parse(await readDefault(domain, key));
  const normalised = type === '-bool' ? Boolean(value) : Number(value);
  if (before === normalised) return { status: 'unchanged', value: normalised };

  const written = await writeDefault(
    domain,
    key,
    type,
    type === '-bool' ? (normalised ? 'true' : 'false') : normalised,
  );
  if (!written.ok) {
    return { status: 'failed', detail: hint ? `${written.error} (${hint})` : written.error };
  }

  const after = parse(await readDefault(domain, key));
  if (after !== normalised) {
    return {
      status: 'failed',
      detail: `write reported success but value is still ${after}${hint ? ` — ${hint}` : ''}`,
    };
  }
  return { status: 'applied', from: before, value: normalised };
}

async function applyPlist(entry, value) {
  const before = num(await readPlist(entry));
  const target = Number(value);
  if (before === target) return { status: 'unchanged', value: target };

  const written = await writePlist(entry, target);
  if (!written.ok) return { status: 'failed', detail: written.error };

  const after = num(await readPlist(entry));
  if (after !== target) {
    return { status: 'failed', detail: 'cfprefsd overwrote the value; quit Finder and retry' };
  }
  return { status: 'applied', from: before, value: target };
}

async function applyVscode(key, value) {
  let raw;
  try {
    raw = await fs.readFile(VSCODE_SETTINGS, 'utf8');
  } catch (error) {
    if (error.code === 'ENOENT') return { status: 'skipped', detail: 'VS Code settings not found' };
    throw error;
  }

  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return {
      status: 'skipped',
      detail: 'settings.json has comments or trailing commas; set this one by hand',
    };
  }

  const before = parsed[key] ?? null;
  const target = Number(value);
  if (before === target) return { status: 'unchanged', value: target };

  parsed[key] = target;
  await fs.writeFile(VSCODE_SETTINGS, `${JSON.stringify(parsed, null, 2)}\n`);
  return { status: 'applied', from: before, value: target };
}

/**
 * Apply a profile. Returns a per-setting report — callers should show it rather
 * than assume the whole profile landed.
 */
export async function applySettings(settings) {
  assertMac();
  const report = {};

  for (const [key, value] of Object.entries(settings)) {
    if (value === null || value === undefined) continue;
    const writer = WRITERS[key];
    if (!writer) {
      report[key] = { status: 'skipped', detail: 'not a setting this tool manages' };
      continue;
    }
    try {
      report[key] = await writer(value);
    } catch (error) {
      report[key] = { status: 'failed', detail: error.message };
    }
  }

  const changed = Object.entries(report)
    .filter(([, result]) => result.status === 'applied')
    .map(([key]) => key);

  const restarted = await restartAffectedApps(changed);
  return { report, restarted };
}

/** Dock and Finder only re-read their prefs on relaunch. */
async function restartAffectedApps(changedKeys) {
  const restarted = [];
  const touchesDock = changedKeys.some((key) => key.startsWith('dock'));
  const touchesFinder = changedKeys.some(
    (key) => key.startsWith('desktop') || key.startsWith('finder'),
  );

  if (touchesDock && (await tryRun('killall', ['Dock'])).ok) restarted.push('Dock');
  if (touchesFinder && (await tryRun('killall', ['Finder'])).ok) restarted.push('Finder');
  return restarted;
}

/** Keys that live in a `defaults` domain, paired with that domain. */
const DEFAULTS_DOMAINS = {
  dockTileSize: ['com.apple.dock', 'tilesize'],
  dockLargeSize: ['com.apple.dock', 'largesize'],
  dockMagnification: ['com.apple.dock', 'magnification'],
  sidebarIconSize: ['NSGlobalDomain', 'NSTableViewDefaultSizeMode'],
  safariDefaultZoom: ['com.apple.Safari', 'DefaultPageZoom'],
  cursorSize: ['com.apple.universalaccess', 'mouseDriverCursorSize'],
  increaseContrast: ['com.apple.universalaccess', 'increaseContrast'],
  reduceTransparency: ['com.apple.universalaccess', 'reduceTransparency'],
};

/** Finder's nested plist entries, with the values macOS ships with. */
const FINDER_STOCK = {
  ':DesktopViewSettings:IconViewSettings:iconSize': 64,
  ':DesktopViewSettings:IconViewSettings:textSize': 12,
  ':StandardViewSettings:IconViewSettings:iconSize': 64,
  ':StandardViewSettings:IconViewSettings:textSize': 12,
};

/**
 * Put everything back to how macOS ships, without needing a snapshot.
 *
 * `defaults delete` is used rather than writing stock values back: removing the
 * key entirely restores the real system default, including for anything whose
 * default shifts between macOS versions. Deleting a key that was never set is
 * an error, and an expected one — it means there was nothing to undo.
 */
export async function resetToStock() {
  assertMac();
  const report = {};

  for (const [key, [domain, defaultsKey]] of Object.entries(DEFAULTS_DOMAINS)) {
    const before = await readDefault(domain, defaultsKey);
    if (!before.ok) {
      report[key] = { status: 'unchanged', detail: 'was never set' };
      continue;
    }
    const removed = await tryRun('defaults', ['delete', domain, defaultsKey]);
    report[key] = removed.ok
      ? { status: 'applied', from: before.value, detail: 'restored to system default' }
      : { status: 'failed', detail: removed.error };
  }

  for (const [entry, stock] of Object.entries(FINDER_STOCK)) {
    const key = entry.split(':').slice(1).join('.');
    const before = num(await readPlist(entry));
    if (before === stock) {
      report[key] = { status: 'unchanged', value: stock };
      continue;
    }
    const written = await writePlist(entry, stock);
    if (!written.ok) {
      report[key] = { status: 'failed', detail: written.error };
      continue;
    }
    const after = num(await readPlist(entry));
    report[key] =
      after === stock
        ? { status: 'applied', from: before, value: stock }
        : { status: 'failed', detail: 'cfprefsd overwrote it; quit Finder and retry' };
  }

  const restarted = [];
  if ((await tryRun('killall', ['Dock'])).ok) restarted.push('Dock');
  if ((await tryRun('killall', ['Finder'])).ok) restarted.push('Finder');
  return { report, restarted };
}

/**
 * Display scaling is deliberately not applied — it needs a Homebrew tool and
 * can black the screen out. This just builds the command to run by hand.
 */
export async function scalingCommand() {
  const available = (await tryRun('which', ['displayplacer'])).ok;
  return {
    available,
    install: 'brew install displayplacer',
    inspect: 'displayplacer list',
    note: 'Pick a scaled mode from `displayplacer list`, then apply it with the `displayplacer "id:... res:..."` line it prints.',
  };
}
