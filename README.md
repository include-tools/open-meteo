# open-meteo

**Give your agent the weather.** Current conditions, hour-by-hour and 16-day
forecasts, 80 years of history, climate projections to 2050, air quality,
marine, flood, and ensemble data — ten bounded, tested tools over the free
[Open-Meteo](https://open-meteo.com) APIs.

Built on Open-Meteo's public HTTP APIs: no key, no signup, read-only.
A [toolbox](https://github.com/solidarity-ai/toolbox) package.

## What your agent can do with it

| Ask | Tool |
|---|---|
| "What's the weather in Berlin right now?" | `forecast.get` (accepts a place name — geocoding is built in) |
| "What does the week look like? Will it rain today, and when?" | `forecast.get` — daily/hourly, up to 16 days |
| "Is this week unusually warm here?" — compare against any period back to 1940 | `archive.get` |
| "How much hotter is this city projected to be by 2050?" | `climate.get` — CMIP6 downscaled projections |
| Air-quality / pollen briefing before a run or a trip | `airquality.get` |
| Wave height and sea conditions for sailing or surf | `marine.get` |
| River discharge and flood risk monitoring | `flood.get` |
| "How certain is this forecast?" — spread across ensemble members | `ensemble.get` |
| Resolve "Springfield" to the right Springfield | `geocoding.search` / `geocoding.get` |
| Elevation profiles for up to 100 points | `elevation.get` |

Open-Meteo speaks in raw coordinates, parallel time arrays, and per-product URL
conventions. These tools hide all of that: every weather tool takes a plain
`{ place: "Berlin" }` or explicit coordinates, validates variables and ranges
locally **before** spending an API call, and rejects requests that would exceed
the documented usage limits instead of silently hammering the upstream. Resolved
coordinate/grid metadata is returned in each `locations[].location` entry.

## Quickstart

```sh
toolbox install github.com/include-tools/open-meteo@v0.1.0   # adds it to ./toolbox.toolset.json
claude   # with an .mcp.json exposing `toolbox codemode mcp`
```

Then just ask: *"Compare this week's forecast for Amsterdam against the
1991–2020 average for the same dates."*

## Shared inputs

Weather-style tools (`forecast.get`, `archive.get`, `climate.get`,
`airquality.get`, `marine.get`, `flood.get`, `ensemble.get`) take
`location: { points: [{ latitude, longitude, elevation? }] }` or
`location: { place, countryCode? }`. `points` is 1..50, latitude is -90..90,
longitude is -180..180, and `countryCode` is two letters. `elevation` is only
accepted by `forecast.get` and `archive.get`, and only for one explicit point.

Variable inputs are `Set<string>` values. Unknown variable names are rejected
locally with `invalid_input`; the full vocabularies are in
[`docs/toolset.md`](docs/toolset.md).

## Tools

| Tool | Parameters, defaults, and bounds | Output |
|---|---|---|
| `forecast.get` | `location`; at least one of `current?`, `hourly?`, `daily?`; `forecast_days?` default 7, 0..16; `past_days?` default 0, 0..92; `forecast_hours?`/`past_hours?` positive; `start_date?`+`end_date?` or `start_datetime?`+`end_datetime?` paired and ordered; `timezone?` default `auto`; `temperature_unit?` `celsius`/`fahrenheit` default `celsius`; `wind_speed_unit?` `kmh`/`ms`/`mph`/`kn` default `kmh`; `precipitation_unit?` `mm`/`inch` default `mm`; `cell_selection?` `land`/`sea`/`nearest` default `land`; `models?` defaults to Best Match. | Weather result with requested `current`, `hourly`, and/or `daily` blocks. |
| `archive.get` | `location`; required `start` and `end` Dates, `start >= 1940-01-01`, ordered; at least one of `hourly?`, `daily?`; `timezone?` default `auto`; same unit enums as forecast; `cell_selection?` `land`/`sea`/`nearest` default `land`; `models?` optional. | Weather result; `current` is always `null`, `requested_limits.start/end` are non-null. |
| `climate.get` | `location`; required `start`/`end` within 1950-01-01..2050-01-01; required `models` from the documented CMIP6 model set; required `daily`; same unit enums as forecast; `disable_bias_correction?` default false. | Weather result; daily only, `current` and `hourly` are `null`. |
| `airquality.get` | `location`; at least one of `current?`, `hourly?`; `domains?` `auto`/`cams_europe`/`cams_global` default `auto`; `forecast_days?` default 5, 0..7; `past_days?` default 0, 0..92; positive hour windows or paired `start_date`/`end_date` or `start_datetime`/`end_datetime` ranges; `timezone?` default `auto`; `cell_selection?` `nearest`/`land`/`sea` default `nearest`. | Weather result; `daily` is always `null`. |
| `marine.get` | `location`; at least one of `current?`, `hourly?`, `daily?`; `forecast_days?` default 5, 0..8; `past_days?` default 0, 0..92; positive hour windows or paired `start_date`/`end_date` or `start_datetime`/`end_datetime` ranges; `length_unit?` `metric`/`imperial` default `metric`; `timezone?` default `auto`; `cell_selection?` `sea`/`land`/`nearest` default `sea`. | Weather result with marine time-series blocks requested. |
| `flood.get` | `location`; required `daily`; `forecast_days?` default 92, 0..210; `past_days?` default 0, 0..92; `ensemble?` default false; optional paired `start_date`/`end_date`, ordered, `start_date >= 1984-01-01`, `end_date <= UTC today + 210 days`; `cell_selection?` `land`/`sea`/`nearest` default `nearest`. | Weather result; daily only. `member_series_returned` is a number only when `ensemble=true`. |
| `ensemble.get` | `location`; required `models` from the documented ensemble model set; at least one of `hourly?`, `daily?`; `forecast_days?` default 7, 0..35; `past_days?` default 0, 0..92; same unit enums as forecast; `timezone?` default `auto`; `cell_selection?` `land`/`sea`/`nearest` default `land`. | Weather result; member series are preserved as returned suffixed keys. |
| `geocoding.search` | `name` required and trimmed; `count?` default 10, 1..100; `language?` default `en`, non-empty; `countryCode?` two-letter filter. Names under two characters return empty results, not an error. | `{ results, requested_limits: { count, language, country_code }, actual_counts: { results_returned, truncated }, generationtime_ms }`. |
| `geocoding.get` | `id` required positive integer. | `{ result }`, one normalized geocoding record. Unknown ids map to upstream `bad_request`. |
| `elevation.get` | `points` required, 1..100 coordinate pairs. | `{ results, requested_limits: { points, max_points }, actual_counts: { points_returned, elevations_returned } }`. |

## Output fields

Weather tools return `{ status: "success", locations, requested_limits,
actual_counts, generationtime_ms }`. Each `locations[]` entry has
`location: { latitude, longitude, elevation, timezone, timezone_abbreviation,
utc_offset_seconds, source, geocoded }` plus `current`, `hourly`, and `daily`
`TimeSeries | null` blocks. A `TimeSeries` has `time: Date[]`,
`values: Map<string, (number|Date|null)[]>`, `units: Map<string,string>`, and
`descriptions`, populated only for `weather_code`.

`requested_limits` reports locations, variable count, emitted day/hour/date
windows, `max_points`, and `max_time_steps`. `actual_counts` reports returned
locations, total time steps, returned variables, optional member fan-out,
estimated API-call weight, and current interval seconds. Weather requests are
bounded by 50 locations, 60 distinct variables, 200,000 estimated time steps,
and 4,096 returned series per block.

Geocoding records include `id`, `name`, coordinates, `elevation`, feature and
country/admin fields, `timezone`, `population`, and `postcodes`. Elevation
results echo each input coordinate with `elevation: number | null`.

## Error modes

All tools are read-only. Local validation failures throw `invalid_input`;
estimated weather ranges over 200,000 steps throw `range_too_large`; unresolved
`location.place` throws `location_not_found` after the geocoding call and before
the data call. Upstream HTTP 400 maps to `bad_request`, 429 to `rate_limited`,
and network failures or 5xx responses to `upstream_unavailable`. Failed weather
requests throw; there is no non-throwing partial weather result.

Full contract and design rationale are in [`docs/toolset.md`](docs/toolset.md).
