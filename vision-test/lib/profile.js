// Deterministic fallback mapping from measurements to settings.
//
// Used when Claude is unreachable, and as the baseline the model is handed so
// it is adjusting a sane starting point rather than inventing numbers.

import { logContrastSensitivity } from '../public/optics.js';

/** macOS stock values, for reference when a key has never been written. */
export const MACOS_DEFAULTS = {
  dockTileSize: 48,
  dockLargeSize: 64,
  dockMagnification: false,
  desktopIconSize: 64,
  desktopIconTextSize: 12,
  finderIconSize: 64,
  finderIconTextSize: 12,
  sidebarIconSize: 2,
  cursorSize: 1,
  safariDefaultZoom: 1,
  vscodeFontSize: 12,
  vscodeTerminalFontSize: 12,
};

/** Angular size of comfortable body text for an unimpaired reader, in arcmin. */
const NOMINAL_TEXT_ARCMIN = 22;

const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

/**
 * Round to the nearest `step`, then to a fixed precision.
 *
 * The second round is not cosmetic: `Math.round(1.38 / 0.05) * 0.05` is
 * 1.4000000000000001, and that string is what would reach `defaults write`.
 */
const snap = (value, step) => {
  const decimals = Math.max(0, -Math.floor(Math.log10(step)));
  return Number((Math.round(value / step) * step).toFixed(decimals));
};

/**
 * The scale factor everything else derives from.
 *
 * Preferred reading size is the strongest signal because the user chose it
 * directly. Acuity acts as a floor: someone who tolerates small text but cannot
 * resolve it still benefits from larger targets.
 */
export function magnification({ logMAR, preferredTextArcmin }) {
  const fromPreference = preferredTextArcmin
    ? preferredTextArcmin / NOMINAL_TEXT_ARCMIN
    : 1;
  // Damped: a full 10^logMAR scaling overshoots badly past 20/40.
  const fromAcuity = Math.pow(10, Math.max(0, logMAR) * 0.7);
  return clamp(Math.max(fromPreference, fromAcuity), 0.85, 2.5);
}

export function buildProfile(results) {
  const { logMAR, contrastThresholdPercent, preferredTextArcmin } = results;
  const scale = magnification({ logMAR, preferredTextArcmin });
  const logCS = logContrastSensitivity(contrastThresholdPercent);

  // Below ~1.5 log units, low-contrast UI chrome starts to disappear.
  const lowContrast = logCS < 1.5;
  const veryLowContrast = logCS < 1.2;

  const settings = {
    dockTileSize: clamp(snap(MACOS_DEFAULTS.dockTileSize * scale, 4), 32, 128),
    dockLargeSize: clamp(snap(MACOS_DEFAULTS.dockLargeSize * scale, 4), 48, 128),
    dockMagnification: scale > 1.25,

    desktopIconSize: clamp(snap(MACOS_DEFAULTS.desktopIconSize * scale, 8), 32, 128),
    desktopIconTextSize: clamp(Math.round(MACOS_DEFAULTS.desktopIconTextSize * scale), 10, 16),
    finderIconSize: clamp(snap(MACOS_DEFAULTS.finderIconSize * scale, 8), 32, 128),
    finderIconTextSize: clamp(Math.round(MACOS_DEFAULTS.finderIconTextSize * scale), 10, 16),

    // Only three discrete sizes exist: 1 small, 2 medium, 3 large. Stock is 2,
    // so an unremarkable result must land there rather than shrinking anything.
    sidebarIconSize: scale > 1.3 ? 3 : scale < 0.95 ? 1 : 2,

    cursorSize: clamp(Number((1 + (scale - 1) * 1.5).toFixed(2)), 1, 4),
    safariDefaultZoom: clamp(snap(scale, 0.05), 1, 2),

    vscodeFontSize: clamp(Math.round(MACOS_DEFAULTS.vscodeFontSize * scale), 10, 32),
    vscodeTerminalFontSize: clamp(Math.round(MACOS_DEFAULTS.vscodeTerminalFontSize * scale), 10, 32),

    increaseContrast: lowContrast,
    reduceTransparency: lowContrast || veryLowContrast,
  };

  return {
    summary: describe({ logMAR, logCS, scale }),
    concerns: concerns({ logMAR, logCS }),
    settings,
    rationale: {
      scale: `Interface scaled ${scale.toFixed(2)}x from macOS defaults.`,
      contrast: lowContrast
        ? `Contrast sensitivity ${logCS.toFixed(2)} log units is below the ~1.5 where low-contrast UI chrome starts to vanish, so contrast is raised and transparency reduced.`
        : `Contrast sensitivity ${logCS.toFixed(2)} log units is comfortable; translucency left alone.`,
    },
    displayScaling: {
      recommend: scale > 1.4,
      mode: scale > 1.4 ? 'larger text' : 'default',
      note:
        scale > 1.4
          ? 'Icon and font bumps only go so far; a scaled resolution would enlarge every app at once.'
          : 'Per-setting sizes are sufficient — no need to give up screen real estate.',
    },
    source: 'local',
  };
}

function describe({ logMAR, logCS, scale }) {
  const acuity =
    logMAR <= 0.0
      ? 'Acuity at or better than 20/20'
      : logMAR <= 0.2
        ? 'Acuity slightly below 20/20'
        : logMAR <= 0.5
          ? 'Acuity moderately reduced'
          : 'Acuity substantially reduced';
  const contrast = logCS >= 1.8 ? 'normal contrast sensitivity' : 'reduced contrast sensitivity';
  return `${acuity} with ${contrast}. Scaling the interface ${scale.toFixed(2)}x.`;
}

function concerns({ logMAR, logCS }) {
  const notes = [];
  if (logMAR > 0.3) {
    notes.push(
      'Measured acuity is worse than 20/40 — the threshold for an unrestricted driving licence in most places. Worth an eye exam; bigger icons do not fix refractive error.',
    );
  }
  if (logCS < 1.2) {
    notes.push(
      'Contrast sensitivity is well below normal, which can indicate cataract or retinal change and is not corrected by glasses. Worth mentioning to an optometrist.',
    );
  }
  notes.push(
    'This is a self-administered test on a consumer display with no gamma calibration. Treat it as a preference tuner, not a diagnosis.',
  );
  return notes;
}
