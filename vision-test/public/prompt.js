// The Claude request, shared by the Node server and the standalone HTML build
// so the two paths cannot drift apart.

import { logContrastSensitivity, snellen } from './optics.js';
import { MACOS_DEFAULTS } from './profile.js';

export const MODEL = 'claude-opus-5';

const SETTINGS_SCHEMA = {
  type: 'object',
  properties: {
    dockTileSize: { type: 'integer', minimum: 16, maximum: 128 },
    dockLargeSize: { type: 'integer', minimum: 16, maximum: 128 },
    dockMagnification: { type: 'boolean' },
    desktopIconSize: { type: 'integer', minimum: 16, maximum: 128 },
    desktopIconTextSize: { type: 'integer', minimum: 10, maximum: 16 },
    finderIconSize: { type: 'integer', minimum: 16, maximum: 128 },
    finderIconTextSize: { type: 'integer', minimum: 10, maximum: 16 },
    sidebarIconSize: { type: 'integer', minimum: 1, maximum: 3 },
    cursorSize: { type: 'number', minimum: 1, maximum: 4 },
    safariDefaultZoom: { type: 'number', minimum: 1, maximum: 3 },
    vscodeFontSize: { type: 'integer', minimum: 8, maximum: 40 },
    vscodeTerminalFontSize: { type: 'integer', minimum: 8, maximum: 40 },
    increaseContrast: { type: 'boolean' },
    reduceTransparency: { type: 'boolean' },
  },
  required: [
    'dockTileSize',
    'dockLargeSize',
    'dockMagnification',
    'desktopIconSize',
    'desktopIconTextSize',
    'finderIconSize',
    'finderIconTextSize',
    'sidebarIconSize',
    'cursorSize',
    'safariDefaultZoom',
    'vscodeFontSize',
    'vscodeTerminalFontSize',
    'increaseContrast',
    'reduceTransparency',
  ],
  additionalProperties: false,
};

export const PROFILE_SCHEMA = {
  type: 'object',
  properties: {
    summary: { type: 'string', description: 'Two sentences on what the results mean in practice.' },
    concerns: {
      type: 'array',
      items: { type: 'string' },
      description:
        'Anything worth flagging to the user, including when the honest advice is to see an optometrist rather than resize icons. Empty array if nothing stands out.',
    },
    settings: SETTINGS_SCHEMA,
    rationale: {
      type: 'object',
      properties: {
        scale: { type: 'string' },
        contrast: { type: 'string' },
      },
      required: ['scale', 'contrast'],
      additionalProperties: false,
    },
    displayScaling: {
      type: 'object',
      properties: {
        recommend: { type: 'boolean' },
        mode: { type: 'string', enum: ['larger text', 'default', 'more space'] },
        note: { type: 'string' },
      },
      required: ['recommend', 'mode', 'note'],
      additionalProperties: false,
    },
  },
  required: ['summary', 'concerns', 'settings', 'rationale', 'displayScaling'],
  additionalProperties: false,
};

export const SYSTEM_PROMPT = `You tune macOS display settings to a specific person's measured eyesight.

You are given a vision test result, the display hardware, the settings currently in
effect, and a deterministic baseline profile computed from the measurements. Adjust
that baseline where the context justifies it — display density, viewing distance, and
current settings all matter — and return the final values.

Guidance:
- The user chose their preferred reading size directly. That is the strongest signal;
  weight it above the acuity threshold.
- Scale coherently. An enormous Dock beside 12pt Finder labels looks broken.
- Do not scale past what the measurements support. Oversized UI costs screen space and
  is its own kind of unusable.
- macOS caps some values: sidebar icon size is 1, 2 or 3; Finder label text is 10-16pt.
- If a result suggests a medical issue rather than a preference, say so plainly in
  concerns. Larger icons do not correct refractive error or contrast loss.
- Keep summary and rationale to a couple of sentences each. No preamble.`;

export function buildUserMessage({ results, system, baseline }) {
  return `Vision test results:
- Acuity: logMAR ${results.logMAR.toFixed(2)} (${snellen(results.logMAR)})${
    results.acuityBelowRange
      ? ' — failed the largest letter presented, so this is a floor, not a measurement'
      : ''
  }${
    results.acuityDisplayLimited
      ? ' — limited by what the display can render, so acuity may be better than this'
      : ''
  }
- Contrast threshold: ${results.contrastThresholdPercent}% Weber (${logContrastSensitivity(
    results.contrastThresholdPercent,
  ).toFixed(2)} log contrast sensitivity)${
    results.contrastBelowRange ? ' — failed at full contrast, so this is a floor' : ''
  }
- Preferred reading size: ${results.preferredTextArcmin.toFixed(1)} arcmin (${results.preferredTextPx}px at the test distance)
- Viewing distance: ${results.viewingDistanceCm} cm
- Display density from card calibration: ${results.pxPerMm.toFixed(2)} CSS px/mm

Displays:
${JSON.stringify(system.displays ?? [], null, 2)}

Current settings (null means never set, so macOS default applies):
${JSON.stringify(system.settings ?? {}, null, 2)}

macOS stock defaults for reference:
${JSON.stringify(MACOS_DEFAULTS, null, 2)}

Deterministic baseline computed from these measurements:
${JSON.stringify(baseline.settings, null, 2)}

Return the profile.`;
}
