# Open-Meteo weather API toolset

## Toolset purpose

This toolset lets a coding agent answer real weather, climate, air-quality, marine,
flood, geocoding, and elevation questions against the **free, key-less Open-Meteo HTTP
APIs** documented in [`service-research.md`](./service-research.md), without the agent
having to know the per-endpoint URL conventions, the parallel-array response envelope, the
WMO `weather_code` table, the unit plumbing, or the call-weighting/rate-limit model.

Each tool is built around an **agent outcome** from [`use-cases.md`](./use-cases.md) — "what
is the week's forecast", "what was the weather on these past dates", "is the air safe to run
in", "what are the wave conditions", "resolve this place name" — rather than around a raw
endpoint. The shared work that every Open-Meteo data call requires (build the query string,
pick the right host, parse the `time`/variable parallel arrays into typed series, attach
units, translate `weather_code`, estimate the rate-limit cost, map errors) is hidden inside
the tools and exercised once in a shared `lib/` helper module.

The biggest workflow this toolset compresses is **place name → coordinates → weather**: the
single-location data tools accept a `place` string and resolve it internally with one
geocoding call, so the common two-call agent workflow collapses into one bounded, observable
call that reports exactly which location it resolved.

## Agent contract

- **Coordinates or a place, never guess.** Weather/marine/air-quality/flood/ensemble/climate
  tools require a `location`: either explicit `points` (WGS84 lat/lon) or a single `place`
  string. If you pass `place`, the tool performs **one** geocoding lookup (`count=1`) and
  reports the resolved location in `locations[].location`; it does **not** disambiguate beyond
  the top match. When a place name is ambiguous (multiple "Springfield"s), call
  `geocoding.search` yourself, present the candidates, and pass the chosen coordinates.
- **Pick variables explicitly.** You choose which `hourly`/`daily`/`current` variables to
  fetch as a `Set<string>`. Unknown variable names are rejected locally before any network
  call with the offending names listed. The valid vocabulary per tool is in that tool's
  section; it mirrors the Open-Meteo docs.
- **Times are real `Date`s.** Every timestamp in inputs and outputs is a JavaScript `Date`.
  You never format `yyyy-mm-dd` strings or parse ISO arrays. Outputs also carry the raw
  `timezone`, `utc_offset_seconds`, and `timezone_abbreviation` so you can render local
  wall-clock time when needed.
- **Set `timezone` when a daily-capable tool exposes it.** Forecast, Archive, Marine, and
  Ensemble default to `auto` (resolve timezone from coordinates) because the docs warn that
  daily aggregates without a timezone get misaligned day boundaries. Climate does not expose
  a timezone input in this package because the Climate research does not document that request
  parameter. Override only with intent.
- **Mind the cost.** A request is not always one "API call": > 10 variables or > 2 weeks for a
  single location counts as multiple calls, multiplied by location count. Every data tool
  returns `actual_counts.estimated_api_calls` so you can stay under the documented limits
  (600/min, 5 000/hour, 10 000/day, 300 000/month).
- **Read the accounting.** Bounded/fan-out tools return `requested_limits` and `actual_counts`.
  Compare them to know whether you got everything you asked for or hit a cap.
- **This service is read-only.** There is nothing to create, update, delete, save, subscribe
  to, or be alerted by. See **Out of scope**.

## Resource and concept model

Open-Meteo exposes one **gazetteer** (geocoding), one **terrain model** (elevation), and
seven **time-series data products** that all share the same request convention and response
envelope. The toolset models these as the following concepts.

### GeoPoint (input)

```
GeoPoint = {
  latitude: number          // WGS84, required, -90..90
  longitude: number         // WGS84, required, -180..180
  elevation?: number        // forecast.get/archive.get only; finite override, or NaN to disable downscaling
}
```

`elevation` is only honoured by `forecast.get` and `archive.get`, the two researched endpoints
that document an `elevation` request parameter, and only when a request resolves to a
**single** point (the upstream parameter is scalar). Supplying it to `climate.get`,
`airquality.get`, `marine.get`, `flood.get`, or `ensemble.get`, or supplying it alongside
multiple points, is `invalid_input` before any host call.

### LocationInput (input, discriminated union)

Single-location data tools (`forecast`, `archive`, `climate`, `airquality`, `marine`,
`flood`, `ensemble`) take exactly one of:

```
LocationInput =
  | { points: GeoPoint[] }                       // 1..MAX_POINTS explicit coordinates (batch)
  | { place: string; countryCode?: string }      // resolved via ONE geocoding.search(count=1)
```

- `points`: 1 to `MAX_POINTS` (= 50, see Global bounds). Open-Meteo accepts comma-separated
  coordinate lists and returns one envelope per point in array order; the tool always
  normalises the response to a `locations[]` array even for a single point.
- `place`: resolved by a single internal `GET /v1/search?name=<place>&count=1` (plus
  `countryCode` when given). No match → `location_not_found` error (no data call is made).
  The resolved coordinates feed exactly one data call.

`elevation.get` does **not** accept `place` (bulk terrain lookup is coordinate-only).

### ResolvedLocation (output)

One entry per queried point, index-aligned to `locations[]`:

```
ResolvedLocation = {
  latitude: number                 // echoed from the response (snapped to the model grid)
  longitude: number
  elevation: number | null         // model/DEM elevation from the response; null if absent
  timezone: string                 // IANA name, e.g. "Europe/Berlin"
  timezone_abbreviation: string    // e.g. "CEST"
  utc_offset_seconds: number
  source: "coordinates" | "geocoded"
  geocoded: GeocodeMatch | null    // present (non-null) only when source = "geocoded"
}
```

`GeocodeMatch` is the subset of a geocoding record used to label a resolved place:
`{ id: number; name: string; admin1: string | null; country: string | null;
country_code: string | null; population: number | null }`. When `source = "coordinates"`,
`geocoded` is `null`.

### TimeSeries (output)

The transformation of one envelope block (`current` / `hourly` / `daily`) from parallel
arrays into typed, unit-tagged series. Present only for the granularities requested.

```
TimeSeries = {
  time: Date[]                       // parsed iso8601 array; ordered ascending; length = N steps; 0..MAX_TIME_STEPS
  values: Map<string, (number|Date|null)[]> // variable/member key -> series; 0..MAX_SERIES_PER_BLOCK keys; each array length === time.length
  units: Map<string, string>         // variable/member key -> unit string; 0..values.size keys
  descriptions: Map<string, string[]> | null  // null unless "weather_code" returned; otherwise exactly 1 key
}
```

- `values` iterates in the order variables were requested; a per-step missing value is `null`.
  For member-fan-out endpoints, returned member keys are included in upstream response order.
  The parser rejects a block with more than `MAX_SERIES_PER_BLOCK` (= 4 096) returned series,
  or with any series array length different from `time.length`; it never truncates.
- Numeric/weather variables are `number | null`; timestamp-valued response series are
  `Date | null`. The documented Forecast `daily` variables `sunrise` and `sunset` are the
  Date-valued series currently exposed through this shape.
- `time.length` is bounded to `MAX_TIME_STEPS` (= 200 000) per `TimeSeries`; the successful
  whole weather response is also pre-bounded by estimated steps × locations before the data call.
- `units` may omit keys when upstream omits a unit for that returned series; omitted units are
  represented by absent map entries, not `null` values.
- `time` instants are computed from the iso8601 strings **using the returned
  `utc_offset_seconds`** so each `Date` is a correct UTC instant; render local wall-clock via
  `ResolvedLocation.utc_offset_seconds`. `daily` `sunrise`/`sunset` are likewise `Date`s.
- `descriptions` maps `"weather_code"` to a parallel array of human strings via the published
  WMO interpretation table (0 = "Clear sky" … 95/96/99 = "Thunderstorm"; see Forecast docs).
  The descriptions array length is exactly `time.length`. It is `null` when `weather_code` was
  not returned, including tools that do not expose weather codes.
- `current` is represented as a `TimeSeries` of length 1 (single instant) for shape
  consistency; its `interval` seconds, when present, is surfaced in `actual_counts`.

### WeatherLocationResult (output)

