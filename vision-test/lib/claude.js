// Turning measurements into a settings profile via Claude, with graceful
// degradation: API key / ant profile -> `claude` CLI -> local deterministic map.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import Anthropic from '@anthropic-ai/sdk';

import { buildProfile, MACOS_DEFAULTS } from './profile.js';
import { logContrastSensitivity, snellen } from '../public/optics.js';

const run = promisify(execFile);

const MODEL = 'claude-opus-5';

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

const PROFILE_SCHEMA = {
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

const SYSTEM_PROMPT = `You tune macOS display settings to a specific person's measured eyesight.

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

function buildUserMessage({ results, system, baseline }) {
  return `Vision test results:
- Acuity: logMAR ${results.logMAR.toFixed(2)} (${snellen(results.logMAR)})${
    results.acuityBelowRange ? ' — failed the largest letter presented, so this is a floor, not a measurement' : ''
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
${JSON.stringify(system.displays, null, 2)}

Current settings (null means never set, so macOS default applies):
${JSON.stringify(system.settings, null, 2)}

macOS stock defaults for reference:
${JSON.stringify(MACOS_DEFAULTS, null, 2)}

Deterministic baseline computed from these measurements:
${JSON.stringify(baseline.settings, null, 2)}

Return the profile.`;
}

/**
 * Resolution order: SDK (API key or `ant auth` profile) -> `claude` CLI -> local.
 * Always returns a usable profile; `source` says which path produced it.
 */
export async function requestProfile({ results, system }) {
  const baseline = buildProfile(results);
  const attempts = [];

  try {
    const profile = await viaSdk({ results, system, baseline });
    return { ...profile, source: 'api', attempts };
  } catch (error) {
    attempts.push({ path: 'api', error: error.message });
  }

  try {
    const profile = await viaCli({ results, system, baseline });
    return { ...profile, source: 'cli', attempts };
  } catch (error) {
    attempts.push({ path: 'cli', error: error.message });
  }

  return { ...baseline, attempts };
}

async function viaSdk({ results, system, baseline }) {
  const client = new Anthropic();

  const response = await client.messages.create({
    model: MODEL,
    max_tokens: 8000,
    system: SYSTEM_PROMPT,
    thinking: { type: 'adaptive' },
    output_config: {
      effort: 'medium',
      format: { type: 'json_schema', schema: PROFILE_SCHEMA },
    },
    messages: [{ role: 'user', content: buildUserMessage({ results, system, baseline }) }],
  });

  if (response.stop_reason === 'refusal') {
    throw new Error('model declined the request');
  }

  const text = response.content.find((block) => block.type === 'text')?.text;
  if (!text) throw new Error('no text block in response');
  return JSON.parse(text);
}

async function viaCli({ results, system, baseline }) {
  const prompt = `${SYSTEM_PROMPT}

${buildUserMessage({ results, system, baseline })}

Respond with JSON matching this schema and nothing else — no prose, no code fence:
${JSON.stringify(PROFILE_SCHEMA)}`;

  // Kept short deliberately: this is a fallback, and the local mapping behind
  // it is instant. Waiting minutes to discover the CLI is unauthenticated is
  // worse than dropping through.
  const { stdout } = await run('claude', ['-p', prompt], {
    timeout: 45_000,
    maxBuffer: 1024 * 1024,
  });
  return JSON.parse(extractJson(stdout));
}

/** The CLI may wrap JSON in a fence or add a stray line; salvage the object. */
function extractJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf('{');
  const end = candidate.lastIndexOf('}');
  if (start === -1 || end === -1) throw new Error('no JSON object in CLI output');
  return candidate.slice(start, end + 1);
}
