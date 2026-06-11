# open-meteo

A [toolbox](https://github.com/solidarity-ai/toolbox) tool package, produced by toolfactory4.

Ten read-only tools over the free, key-less [Open-Meteo](https://open-meteo.com)
HTTP APIs: geocoding, elevation, and seven time-series weather products
(forecast, archive, climate, air quality, marine, flood, ensemble). The tools
hide the per-endpoint URL conventions, the parallel-array response envelope, the
WMO `weather_code` table, unit plumbing, and the call-weight model behind one
outcome-shaped call each.

## Shared conventions

- **Authentication: none.** The free tier is unauthenticated — plain `GET` over
  HTTPS, no key/token/header. No tool accepts a secret; the commercial `apikey`
  parameter and `customer-` hosts are never emitted.
- **Coordinates or a place.** Weather tools take a `location` that is *either*
  `{ points: [{ latitude, longitude, elevation? }, ...] }` (1..50 points) *or*
  `{ place: "Berlin", countryCode?: "DE" }`. A `place` is resolved with **one**
  internal geocoding lookup (`count=1`); the chosen location is reported in each
  result's `location.geocoded`. Ambiguous names are not disambiguated — call
  `geocoding.search` yourself and pass coordinates.
- **Pick variables explicitly** as `Set<string>` values. Unknown names are
  rejected locally (`invalid_input`) before any network call, naming the
  offenders. Pressure-level names (`temperature_500hPa`, ...) are matched by
  pattern for forecast/ensemble.
- **Times are real `Date`s** everywhere, in and out. Each output instant is a
  correct UTC `Date` computed from the response `utc_offset_seconds`; render
  local wall-clock via `location.utc_offset_seconds`. `daily` `sunrise`/`sunset`
  are `Date`-valued series.
- **Accounting.** Every weather tool returns `requested_limits` and
  `actual_counts` (incl. `estimated_api_calls`, an estimate for budgeting against
  the documented limits of 600/min · 5 000/hr · 10 000/day · 300 000/month).
- **No pagination.** Geocoding caps with `count` (≤ 100) and flags `truncated`;
  time series are validated up front and an over-limit request is *rejected*
  (`range_too_large`), never silently clipped.

### Errors

Thrown as `Error` whose message starts with a machine-readable code:

| code | meaning |
|------|---------|
| `invalid_input` | local validation failed (unknown variable, bad range, >50 points, out-of-range day count, missing required `models`). No call made. |
| `range_too_large` | estimated time steps × locations > 200 000. No call made. |
| `location_not_found` | a `place` resolved to zero geocoding matches (geocoding call made; no data call). |
| `bad_request` | upstream HTTP 400; the upstream `reason` is surfaced. |
| `rate_limited` | upstream HTTP 429; slow down (no `Retry-After` documented). |
| `upstream_unavailable` | HTTP 5xx, network failure, or timeout. Safe to retry. |

### Global bounds

`MAX_POINTS = 50`, `MAX_TIME_STEPS = 200 000`, `MAX_VARIABLES = 60` (self-imposed);
geocoding `count` ≤ 100, elevation ≤ 100 points (documented). All tools are
`readOnly`; only `elevation.get` is `@idempotent` (pure function of coordinates
against a static DEM).

## Tools

### `geocoding.search`
Place name → ranked candidate locations (the entry point for every weather case).
- **Params:** `name` (required, string), `count?` (default 10, 1..100),
  `language?` (default "en"), `countryCode?` (ISO-3166-1 alpha-2).
- **Output:** `{ results: GeocodeRecord[], requested_limits, actual_counts: { results_returned, truncated }, generationtime_ms }`.
  `truncated` is true when results fill `count` (more may exist, unreachable).
  Names shorter than 2 chars are not an error — upstream returns no results.

### `geocoding.get`
Fetch one canonical location record by numeric `id` (from `geocoding.search`).
- **Params:** `id` (required, positive integer).
- **Output:** `{ result: GeocodeRecord }`. There is no reverse geocoding.

### `forecast.get`
Current conditions and short-term forecast (current/hourly/daily/15-minutely),
including solar variables. Powers "current conditions", "the week", "when will it
rain", sunrise/sunset, irradiance, and localized units.
- **Params:** `location`; `current?`/`hourly?`/`daily?`/`minutely_15?` (≥ 1 set);
  `forecast_days?` (default 7, 0..16), `past_days?` (default 0, 0..92),
  `forecast_hours?`/`past_hours?`, `forecast_minutely_15?`/`past_minutely_15?`,
  `start?`/`end?` (Date range), `start_hour?`/`end_hour?`; `timezone?` (default
  "auto"); `temperature_unit?` (celsius|fahrenheit), `wind_speed_unit?`
  (kmh|ms|mph|kn), `precipitation_unit?` (mm|inch); `cell_selection?`
  (land|sea|nearest, default land); `models?`.
- **Output:** `{ status, locations: WeatherLocationResult[], requested_limits, actual_counts, generationtime_ms }`.

### `archive.get`
Historical (reanalysis) weather for an explicit past date range, back to 1940.
- **Params:** `location`; `start`/`end` (**required** Dates, start ≤ end,
  ≥ 1940-01-01); `hourly?`/`daily?` (≥ 1); `timezone?`, unit params,
  `cell_selection?` (default land), `models?`.
- **Output:** as `forecast.get` (only `hourly`/`daily` populated). Recent days
  within the ~5-day reanalysis lag may appear as `null` series entries.

### `climate.get`
Downscaled CMIP6 daily climate projections (1950–2050). Daily only.
- **Params:** `location`; `start`/`end` (**required**, within 1950..2050);
  `models` (**required** set of CMCC_CM2_VHR4, FGOALS_f3_H, HiRAM_SIT_HR,
  MRI_AGCM3_2_S, EC_Earth3P_HR, MPI_ESM1_2_XR, NICAM16_8S); `daily`
  (**required**); unit params; `timezone?`; `disable_bias_correction?`
  (default false).
- **Output:** as `forecast.get` (only `daily`). Multiple models yield per-model
  suffixed series, preserved as distinct keys.

### `airquality.get`
Air pollution, pollen, and AQI (current + hourly).
- **Params:** `location`; `current?`/`hourly?` (≥ 1); `domains?`
  (auto|cams_europe|cams_global, default auto); `forecast_days?` (default 5,
  0..7), `past_days?` (default 0, 0..92), `forecast_hours?`/`past_hours?`,
  `start?`/`end?`, `start_hour?`/`end_hour?`; `timezone?`; `cell_selection?`
  (default nearest).
- **Output:** as `forecast.get` (only `current`/`hourly`). Pollen is `null`
  outside Europe.

### `marine.get`
Wave, swell, and ocean-current conditions.
- **Params:** `location`; `current?`/`hourly?`/`daily?` (≥ 1); `forecast_days?`
  (default 5, 0..8), `past_days?` (default 0, 0..92), `forecast_hours?`/`past_hours?`,
  `start?`/`end?`, `start_hour?`/`end_hour?`; `length_unit?` (metric|imperial,
  default metric); `timezone?`; `cell_selection?` (default sea).
- **Output:** as `forecast.get` (`current`/`hourly`/`daily`). Wave heights use
  `length_unit`.

### `flood.get`
GloFAS river-discharge (daily) for flood awareness.
- **Params:** `location`; `daily` (**required**: `river_discharge` and ensemble
  stats `river_discharge_mean|_median|_max|_min|_p25|_p75`); `forecast_days?`
  (default 92, 0..210), `past_days?` (default 0, 0..92); `ensemble?`
  (default false); `start?`/`end?` (from 1984-01-01); `cell_selection?`
  (default nearest).
- **Output:** as `forecast.get` (only `daily`). Discharge unit (m³/s) comes from
  the response units.

### `ensemble.get`
Probabilistic per-member ensemble forecasts.
- **Params:** `location`; `models` (**required**: icon_seamless_eps,
  icon_global_eps, icon_eu_eps, icon_d2_eps, gfs_seamless, gfs_025, gfs_05,
  ecmwf_ifs04, ecmwf_aifs04, gem_global, bom_access_global, ukmo_global_20km,
  meteoswiss_icon_ch1, meteoswiss_icon_ch2); `hourly?`/`daily?` (≥ 1);
  `forecast_days?` (default 7, 0..35), `past_days?` (default 0, 0..92); unit
  params; `timezone?`; `cell_selection?` (default land).
- **Output:** as `forecast.get`. Each member is a separate suffixed series
  (e.g. `temperature_2m_member01`), preserved verbatim from upstream.

### `elevation.get`
Terrain elevation (Copernicus DEM 2021 GLO-90, 90 m) for up to 100 points.
- **Params:** `points` (**required**, 1..100; each point's optional `elevation`
  is ignored).
- **Output:** `{ results: { latitude, longitude, elevation }[], requested_limits: { points, max_points }, actual_counts: { points_returned, elevations_returned } }`.
- `@effect readOnly`, `@idempotent`.

## Shared types

```
GeocodeRecord = { id, name, latitude, longitude, elevation|null, feature_code|null,
  country|null, country_code|null, country_id|null, admin1..admin4(+_id)|null,
  timezone|null, population|null, postcodes: string[] }

ResolvedLocation = { latitude, longitude, elevation|null, timezone,
  timezone_abbreviation, utc_offset_seconds, source: "coordinates"|"geocoded",
  geocoded: GeocodeMatch|null }

TimeSeries = { time: Date[], values: Map<string, (number|Date|null)[]>,
  units: Map<string, string>, descriptions: Map<string, string[]>|null }
// descriptions is present only when weather_code was requested.

WeatherLocationResult = { location: ResolvedLocation, current|null, hourly|null,
  daily|null, minutely_15|null }
```

## Development

```
npm install
npm run typecheck
```

Tool entry files live in `tools/`; shared logic (query builder, host map, place
resolver, envelope parser, WMO table, error mapper) lives in `lib/**/*.ts`,
included via `additionalTypeScriptGlobs` and imported with explicit `.ts`
extensions. Declarative fixture tests live in `tests/cases/*.json` and run against
the real toolbox runtime with a mocked fetch transport.