```
WeatherLocationResult = {
  location: ResolvedLocation
  current: TimeSeries | null         // null unless current variables requested
  hourly: TimeSeries | null          // null unless hourly variables requested
  daily: TimeSeries | null           // null unless daily variables requested
}
```

### RequestedLimits / ActualCounts (output accounting)

Every successful bounded response that exposes accounting returns both objects. Field meanings
are defined per tool; the common weather shape is:

```
RequestedLimits = {
  locations: number                  // count of points queried (place => 1)
  variables: number                  // total distinct variable names across current+hourly+daily
  forecast_days: number | null       // day-window value; null for explicit date/datetime ranges or unsupported tools
  past_days: number | null
  forecast_hours: number | null      // as requested; null unless an hour-count window was used
  past_hours: number | null
  forecast_minutely_15: number | null // unsupported by this package; always null
  past_minutely_15: number | null
  start: Date | null                 // when an explicit date range was used; otherwise null
  end: Date | null
  start_hour: Date | null            // when an explicit hourly range was used; otherwise null
  end_hour: Date | null
  max_points: number                 // MAX_POINTS in force
  max_time_steps: number             // MAX_TIME_STEPS in force
}

ActualCounts = {
  locations_returned: number         // length of locations[]; equals locations on success
  time_steps_returned: number        // total time steps summed across all returned blocks and locations
  variables_returned: number         // distinct variable series actually present in the response
  member_series_returned: number | null // fan-out series beyond requested base variable names; null for non-fan-out tools
  estimated_api_calls: number        // documented call-weight estimate (see Global bounds)
  current_interval_seconds: number | null  // from current.interval when current requested
}
```

`locations` counts queried points (a `place` counts as 1). `variables` counts distinct
requested variable names; the `> 10 variables` call-weight crossover is computed on this.
Unsupported accounting dimensions are always present as `null`, not omitted. For example,
daily-only tools return `forecast_hours: null` and `start_hour: null`; non-fan-out tools return
`member_series_returned: null`; a fan-out request that returns no extra member keys returns
`member_series_returned: 0`.
Failed-/omitted-item accounting: a single Open-Meteo data request is atomic per call — it
either returns all requested points/steps or fails as a whole — so there is no per-point
partial success; `locations_returned < locations` cannot occur on a `success` result. Failed
requests throw one of the documented error codes instead of returning a partial output.

## Authentication

**There are no credentials.** This package targets the free, non-commercial Open-Meteo tier,
which the research documents as fully unauthenticated: plain `GET` over HTTPS, no API key, no
token, no header. Accordingly:

- No tool accepts a secret, key, token, or bearer input, and none is read from the
  environment. The `apikey` query parameter and the `customer-` host prefix (the commercial
  path) are **never** emitted.
- The "credential injection" contract for tests is therefore an **absence** assertion: every
  recorded host call must (a) target a bare `*.open-meteo.com` host with **no** `customer-`
  prefix and (b) carry **no** `apikey` query parameter. This is asserted in every tool's
  fixture grounding.
- How the free tier attributes calls for rate-limiting (e.g. by IP) is undocumented; the
  toolset neither sets nor depends on any identity header.

If commercial access is ever needed it would require a new package targeting `customer-`
hosts with an injected `apikey`; that is explicitly out of scope here.

## Global bounds and error policy

### Declared hosts (sandbox `allowed_hosts`)

All eight Open-Meteo subdomains the tools call, declared in `toolbox.devpkg.json`:

| Host | Used by |
|------|---------|
| `api.open-meteo.com` | `forecast.get`, `elevation.get` |
| `archive-api.open-meteo.com` | `archive.get` |
| `ensemble-api.open-meteo.com` | `ensemble.get` |
| `climate-api.open-meteo.com` | `climate.get` |
| `marine-api.open-meteo.com` | `marine.get` |
| `air-quality-api.open-meteo.com` | `airquality.get` |
| `flood-api.open-meteo.com` | `flood.get` |
| `geocoding-api.open-meteo.com` | `geocoding.search`, `geocoding.get`, and the `place` resolution inside every single-location data tool |

### Shared bounds (defaults and hard limits)

| Bound | Value | Source |
|-------|-------|--------|
| `MAX_POINTS` (weather batch per call) | **50** (self-imposed) | Upstream max per multi-coordinate weather request is **not documented**; 50 caps call-weight blow-up (cost ×locations). Over-limit → `invalid_input` before any call. |
| `MAX_TIME_STEPS` (steps × locations per response) | **200 000** (self-imposed) | Open-Meteo has no pagination and returns the full range in one body; this rejects pathological hourly-over-decades requests. Exceeded → `range_too_large` before any call. |
| `MAX_VARIABLES` (distinct names per request) | **60** (self-imposed) | No documented upstream max; bounds response width. Over-limit → `invalid_input`. The **call-weight** crossover is at **> 10**. |
| `MAX_SERIES_PER_BLOCK` (returned `TimeSeries.values` keys) | **4 096** (self-imposed) | Bounds unexpected upstream width and ensemble/member fan-out in a single `current`/`hourly`/`daily` block. Exceeded → `upstream_unavailable`; no truncation. |
| `forecast_days` default / max | 7 / **16** (Forecast), **35** (Ensemble), **8** (Marine), **7** (Air Quality), **210** (Flood) | docs |
| `past_days` default / max | 0 / **92** (day-based endpoints) | docs |
| `geocoding count` default / max | 10 / **100** | docs |
| `elevation points` max | **100** | docs |

There is **no pagination anywhere**. Geocoding caps results with `count` (≤ 100) and exposes
no offset/cursor, so matches beyond `count` are unretrievable; tools signal this with a
`truncated` flag rather than pretending to page. Time series are never silently truncated:
ranges are validated up front and an over-limit request is **rejected** (so the agent knows),
not clipped.

### Call-weight estimate

`actual_counts.estimated_api_calls` is computed from the documented rule: per location,
`max(1, variables / 10) * max(1, span_days / 14)` weighting following the docs examples
(2 weeks × 15 vars = 1.5; 4 weeks = 3.0), then multiplied by `locations`. It is an estimate
for budgeting only; monthly limits are noted as "not currently enforced".

### Error model

Errors are surfaced as thrown exceptions carrying a stable, machine-readable `code` prefix in
the message (native `Error` objects do not round-trip as typed values, so the code travels in
the message). Mapping:

| `code` | Trigger | Notes |
|--------|---------|-------|
| `invalid_input` | Local validation fails (unknown variable, bad range, > `MAX_POINTS`, unsupported elevation override, missing required `models`, out-of-range day count) | **No** host call is made. Message names the offending field/values. |
| `range_too_large` | Estimated steps × locations > `MAX_TIME_STEPS` | No host call. |
| `location_not_found` | `place` resolves to zero geocoding matches | The geocoding call was made; no data call follows. |
| `bad_request` | Upstream HTTP **400** `{ "error": true, "reason": "…" }` | `reason` is surfaced verbatim in the message. |
| `rate_limited` | Upstream HTTP **429** `{ "error": true, "reason": "…" }` (e.g. "Minutely API request limit exceeded.") | No `Retry-After` is documented; guidance is to slow down. |
| `upstream_unavailable` | HTTP 5xx, network failure, or timeout | Free tier has no uptime guarantee; transient. Safe to retry (all reads). |

There is no non-throwing partial weather result in this package. If a `place` lookup succeeds
but the data call fails, the tool throws the mapped upstream error; if the `place` lookup finds
no match, it throws `location_not_found` and makes no data call.

### Effects summary

All tools are `readOnly` (no endpoint mutates anything; repeated calls are side-effect-free
subject to rate limiting). Only `elevation.get` is additionally `@idempotent` — it is a pure
function of coordinates against a static DEM dataset. The live-data reads are deliberately
**not** `@idempotent`: forecasts/ensembles/air-quality/marine/flood update continuously, and
even `archive`/`climate` are left non-idempotent because recent archive days are provisional
(~5-day reanalysis lag) and model outputs can be revised — callers may need to refetch.

## Out of scope

Declared unsupported, with the documented reason; tools must not invent these:

- **All writes / mutations** — the service is entirely read-only `GET`s. No saved locations,
  favourites, alerts, subscriptions, idempotency keys, or bulk-write semantics exist to model.
