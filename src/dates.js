/**
 * Parsing of the ISO date arguments accepted by route and visit tools.
 *
 * `new Date("garbage")` does not throw: it yields an Invalid Date whose
 * comparisons are all false, so a bad argument silently filtered every stop
 * out (or crashed later in `toISOString()`). These helpers fail fast with a
 * message the model can act on.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/**
 * Parse an ISO 8601 date or timestamp argument.
 *
 * A date-only value (`2026-07-31`) is read as UTC midnight, or as the last
 * millisecond of that UTC day when `endOfDay` is set, so an end bound like
 * `to: "2026-07-31"` includes visits made on July 31.
 *
 * @param {string} value Raw argument.
 * @param {string} field Argument name, used in the error message.
 * @param {{ endOfDay?: boolean }} [options]
 * @returns {Date}
 */
export function parseDateArg(value, field, { endOfDay = false } = {}) {
  const raw = String(value).trim();
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) {
    throw new Error(`${field} must be an ISO 8601 date (e.g. 2026-07-01), got "${value}"`);
  }
  if (DATE_ONLY.test(raw)) {
    // Reject impossible days that Date would roll over (2026-02-30 → March 2).
    if (date.toISOString().slice(0, 10) !== raw) {
      throw new Error(`${field} is not a valid calendar date: "${value}"`);
    }
    if (endOfDay) date.setUTCHours(23, 59, 59, 999);
  }
  return date;
}
