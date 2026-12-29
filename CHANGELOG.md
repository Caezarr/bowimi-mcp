# Changelog

All notable changes to `bowimi-mcp` are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project follows [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Added
- `llms.txt`: index of the docs, protocol and code for AI assistants and LLM crawlers ([llmstxt.org](https://llmstxt.org)).

### Fixed
- `get_introductions` now paginates survey responses by incrementing `offset` while keeping `createdAfter` / `createdBefore` (and `entityUuids`). Passing `page.next` as the next QUERY body dropped those filters and could loop forever when `next` stayed set on an empty page.
- `get_introductions` now reads location names from the UUID-keyed map that `getEntities` returns. It previously iterated that payload as an array, so `locationName` always fell back to the raw UUID.
- `get_weekly_report` no longer throws on a null route (`stops.map`) or a paginated `listUsers` envelope (`users.map is not a function`). An empty route now reports `visit_rate_pct` / `pct_of_route` as 0 instead of `NaN` (JSON `null`).
- `get_activity` now validates `from` / `to` as ISO 8601 before calling the API (same rules as `get_visit_counts` / `get_introductions`). Garbage dates and an inverted window are rejected instead of being forwarded.
- Path IDs interpolated into Bowimi API URLs are now `encodeURIComponent()`-encoded so values containing `/`, `?`, `#`, or `%` cannot break or traverse the path. `queryLocations` passes `fields` via query params instead of raw string interpolation.
- Whitespace-only API success bodies parse as `null`. Error JSON that is `null`, a primitive, or `{ Message }` without `ErrorType` is mapped without relying on a caught `TypeError`.
- Session auth now reads `Set-Cookie` via `headers.getSetCookie()` (with comma-safe fallback) so an `Expires=Wed, 21 Oct ...` date no longer splits extra cookies.
- Email/password login now checks HTTP status on `login-token-details` before parsing JSON, so a 500 HTML page surfaces as `Login failed (status): body` instead of a JSON parse error.
- `fetch()` no longer tries email/password re-login on 401 in API key mode; session 401 retries now refresh both `Authorization` and `Cookie`.
- Concurrent `getToken()` calls while the session token is missing or expired now share one in-flight login/refresh instead of starting several.
- `get_route_stops_with_tasks`: `includeCompleted` (default false) was ignored because the filter treated every task-status object as a match. Stops are now dropped only when `pendingCount` and `overdueCount` are both numeric zeros; an unknown `entity/task-status` shape is kept so data is not hidden. `includeCompleted: true` still returns every stop that has a task-status entry.
- Date arguments (`from`, `to`, `notVisitedSince`) now only accept ISO 8601: `"1"`, `"07/01/2026"` or `"July 1 2026"` were silently read by V8 as 2001-01-01 or a server-local date, and an impossible day inside a timestamp (`2026-02-30T10:00:00Z`) rolled over to March. A timestamp must carry `Z` or an offset; a zone-less one is rejected with a hint instead of being read in the server's timezone.
- `get_introductions`: `from`/`to` are validated before calling the API. A timestamp was glued to a second time (`2026-07-01T10:00ZT00:00:00Z`), any other string was forwarded as is, and a `from` after `to` returned "no survey responses" instead of an error.
- `get_visit_counts` with `period: "custom"`: a date-only `to` (e.g. `2026-07-31`) now includes visits made that day (it stopped at midnight); a missing or unparseable `from` and a `from` after `to` now return a clear error instead of a cryptic `Invalid time value` after fetching the whole route.
- `get_route`: an unparseable `notVisitedSince` is rejected (it silently returned only never-visited stops), as are `completedOnly` and `pendingOnly` set together (always empty).
- Server no longer crashes at startup with "Tool get_introductions is already registered"; the superseded listing-based variant was removed and the documented survey-based `get_introductions` kept.
- Reported server version and update check now read the version from `package.json` (was hard-coded to 1.5.1).

### Changed
- `src/index.js` split into `server.js`, `tools/<domain>.js`, `schemas.js`, `result.js` and `errors.js`. Tool names, descriptions, inputs and outputs are unchanged.
- CI now runs the test suite and a `tsc --checkJs` type check.

## [1.6.1] — 2026-09-02

### Changed
- Documentation and package metadata polish for clearer install and auth guidance.

## [1.6.0] — 2026-08

### Added
- MCP tools for routes, locations, contacts, orders, products, companies, tasks, visits, and insights.
- Dual auth: API key (`BOWIMI_SUBDOMAIN` + `BOWIMI_API_KEY`) or email/password session.
- `SECURITY.md` with credential handling rules and private vulnerability reporting.

### Known limitations
- `location/map` and `activity` Bowimi endpoints still return server errors; prefer `get_route`, `get_location`, `get_visit_summary`, and `get_insights`.

## [1.0.0] — 2026

### Added
- Initial public MCP server for Bowimi field sales CRM.