- **Severe-weather alerts / government warning bulletins** — the API returns model variables
  and WMO `weather_code`, not warning feeds.
- **Webhooks / push / streaming / polling subscriptions** — all access is synchronous
  request/response; there is nothing to subscribe to.
- **Reverse geocoding (coordinates → place name)** — `geocoding.get` looks up only by the
  numeric `id` from `geocoding.search`; no lat/lon → name endpoint is documented.
- **Free-text / semantic weather search** ("find me a sunny city") — geocoding matches place
  *names* only; weather endpoints require explicit coordinates.
- **Pagination beyond 100 geocoding results** — no offset/cursor exists; surfaced as a
  `truncated` flag, not faked paging.
- **Sub-15-minute / real-time station observations** — data is model output; the researched
  Forecast API only documents 15-minute step-count controls, not a station-observation feed.
- **Commercial tier (`apikey`, `customer-` hosts)**, **`protobuf` geocoding format**, and
  **CSV/XLSX download formats** — out of the free-JSON scope this package targets.
- **A historical archive for air-quality or marine** beyond each endpoint's `past_days` window
  — only general weather (Archive), Flood, and Climate expose long histories.
- **No SLA / uptime guarantee and no async/bulk-export job API** — single synchronous request
  per call only.

## Tool inventory

| Tool | Outcome | Host(s) | `@effect` |
|------|---------|---------|-----------|
| `geocoding.search` | Place name → ranked candidate locations (the entry point) | `geocoding-api` | `readOnly` |
| `geocoding.get` | Fetch one location record by numeric `id` | `geocoding-api` | `readOnly` |
| `forecast.get` | Current + short-term forecast (current/hourly/daily), incl. solar | `api` (+`geocoding-api` for `place`) | `readOnly` |
| `archive.get` | Historical weather for a past date range (back to 1940) | `archive-api` (+`geocoding-api`) | `readOnly` |
| `climate.get` | Downscaled CMIP6 climate projection (daily, 1950–2050) | `climate-api` (+`geocoding-api`) | `readOnly` |
| `airquality.get` | Air pollution, pollen, and AQI | `air-quality-api` (+`geocoding-api`) | `readOnly` |
| `marine.get` | Wave / swell / ocean-current conditions | `marine-api` (+`geocoding-api`) | `readOnly` |
| `flood.get` | River discharge / flood awareness (daily) | `flood-api` (+`geocoding-api`) | `readOnly` |
| `ensemble.get` | Probabilistic per-member ensemble forecast | `ensemble-api` (+`geocoding-api`) | `readOnly` |
| `elevation.get` | Terrain elevation for up to 100 points | `api` | `readOnly`, `@idempotent` |

Shared logic (query builder, host map, envelope→`TimeSeries` parser, `place` resolver,
`weather_code` table, unit/units extraction, call-weight estimator, error mapper) lives in a
`lib/**/*.ts` helper module included via `additionalTypeScriptGlobs` so it is implemented and
tested once rather than copied into each entry file.

## Tools

### geocoding.search

**Purpose.** Resolve a human place name into ranked candidate locations with the metadata an
agent needs to choose one and to feed coordinates into any weather tool. This is the documented
entry point for every weather use case (UC 1, 2).

**Use when** the user names a place ("Berlin", "Paris, FR", "Springfield"); when you need to
disambiguate same-named places; when you need a location's `timezone`/`population`/`admin1`.
**Do not use when** you already have coordinates (pass them directly), or you want a place name
*from* coordinates (reverse geocoding is unsupported), or a free-text weather query
("rainy cities" — unsupported).

**Inputs.**

```
name: string                 // required; trimmed; < 2 chars after trim => returns empty (per docs)
count?: number               // default 10; 1..100; clamped-by-validation (>100 => invalid_input)
language?: string            // default "en"; trimmed non-empty string
countryCode?: string         // optional ISO-3166-1 alpha-2 filter, e.g. "DE"
```

Validation: `count` outside 1..100 → `invalid_input`; `countryCode` not two letters →
`invalid_input`; `language`, when provided, must be a non-empty string after trimming or
`invalid_input`. Unsupported language codes are left to upstream and map through the standard
HTTP 400 `bad_request` branch. `name` of < 2 chars is **not** an error (upstream returns no
results); the tool returns an empty `results` with `actual_counts.results_returned = 0`.

**Outputs.**

```
{
  results: GeocodeRecord[]            // ordered by upstream relevance/population; length 0..count
  requested_limits: { count: number; language: string; country_code: string | null }
  actual_counts: { results_returned: number; truncated: boolean }
  generationtime_ms: number | null
}
```

`truncated` is `true` when `results_returned === count` (more matches may exist and are
**not** retrievable — no paging). `GeocodeRecord` (stable fields; optional admin levels are
`null` when absent):

```
GeocodeRecord = {
  id: number
  name: string
  latitude: number
  longitude: number
  elevation: number | null
  feature_code: string | null
  country: string | null
  country_code: string | null
  country_id: number | null
  admin1: string | null; admin1_id: number | null
  admin2: string | null; admin2_id: number | null
  admin3: string | null; admin3_id: number | null
  admin4: string | null; admin4_id: number | null
  timezone: string | null
  population: number | null
  postcodes: string[]                 // [] when absent; 0..100 strings in upstream order
}
```

**Bounds and truncation.** `count` ≤ 100 (hard, documented). No offset/cursor; results beyond
`count` are unreachable — signalled by `truncated`, never paged. `postcodes` preserves upstream
ordering and keeps at most the first 100 string entries; missing/non-array postcodes become `[]`.

**Upstream call plan.** One `GET https://geocoding-api.open-meteo.com/v1/search` with
`name`, `count`, `language`, optional `countryCode`, and `format=json` (always JSON; protobuf
out of scope). Transformations: pass `results` through with absent admin levels normalised to
`null`, missing `postcodes` to `[]`, and postcode arrays capped to the first 100 string entries
in upstream order; when upstream omits the `results` key entirely (no matches), return
`results: []`.

**Branch and error behaviour.** No matches → empty `results` (HTTP 200, not an error).
HTTP 400 → `bad_request` with `reason`. 429 → `rate_limited`. 5xx/timeout →
`upstream_unavailable`. `@effect readOnly` (search is side-effect-free) but **not**
`@idempotent` — the gazetteer/relevance ranking can change between calls.

**Fixture / host-call grounding.**
- *Success:* fixture `Berlin`, `countryCode="DE"` → assert exactly 1 call, `GET`, host
  `geocoding-api.open-meteo.com`, path `/v1/search`, query has
  `name=Berlin&count=10&format=json&countryCode=DE`, **no** `apikey`, host not
  `customer-`-prefixed; assert `results[0].name="Berlin"`, `latitude≈52.52`, `truncated=false`.
- *Truncation:* fixture returning exactly `count` records → `truncated=true`.
- *Empty:* `name="x"` → `results_returned=0`, still exactly 1 call.
- *Filter:* `countryCode="US"` → query contains `countryCode=US`.
- *Validation:* `language=""` → `invalid_input`, **0** calls.
- *Error:* fixture HTTP 400 `{error:true,reason:"…"}` → throws `bad_request` carrying `reason`;
  fixture 429 → `rate_limited`.

**Implementation notes.** Trim `name` before sending. Keep relevance order from upstream; do not
re-sort. `id` fits a JS `number`.

---

### geocoding.get

**Purpose.** Re-fetch a single canonical location record by the numeric `id` returned from
`geocoding.search` — e.g. after the user picked one of several "Springfield"s (UC 2).

**Use when** you have an `id` and want its authoritative record. **Do not use when** you only
have coordinates (there is no reverse lookup) or a name (use `geocoding.search`).

**Inputs.** `id: number` (required; must be a positive integer or `invalid_input`).

**Outputs.** `{ result: GeocodeRecord }` using the same `GeocodeRecord` schema as
`geocoding.search`. No `requested_limits`/`actual_counts` block — this is a single-record,
non-expanding read (exactly one record or an error).

**Bounds and truncation.** None; single record.

