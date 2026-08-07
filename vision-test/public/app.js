// The test itself. Everything is arrow keys and Enter — no pointer needed.

import {
  CARD_WIDTH_MM,
  contrastToGrey,
  letterHeightPx,
  logContrastSensitivity,
  minRenderableLogMar,
  pxToArcmin,
  snellen,
} from './optics.js';
import { AcuityStaircase, ContrastStaircase } from './staircase.js';
import { buildProfile } from './profile.js';
import { shellScript } from './commands.js';
import { MODEL, PROFILE_SCHEMA, SYSTEM_PROMPT, buildUserMessage } from './prompt.js';

const stage = document.getElementById('stage');
const hint = document.getElementById('hint');

/** Arrow key -> the direction a tumbling E opens, in degrees clockwise from right. */
const KEY_TO_DEGREES = {
  ArrowRight: 0,
  ArrowDown: 90,
  ArrowLeft: 180,
  ArrowUp: 270,
};
const DEGREES = [0, 90, 180, 270];

const state = {
  system: null,
  /** True when running as the standalone file, with no server to do system work. */
  portable: false,
  /** Held in memory only, never persisted — see the key screen for why. */
  apiKey: '',
  cardWidthPx: 320,
  pxPerMm: null,
  distanceCm: 60,
  acuity: null,
  contrast: null,
  textPx: 16,
  results: null,
  profile: null,
  applyChoice: 'apply',
};

let screen = null;

function show(next) {
  screen = next;
  stage.replaceChildren();
  hint.textContent = '';
  screen.render();
}

document.addEventListener('keydown', (event) => {
  if (!screen?.onKey) return;
  // Let the browser keep its own shortcuts (reload, devtools, zoom).
  if (event.metaKey || event.ctrlKey || event.altKey) return;
  // While typing in a field, only Enter and Escape are ours.
  if (event.target instanceof HTMLInputElement && !['Enter', 'Escape'].includes(event.key)) return;
  if (screen.onKey(event) !== false) event.preventDefault();
});

const el = (tag, props = {}, children = []) => {
  const node = Object.assign(document.createElement(tag), props);
  for (const child of [].concat(children)) {
    if (child != null) node.append(child);
  }
  return node;
};

const setHint = (html) => {
  hint.innerHTML = html;
};

// ---------------------------------------------------------------- intro

const intro = {
  render() {
    stage.append(
      el('h1', { textContent: 'Vision test' }),
      el('p', {
        textContent:
          'Five short steps. You will calibrate the screen against a bank card, set your viewing distance, then answer letter-direction prompts until they get too small or too faint to read.',
      }),
      el('p', {
        className: 'muted',
        textContent:
          'Wear whatever you normally wear at this desk. Keep your usual screen brightness and stay at a steady distance once you set it.',
      }),
    );
    if (state.portable) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent:
            'Standalone file — the test and the recommendations work anywhere, and you get the commands to apply them at the end. Applying them automatically needs the Node app on a Mac.',
        }),
      );
    } else if (state.system && !state.system.supported) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent: `Running on ${state.system.platform}, not macOS. The test works and results are shown, but display settings cannot be applied from here.`,
        }),
      );
    }
    setHint('<kbd>Enter</kbd> to begin');
  },
  onKey(event) {
    if (event.key === 'Enter') show(calibrateCard);
  },
};

// ------------------------------------------------------------ calibration

const calibrateCard = {
  render() {
    const card = el('div', { className: 'card', textContent: 'match a bank card to this edge' });
    const readout = el('div', { className: 'readout' });

    const paint = () => {
      card.style.width = `${state.cardWidthPx}px`;
      const ppmm = state.cardWidthPx / CARD_WIDTH_MM;
      readout.textContent = `${state.cardWidthPx.toFixed(1)} px wide — ${ppmm.toFixed(2)} px/mm`;
    };

    stage.append(
      el('h2', { textContent: 'Calibrate the screen' }),
      el('p', {
        textContent:
          'Hold any bank or ID card flat against the screen and resize the outline until the widths match exactly. This is what turns everything after it into a real measurement rather than a pixel count.',
      }),
      card,
      readout,
    );
    paint();
    this.paint = paint;
    setHint('<kbd>←</kbd> <kbd>→</kbd> resize &nbsp;·&nbsp; hold <kbd>Shift</kbd> for fine &nbsp;·&nbsp; <kbd>Enter</kbd> to continue');
  },
  onKey(event) {
    const step = event.shiftKey ? 0.5 : 4;
    if (event.key === 'ArrowLeft') state.cardWidthPx = Math.max(120, state.cardWidthPx - step);
    else if (event.key === 'ArrowRight') state.cardWidthPx = Math.min(1200, state.cardWidthPx + step);
    else if (event.key === 'Enter') {
      state.pxPerMm = state.cardWidthPx / CARD_WIDTH_MM;
      return show(calibrateDistance);
    } else return false;
    this.paint();
  },
};

