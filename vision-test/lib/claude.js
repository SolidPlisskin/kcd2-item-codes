// Turning measurements into a settings profile via Claude, with graceful
// degradation: API key / ant profile -> `claude` CLI -> local deterministic map.

import { execFile } from 'node:child_process';
import { promisify } from 'node:util';

import Anthropic from '@anthropic-ai/sdk';

import { buildProfile } from '../public/profile.js';
import { MODEL, PROFILE_SCHEMA, SYSTEM_PROMPT, buildUserMessage } from '../public/prompt.js';

const run = promisify(execFile);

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