**Upstream call plan.** One `GET https://geocoding-api.open-meteo.com/v1/get?id=<id>`.
Normalise absent admin levels to `null`, missing `postcodes` to `[]`.

**Branch and error behaviour.** Unknown/invalid `id` → upstream HTTP 400 → `bad_request`.
429 → `rate_limited`; 5xx/timeout → `upstream_unavailable`. `@effect readOnly`. **Not**
`@idempotent`: although `id` is stable, the gazetteer record it points at can be revised, so a
cached result may go stale and callers may need to refetch (same reasoning as `issues.get(id)`).

**Fixture / host-call grounding.**
- *Success:* `id=2950159` → 1 call, `GET`, host `geocoding-api.open-meteo.com`, path `/v1/get`,
  query `id=2950159`, no `apikey`; assert `result.name="Berlin"`.
- *Boundary validation:* `id=0`, a negative id, or a non-integer id → `invalid_input`,
  exactly **0** host calls.
- *No record / error:* unknown id with HTTP 400 fixture → `bad_request`, exactly 1 call,
  `GET geocoding-api.open-meteo.com/v1/get`, query contains that id.

**Implementation notes.** Shares the `GeocodeRecord` normaliser with `geocoding.search`.

---

### forecast.get

**Purpose.** The primary tool: current conditions and short-term forecast (current / hourly /
daily) for one or more locations, including solar-radiation variables. Powers
UC 3–7, 16, 17 ("current conditions", "the week", "when will it rain", jacket/sunscreen advice,
sunrise/sunset, solar irradiance, localized units).

**Use when** you want **future or recent** weather (≤ 16 forecast days, ≤ 92 past days) for a
point or a small batch. **Do not use when** you need data older than ~92 days (use
`archive.get`), waves (`marine.get`), pollutants/pollen (`airquality.get`), river discharge
(`flood.get`), per-member spread (`ensemble.get`), or decade-scale projections (`climate.get`).

**Inputs.**

```
location: LocationInput            // required; points[] (1..50) or { place, countryCode? }
current?: Set<string>              // current-condition variable names
hourly?: Set<string>               // hourly variable names (incl. solar + pressure-level)
daily?: Set<string>                // daily variable names (timezone strongly recommended)
forecast_days?: number             // default 7; 0..16
past_days?: number                 // default 0; 0..92
forecast_hours?: number; past_hours?: number          // >0; overrides day range when set
start_date?: Date; end_date?: Date // date range (yyyy-mm-dd derived, UTC) — overrides day counts
start_datetime?: Date; end_datetime?: Date // hourly range (yyyy-mm-ddThh:mm derived)
timezone?: string                  // default "auto"; IANA name or "auto"
temperature_unit?: "celsius" | "fahrenheit"        // default "celsius"
wind_speed_unit?: "kmh" | "ms" | "mph" | "kn"      // default "kmh"
precipitation_unit?: "mm" | "inch"                 // default "mm"
cell_selection?: "land" | "sea" | "nearest"        // default "land"
models?: Set<string>               // default Best Match ("auto")
```

Validation (all pre-call): `location` must provide exactly one non-empty `points[]` or `place`;
`points` length 1..50 with latitude in -90..90 and longitude in -180..180; `countryCode`, when
used with `place`, must be two letters. Per-point `elevation` is valid only for a single
explicit point. At least one of `current`/`hourly`/`daily` must be non-empty; every variable name
must be in the known Forecast vocabulary (below) or `invalid_input` lists the bad names.
`forecast_days` must be an integer 0..16; `past_days` 0..92; `forecast_hours`/`past_hours`,
when supplied, must be positive integers. `start_date` and
`end_date` have no default, must be valid `Date`s supplied together with
`start_date <= end_date`, and are mutually exclusive with `start_datetime`/`end_datetime`;
`start_datetime` and `end_datetime` follow the same pairing/date-order rule. `timezone`
defaults to `auto` and, when supplied, must be a non-empty
string (`auto` or an IANA name; unknown IANA names may still be rejected upstream as
`bad_request`). Units must be one of their declared enums:
`temperature_unit` `celsius|fahrenheit` (default `celsius`), `wind_speed_unit`
`kmh|ms|mph|kn` (default `kmh`), and `precipitation_unit` `mm|inch` (default `mm`).
`cell_selection` must be `land|sea|nearest` (default `land`). `models` defaults to upstream Best
Match when omitted or empty; when supplied, it must be a set of non-empty model-name strings
(unknown model names are left for upstream validation because the available model list changes).
Estimated steps × locations ≤ 200 000 or `range_too_large`; total distinct variables ≤ 60.

**Known variables.** *Hourly:* `temperature_2m`, `relative_humidity_2m`, `dew_point_2m`,
`apparent_temperature`, `precipitation`, `rain`, `showers`, `snowfall`, `snow_depth`,
`precipitation_probability`, `weather_code`, `pressure_msl`, `surface_pressure`, `cloud_cover`
(+`_low`/`_mid`/`_high`), `visibility`, `wind_speed_10m`/`_80m`/`_120m`/`_180m`,
`wind_direction_*`, `wind_gusts_10m`, `shortwave_radiation`, `direct_radiation`,
`diffuse_radiation`, `direct_normal_irradiance`, `global_tilted_irradiance`,
`terrestrial_radiation`, `terrestrial_radiation_instant`, `evapotranspiration`, `et0_fao_evapotranspiration`,
`vapour_pressure_deficit`, `cape`, `soil_temperature_0cm`/`_6cm`/`_18cm`/`_54cm`,
`soil_moisture_0_to_1cm`/`_1_to_3cm`/`_3_to_9cm`/`_9_to_27cm`/`_27_to_81cm`, `is_day`, and
pressure-level variables `temperature_{level}hPa` / `wind_speed_{level}hPa` /
`geopotential_height_{level}hPa` etc. at the 19 documented levels (1000…30 hPa). *Daily:*
`weather_code`, `temperature_2m_max`/`_min`/`_mean`, `apparent_temperature_max`/`_min`/`_mean`,
`precipitation_sum`, `rain_sum`, `showers_sum`, `snowfall_sum`, `precipitation_hours`,
`precipitation_probability_max`/`_mean`/`_min`, `wind_speed_10m_max`, `wind_gusts_10m_max`,
`wind_direction_10m_dominant`, `sunrise`, `sunset`, `daylight_duration`, `sunshine_duration`,
`shortwave_radiation_sum`, `uv_index_max`, `uv_index_clear_sky_max`, `et0_fao_evapotranspiration`.
*Current:* `temperature_2m`, `relative_humidity_2m`, `apparent_temperature`, `is_day`,
`precipitation`, `rain`, `showers`, `snowfall`, `weather_code`, `cloud_cover`, `pressure_msl`,
`surface_pressure`, `wind_speed_10m`, `wind_direction_10m`, `wind_gusts_10m`. (Names mirror the
docs; pressure-level names are validated by pattern.)

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // length = locations_returned; index-aligned to queried points
  requested_limits: RequestedLimits    // weather shape (see concept model)
  actual_counts: ActualCounts
  generationtime_ms: number | null
}
```

`WeatherLocationResult`, `TimeSeries`, `ResolvedLocation`, `RequestedLimits`, `ActualCounts`
are exactly as defined in **Resource and concept model**. `sunrise`/`sunset` appear inside
the `daily` `TimeSeries` `values` as `Date`-bearing series. `weather_code` series
additionally populate `descriptions`. `forecast_minutely_15` and `past_minutely_15` are always
`null`; this package exposes only the researched `current`, `hourly`, and `daily` Forecast
response blocks.

**Bounds and truncation.** `forecast_days` ≤ 16, `past_days` ≤ 92 (documented); `points` ≤ 50,
steps × locations ≤ 200 000, variables ≤ 60 (self-imposed). No silent truncation: an
over-limit request is rejected pre-call. The full requested range is returned in one body.

**Upstream call plan.** When `place` is set: first `GET geocoding-api.open-meteo.com/v1/search?
name=<place>&count=1[&countryCode]` (→ top match or `location_not_found`), **then** the data
call. Data call: `GET https://api.open-meteo.com/v1/forecast` with comma-joined `latitude`/
`longitude` (one per point), comma-joined `current`/`hourly`/`daily`,
`timeformat=iso8601` (always), `timezone`, unit params, `cell_selection`, optional `models`,
and whichever time-window params were supplied (`forecast_days`/`past_days` or
`forecast_hours`/`past_hours` or `start_date`/`end_date` from public `start_date`/`end_date` or
`start_hour`/`end_hour` from public `start_datetime`/`end_datetime`). `start_date`/`end_date`
`Date`s are formatted to `yyyy-mm-dd` (UTC); hour ranges to `yyyy-mm-ddThh:mm`.
Transformations: parse each envelope's `time` arrays to `Date[]`
using `utc_offset_seconds`; zip variable arrays into `values` Maps; copy `*_units` into `units`
Maps; build `descriptions` from `weather_code`; normalise single-object responses to a
one-element `locations[]`.