const calibrateDistance = {
  render() {
    const readout = el('div', { className: 'readout' });
    const floorNote = el('p', { className: 'muted' });

    const paint = () => {
      readout.textContent = `${state.distanceCm} cm`;
      const floor = minRenderableLogMar(state.distanceCm, state.pxPerMm, devicePixelRatio);
      floorNote.textContent =
        floor > 0
          ? `At this distance the screen can only resolve down to ${snellen(floor)}. Sitting further back would let the test measure finer detail.`
          : `The screen can resolve past ${snellen(floor)} at this distance, which is finer than typical eyesight.`;
    };

    stage.append(
      el('h2', { textContent: 'How far away are you?' }),
      el('p', {
        textContent:
          'Measure from your eyes to the screen. Do not guess if you can help it — every result scales directly with this number.',
      }),
      el('div', { style: 'font-size:44px;font-weight:600' }, [readout]),
      floorNote,
    );
    paint();
    this.paint = paint;
    setHint('<kbd>←</kbd> <kbd>→</kbd> adjust &nbsp;·&nbsp; hold <kbd>Shift</kbd> for 1cm &nbsp;·&nbsp; <kbd>Enter</kbd> to continue');
  },
  onKey(event) {
    const step = event.shiftKey ? 1 : 5;
    if (event.key === 'ArrowLeft') state.distanceCm = Math.max(25, state.distanceCm - step);
    else if (event.key === 'ArrowRight') state.distanceCm = Math.min(200, state.distanceCm + step);
    else if (event.key === 'Enter') return show(acuityTest);
    else return false;
    this.paint();
  },
};

// ------------------------------------------------------------- the letter

function makeCanvas() {
  const canvas = el('canvas');
  const size = Math.min(window.innerWidth - 80, window.innerHeight - 260, 620);
  canvas.style.width = `${size}px`;
  canvas.style.height = `${size}px`;
  canvas.width = Math.round(size * devicePixelRatio);
  canvas.height = Math.round(size * devicePixelRatio);
  return { canvas, size };
}

/**
 * Standard tumbling E on a 5x5 grid: one vertical stem plus three bars, so the
 * stroke width and the gaps are each one fifth of the letter height.
 */
function drawE(canvas, cssSize, { heightCssPx, degrees, grey }) {
  const ctx = canvas.getContext('2d');
  ctx.save();
  ctx.scale(devicePixelRatio, devicePixelRatio);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, cssSize, cssSize);

  const unit = heightCssPx / 5;
  ctx.translate(cssSize / 2, cssSize / 2);
  ctx.rotate((degrees * Math.PI) / 180);
  ctx.translate(-heightCssPx / 2, -heightCssPx / 2);

  ctx.fillStyle = `rgb(${grey},${grey},${grey})`;
  ctx.fillRect(0, 0, unit, heightCssPx); // stem
  for (const row of [0, 2, 4]) {
    ctx.fillRect(0, row * unit, heightCssPx, unit); // bars
  }
  ctx.restore();
}

/** Shared trial runner for both staircases. */
function letterScreen({ staircase, title, instruction, sizeFor, greyFor, onFinish }) {
  return {
    render() {
      const { canvas, size } = makeCanvas();
      const progress = el('div', { className: 'progress' });
      stage.append(
        el('h2', { textContent: title }),
        el('p', { className: 'muted', textContent: instruction }),
        canvas,
        progress,
      );

      this.canvas = canvas;
      this.size = size;
      this.progress = progress;
      this.present();
      setHint(
        '<kbd>↑</kbd> <kbd>↓</kbd> <kbd>←</kbd> <kbd>→</kbd> the way the E opens &nbsp;·&nbsp; guess if unsure',
      );
    },

    present() {
      const level = staircase.next();
      if (level === null) return onFinish();
      // Fresh random orientation each trial so the sequence cannot be learned.
      this.degrees = DEGREES[Math.floor(Math.random() * DEGREES.length)];
      drawE(this.canvas, this.size, {
        heightCssPx: sizeFor(level),
        degrees: this.degrees,
        grey: greyFor(level),
      });
      this.progress.textContent = `trial ${staircase.history.length + 1}`;
    },

    onKey(event) {
      const answer = KEY_TO_DEGREES[event.key];
      if (answer === undefined) return false;
      staircase.record(answer === this.degrees);
      if (staircase.done) onFinish();
      else this.present();
    },
  };
}

