import test from 'node:test';
import assert from 'node:assert/strict';

import { buildProfile, magnification, MACOS_DEFAULTS } from '../public/profile.js';

const baseResults = {
  logMAR: 0.0,
  contrastThresholdPercent: 1.5,
  preferredTextArcmin: 22,
};

test('nominal eyesight leaves the interface near stock', () => {
  const { settings } = buildProfile(baseResults);
  assert.equal(settings.dockTileSize, MACOS_DEFAULTS.dockTileSize);
  assert.equal(settings.increaseContrast, false);
  assert.equal(settings.reduceTransparency, false);
});

test('an unremarkable result never shrinks anything below stock', () => {
  // Tuning for good eyesight should be a no-op, not a downgrade.
  for (const arcmin of [20, 22, 24]) {
    const { settings } = buildProfile({ ...baseResults, preferredTextArcmin: arcmin });
    for (const [key, stock] of Object.entries(MACOS_DEFAULTS)) {
      if (typeof stock !== 'number') continue;
      assert.ok(
        settings[key] >= stock,
        `${key} came out ${settings[key]}, below the macOS default ${stock}, at ${arcmin} arcmin`,
      );
    }
  }
});

test('every numeric setting is clean enough to hand to `defaults write`', () => {
  // Floats reach the shell as strings, so 1.4000000000000001 would be written
  // verbatim. Guard the whole surface, not just the case that bit us.
  for (let logMAR = 0; logMAR <= 0.8; logMAR += 0.05) {
    for (const arcmin of [18, 22, 26.5, 31, 44]) {
      const { settings } = buildProfile({ ...baseResults, logMAR, preferredTextArcmin: arcmin });
      for (const [key, value] of Object.entries(settings)) {
        if (typeof value !== 'number') continue;
        const rendered = String(value);
        assert.ok(
          rendered.length <= 6 && !/\d{6,}/.test(rendered),
          `${key} rendered as ${rendered} at logMAR ${logMAR.toFixed(2)}, arcmin ${arcmin}`,
        );
      }
    }
  }
});

test('integer-only settings never come out fractional', () => {
  const integerKeys = [
    'dockTileSize',
    'dockLargeSize',
    'desktopIconSize',
    'desktopIconTextSize',
    'finderIconSize',
    'finderIconTextSize',
    'sidebarIconSize',
    'vscodeFontSize',
    'vscodeTerminalFontSize',
  ];
  for (let arcmin = 14; arcmin <= 50; arcmin += 1.5) {
    const { settings } = buildProfile({ ...baseResults, preferredTextArcmin: arcmin });
    for (const key of integerKeys) {
      assert.ok(Number.isInteger(settings[key]), `${key} = ${settings[key]} at ${arcmin} arcmin`);
    }
  }
});

test('settings stay inside the ranges macOS accepts', () => {
  for (const logMAR of [-0.3, 0, 0.4, 1.0, 1.4]) {
    for (const arcmin of [12, 22, 60]) {
      const { settings } = buildProfile({ ...baseResults, logMAR, preferredTextArcmin: arcmin });
      assert.ok(settings.sidebarIconSize >= 1 && settings.sidebarIconSize <= 3);
      assert.ok(settings.desktopIconTextSize >= 10 && settings.desktopIconTextSize <= 16);
      assert.ok(settings.finderIconTextSize >= 10 && settings.finderIconTextSize <= 16);
      assert.ok(settings.cursorSize >= 1 && settings.cursorSize <= 4);
      assert.ok(settings.safariDefaultZoom >= 1 && settings.safariDefaultZoom <= 2);
      assert.ok(settings.dockTileSize >= 16 && settings.dockTileSize <= 128);
    }
  }
});

test('magnification is monotonic and bounded', () => {
  const small = magnification({ logMAR: 0, preferredTextArcmin: 16 });
  const medium = magnification({ logMAR: 0, preferredTextArcmin: 26 });
  const large = magnification({ logMAR: 0, preferredTextArcmin: 40 });
  assert.ok(small < medium && medium < large);
  assert.ok(magnification({ logMAR: 2, preferredTextArcmin: 200 }) <= 2.5);
  assert.ok(magnification({ logMAR: -0.3, preferredTextArcmin: 5 }) >= 0.85);
});

test('poor acuity raises magnification even when small text was tolerated', () => {
  const tolerantButImpaired = magnification({ logMAR: 0.6, preferredTextArcmin: 18 });
  assert.ok(tolerantButImpaired > 1, 'acuity should act as a floor on scaling');
});

test('reduced contrast sensitivity turns on the contrast settings', () => {
  const { settings } = buildProfile({ ...baseResults, contrastThresholdPercent: 12 });
  assert.equal(settings.increaseContrast, true);
  assert.equal(settings.reduceTransparency, true);
});

test('poor results are flagged rather than silently accommodated', () => {
  const { concerns } = buildProfile({
    ...baseResults,
    logMAR: 0.6,
    contrastThresholdPercent: 25,
  });
  assert.ok(concerns.some((note) => /eye exam|optometrist/i.test(note)));
  assert.ok(concerns.some((note) => /not a diagnosis/i.test(note)));
});

test('a clean result still carries the not-a-diagnosis caveat', () => {
  const { concerns } = buildProfile(baseResults);
  assert.ok(concerns.some((note) => /not a diagnosis/i.test(note)));
});