**Branch and error behaviour.** Bad variable/date/range → upstream HTTP 400 → `bad_request`
(`reason` surfaced); but most such cases are caught locally as `invalid_input` before any call.
`place` with no match → `location_not_found` (geocoding call made, no data call). 429 →
`rate_limited`; 5xx/timeout → `upstream_unavailable`. Ocean/land mismatch is handled by
`cell_selection`, not an error. `@effect readOnly`; **not** `@idempotent` (forecasts update
continuously — refetch for fresh data).

**Fixture / host-call grounding.**
- *Current, coordinates:* `points=[{52.52,13.41}]`, `current={temperature_2m,weather_code}` →
  1 call, `GET api.open-meteo.com/v1/forecast`, query has `latitude=52.52&longitude=13.41&
  current=temperature_2m,weather_code&timezone=auto&timeformat=iso8601`, no `apikey`; assert
  `locations[0].current.values` has both series, `descriptions` set, `time.length=1`,
  `actual_counts.estimated_api_calls≈1`.
- *Place resolution (call order):* `place="Berlin"` → **2** calls in order: (1)
  `geocoding-api.../v1/search?name=Berlin&count=1`, (2) `api.../v1/forecast` with the resolved
  lat/lon; assert `locations[0].location.source="geocoded"` and `geocoded.name="Berlin"`.
- *Place not found:* geocoding fixture with empty results → throws `location_not_found`; assert
  exactly **1** call (geocoding) and **no** forecast call.
- *Daily week:* `daily={weather_code,temperature_2m_max,…}`, `forecast_days=7`, `timezone=auto`
  → assert `daily.time.length=7`, units present.
- *Boundary:* `forecast_days=16` succeeds; `forecast_days=17` → `invalid_input`, **0** host calls.
- *Batch:* `points` length 2 → query has CSV `latitude=a,b`; `locations.length=2`,
  `actual_counts.locations_returned=2`.
- *Errors:* 400 fixture → `bad_request` with `reason`; 429 → `rate_limited`.

**Implementation notes.** Always send `timeformat=iso8601` and parse to `Date`; never expose
`unixtime`. Default `timezone=auto` so daily boundaries are local. Pressure-level variable names
are accepted by regex against the 19 documented levels. Per-point `elevation` is forwarded only
for a single explicit point.

---

### archive.get

**Purpose.** Historical (reanalysis) weather for an explicit past date range, data back to 1940,
for comparing against a baseline (UC 8) or backfilling features for a dataset (UC 9).

**Use when** you need observed-past weather for a fixed `[start, end]`. **Do not use when** the
range is within the live forecast/past window (use `forecast.get`) or in the future.

**Inputs.** Same shape as `forecast.get` **except**: `start: Date` and `end: Date` are
**required** (no `forecast_days`/`past_days`/`current`); `hourly` and/or `daily`
required (at least one). Other shared params (`hourly`, `daily`, `timezone`, units,
`cell_selection`, `models`, `location`) apply. Validation: `start ≤ end`; both ≥ 1940-01-01;
end not beyond "today − recent lag" is **not** enforced (upstream serves what it has) but the
docs note a ~5-day reanalysis lag — recent days may be absent/provisional; steps × locations ≤
200 000 or `range_too_large`.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // current always null; hourly/daily null only when not requested
  requested_limits: RequestedLimits     // start/end are required non-null Dates
  actual_counts: ActualCounts           // current_interval_seconds null; member_series_returned null
  generationtime_ms: number | null
}
```

`requested_limits.locations` is 1 for `place` or the `points.length`; `variables` is the
distinct requested hourly/daily variable count. Because archive is date-range only,
`requested_limits.start` and `requested_limits.end` are non-null, while `forecast_days`,
`past_days`, `forecast_hours`, `past_hours`, `forecast_minutely_15`,
`past_minutely_15`, `start_hour`, and `end_hour` are always `null`. `locations[].current` is
always `null`; `locations[].hourly`/`daily` are `TimeSeries` when requested, otherwise `null`.
There is no member fan-out, so `actual_counts.member_series_returned` is `null`.

**Bounds and truncation.** Range validated up front; over-`MAX_TIME_STEPS` → `range_too_large`.
No paging; full range returned in one body. Archive soil variables use layer names
(`soil_temperature_0_to_7cm`, `soil_moisture_0_to_7cm`).

**Upstream call plan.** Optional `place` geocoding (1 call) then
`GET https://archive-api.open-meteo.com/v1/archive` with `start_date`/`end_date` (from
`start`/`end`, UTC `yyyy-mm-dd`), `hourly`/`daily`, `timezone`, units, `cell_selection`,
`models`. Same envelope→`TimeSeries` transformation as `forecast.get`.

**Branch and error behaviour.** Missing `start`/`end` or `start>end` → `invalid_input` (no call).
Requesting recent days inside the lag may return `null`-filled series (represented as `null`
entries in `values`), not an error. 400 → `bad_request`; 429 → `rate_limited`; 5xx →
`upstream_unavailable`. `@effect readOnly`; **not** `@idempotent` — recent days are provisional
and reanalysis can be revised, so a fixed range is only *effectively* stable, not guaranteed.

**Fixture / host-call grounding.**
- *Success:* `start`/`end` a past week, `daily={temperature_2m_max}` → 1 call,
  `GET archive-api.open-meteo.com/v1/archive`, query `start_date`/`end_date` formatted,
  `timezone=auto`, no `apikey`; assert `daily.time.length=7`.
- *Backfill batch:* `points` length 3, `hourly={temperature_2m,precipitation}` → CSV coords,
  `locations.length=3`.
- *Empty place:* place geocoding fixture omits `results` → exactly 1
  `GET geocoding-api.open-meteo.com/v1/search?count=1`, then **0** archive calls; throws
  `location_not_found`.
- *Validation:* `start>end` → `invalid_input`, **0** calls. Range over cap → `range_too_large`,
  0 calls.
- *Errors:* 400/429 fixtures map as above.

**Implementation notes.** Reuse the `forecast.get` builder/parser; only host, required `start`/
`end`, and the archive soil-variable names differ.

---

### climate.get

**Purpose.** Downscaled CMIP6 daily climate projections (1950–2050) to answer long-horizon
questions like "how much hotter by 2050" (UC 10).

**Use when** you need multi-decade daily projections from a named climate model. **Do not use
when** you need actual past weather (`archive.get`) or near-term forecasts (`forecast.get`);
climate data is **daily only**.

**Inputs.**

```
location: LocationInput        // points[] or { place }
start: Date; end: Date         // required; within 1950-01-01..2050-01-01
models: Set<string>            // required; subset of the 7 documented models
daily: Set<string>             // required; daily climate variable names
temperature_unit?: "celsius" | "fahrenheit"        // default "celsius"; invalid enum -> invalid_input
wind_speed_unit?: "kmh" | "ms" | "mph" | "kn"      // default "kmh"; invalid enum -> invalid_input
precipitation_unit?: "mm" | "inch"                 // default "mm"; invalid enum -> invalid_input
disable_bias_correction?: boolean   // default false; true disables ERA5-Land downscaling
```

