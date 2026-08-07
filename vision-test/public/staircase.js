// Adaptive staircases. Pure state machines with no DOM or timing dependency,
// so the tests can drive them with scripted responses.

import { LOGMAR_FLOOR } from './optics.js';

/**
 * Two-phase acuity staircase.
 *
 * Coarse pass descends in 0.3 logMAR steps (2 trials, both must be correct) to
 * bracket the threshold quickly. Fine pass then descends in 0.1 steps (3 trials,
 * 2 must be correct) from the last coarse level that passed. Typically 10-18
 * trials total, versus ~50 for a flat 0.1-step sweep.
 */
export class AcuityStaircase {
  static COARSE_LEVELS = [1.0, 0.7, 0.4, 0.1, -0.2];
  static COARSE_TRIALS = 2;
  static COARSE_TO_PASS = 2;
  static FINE_TRIALS = 3;
  static FINE_TO_PASS = 2;

  /**
   * @param {object} [options]
   * @param {number} [options.floor] Finest logMAR worth presenting. Pass the
   *   display's renderable floor so the staircase stops where the panel does,
   *   rather than measuring pixels instead of eyes.
   */
  constructor({ floor = LOGMAR_FLOOR } = {}) {
    this.floor = Math.max(floor, LOGMAR_FLOOR);
    this.phase = 'coarse';
    this.coarseIndex = 0;
    this.trials = 0;
    this.correct = 0;
    this.lastPassed = null;
    this.done = false;
    this.history = [];

    // Skip coarse levels the display cannot resolve.
    this.coarseLevels = AcuityStaircase.COARSE_LEVELS.filter(
      (level) => level >= this.floor - 1e-9,
    );
    if (this.coarseLevels.length === 0) {
      // The floor is coarser than every standard level; present it alone.
      this.coarseLevels = [round1(this.floor)];
    }
    this.level = this.coarseLevels[0];
  }

  /** True when the finest level presented was limited by the display, not the eye. */
  get displayLimited() {
    return this.lastPassed !== null && this.lastPassed <= this.floor + 1e-9;
  }

  /** logMAR to present next, or null once finished. */
  next() {
    return this.done ? null : this.level;
  }

  record(wasCorrect) {
    if (this.done) throw new Error('staircase already finished');
    this.history.push({ level: this.level, correct: wasCorrect, phase: this.phase });
    this.trials += 1;
    if (wasCorrect) this.correct += 1;

    if (this.phase === 'coarse') this.#advanceCoarse();
    else this.#advanceFine();
  }

  #advanceCoarse() {
    const { COARSE_TRIALS, COARSE_TO_PASS } = AcuityStaircase;
    // Bail out early once the level is decided either way.
    const failsRemaining = COARSE_TRIALS - this.trials;
    const canStillPass = this.correct + failsRemaining >= COARSE_TO_PASS;
    if (this.trials < COARSE_TRIALS && canStillPass) return;

    const passed = this.correct >= COARSE_TO_PASS;
    this.#resetCounters();

    if (passed) {
      this.lastPassed = this.level;
      this.coarseIndex += 1;
      if (this.coarseIndex >= this.coarseLevels.length) {
        // Passed the smallest coarse level. Keep going in fine steps toward the
        // floor rather than stopping short of it.
        this.#enterFinePhase();
        return;
      }
      this.level = this.coarseLevels[this.coarseIndex];
      return;
    }

    if (this.lastPassed === null) {
      // Failed the largest letter we present. Acuity is worse than the range.
      this.done = true;
      return;
    }

    this.#enterFinePhase();
  }

  /** Descend in 0.1 steps from the last level that passed, unless at the floor. */
  #enterFinePhase() {
    const nextLevel = round1(this.lastPassed - 0.1);
    if (nextLevel < this.floor - 1e-9) {
      this.done = true;
      return;
    }
    this.phase = 'fine';
    this.level = nextLevel;
  }

  #advanceFine() {
    const { FINE_TRIALS, FINE_TO_PASS } = AcuityStaircase;
    const failsRemaining = FINE_TRIALS - this.trials;
    const canStillPass = this.correct + failsRemaining >= FINE_TO_PASS;
    if (this.trials < FINE_TRIALS && canStillPass) return;

    const passed = this.correct >= FINE_TO_PASS;
    this.#resetCounters();

    if (!passed) {
      this.done = true;
      return;
    }

    this.lastPassed = this.level;
    const nextLevel = round1(this.level - 0.1);
    if (nextLevel < this.floor - 1e-9) {
      this.done = true;
      return;
    }
    this.level = nextLevel;
  }

  #resetCounters() {
    this.trials = 0;
    this.correct = 0;
  }

  /**
   * Threshold logMAR. When even the largest letter failed there is no measured
   * value, so this reports one step worse than the largest level and flags it.
   */
  get threshold() {
    if (this.lastPassed !== null) return this.lastPassed;
    return round1(this.coarseLevels[0] + 0.1);
  }

  /** True when the largest presented letter was missed — result is a floor, not a measurement. */
  get belowRange() {
    return this.lastPassed === null;
  }
}

/**
 * Contrast staircase at a fixed letter size. Descends through Weber contrast
 * levels; both trials at a level must be correct to continue.
 */
export class ContrastStaircase {
  static LEVELS = [100, 50, 25, 12, 6, 3, 1.5, 0.8];
  static TRIALS = 2;
  static TO_PASS = 2;

  constructor() {
    this.index = 0;
    this.trials = 0;
    this.correct = 0;
    this.lastPassed = null;
    this.done = false;
    this.history = [];
  }

  /** Weber contrast percentage to present next, or null once finished. */
  next() {
    return this.done ? null : ContrastStaircase.LEVELS[this.index];
  }

  record(wasCorrect) {
    if (this.done) throw new Error('staircase already finished');
    const level = ContrastStaircase.LEVELS[this.index];
    this.history.push({ level, correct: wasCorrect });
    this.trials += 1;
    if (wasCorrect) this.correct += 1;

    const { TRIALS, TO_PASS, LEVELS } = ContrastStaircase;
    const failsRemaining = TRIALS - this.trials;
    if (this.trials < TRIALS && this.correct + failsRemaining >= TO_PASS) return;

    const passed = this.correct >= TO_PASS;
    this.trials = 0;
    this.correct = 0;

    if (!passed) {
      this.done = true;
      return;
    }

    this.lastPassed = level;
    this.index += 1;
    if (this.index >= LEVELS.length) this.done = true;
  }

  /** Lowest contrast reliably seen, or the highest level if even that failed. */
  get threshold() {
    return this.lastPassed ?? ContrastStaircase.LEVELS[0];
  }

  get belowRange() {
    return this.lastPassed === null;
  }
}

/** Kill floating-point dust from repeated 0.1 subtraction. */
function round1(value) {
  return Math.round(value * 10) / 10;
}