const acuityTest = {
  render() {
    const floor = minRenderableLogMar(state.distanceCm, state.pxPerMm, devicePixelRatio);
    state.acuity = new AcuityStaircase({ floor });
    const inner = letterScreen({
      staircase: state.acuity,
      title: 'Which way does the E open?',
      instruction:
        'Press the arrow key pointing the same way as the gaps in the letter. It will get smaller until you cannot tell — guessing at that point is expected.',
      sizeFor: (logMAR) => letterHeightPx(logMAR, state.distanceCm, state.pxPerMm),
      greyFor: () => 0,
      onFinish: () => show(contrastTest),
    });
    screen = inner;
    inner.render();
  },
};

const contrastTest = {
  render() {
    state.contrast = new ContrastStaircase();
    // Hold the letter comfortably above the acuity threshold so this measures
    // contrast rather than re-measuring size.
    const logMAR = state.acuity.threshold + 0.3;
    const inner = letterScreen({
      staircase: state.contrast,
      title: 'Same again, but fainter',
      instruction:
        'The letter stays the same size and fades toward the background. Press the arrow key for the direction it opens.',
      sizeFor: () => letterHeightPx(logMAR, state.distanceCm, state.pxPerMm),
      greyFor: (weberPercent) => contrastToGrey(weberPercent),
      onFinish: () => show(textSize),
    });
    screen = inner;
    inner.render();
  },
};

// ------------------------------------------------------- reading comfort

const SAMPLE = `The Dock, the Finder sidebar, and the labels under your desktop icons all
inherit their size from settings you can change but probably never have. Set this
paragraph to the size you would happily read for an hour, not the smallest size you
can technically make out.`;

const textSize = {
  render() {
    const sample = el('div', { className: 'sample' }, [el('p', { textContent: SAMPLE })]);
    const readout = el('div', { className: 'readout' });

    const paint = () => {
      sample.style.fontSize = `${state.textPx}px`;
      const arcmin = pxToArcmin(state.textPx, state.distanceCm, state.pxPerMm);
      readout.textContent = `${state.textPx}px — ${arcmin.toFixed(1)} arcmin at ${state.distanceCm}cm`;
    };

    stage.append(
      el('h2', { textContent: 'Comfortable reading size' }),
      sample,
      readout,
    );
    paint();
    this.paint = paint;
    setHint('<kbd>←</kbd> <kbd>→</kbd> resize &nbsp;·&nbsp; <kbd>Enter</kbd> when it feels right');
  },
  onKey(event) {
    if (event.key === 'ArrowLeft') state.textPx = Math.max(8, state.textPx - 1);
    else if (event.key === 'ArrowRight') state.textPx = Math.min(48, state.textPx + 1);
    else if (event.key === 'Enter') {
      state.results = {
        logMAR: state.acuity.threshold,
        acuityBelowRange: state.acuity.belowRange,
        acuityDisplayLimited: state.acuity.displayLimited,
        contrastThresholdPercent: state.contrast.threshold,
        contrastBelowRange: state.contrast.belowRange,
        preferredTextPx: state.textPx,
        preferredTextArcmin: pxToArcmin(state.textPx, state.distanceCm, state.pxPerMm),
        viewingDistanceCm: state.distanceCm,
        pxPerMm: state.pxPerMm,
      };
      return show(review);
    } else return false;
    this.paint();
  },
};

// ------------------------------------------------------------ results

function resultsTable(results) {
  const rows = [
    ['Acuity', `${snellen(results.logMAR)} (logMAR ${results.logMAR.toFixed(2)})`],
    [
      'Contrast sensitivity',
      `${logContrastSensitivity(results.contrastThresholdPercent).toFixed(2)} log units (${results.contrastThresholdPercent}% threshold)`,
    ],
    [
      'Preferred reading size',
      `${results.preferredTextArcmin.toFixed(1)} arcmin (${results.preferredTextPx}px)`,
    ],
    ['Viewing distance', `${results.viewingDistanceCm} cm`],
    ['Screen density', `${results.pxPerMm.toFixed(2)} px/mm`],
  ];
  return el(
    'table',
    {},
    rows.map(([label, value]) =>
      el('tr', {}, [el('th', { textContent: label }), el('td', { className: 'value', textContent: value })]),
    ),
  );
}