Valid `models` (exactly these 7): `CMCC_CM2_VHR4`, `FGOALS_f3_H`, `HiRAM_SIT_HR`,
`MRI_AGCM3_2_S`, `EC_Earth3P_HR`, `MPI_ESM1_2_XR`, `NICAM16_8S` — any other → `invalid_input`.
Validation: `models` non-empty; `daily` non-empty and in the documented climate daily vocabulary
(temperature max/min/mean, relative-humidity max/min/mean, wind speed mean/max,
`precipitation_sum`, `rain_sum`, `snowfall_sum`, cloud-cover mean, soil moisture 0–10 cm,
pressure, shortwave radiation); `start ≤ end` within 1950..2050; units must be one of their
declared enums; steps × locations ≤ 200 000.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // daily only; current/hourly always null
  requested_limits: RequestedLimits    // start/end are required non-null Dates
  actual_counts: ActualCounts           // member_series_returned null
  generationtime_ms: number | null
}
```

`locations[].daily` is a `TimeSeries`; `locations[].current` and `locations[].hourly` are always
`null`. Response series are kept under exactly the field names returned by upstream in the
`daily` `TimeSeries.values` Map. The service research documents the Climate `models` request
parameter and daily variable names, but does **not** document a per-model output field suffix
contract; the tool therefore does not synthesize or promise model-suffixed keys.
`requested_limits` carries `start`/`end`; `actual_counts.variables_returned` counts the actual
daily series keys present in the response. `generationtime_ms` is `null` when upstream omits a
numeric value.

**Bounds and truncation.** Range within 1950..2050; steps × locations ≤ 200 000. No paging.

**Upstream call plan.** Optional `place` geocoding then
`GET https://climate-api.open-meteo.com/v1/climate` with `start_date`/`end_date`, comma-joined
`models`, `daily`, units, and `disable_bias_correction` when `true`.

**Branch and error behaviour.** Missing `models`/`daily` or out-of-range dates → `invalid_input`
(no call). 400 → `bad_request`; 429 → `rate_limited`; 5xx → `upstream_unavailable`.
`@effect readOnly`; **not** `@idempotent` (model datasets can be revised; not guaranteed stable).

**Fixture / host-call grounding.**
- *Success:* one model, `daily={temperature_2m_max}`, 2030..2050 → 1 call,
  `GET climate-api.open-meteo.com/v1/climate`, query has `models=MRI_AGCM3_2_S`,
  `start_date`/`end_date`, no `apikey`.
- *Multi-model request:* two models → exactly 1 climate call with comma-joined `models`; fixture
  response uses the documented daily variable key(s), and the parser preserves only upstream
  response keys without synthesizing model-suffixed fields.
- *Validation:* unknown model → `invalid_input`, **0** calls; `hourly` provided →
  `invalid_input`.
- *Empty:* place geocoding fixture omits `results` → exactly 1 `GET /v1/search?count=1`, then
  **0** climate calls; throws `location_not_found`.
- *Boundary:* `start=1950-01-01`, `end=2050-01-01` succeeds with exactly 1 `GET /v1/climate`;
  dates outside that range or `start > end` → `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** Preserve upstream daily response keys exactly; do not infer model names
from the requested `models` set and do not synthesize per-model fields.

---

### airquality.get

**Purpose.** Air pollution, pollen, and AQI (current + hourly) — "is it safe to run outside
today?" (UC 11).

**Use when** you need pollutant concentrations, pollen (Europe), or US/European AQI. **Do not
use when** you need general weather (`forecast.get`) or data older than the air-quality
`past_days` window (no air-quality archive — out of scope).

**Inputs.** `location`; `current?`/`hourly?` (at least one, from the air-quality vocabulary);
`domains?: "auto" | "cams_europe" | "cams_global"` (default `auto`); `forecast_days?` default 5,
integer 0..7; `past_days?` default 0, integer 0..92; `forecast_hours?`/`past_hours?` have no
default and, when supplied, must be positive integers and override the day range;
`start_date?: Date`/`end_date?: Date` have no default, must be supplied together as valid Dates
with `start_date <= end_date`, and are formatted to upstream `start_date`/`end_date`;
`start_datetime?: Date`/`end_datetime?: Date` have no default, must be supplied together as valid
Dates with `start_datetime <= end_datetime`, and are formatted to upstream `start_hour`/
`end_hour`; date and datetime ranges are mutually exclusive; `timezone?` default `auto`;
`cell_selection?: "nearest" | "land" | "sea"` default `nearest`; invalid `domains` or
`cell_selection` enum values → `invalid_input`.
Vocabulary: `pm10`, `pm2_5`, `carbon_monoxide`, `nitrogen_dioxide`,
`sulphur_dioxide`, `ozone`, `carbon_dioxide`, `ammonia`, `methane`, `dust`,
`aerosol_optical_depth`, `uv_index`, `uv_index_clear_sky`; pollen (Europe): `alder_pollen`,
`birch_pollen`, `grass_pollen`, `mugwort_pollen`, `olive_pollen`, `ragweed_pollen`; European AQI
`european_aqi`(+`_pm2_5`/`_pm10`/`_nitrogen_dioxide`/`_ozone`/`_sulphur_dioxide`); US AQI
`us_aqi`(+ the documented sub-indices incl. `_carbon_monoxide`). Unknown names, invalid day/hour
counts, one-sided/reversed ranges, or simultaneous date and datetime ranges → `invalid_input`.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // current/hourly as requested; daily always null
  requested_limits: RequestedLimits
  actual_counts: ActualCounts           // member_series_returned null
  generationtime_ms: number | null
}
```

`locations[].daily` is always `null`; `locations[].current`/`hourly` are `TimeSeries` when
requested, otherwise `null`. `TimeSeries.units` comes from upstream `*_units`.
`TimeSeries.descriptions` is always `null` because air-quality has no `weather_code`.
`requested_limits.locations` is 1 for `place` or `points.length`; `variables` is the distinct
current/hourly variable count. With default day windows, `forecast_days=5`, `past_days=0`, and
all hour/date fields are `null`. With `forecast_hours`/`past_hours` and no explicit
date/datetime range, those hour-count fields echo the emitted request and `forecast_days`/
`past_days` are `null` unless explicitly also supplied. With `start_date`/`end_date`,
`requested_limits.start`/`end` are non-null and day/hour-count fields are `null`. With
`start_datetime`/`end_datetime`, `requested_limits.start_hour`/`end_hour` are non-null and
date/day/hour-count fields are `null`.
`forecast_minutely_15` and `past_minutely_15` are always `null` (unsupported). No member fan-out
exists, so `actual_counts.member_series_returned` is `null`.

**Bounds and truncation.** `forecast_days` ≤ 7, `past_days` ≤ 92; steps × locations ≤ 200 000.
Pollen variables return `null` outside Europe (represented as `null` series entries), not an
error.

**Upstream call plan.** Optional `place` geocoding then
`GET https://air-quality-api.open-meteo.com/v1/air-quality` with `current`/`hourly`, `domains`,
time-window params, `timezone`, `cell_selection`.

**Branch and error behaviour.** Standard mapping (`invalid_input`/`bad_request`/`rate_limited`/
`upstream_unavailable`). `@effect readOnly`; **not** `@idempotent` (air-quality forecasts update).

**Fixture / host-call grounding.**
- *Success:* `current={us_aqi,pm2_5}` → 1 call, `GET air-quality-api.open-meteo.com/v1/air-quality`,
  `cell_selection=nearest` default in query, no `apikey`.
- *Pollen outside Europe:* fixture with `null` pollen series → series present with `null` entries.
- *Empty place:* place geocoding fixture omits `results` → exactly 1
  `GET geocoding-api.open-meteo.com/v1/search?count=1`, then **0** air-quality calls; throws
  `location_not_found`.
