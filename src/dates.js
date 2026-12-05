/**
 * Parsing of the ISO date arguments accepted by route and visit tools.
 *
 * `new Date("garbage")` does not throw: it yields an Invalid Date whose
 * comparisons are all false, so a bad argument silently filtered every stop
 * out (or crashed later in `toISOString()`). These helpers fail fast with a
 * message the model can act on.
 *
 * Only ISO 8601 shapes are accepted. V8's fallback parser otherwise reads
 * "1" as 2001-01-01, "07/01/2026" or "July 1 2026" as a local-time date, and
 * a zone-less timestamp in the server's timezone, so the same argument would
 * select different visits depending on where the server runs.
 */

const DATE_ONLY = /^\d{4}-\d{2}-\d{2}$/;

/** Date, `T` or space, hh:mm[:ss[.fff]], then a mandatory `Z` or ±hh:mm offset. */
const TIMESTAMP = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d{1,9})?)?(?:Z|[+-]\d{2}:?\d{2})$/i;

/** Zone-less timestamp, rejected with a hint rather than read in server-local time. */
const TIMESTAMP_NO_ZONE = /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/;

/**
 * Whether `day` (YYYY-MM-DD) names a real calendar day.
 *
 * @param {string} day
 * @returns {boolean}
 */
function isCalendarDay(day) {
  const date = new Date(`${day}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === day;
}

/**
 * Parse an ISO 8601 date or timestamp argument.
 *
 * A date-only value (`2026-07-31`) is read as UTC midnight, or as the last
 * millisecond of that UTC day when `endOfDay` is set, so an end bound like
 * `to: "2026-07-31"` includes visits made on July 31.
 *
 * A timestamp must carry `Z` or an offset (`2026-07-31T12:00:00+02:00`).
 *
 * @param {string} value Raw argument.
 * @param {string} field Argument name, used in the error message.
 * @param {{ endOfDay?: boolean }} [options]
 * @returns {Date}
 */
export function parseDateArg(value, field, { endOfDay = false } = {}) {
  const raw = String(value ?? "").trim();
  if (TIMESTAMP_NO_ZONE.test(raw)) {
    throw new Error(`${field} needs a timezone, e.g. "${raw}Z" for UTC, got "${value}"`);
  }
  const timestamp = TIMESTAMP.exec(raw);
  const dateOnly = DATE_ONLY.test(raw);
  const date = new Date(raw);
  if ((!dateOnly && !timestamp) || Number.isNaN(date.getTime())) {
    throw new Error(`${field} must be an ISO 8601 date (e.g. 2026-07-01), got "${value}"`);
  }
  // Reject impossible days that Date would roll over (2026-02-30 → March 2).
  if (!isCalendarDay(dateOnly ? raw : timestamp[1])) {
    throw new Error(`${field} is not a valid calendar date: "${value}"`);
  }
  if (dateOnly && endOfDay) date.setUTCHours(23, 59, 59, 999);
  return date;
}
