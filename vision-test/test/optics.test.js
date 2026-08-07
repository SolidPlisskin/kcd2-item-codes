import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CARD_WIDTH_MM,
  arcminToLogMar,
  arcminToMm,
  contrastToGrey,
  letterHeightPx,
  logContrastSensitivity,
  logMarToArcmin,
  minRenderableLogMar,
  mmToArcmin,
  pxPerMmFromCard,
  pxToArcmin,
  arcminToPx,
  snellen,
} from '../public/optics.js';

import { AcuityStaircase, ContrastStaircase } from '../public/staircase.js';

const close = (actual, expected, tolerance = 1e-6) =>
  assert.ok(
    Math.abs(actual - expected) <= tolerance,
    `expected ${actual} to be within ${tolerance} of ${expected}`,
  );

test('card calibration yields px per mm', () => {
  close(pxPerMmFromCard(CARD_WIDTH_MM), 1);
  close(pxPerMmFromCard(342.4), 4);
  assert.throws(() => pxPerMmFromCard(0), RangeError);
});

test('logMAR 0 is a 5 arcmin letter, and each unit is a decade', () => {
  close(logMarToArcmin(0), 5);
  close(logMarToArcmin(1), 50);
  close(logMarToArcmin(-0.3), 5 * Math.pow(10, -0.3));
  close(arcminToLogMar(logMarToArcmin(0.4)), 0.4);
});

test('angular size round-trips through physical size', () => {
  const distanceMm = 600;
  for (const arcmin of [1, 5, 22, 50]) {
    close(mmToArcmin(arcminToMm(arcmin, distanceMm), distanceMm), arcmin, 1e-9);
  }
});

test('a 20/20 letter at 60cm is about 0.87mm tall', () => {
  // The textbook figure is an 8.73mm letter at 6m; angular size is fixed, so
  // at a tenth the distance it is a tenth the height.
  close(arcminToMm(logMarToArcmin(0), 6000), 8.727, 0.01);
  close(arcminToMm(logMarToArcmin(0), 600), 0.873, 0.01);
});

test('renderable floor tracks pixel density, distance and DPR', () => {
  // 4 CSS px/mm at 60cm on a non-retina panel: a 20/20 letter is 3.5 CSS px
  // tall, so its 0.7px stroke is already sub-pixel. The floor must be worse
  // than 20/20 here, or the test would be measuring the display.
  assert.ok(minRenderableLogMar(60, 4, 1) > 0);

  // Doubling device pixels, sitting further back, or a denser panel all help.
  assert.ok(minRenderableLogMar(60, 4, 2) < minRenderableLogMar(60, 4, 1));
  assert.ok(minRenderableLogMar(120, 4, 1) < minRenderableLogMar(60, 4, 1));
  assert.ok(minRenderableLogMar(60, 8, 1) < minRenderableLogMar(60, 4, 1));

  // A dense retina panel at arm's length should reach past 20/20.
  assert.ok(minRenderableLogMar(70, 5.5, 2) < 0);
});

test('a letter at the renderable floor is exactly five device pixels tall', () => {
  const floor = minRenderableLogMar(60, 4, 2);
  const heightCssPx = letterHeightPx(floor, 60, 4);
  close(heightCssPx * 2, 5, 1e-6);
});

test('letter height scales with distance and pixel density', () => {
  const atOneMetre = letterHeightPx(0, 100, 4);
  const atTwoMetres = letterHeightPx(0, 200, 4);
  // Angular size fixed, so doubling distance doubles the physical letter.
  close(atTwoMetres / atOneMetre, 2, 1e-6);

  const denser = letterHeightPx(0, 100, 8);
  close(denser / atOneMetre, 2, 1e-9);
});

test('snellen notation matches logMAR', () => {
  assert.equal(snellen(0), '20/20');
  assert.equal(snellen(0.1), '20/25');
  assert.equal(snellen(0.3), '20/40');
  assert.equal(snellen(1.0), '20/200');
  // Past 20/100, charts print two significant figures — 20/252 implies a
  // precision a four-alternative staircase does not have.
  assert.equal(snellen(1.1), '20/250');
  assert.equal(snellen(1.4), '20/500');
  assert.equal(snellen(-0.3), '20/10');
});