const review = {
  render() {
    stage.append(el('h2', { textContent: 'Your results' }), resultsTable(state.results));

    if (state.results.acuityBelowRange) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent:
            'You missed the largest letter shown, so this is a floor rather than a measurement. Check the card calibration and distance before reading anything into it.',
        }),
      );
    } else if (state.results.acuityDisplayLimited) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent:
            'You read the smallest letter this screen can draw accurately at this distance, so your acuity is at least this good and possibly better. Sitting further back would extend the range.',
        }),
      );
    }

    if (state.portable) {
      setHint(
        '<kbd>Enter</kbd> for a profile &nbsp;·&nbsp; <kbd>K</kbd> to use an Anthropic API key for a Claude-tuned one',
      );
    } else {
      setHint('<kbd>Enter</kbd> to get a settings profile');
    }
  },
  onKey(event) {
    if (event.key === 'Enter') show(fetchProfile);
    else if (state.portable && event.key.toLowerCase() === 'k') show(apiKeyScreen);
    else return false;
  },
};

const apiKeyScreen = {
  render() {
    const input = el('input', {
      type: 'password',
      placeholder: 'sk-ant-...',
      style: 'font: inherit; padding: 8px 10px; width: 380px; max-width: 80vw;',
      value: state.apiKey,
    });

    stage.append(
      el('h2', { textContent: 'Anthropic API key' }),
      el('p', {
        textContent:
          'Optional. With a key this file calls the API directly from your browser and Claude tunes the profile. Without one it uses the built-in mapping, which is what the results screen already shows.',
      }),
      input,
      el('div', {
        className: 'notice',
        textContent:
          'The key is held in memory for this run only — never written to disk or localStorage, so closing the tab forgets it. That is deliberate: this file is meant to be copied between machines, and a key baked into it would travel with it.',
      }),
    );
    input.focus();
    this.input = input;
    setHint('<kbd>Enter</kbd> to continue &nbsp;·&nbsp; <kbd>Esc</kbd> to skip');
  },
  onKey(event) {
    if (event.key === 'Enter') {
      state.apiKey = this.input.value.trim();
      show(fetchProfile);
    } else if (event.key === 'Escape') {
      state.apiKey = '';
      show(fetchProfile);
    } else return false;
  },
};

const fetchProfile = {
  async render() {
    const usingClaude = !state.portable || state.apiKey;
    stage.append(
      el('h2', { textContent: 'Working out your settings…' }),
      el('p', {
        className: 'muted',
        textContent: usingClaude
          ? 'Asking Claude to tune a profile to these results.'
          : 'Building a profile from these results.',
      }),
    );
    setHint('');

    try {
      state.profile = state.portable
        ? await portableProfile()
        : await serverProfile();
      show(profileScreen);
    } catch (error) {
      show(failure(`Could not build a profile: ${error.message}`));
    }
  },
};

async function serverProfile() {
  const response = await fetch('/api/profile', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ results: state.results }),
  });
  if (!response.ok) throw new Error((await response.json()).error ?? response.statusText);
  return response.json();
}

/**
 * Standalone mode. With a key, call the API straight from the browser; without
 * one, use the same local mapping the server falls back to. A failed API call
 * degrades to local rather than dead-ending — the profile is the point, not the
 * path that produced it.
 */
async function portableProfile() {
  const baseline = buildProfile(state.results);
  if (!state.apiKey) return baseline;

  try {
    const response = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-api-key': state.apiKey,
        'anthropic-version': '2023-06-01',
        // Required for calls made directly from a browser rather than a server.
        'anthropic-dangerous-direct-browser-access': 'true',
      },
      body: JSON.stringify({
        model: MODEL,
        max_tokens: 8000,
        system: SYSTEM_PROMPT,
        thinking: { type: 'adaptive' },
        output_config: {
          effort: 'medium',
          format: { type: 'json_schema', schema: PROFILE_SCHEMA },
        },
        messages: [
          {
            role: 'user',
            content: buildUserMessage({
              results: state.results,
              system: { displays: [], settings: {} },
              baseline,
            }),
          },
        ],
      }),
    });

    if (!response.ok) {
      const detail = await response.json().catch(() => ({}));
      throw new Error(detail.error?.message ?? `HTTP ${response.status}`);
    }

    const message = await response.json();
    if (message.stop_reason === 'refusal') throw new Error('the model declined the request');
    const text = message.content.find((block) => block.type === 'text')?.text;
    if (!text) throw new Error('no text block in the response');
    return { ...JSON.parse(text), source: 'api' };
  } catch (error) {
    return { ...baseline, apiError: error.message };
  }
}

