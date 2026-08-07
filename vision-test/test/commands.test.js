import test from 'node:test';
import assert from 'node:assert/strict';

import { COVERED_KEYS, shellScript } from '../public/commands.js';
import { buildProfile } from '../public/profile.js';

const profile = buildProfile({
  logMAR: 0.3,
  contrastThresholdPercent: 6,
  preferredTextArcmin: 28,
});

test('every setting in a profile can be expressed as a command', () => {
  // Guards the standalone build: adding a setting must not silently produce a
  // script that quietly omits it.
  for (const key of Object.keys(profile.settings)) {
    assert.ok(COVERED_KEYS.includes(key), `no command defined for "${key}"`);
  }
});

test('the script mentions every setting value', () => {
  const script = shellScript(profile.settings);
  for (const [key, value] of Object.entries(profile.settings)) {
    if (typeof value === 'boolean') continue; // rendered as true/false, not searchable per key
    assert.ok(
      script.includes(String(value)),
      `${key} = ${value} does not appear in the generated script`,
    );
  }
});

test('the script reloads the apps whose settings it changed', () => {
  const script = shellScript(profile.settings);
  assert.match(script, /killall Dock/);
  assert.match(script, /killall Finder/);
});

test('accessibility writes carry the Full Disk Access warning', () => {
  const script = shellScript(profile.settings);
  const accessibilityLine = script.indexOf('universalaccess');
  const warning = script.indexOf('Full Disk Access');
  assert.ok(warning !== -1, 'no Full Disk Access warning in the script');
  assert.ok(warning < accessibilityLine, 'warning must precede the commands it applies to');
});

test('VS Code settings are notes, not pasteable commands', () => {
  const script = shellScript(profile.settings);
  for (const line of script.split('\n')) {
    if (line.includes('editor.fontSize') || line.includes('terminal.integrated.fontSize')) {
      assert.ok(line.trimStart().startsWith('#'), `pasteable VS Code line: ${line}`);
    }
  }
});

test('a partial settings object produces only the sections it covers', () => {
  const script = shellScript({ dockTileSize: 64 });
  assert.match(script, /defaults write com\.apple\.dock tilesize -int 64/);
  assert.ok(!script.includes('universalaccess'));
  assert.ok(!script.includes('PlistBuddy'));
});
