#!/usr/bin/env node
// Bundles the app into one self-contained HTML file with no build tooling.
//
// The modules use plain relative ESM imports with no name collisions, so
// concatenating them in dependency order and stripping the import/export
// keywords is enough. That keeps the standalone build honest: it is the same
// source the served app runs, not a second copy that can drift.

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(HERE, '..');
const PUBLIC = path.join(ROOT, 'public');
const OUT = path.join(ROOT, 'dist', 'vision-test.html');

// Dependency order — each module may only use ones above it.
const MODULES = ['optics.js', 'staircase.js', 'profile.js', 'prompt.js', 'commands.js', 'app.js'];

/** Strip module syntax so the files can share one scope. */
function flatten(source, name) {
  const withoutImports = source.replace(
    /^import\s+[\s\S]*?from\s+'\.\/[^']+';\s*$/gm,
    '',
  );

  const remainingImport = withoutImports.match(/^\s*import\s.+$/m);
  if (remainingImport) {
    throw new Error(
      `${name}: unhandled import — the standalone build cannot resolve it:\n  ${remainingImport[0].trim()}`,
    );
  }

  return withoutImports
    .replace(/^export\s+(const|let|function|class|async)\s/gm, '$1 ')
    .replace(/^export\s+\{[^}]*\};?\s*$/gm, '');
}

const parts = [];
for (const name of MODULES) {
  const source = await fs.readFile(path.join(PUBLIC, name), 'utf8');
  parts.push(`/* ---- ${name} ---- */\n${flatten(source, name)}`);
}

const css = await fs.readFile(path.join(PUBLIC, 'style.css'), 'utf8');
const template = await fs.readFile(path.join(PUBLIC, 'index.html'), 'utf8');

const html = template
  .replace('<link rel="stylesheet" href="./style.css" />', `<style>\n${css}\n    </style>`)
  .replace(
    '<script type="module" src="./app.js"></script>',
    `<script type="module">\n${parts.join('\n\n')}\n    </script>`,
  );

if (html.includes('./app.js') || html.includes('./style.css')) {
  throw new Error('template changed shape — the inlining replacements no longer match');
}

await fs.mkdir(path.dirname(OUT), { recursive: true });
await fs.writeFile(OUT, html);

const kb = (Buffer.byteLength(html) / 1024).toFixed(0);
console.log(`Wrote ${path.relative(process.cwd(), OUT)} (${kb} KB, no external requests)`);