- *Boundary:* `forecast_days=7` ok; `8` → `invalid_input`, 0 calls.
- *Boundary:* one-sided `start_date` without `end_date`, reversed
  `start_datetime`/`end_datetime`, or simultaneous date and datetime ranges →
  `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** Default `cell_selection=nearest` per the docs default for this API.

---

### marine.get

**Purpose.** Wave, swell, and ocean-current conditions for boating/surfing/coastal planning
(UC 12).

**Use when** you need sea state at a coastal/ocean point. **Do not use when** you need
atmospheric weather (`forecast.get`) — marine has its own variable set and defaults to sea
cells.

**Inputs.** `location`; `current?`/`hourly?`/`daily?` (at least one, marine vocabulary);
`forecast_days?` default 5, integer 0..8; `past_days?` default 0, integer 0..92; omitted day
counts default when the other day count is supplied. `forecast_hours?` and
`past_hours?` have no default and must be positive integers when supplied; `start_date?: Date`/
`end_date?: Date` have no default, must be valid `Date`s supplied together with
`start_date <= end_date`, and are mutually exclusive with `start_datetime`/`end_datetime`;
`start_datetime?: Date`/`end_datetime?: Date` have no default, must be valid `Date`s supplied
together with `start_datetime <= end_datetime`, and are mutually exclusive with
`start_date`/`end_date`;
`length_unit?: "metric" | "imperial"` (default `metric`); `timezone?` default `auto`;
`cell_selection?: "sea" | "land" | "nearest"` default `sea`. Invalid `length_unit` or
`cell_selection` enum values → `invalid_input`. Vocabulary —
*current* accepts the same names as *hourly* for the current instant. *Hourly:* `wave_height`,
`wind_wave_height`, `swell_wave_height`, `secondary_swell_wave_height`,
`tertiary_swell_wave_height`, `wave_direction`, `wind_wave_direction`, `swell_wave_direction`
(+secondary/tertiary), `wave_period`, `wind_wave_period`, `swell_wave_period`
(+secondary/tertiary), `wind_wave_peak_period`, `swell_wave_peak_period`,
`ocean_current_velocity`, `ocean_current_direction`, `sea_surface_temperature`,
`sea_level_height_msl`, `invert_barometer_height`; *daily:* `wave_height_max`,
`wind_wave_height_max`, `swell_wave_height_max`, `wave_direction_dominant`,
`wind_wave_direction_dominant`, `swell_wave_direction_dominant`, `wave_period_max`,
`wind_wave_period_max`, `swell_wave_period_max`, `wind_wave_peak_period_max`,
`swell_wave_peak_period_max`. Unknown names / `forecast_days`>8 → `invalid_input`.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // current/hourly/daily as requested
  requested_limits: RequestedLimits
  actual_counts: ActualCounts           // member_series_returned null
  generationtime_ms: number | null
}
```

`locations[].current`, `hourly`, and `daily` are `TimeSeries` exactly for the requested blocks;
unrequested blocks are `null`. Marine has no `weather_code`, so every returned `TimeSeries`
has `descriptions: null`. `requested_limits.locations` is 1 for `place` or `points.length`;
`variables` is the distinct requested current/hourly/daily variable count. Defaults set
`forecast_days=5` and `past_days=0`. If an explicit `start_date`/`end_date` range is used,
`requested_limits.start`/`end` are non-null and day/hour-count fields are `null`; if
`start_datetime`/`end_datetime` is used, `requested_limits.start_hour`/`end_hour` are non-null
and date/day/hour-count fields are `null`.
`forecast_hours`/`past_hours` echo positive hour-count requests only when no explicit date/datetime
range is active. `forecast_minutely_15` and `past_minutely_15` are always `null` (unsupported).
No member fan-out exists, so `actual_counts.member_series_returned` is `null`.

**Bounds and truncation.** `forecast_days` ≤ 8, `past_days` ≤ 92; steps × locations ≤ 200 000.

**Upstream call plan.** Optional `place` geocoding then
`GET https://marine-api.open-meteo.com/v1/marine` with selected variables, `length_unit`,
time-window params, `timezone`, `cell_selection`.

**Branch and error behaviour.** Standard mapping. `@effect readOnly`; **not** `@idempotent`.

**Fixture / host-call grounding.**
- *Success:* `hourly={wave_height,wave_period}`, `daily={wave_height_max}` → 1 call,
  `GET marine-api.open-meteo.com/v1/marine`, query has `cell_selection=sea` default,
  `length_unit=metric`, no `apikey`; assert both `hourly` and `daily` present.
- *Current vocabulary:* `current={wave_height}` is valid and uses the `current` query
  parameter; `current={wave_height_max}` → `invalid_input`, **0** calls.
- *Imperial:* `length_unit=imperial` → query reflects it; `units` shows imperial.
- *Empty place:* place geocoding fixture omits `results` → exactly 1
  `GET geocoding-api.open-meteo.com/v1/search?count=1`, then **0** marine calls; throws
  `location_not_found`.
- *Boundary:* `forecast_days=8` ok, `9` → `invalid_input`.
- *Boundary:* one-sided `start_date` without `end_date`, reversed `start_date`/`end_date` or
  `start_datetime`/`end_datetime`, or simultaneous date and datetime ranges →
  `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** `length_unit` (not `precipitation_unit`) governs wave heights here;
default `cell_selection=sea`.

---

### flood.get

**Purpose.** GloFAS river-discharge (daily) for flood awareness — flag elevated discharge with
optional ensemble percentiles (UC 13).

**Use when** you need river discharge for a catchment point. **Do not use when** you need rainfall
itself (`forecast.get`/`archive.get`) — this is hydrological discharge, daily only.

**Inputs.**

```
location: LocationInput
daily: Set<string>             // required; river-discharge variable names
forecast_days?: number         // default 92 (upstream default); 0..210
past_days?: number             // default 0 (upstream max not documented; capped at 92 self-imposed)
ensemble?: boolean             // default false; true => all forecast ensemble members returned
start_date?: Date; end_date?: Date // valid pair: 1984-01-01 <= start_date <= end_date <= UTC today + 210 days
cell_selection?: "land" | "sea" | "nearest"   // default "nearest"
```

Vocabulary: `river_discharge` and the forecast-only ensemble statistics `river_discharge_mean`,
`_median`, `_max`, `_min`, `_p25`, `_p75` (these are unavailable for consolidated historical
data). Unknown names or an invalid `cell_selection` → `invalid_input`; `forecast_days`>210 →
`invalid_input`. `start_date` and
`end_date` have no default, must be supplied together as valid `Date`s, must be ordered
`start_date <= end_date`, and override `forecast_days`/`past_days` when used.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // daily only; current/hourly always null
  requested_limits: RequestedLimits
  actual_counts: ActualCounts           // member_series_returned null unless ensemble=true
  generationtime_ms: number | null
}
```

`locations[].current` and `locations[].hourly` are always `null`; `locations[].daily` is a
`TimeSeries`. Flood has no `weather_code`, so `daily.descriptions` is `null`. When
`ensemble=true`, additional upstream member series appear as extra keys in `daily.values`;
`actual_counts.variables_returned` counts all returned daily series, and
`actual_counts.member_series_returned` counts returned keys beyond the requested base `daily`
names. When `ensemble` is false/omitted, `member_series_returned` is `null`; when
`ensemble=true` but no extra member keys are returned, it is `0`. `requested_limits.locations`
is 1 for `place` or `points.length`; `variables` is `daily.size`. Day-window output sets
`forecast_days`/`past_days` (defaults 92/0); explicit `start_date`/`end_date` ranges set
`requested_limits.start`/`end` non-null and day counts `null`. `forecast_hours`, `past_hours`,
`forecast_minutely_15`,
`past_minutely_15`, `start_hour`, and `end_hour` are always `null` (unsupported).

**Bounds and truncation.** `forecast_days` ≤ 210 (documented), `past_days` ≤ 92 (self-imposed —
upstream flood `past_days` max is not documented), explicit date ranges must start on or after
1984-01-01 and end within the 210-day forecast horizon, steps × locations ≤ 200 000.

**Upstream call plan.** Optional `place` geocoding then
`GET https://flood-api.open-meteo.com/v1/flood` with `daily`, `forecast_days`/`past_days` or
upstream `start_date`/`end_date`, `ensemble` (when `true`), `cell_selection`.

**Branch and error behaviour.** Requesting ensemble-statistic variables for purely historical
ranges may yield `null` series (not an error). Standard mapping otherwise. `@effect readOnly`;
**not** `@idempotent` (discharge forecasts update).

**Fixture / host-call grounding.**
- *Success:* `daily={river_discharge}` → 1 call, `GET flood-api.open-meteo.com/v1/flood`,
  no `apikey`; assert `daily` present.
