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

## The ten tools

| Tool | Does | Bounds |
|---|---|---|
| `forecast.get` | Current / hourly / daily forecast | `forecast_days` ≤ 16, `past_days` ≤ 92, ≤ 50 locations |
| `archive.get` | Historical reanalysis time series | data back to 1940, same envelope as forecast |
| `climate.get` | CMIP6 climate projections | 1950–2050, daily only, explicit `models` |
| `airquality.get` | Pollutants, AQI, pollen | `forecast_days` ≤ 7 |
| `marine.get` | Wave height/direction/period | `forecast_days` ≤ 8, `past_days` ≤ 92; explicit date/hour ranges must be paired and ordered |
| `flood.get` | River discharge (GloFAS) | `forecast_days` ≤ 210, `past_days` ≤ 92; `start`/`end` must be paired, ordered, ≥ 1984-01-01, and within the 210-day horizon |
| `ensemble.get` | Per-member forecast spread | explicit `models` required |
| `geocoding.search` | Place name → ranked candidates | `count` ≤ 100, non-empty `language`, `truncated` flag |
| `geocoding.get` | One geocoding record by id | single fetch |
| `elevation.get` | Elevation for coordinate lists | ≤ 100 points |

Every weather tool returns stable top-level fields: `status`, `locations`,
`requested_limits`, `actual_counts`, and `generationtime_ms`. The accounting
objects include explicit nullable day/hour/date-window accounting,
`member_series_returned` for ensemble fan-out, and an `estimated_api_calls`
figure for budgeting against Open-Meteo's documented 600/min · 10 000/day
limits. Where exposed, unit inputs are enum-validated and default to
`temperature_unit=celsius`, `wind_speed_unit=kmh`, and
`precipitation_unit=mm`. `TimeSeries` maps are bounded (`values` ≤ 4 096 returned series per
block; arrays align to the returned `time` length), timestamps are native
`Date`s, and oversized requests fail locally with `invalid_input` /
`range_too_large` — no call made, no partial garbage.

Full contract — per-tool inputs, outputs, error mapping, and design rationale —
in [`docs/toolset.md`](docs/toolset.md).
