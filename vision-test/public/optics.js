// Pure optics math. Imported by both the browser app and the node tests,
// so it must stay dependency-free and side-effect-free.

/** ISO/IEC 7810 ID-1 — the credit card everyone has. */
export const CARD_WIDTH_MM = 85.6;

/** Smallest acuity we bother rendering; below this is a display-limited claim. */
export const LOGMAR_FLOOR = -0.3;

const ARCMIN_PER_RADIAN = (180 * 60) / Math.PI;

export function pxPerMmFromCard(cardWidthPx) {
  if (!(cardWidthPx > 0)) throw new RangeError('card width must be positive');
  return cardWidthPx / CARD_WIDTH_MM;
}

export function arcminToRadians(arcmin) {
  return arcmin / ARCMIN_PER_RADIAN;
}

export function radiansToArcmin(radians) {
  return radians * ARCMIN_PER_RADIAN;
}

/** Physical size of something subtending `arcmin` at `distanceMm`. */
export function arcminToMm(arcmin, distanceMm) {
  return 2 * distanceMm * Math.tan(arcminToRadians(arcmin) / 2);
}

/** Inverse of arcminToMm. */
export function mmToArcmin(mm, distanceMm) {
  return radiansToArcmin(2 * Math.atan(mm / (2 * distanceMm)));
}

/**
 * A Snellen-scale letter subtends 5 arcmin at logMAR 0 (20/20), and each
 * logMAR unit is a factor of 10 in angular size.
 */
export function logMarToArcmin(logMAR) {
  return 5 * Math.pow(10, logMAR);
}

export function arcminToLogMar(arcmin) {
  return Math.log10(arcmin / 5);
}

/** Rendered height of a tumbling E, in CSS pixels. */
export function letterHeightPx(logMAR, distanceCm, pxPerMm) {
  const mm = arcminToMm(logMarToArcmin(logMAR), distanceCm * 10);
  return mm * pxPerMm;
}

/**
 * Conventional 20-foot notation, e.g. logMAR 0.1 -> "20/25".
 *
 * Denominators are rounded the way real charts print them — two significant
 * figures — so a threshold of 1.1 reads "20/250" rather than "20/252", which
 * implies a precision this test does not have.
 */
export function snellen(logMAR) {
  const denominator = 20 * Math.pow(10, logMAR);
  if (denominator < 10) return `20/${denominator.toFixed(1)}`;
  if (denominator < 100) return `20/${Math.round(denominator)}`;
  return `20/${Math.round(denominator / 10) * 10}`;
}

/** Weber contrast as a percentage -> log contrast sensitivity. */
export function logContrastSensitivity(weberPercent) {
  if (!(weberPercent > 0)) throw new RangeError('contrast must be positive');
  return Math.log10(100 / weberPercent);
}

/**
 * Grey level (0-255) for a target at `weberPercent` Weber contrast against a
 * white background. Uncorrected for display gamma — fine for tuning your own
 * machine, not fine for anything clinical.
 */
export function contrastToGrey(weberPercent) {
  const clamped = Math.min(100, Math.max(0, weberPercent));
  return Math.round(255 * (1 - clamped / 100));
}

/**
 * The finest logMAR this display can honestly render at this distance.
 *
 * A tumbling E is a 5x5 grid, so its stroke is one fifth of its height. Once
 * that stroke falls below a single device pixel the letter is no longer the
 * shape it claims to be, and any "threshold" past that point measures the
 * display rather than the eye.
 *
 * Counter-intuitively, sitting further back helps: angular size is fixed by
 * logMAR, so more distance means a physically larger letter and more pixels.
 */
export function minRenderableLogMar(distanceCm, pxPerMm, devicePixelRatio = 1) {
  const minHeightCssPx = 5 / devicePixelRatio; // stroke of exactly one device px
  const minHeightMm = minHeightCssPx / pxPerMm;
  return arcminToLogMar(mmToArcmin(minHeightMm, distanceCm * 10));
}

/**
 * Text measured in pixels on one screen at one distance, re-expressed as an
 * angular size so it means something on any other screen.
 */
export function pxToArcmin(px, distanceCm, pxPerMm) {
  return mmToArcmin(px / pxPerMm, distanceCm * 10);
}

export function arcminToPx(arcmin, distanceCm, pxPerMm) {
  return arcminToMm(arcmin, distanceCm * 10) * pxPerMm;
}
