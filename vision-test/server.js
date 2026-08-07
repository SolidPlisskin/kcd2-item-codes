// Local-only server. Serves the test to the browser and does the system work
// the browser cannot: reading state, calling Claude, writing settings.

import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';

import { requestProfile } from './lib/claude.js';
import {
  applySettings,
  isMac,
  readDisplays,
  readSettings,
  saveSnapshot,
  scalingCommand,
} from './lib/macos.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(HERE, 'public');
const PORT = Number(process.env.PORT ?? 4173);

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
};

const json = (res, status, body) => {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(payload),
  });
  res.end(payload);
};

async function readBody(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 1_000_000) throw new Error('request body too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
}

async function serveStatic(req, res) {
  const requested = new URL(req.url, 'http://localhost').pathname;
  const relative = requested === '/' ? 'index.html' : requested.slice(1);

  // Resolve and confine to PUBLIC_DIR — the path comes off the wire.
  const resolved = path.resolve(PUBLIC_DIR, relative);
  if (resolved !== PUBLIC_DIR && !resolved.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403).end('forbidden');
    return;
  }

  try {
    const body = await fs.readFile(resolved);
    res.writeHead(200, {
      'content-type': MIME[path.extname(resolved)] ?? 'application/octet-stream',
      'cache-control': 'no-store',
    });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
}

/**
 * Launched from the .app bundle there is no terminal to Ctrl-C, so the page
 * holds the process open: closing the tab stops the heartbeat and the app
 * exits. Off by default so `npm start` keeps behaving like a normal server.
 */
const AUTOQUIT = process.env.VISION_TEST_AUTOQUIT === '1';
const HEARTBEAT_TIMEOUT_MS = 20_000;
const STARTUP_GRACE_MS = 45_000;
let lastHeartbeat = null;

function startAutoQuitWatchdog() {
  const startedAt = Date.now();
  const timer = setInterval(() => {
    const waitingForFirstLoad = lastHeartbeat === null;
    const reference = waitingForFirstLoad ? startedAt : lastHeartbeat;
    const limit = waitingForFirstLoad ? STARTUP_GRACE_MS : HEARTBEAT_TIMEOUT_MS;

    if (Date.now() - reference > limit) {
      console.log(
        waitingForFirstLoad
          ? 'No browser connected — exiting.'
          : 'Browser closed — exiting.',
      );
      clearInterval(timer);
      server.close(() => process.exit(0));
      // The browser may hold a keep-alive socket open past close().
      setTimeout(() => process.exit(0), 1000).unref();
    }
  }, 2000);
  timer.unref();
}

const ROUTES = {
  'GET /api/ping': async () => {
    lastHeartbeat = Date.now();
    return { ok: true, autoquit: AUTOQUIT };
  },

  'GET /api/system': async () => {
    if (!isMac) {
      return {
        platform: process.platform,
        supported: false,
        note: 'Settings can be previewed but not applied off macOS.',
        settings: {},
        displays: [],
      };
    }
    const [settings, displays, scaling] = await Promise.all([
      readSettings(),
      readDisplays(),
      scalingCommand(),
    ]);
    return { platform: 'darwin', supported: true, settings, ...displays, scaling };
  },

  'POST /api/profile': async (body) => {
    const results = validateResults(body.results);
    const system = isMac
      ? { settings: await readSettings(), ...(await readDisplays()) }
      : { settings: {}, displays: [] };
    return requestProfile({ results, system });
  },

  'POST /api/apply': async (body) => {
    // Expected condition off macOS, not a server fault — don't log a stack.
    if (!isMac) throw new HttpError(400, `Cannot apply settings on ${process.platform}.`);
    if (!body?.settings || typeof body.settings !== 'object') {
      throw new HttpError(400, 'expected a settings object');
    }
    const snapshotFile = await saveSnapshot(await readSettings());
    const { report, restarted } = await applySettings(body.settings);
    return { snapshotFile, report, restarted };
  },
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function validateResults(results) {
  if (!results || typeof results !== 'object') throw new HttpError(400, 'missing results');
  const required = [
    'logMAR',
    'contrastThresholdPercent',
    'preferredTextArcmin',
    'preferredTextPx',
    'viewingDistanceCm',
    'pxPerMm',
  ];
  for (const key of required) {
    if (!Number.isFinite(results[key])) {
      throw new HttpError(400, `results.${key} must be a number`);
    }
  }
  if (results.contrastThresholdPercent <= 0) {
    throw new HttpError(400, 'contrast threshold must be positive');
  }
  return results;
}

const server = http.createServer(async (req, res) => {
  const route = ROUTES[`${req.method} ${new URL(req.url, 'http://localhost').pathname}`];
  if (!route) {
    if (req.method === 'GET') return serveStatic(req, res);
    return json(res, 405, { error: 'method not allowed' });
  }

  try {
    const body = req.method === 'POST' ? await readBody(req) : null;
    json(res, 200, await route(body));
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status === 500) console.error(error);
    json(res, status, { error: error.message });
  }
});

/**
 * Double-clicking a second copy, or leaving an unrelated service on the port,
 * should not be a dead end — walk forward a few ports before giving up.
 */
const MAX_PORT_ATTEMPTS = 10;
let attempt = 0;

server.on('error', (error) => {
  if (error.code !== 'EADDRINUSE') throw error;
  attempt += 1;
  if (attempt >= MAX_PORT_ATTEMPTS) {
    console.error(`Ports ${PORT}-${PORT + attempt - 1} are all in use. Set PORT to choose another.`);
    process.exit(1);
  }
  server.listen(PORT + attempt, '127.0.0.1');
});

// Loopback only. Nothing here should be reachable from the network.
server.listen(PORT, '127.0.0.1', () => {
  const url = `http://127.0.0.1:${server.address().port}`;
  console.log(`Vision test ready at ${url}`);
  if (!isMac) {
    console.log(`Platform is ${process.platform}: the test runs, but settings cannot be applied.`);
  }
  if (process.platform === 'darwin') {
    execFile('open', [url], () => {});
  }
  if (AUTOQUIT) {
    console.log('Close the browser tab to quit.');
    startAutoQuitWatchdog();
  }
});