const SOURCE_LABEL = {
  api: 'Recommended by Claude.',
  cli: 'Recommended by Claude, via the local CLI.',
  local: 'Claude was unreachable — these come from the built-in mapping.',
};

const profileScreen = {
  render() {
    const { summary, concerns, settings, rationale, displayScaling, source } = state.profile;

    stage.append(el('h2', { textContent: 'Suggested settings' }), el('p', { textContent: summary }));

    const rows = Object.entries(settings).map(([key, value]) => {
      const current = state.system?.settings?.[key];
      return el('tr', {}, [
        el('th', { textContent: humanise(key) }),
        el('td', {
          className: 'value',
          textContent:
            current === undefined || current === null || current === value
              ? String(value)
              : `${current} → ${value}`,
        }),
      ]);
    });
    stage.append(el('div', { className: 'scroll' }, [el('table', {}, rows)]));

    stage.append(
      el('p', { className: 'muted', textContent: `${rationale.scale} ${rationale.contrast}` }),
    );

    for (const concern of concerns ?? []) {
      stage.append(el('div', { className: 'notice', textContent: concern }));
    }
    if (displayScaling?.recommend) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent: `Display scaling: ${displayScaling.note} Set it in System Settings → Displays (“${displayScaling.mode}”), or with displayplacer.`,
        }),
      );
    }

    if (state.profile.apiError) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent: `The API call failed (${state.profile.apiError}), so these come from the built-in mapping instead.`,
        }),
      );
    }

    if (state.portable) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent:
            'This is the standalone file, so it cannot change settings itself — a browser has no access to the system. Next screen has the commands to paste.',
        }),
      );
      setHint('<kbd>Enter</kbd> for the commands');
      this.next = commandsScreen;
      return;
    }

    if (!state.system?.supported) {
      stage.append(
        el('div', {
          className: 'notice',
          textContent: 'Not running on macOS, so nothing can be applied from here.',
        }),
      );
      setHint(`${SOURCE_LABEL[source] ?? ''} <kbd>Enter</kbd> to finish`);
      this.next = intro;
      return;
    }

    const choices = el('div', { className: 'choices' }, [
      el('div', { className: 'choice', id: 'choice-apply', textContent: 'Apply' }),
      el('div', { className: 'choice', id: 'choice-skip', textContent: 'Skip' }),
    ]);
    stage.append(choices);

    const paint = () => {
      choices.querySelector('#choice-apply').setAttribute('aria-selected', state.applyChoice === 'apply');
      choices.querySelector('#choice-skip').setAttribute('aria-selected', state.applyChoice === 'skip');
    };
    paint();
    this.paint = paint;
    setHint(
      `${SOURCE_LABEL[source] ?? ''} &nbsp;·&nbsp; <kbd>←</kbd> <kbd>→</kbd> choose &nbsp;·&nbsp; <kbd>Enter</kbd> to confirm. Current values are saved first; <kbd>npm run revert</kbd> undoes it.`,
    );
  },

  onKey(event) {
    if (this.next) {
      if (event.key === 'Enter') show(this.next);
      return;
    }
    if (event.key === 'ArrowLeft') state.applyChoice = 'apply';
    else if (event.key === 'ArrowRight') state.applyChoice = 'skip';
    else if (event.key === 'Enter') {
      return state.applyChoice === 'apply' ? show(applying) : show(done({ report: null }));
    } else return false;
    this.paint();
  },
};