- *Ensemble:* `ensemble=true`, `daily={river_discharge_p25,river_discharge_p75}` → query has
  `ensemble=true`; assert percentile series present.
- *Empty:* place geocoding fixture omits `results` → exactly 1 `GET /v1/search?count=1`, then
  **0** flood calls; throws `location_not_found`.
- *Boundary:* `forecast_days=210` succeeds with exactly 1 `GET /v1/flood`; `211` →
  `invalid_input`, **0** calls.
- *Boundary:* one-sided `start_date` without `end_date`, reversed `start_date`/`end_date`,
  `start_date` before 1984-01-01, or `end_date` beyond the 210-day forecast horizon →
  `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** No units/temperature params apply; discharge unit (m³/s) comes from
`daily_units`.

---

### ensemble.get

**Purpose.** Probabilistic per-member ensemble forecasts to report spread/confidence — "70% of
members keep tomorrow below 5 mm of rain" (UC 14).

**Use when** you need member-level spread from a named ensemble model. **Do not use when** a
single deterministic forecast suffices (`forecast.get`); ensemble **requires** `models`.

**Inputs.** `location`; `models: Set<string>` (**required**); `hourly?`/`daily?` (at least one);
`forecast_days?` default 7, integer 0..35; `past_days?` default 0, integer 0..92;
`temperature_unit?: "celsius" | "fahrenheit"` default `celsius`;
`wind_speed_unit?: "kmh" | "ms" | "mph" | "kn"` default `kmh`;
`precipitation_unit?: "mm" | "inch"` default `mm`; invalid unit enum values → `invalid_input`;
`timezone?` default `auto`; `cell_selection?: "land" | "sea" | "nearest"` default `land`.
`hourly` uses the Forecast hourly vocabulary, including regex-validated pressure-level variables
at the 19 documented levels; `daily` uses the Forecast daily vocabulary. Unknown `hourly`/`daily`
names or an invalid `cell_selection` → `invalid_input`. Valid `models`
(documented selection): `icon_seamless_eps`,
`icon_global_eps`, `icon_eu_eps`, `icon_d2_eps`, `gfs_seamless`, `gfs_025`, `gfs_05`,
`ecmwf_ifs04`, `ecmwf_aifs04`, `gem_global`, `bom_access_global`, `ukmo_global_20km`,
`meteoswiss_icon_ch1`, `meteoswiss_icon_ch2`. Empty `models` → `invalid_input`;
`forecast_days`>35 → `invalid_input`.

**Outputs.**

```
{
  status: "success"
  locations: WeatherLocationResult[]   // hourly/daily as requested; current always null
  requested_limits: RequestedLimits
  actual_counts: ActualCounts           // member_series_returned is a number
  generationtime_ms: number | null
}
```

`locations[].current` is always `null`; `hourly`/`daily` are `TimeSeries` exactly for requested
blocks, otherwise `null`. Each ensemble member is a **separate suffixed series** (e.g.
`temperature_2m_member01`, `…_member02`, …) kept as distinct keys in `TimeSeries.values`; the
exact member-suffix format is taken verbatim from the upstream response (the research notes it is
not quoted in the text spec, so the tool does not synthesize names — it preserves whatever keys
upstream returns). `actual_counts.variables_returned` counts every returned member/base series.
`actual_counts.member_series_returned` counts returned keys beyond the requested base
`hourly`/`daily` names; for normal ensemble fan-out it is the returned member-series count, and
it is `0` if upstream returns only base keys. `requested_limits.locations` is 1 for `place` or
`points.length`; `variables` is the distinct requested base hourly/daily variable count.
`forecast_days`/`past_days` echo the request or defaults 7/0. `forecast_hours`, `past_hours`,
`forecast_minutely_15`, `past_minutely_15`, `start`, `end`, `start_hour`, and `end_hour` are
always `null` (unsupported).

**Bounds and truncation.** `forecast_days` ≤ 35, `past_days` ≤ 92; requested steps × locations
≤ `MAX_TIME_STEPS` pre-call, and returned member fan-out within each `TimeSeries` block is
bounded by `MAX_SERIES_PER_BLOCK` post-response. Over time-step cap → `range_too_large`;
over returned-series cap → `upstream_unavailable`. No silent truncation.

**Upstream call plan.** Optional `place` geocoding then
`GET https://ensemble-api.open-meteo.com/v1/ensemble` with comma-joined `models`,
`hourly`/`daily`, day-window params, units, `timezone`, `cell_selection`.

**Branch and error behaviour.** Missing `models` → `invalid_input` (no call). Standard mapping
otherwise. `@effect readOnly`; **not** `@idempotent` (ensembles update each cycle).

**Fixture / host-call grounding.**
- *Success:* `models={icon_seamless_eps}`, `hourly={temperature_2m}` → 1 call,
  `GET ensemble-api.open-meteo.com/v1/ensemble`, query has `models=icon_seamless_eps`, no
  `apikey`; assert multiple `temperature_2m_member*` keys present in `values`.
- *Validation:* empty `models` → `invalid_input`, **0** calls.
- *Empty place:* place geocoding fixture omits `results` → exactly 1
  `GET geocoding-api.open-meteo.com/v1/search?count=1`, then **0** ensemble calls; throws
  `location_not_found`.
- *Boundary:* `forecast_days=35` succeeds with exactly 1 `GET /v1/ensemble` call; `36` →
  `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** Preserve upstream member-suffix keys exactly; the agent computes
spread/percentiles across them. Member explosion is reported via
`actual_counts.member_series_returned` and bounded by `MAX_SERIES_PER_BLOCK`.

---

### elevation.get

**Purpose.** Terrain elevation (Copernicus DEM 2021 GLO-90, 90 m) for up to 100 coordinate pairs
in one call — hiking profiles, terrain context, or correcting model elevation on Forecast/Archive calls
(UC 15).

**Use when** you have explicit coordinates and want ground elevation. **Do not use when** you
have a place name (use `geocoding.search`, whose records include `elevation`) — this tool is
coordinate-only and does not geocode.

**Inputs.** `points: GeoPoint[]` — required; 1..100 pairs; the optional `elevation` field on a
`GeoPoint` is ignored here. `> 100` points → `invalid_input`.

**Outputs.**

```
{
  results: ElevationResult[]          // index-aligned to input points; length = points_returned
  requested_limits: { points: number; max_points: number }   // max_points = 100
  actual_counts: { points_returned: number; elevations_returned: number }
}

ElevationResult = {
  latitude: number                    // echoed input coordinate
  longitude: number
  elevation: number | null            // metres; null only if upstream omits a value for that index
}
```

The upstream returns `{ "elevation": [..] }` — always an array, index-aligned to input order; the
tool zips it back against the input coordinates. `points_returned` equals input length on success;
`elevations_returned` equals the number of non-null elevations.

**Bounds and truncation.** Hard max **100** coordinates (documented). No paging; single call.

**Upstream call plan.** One `GET https://api.open-meteo.com/v1/elevation` with comma-joined
`latitude` and `longitude` arrays in input order. Transformation: zip the returned `elevation`
array against inputs into `ElevationResult[]`.

**Branch and error behaviour.** `> 100` points or empty `points` → `invalid_input` (no call).
HTTP 400 → `bad_request`; 429 → `rate_limited`; 5xx → `upstream_unavailable`.
`@effect readOnly`, **and `@idempotent`**: elevation is a pure function of coordinates against a
**static** 2021 DEM dataset — the same coordinates always yield the same elevation, so results
are safe to cache/reuse/dedupe (the only tool that earns `@idempotent`).

**Fixture / host-call grounding.**
- *Success:* 2 points → 1 call, `GET api.open-meteo.com/v1/elevation`, query has CSV
  `latitude`/`longitude`, no `apikey`; assert `results.length=2`, index alignment,
  `elevations_returned=2`.
- *Empty:* `points=[]` → `invalid_input`, **0** calls.
- *Boundary:* 100 points ok; 101 → `invalid_input`, **0** calls.
- *Errors:* 400/429 as above.

**Implementation notes.** Share the host map and error mapper with the weather tools; this tool
deliberately does not accept `place` to keep the bulk contract simple and the idempotency claim
clean.