test('contrast sensitivity and grey levels', () => {
  close(logContrastSensitivity(100), 0);
  close(logContrastSensitivity(10), 1);
  close(logContrastSensitivity(1), 2);
  assert.throws(() => logContrastSensitivity(0), RangeError);

  assert.equal(contrastToGrey(100), 0); // full contrast -> black on white
  assert.equal(contrastToGrey(0), 255); // no contrast -> invisible
  assert.equal(contrastToGrey(50), 128);
});

test('preferred text size round-trips px <-> arcmin', () => {
  const px = 16;
  const arcmin = pxToArcmin(px, 60, 4.2);
  close(arcminToPx(arcmin, 60, 4.2), px, 1e-9);
  // Same angular size further away needs more pixels.
  assert.ok(arcminToPx(arcmin, 120, 4.2) > px);
});

test('acuity staircase brackets coarsely then refines', () => {
  const staircase = new AcuityStaircase();
  const seen = [];
  // Perfect through logMAR 0.1, then blind. Threshold should land at 0.1.
  while (!staircase.done) {
    const level = staircase.next();
    seen.push(level);
    staircase.record(level >= 0.1 - 1e-9);
  }
  assert.equal(staircase.threshold, 0.1);
  assert.equal(staircase.belowRange, false);
  assert.ok(seen.length < 25, `expected a short run, got ${seen.length} trials`);
  assert.ok(staircase.history.some((h) => h.phase === 'fine'), 'fine phase should run');
});

test('acuity staircase reports below-range when the largest letter fails', () => {
  const staircase = new AcuityStaircase();
  while (!staircase.done) staircase.record(false);
  assert.equal(staircase.belowRange, true);
  assert.equal(staircase.threshold, 1.1);
});

test('acuity staircase terminates at the floor for perfect responses', () => {
  const staircase = new AcuityStaircase();
  let guard = 0;
  while (!staircase.done) {
    staircase.record(true);
    assert.ok(++guard < 200, 'staircase failed to terminate');
  }
  assert.ok(staircase.threshold <= -0.2 + 1e-9);
});

test('acuity staircase short-circuits a level once it cannot pass', () => {
  const staircase = new AcuityStaircase();
  // First coarse trial wrong: the level cannot reach 2/2, so it should move on
  // rather than presenting a pointless second trial.
  staircase.record(false);
  assert.equal(staircase.done, true, 'failing 1.0 immediately ends the run');
  assert.equal(staircase.history.length, 1);
});

test('contrast staircase descends and reports threshold', () => {
  const staircase = new ContrastStaircase();
  while (!staircase.done) {
    const level = staircase.next();
    staircase.record(level >= 6);
  }
  assert.equal(staircase.threshold, 6);
  close(logContrastSensitivity(staircase.threshold), Math.log10(100 / 6), 1e-9);
});

test('contrast staircase flags failure at full contrast', () => {
  const staircase = new ContrastStaircase();
  while (!staircase.done) staircase.record(false);
  assert.equal(staircase.belowRange, true);
  assert.equal(staircase.threshold, 100);
});

test('acuity staircase stops at a display-imposed floor', () => {
  const floor = 0.2; // a coarse, low-density display
  const staircase = new AcuityStaircase({ floor });
  let guard = 0;
  while (!staircase.done) {
    const level = staircase.next();
    assert.ok(level >= floor - 1e-9, `presented ${level}, below the floor ${floor}`);
    staircase.record(true);
    assert.ok(++guard < 200, 'staircase failed to terminate');
  }
  assert.equal(staircase.displayLimited, true);
  assert.ok(staircase.threshold >= floor - 1e-9);
});

test('a floor coarser than every standard level still presents something', () => {
  const staircase = new AcuityStaircase({ floor: 1.4 });
  const level = staircase.next();
  assert.ok(Number.isFinite(level));
  assert.ok(level >= 1.4 - 1e-9);
});

test('display-limited is false when the eye is the limit', () => {
  const staircase = new AcuityStaircase({ floor: -0.3 });
  while (!staircase.done) staircase.record(staircase.next() >= 0.4 - 1e-9);
  assert.equal(staircase.threshold, 0.4);
  assert.equal(staircase.displayLimited, false);
});

test('staircases refuse input once finished', () => {
  const staircase = new ContrastStaircase();
  while (!staircase.done) staircase.record(false);
  assert.throws(() => staircase.record(true), /finished/);
});