const commandsScreen = {
  render() {
    const script = shellScript(state.profile.settings);
    const pre = el('pre', {
      textContent: script,
      style:
        'text-align:left; font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace; white-space:pre-wrap; margin:0;',
    });

    stage.append(
      el('h2', { textContent: 'Commands to apply these' }),
      el('p', {
        className: 'muted',
        textContent: 'Paste into Terminal on the Mac you want to change. Read before running.',
      }),
      el('div', { className: 'scroll' }, [pre]),
    );

    this.script = script;
    setHint(
      '<kbd>C</kbd> to copy &nbsp;·&nbsp; <kbd>Enter</kbd> to start over &nbsp;·&nbsp; the Node app in this repo applies them for you, with a snapshot to revert',
    );
  },
  async onKey(event) {
    if (event.key.toLowerCase() === 'c') {
      try {
        await navigator.clipboard.writeText(this.script);
        setHint('Copied. <kbd>Enter</kbd> to start over');
      } catch {
        // file:// and non-secure origins block the clipboard API.
        setHint('Clipboard blocked here — select the text and copy manually');
      }
    } else if (event.key === 'Enter') show(intro);
    else return false;
  },
};

const applying = {
  async render() {
    stage.append(el('h2', { textContent: 'Applying…' }));
    setHint('');
    try {
      const response = await fetch('/api/apply', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ settings: state.profile.settings }),
      });
      if (!response.ok) throw new Error((await response.json()).error ?? response.statusText);
      show(done(await response.json()));
    } catch (error) {
      show(failure(`Could not apply settings: ${error.message}`));
    }
  },
};

const done = (result) => ({
  render() {
    stage.append(el('h2', { textContent: result.report ? 'Done' : 'Nothing changed' }));

    if (result.report) {
      const rows = Object.entries(result.report).map(([key, outcome]) =>
        el('tr', {}, [
          el('th', { textContent: humanise(key) }),
          el('td', {
            className: `value status-${outcome.status}`,
            textContent: outcome.status,
          }),
          el('td', { className: 'muted', textContent: outcome.detail ?? '' }),
        ]),
      );
      stage.append(el('div', { className: 'scroll' }, [el('table', {}, rows)]));

      const failed = Object.values(result.report).filter((o) => o.status === 'failed');
      if (failed.length > 0) {
        stage.append(
          el('div', {
            className: 'notice',
            textContent:
              'Anything marked failed was verified as unchanged rather than assumed applied. Accessibility settings need Full Disk Access for your terminal; Finder settings sometimes need Finder quit first.',
          }),
        );
      }
      if (result.restarted?.length) {
        stage.append(
          el('p', { className: 'muted', textContent: `Restarted ${result.restarted.join(' and ')}.` }),
        );
      }
      stage.append(
        el('p', {
          className: 'muted',
          textContent: `Previous settings saved to ${result.snapshotFile}. Run npm run revert to undo.`,
        }),
      );
    }

    setHint('<kbd>Enter</kbd> to start over');
  },
  onKey(event) {
    if (event.key === 'Enter') show(intro);
  },
});

const failure = (message) => ({
  render() {
    stage.append(
      el('h2', { textContent: 'Something went wrong' }),
      el('div', { className: 'notice', textContent: message }),
    );
    setHint('<kbd>Enter</kbd> to start over');
  },
  onKey(event) {
    if (event.key === 'Enter') show(intro);
  },
});

function humanise(key) {
  return key
    .replace(/([A-Z])/g, ' $1')
    .replace(/^./, (c) => c.toUpperCase())
    .replace(/\bVscode\b/, 'VS Code')
    .trim();
}

// ---------------------------------------------------------------- boot

// No server means the standalone build: run the test, report, hand over the
// commands. Opening the file directly is known up front from the protocol, so
// don't fire a request that can only fail — it logs a CORS error that looks
// like a fault when it is the expected path.
const PORTABLE_PROTOCOLS = new Set(['file:', 'blob:', 'data:']);

if (PORTABLE_PROTOCOLS.has(location.protocol)) {
  state.portable = true;
  state.system = { supported: false, platform: 'browser', settings: {} };
} else {
  try {
    state.system = await (await fetch('/api/system')).json();
  } catch {
    // Served over http but with no API behind it — still portable.
    state.portable = true;
    state.system = { supported: false, platform: 'browser', settings: {} };
  }
}

// When launched from the .app bundle the server exits once this stops, so the
// app quits with the tab instead of lingering with no window and no way to
// close it. Harmless when running under `npm start`, which ignores the pings.
if (!state.portable) {
  const beat = () => fetch('/api/ping').catch(() => {});
  beat();
  setInterval(beat, 5000);
}

show(intro);
