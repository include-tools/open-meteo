# Open-Meteo Weather API — service research

## Service overview

Open-Meteo is a collection of free, open-source weather and geospatial HTTP APIs.
All APIs are read-only `GET` endpoints that return JSON by default. Each API lives on
its own subdomain but shares a common request/response convention: a location is given
as WGS84 `latitude`/`longitude`, the caller selects variables via `hourly`, `daily`,
and/or `current` parameters, and the response packs each variable into a parallel array
aligned to a `time` array.

The free tier requires **no API key** and is intended for non-commercial use. A separate
commercial offering exists on `customer-` prefixed hosts that requires an `apikey`
parameter; that path is out of scope for this package, which targets the free,
unauthenticated tier.

Documented APIs (each is a distinct host + path):

| API | Host | Path |
|-----|------|------|
| Weather Forecast | `api.open-meteo.com` | `/v1/forecast` |
| Historical Weather (Archive) | `archive-api.open-meteo.com` | `/v1/archive` |
| Ensemble Models | `ensemble-api.open-meteo.com` | `/v1/ensemble` |
| Climate Change | `climate-api.open-meteo.com` | `/v1/climate` |
| Marine Weather | `marine-api.open-meteo.com` | `/v1/marine` |
| Air Quality | `air-quality-api.open-meteo.com` | `/v1/air-quality` |
| Flood (river discharge) | `flood-api.open-meteo.com` | `/v1/flood` |
| Geocoding (search) | `geocoding-api.open-meteo.com` | `/v1/search` |
| Geocoding (lookup by id) | `geocoding-api.open-meteo.com` | `/v1/get` |
| Elevation | `api.open-meteo.com` | `/v1/elevation` |

All values, parameter names, defaults, and ranges below are quoted from the official
docs pages listed under **Sources**.

## Authentication

**The free/non-commercial tier is unauthenticated. No API key, token, or header is
required.** Requests are plain `GET` calls over HTTPS.

Every endpoint accepts an optional `apikey` query parameter, but the docs state it is
"Only required to commercial use to access reserved API resources for customers." For
commercial access the host must additionally be prefixed with `customer-`
(e.g. `https://customer-api.open-meteo.com/v1/forecast`). This package targets the free
tier, so `apikey` and `customer-` hosts are not used.

How the free tier identifies callers for rate-limiting purposes (e.g. by IP address) is
**not documented**.

## Endpoints

All endpoints are HTTP `GET`. Parameters are passed as URL query parameters. List-valued
parameters (`hourly`, `daily`, `current`, `models`) are comma-separated. `latitude` and
`longitude` may each be a comma-separated list to request multiple locations in one call
(the response then becomes an array of result objects).

### Common response envelope (Forecast / Archive / Marine / Air Quality / Ensemble / Climate / Flood)

```json
{
  "latitude": 52.52,
  "longitude": 13.419,
  "elevation": 44.812,
  "generationtime_ms": 2.2119,
  "utc_offset_seconds": 0,
  "timezone": "Europe/Berlin",
  "timezone_abbreviation": "CEST",
  "current": { "time": "...", "interval": 900, "<var>": 13.5 },
  "current_units": { "<var>": "°C" },
  "hourly": { "time": ["2022-07-01T00:00", "..."], "<var>": [13.0, 12.7] },
  "hourly_units": { "<var>": "°C" },
  "daily": { "time": ["2022-07-01", "..."], "<var>": [20.1] },
  "daily_units": { "<var>": "°C" }
}
```

`current`, `hourly`, `daily` (and their `_units` companions) appear only when the
corresponding request parameter was supplied. Each variable is a parallel array indexed
to the sibling `time` array.

---

### 1. Weather Forecast — `GET https://api.open-meteo.com/v1/forecast`

The primary resource: 7-day (up to 16-day) forecasts plus recent past data, worldwide.

**Parameters**

| Parameter | Type | Required | Default | Notes |
|-----------|------|----------|---------|-------|
| `latitude` | float (or CSV list) | **yes** | — | WGS84 |
| `longitude` | float (or CSV list) | **yes** | — | WGS84 |
| `elevation` | float | no | auto (90 m DEM) | `nan` disables downscaling |
| `hourly` | CSV string | no | — | hourly variable names (see below) |
| `daily` | CSV string | no | — | daily variable names; `timezone` recommended |
| `current` | CSV string | no | — | current-conditions variable names |
| `models` | CSV string | no | `auto` (Best Match) | specific weather model(s) |
| `temperature_unit` | string | no | `celsius` | `celsius` \| `fahrenheit` |
| `wind_speed_unit` | string | no | `kmh` | `kmh` \| `ms` \| `mph` \| `kn` |
| `precipitation_unit` | string | no | `mm` | `mm` \| `inch` |
| `timeformat` | string | no | `iso8601` | `iso8601` \| `unixtime` |
| `timezone` | string | no | `GMT` | IANA name or `auto` |
| `past_days` | int | no | `0` | 0–92 |
| `forecast_days` | int | no | `7` | 0–16 |
| `forecast_hours` / `past_hours` | int | no | — | >0; overrides day-based range |
| `forecast_minutely_15` / `past_minutely_15` | int | no | — | >0; 15-minute steps; not exposed by this toolbox because no `minutely_15` response block or output transformation was researched |
| `start_date` / `end_date` | string `yyyy-mm-dd` | no | — | ISO8601 date range |
| `start_hour` / `end_hour` | string `yyyy-mm-ddThh:mm` | no | — | ISO8601 hourly range |
| `cell_selection` | string | no | `land` | `land` \| `sea` \| `nearest` |
| `apikey` | string | no | — | commercial only |

**Hourly variables** (selection): `temperature_2m`, `relative_humidity_2m`,
`dew_point_2m`, `apparent_temperature`, `precipitation`, `rain`, `showers`, `snowfall`,
`snow_depth`, `precipitation_probability`, `weather_code`, `pressure_msl`,
`surface_pressure`, `cloud_cover`, `cloud_cover_low`, `cloud_cover_mid`,
`cloud_cover_high`, `visibility`, `wind_speed_10m` (also `_80m`/`_120m`/`_180m`),
`wind_direction_10m` (also `_80m`/`_120m`/`_180m`), `wind_gusts_10m`,
`shortwave_radiation`, `direct_radiation`, `diffuse_radiation`,
`direct_normal_irradiance`, `global_tilted_irradiance`, `terrestrial_radiation`,
`terrestrial_radiation_instant`,
`evapotranspiration`, `et0_fao_evapotranspiration`, `vapour_pressure_deficit`, `cape`,
`soil_temperature_0cm`/`_6cm`/`_18cm`/`_54cm`,
`soil_moisture_0_to_1cm`/`_1_to_3cm`/`_3_to_9cm`/`_9_to_27cm`/`_27_to_81cm`, `is_day`.
Pressure-level variables are available at 19 levels (1000…30 hPa) as
`temperature_{level}hPa`, `wind_speed_{level}hPa`, `geopotential_height_{level}hPa`, etc.

**Daily variables** (selection): `weather_code`, `temperature_2m_max`,
`temperature_2m_min`, `temperature_2m_mean`, `apparent_temperature_max`/`_min`/`_mean`,
`precipitation_sum`, `rain_sum`, `showers_sum`, `snowfall_sum`, `precipitation_hours`,
`precipitation_probability_max`/`_mean`/`_min`, `wind_speed_10m_max`,
`wind_gusts_10m_max`, `wind_direction_10m_dominant`, `sunrise`, `sunset`,
`daylight_duration`, `sunshine_duration`, `shortwave_radiation_sum`, `uv_index_max`,
`uv_index_clear_sky_max`, `et0_fao_evapotranspiration`.

**Current variables** (selection): `temperature_2m`, `relative_humidity_2m`,
`apparent_temperature`, `is_day`, `precipitation`, `rain`, `showers`, `snowfall`,
`weather_code`, `cloud_cover`, `pressure_msl`, `surface_pressure`, `wind_speed_10m`,
`wind_direction_10m`, `wind_gusts_10m`.

`weather_code` values are WMO weather interpretation codes (0 = clear sky … 95/96/99 =
thunderstorm); the code→description table is published on the docs page.

---

### 2. Historical Weather (Archive) — `GET https://archive-api.open-meteo.com/v1/archive`

Reanalysis-based historical data "dating back to 1940."

**Required:** `latitude`, `longitude`, `start_date` (`yyyy-mm-dd`), `end_date`
(`yyyy-mm-dd`).
**Optional:** `hourly`, `daily` (requires `timezone`), `elevation`, `temperature_unit`,
`wind_speed_unit`, `precipitation_unit`, `timeformat`, `timezone`, `cell_selection`,
`models`, `apikey`. Multiple coordinates may be comma-separated.

Variable names mirror the Forecast API; note archive uses layer-named soil variables
such as `soil_temperature_0_to_7cm` and `soil_moisture_0_to_7cm`. Response uses the
common envelope above. Because data is reanalysis, there is typically a ~5-day delay
before the most recent days are available (general Open-Meteo guidance; exact lag is
**not documented** as a single number on the archive page).

---

### 3. Ensemble Models — `GET https://ensemble-api.open-meteo.com/v1/ensemble`

Per-member ensemble forecasts (probabilistic).

**Required:** `latitude`, `longitude`, **`models`** (one or more ensemble models).
**Optional:** `hourly`, `daily`, `forecast_days` (0–35, default `7`), `past_days`, units,
`timezone`, `cell_selection`, `apikey`.
**Available models** (selection): `icon_seamless_eps`, `icon_global_eps`, `icon_eu_eps`,
`icon_d2_eps`, `gfs_seamless`, `gfs_025`, `gfs_05`, `ecmwf_ifs04`, `ecmwf_aifs04`,
`gem_global`, `bom_access_global`, `ukmo_global_20km`, `meteoswiss_icon_ch1`/`ch2`.

Each ensemble member is returned as a separate suffixed series in `hourly`
(e.g. `temperature_2m_member01`, `temperature_2m_member02`, …). The exact member-suffix
naming is shown in the live docs preview but is **not quoted verbatim** in the text spec.

---

### 4. Climate Change — `GET https://climate-api.open-meteo.com/v1/climate`

Downscaled CMIP6 climate projections.

**Required:** `latitude`, `longitude`, `start_date`, `end_date` (range supported
`1950-01-01` to `2050-01-01`), **`models`**.
**Available models (7):** `CMCC_CM2_VHR4`, `FGOALS_f3_H`, `HiRAM_SIT_HR`,
`MRI_AGCM3_2_S`, `EC_Earth3P_HR`, `MPI_ESM1_2_XR`, `NICAM16_8S`.
**Daily variables** (selection): temperature max/min/mean, relative humidity max/min/mean,
wind speed mean/max, `precipitation_sum`, `rain_sum`, `snowfall_sum`, cloud cover mean,
soil moisture 0–10 cm, pressure, shortwave radiation.
**Optional:** `disable_bias_correction` (boolean, default `false`; when `true` disables
statistical downscaling/bias correction onto ERA5-Land), units, `timeformat`, `apikey`.
Climate data is **daily only** (no hourly).

---

### 5. Marine Weather — `GET https://marine-api.open-meteo.com/v1/marine`

Wave and ocean-current forecasts.

**Required:** `latitude`, `longitude`.
**Optional:** `hourly`, `daily` (requires `timezone`), `current`, `forecast_days` (0–8,
default `5`), `past_days` (0–92, default `0`), `forecast_hours`/`past_hours`,
`start_date`/`end_date`, `start_hour`/`end_hour`, `length_unit` (`metric` default \|
`imperial`), `timeformat`, `timezone`, `cell_selection` (default `sea`; also `land`,
`nearest`), `apikey`.
**Hourly variables:** `wave_height`, `wind_wave_height`, `swell_wave_height`,
`secondary_swell_wave_height`, `tertiary_swell_wave_height`, `wave_direction`,
`wind_wave_direction`, `swell_wave_direction` (+ secondary/tertiary), `wave_period`,
`wind_wave_period`, `swell_wave_period` (+ secondary/tertiary), `wind_wave_peak_period`,
`swell_wave_peak_period`, `ocean_current_velocity`, `ocean_current_direction`,
`sea_surface_temperature`, `sea_level_height_msl`, `invert_barometer_height`.
**Daily variables:** `wave_height_max`, `wind_wave_height_max`, `swell_wave_height_max`,
`wave_direction_dominant`, `wind_wave_direction_dominant`, `swell_wave_direction_dominant`,
`wave_period_max`, `wind_wave_period_max`, `swell_wave_period_max`,
`wind_wave_peak_period_max`, `swell_wave_peak_period_max`.

---

### 6. Air Quality — `GET https://air-quality-api.open-meteo.com/v1/air-quality`

CAMS-based air pollution, pollen, and AQI.

**Required:** `latitude`, `longitude`.
**Optional:** `hourly`, `current`, `domains` (`auto` default \| `cams_europe` \|
`cams_global`), `timeformat`, `timezone`, `past_days` (0–92, default `0`),
`forecast_days` (0–7, default `5`), `forecast_hours`/`past_hours`,
`start_date`/`end_date`, `start_hour`/`end_hour`, `cell_selection` (default `nearest`),
`apikey`.
**Hourly variables:** `pm10`, `pm2_5`, `carbon_monoxide`, `nitrogen_dioxide`,
`sulphur_dioxide`, `ozone`, `carbon_dioxide`, `ammonia`, `methane`, `dust`,
`aerosol_optical_depth`, `uv_index`, `uv_index_clear_sky`; pollen (Europe only):
`alder_pollen`, `birch_pollen`, `grass_pollen`, `mugwort_pollen`, `olive_pollen`,
`ragweed_pollen`; European AQI: `european_aqi` (+ `_pm2_5`, `_pm10`,
`_nitrogen_dioxide`, `_ozone`, `_sulphur_dioxide`); US AQI: `us_aqi` (+ `_pm2_5`,
`_pm10`, `_nitrogen_dioxide`, `_ozone`, `_sulphur_dioxide`, `_carbon_monoxide`).

---

### 7. Flood (river discharge) — `GET https://flood-api.open-meteo.com/v1/flood`

GloFAS river-discharge forecasts (daily only).

**Required:** `latitude`, `longitude`.
**Optional:** `daily`, `forecast_days` (0–210; default returns 92 days), `past_days`,
`ensemble` (boolean; if `true`, all forecast ensemble members are returned),
`start_date`/`end_date`, `cell_selection`, `apikey`. Data spans `1984-01-01` until a
~7-month forecast horizon.
**Daily variables:** `river_discharge` (m³/s) and the ensemble-statistic variants
`river_discharge_mean`, `river_discharge_median`, `river_discharge_max`,
`river_discharge_min`, `river_discharge_p25`, `river_discharge_p75` (only available for
forecasts, not consolidated historical data).

---

### 8. Geocoding search — `GET https://geocoding-api.open-meteo.com/v1/search`

Name → coordinates lookup (powers location selection for the weather APIs).

| Parameter | Type | Required | Default | Notes |
|-----------|------|----------|---------|-------|
| `name` | string | **yes** | — | search string; empty or 1-char input returns an empty result |
| `count` | int | no | `10` | max `100` |
| `format` | string | no | `json` | `json` \| `protobuf` |
| `language` | string | no | `en` | localization |
| `countryCode` | string | no | — | ISO-3166-1 alpha-2 filter |
| `apikey` | string | no | — | commercial only |

**Response:**

```json
{
  "results": [
    {
      "id": 2950159, "name": "Berlin",
      "latitude": 52.52437, "longitude": 13.41053, "elevation": 74.0,
      "feature_code": "PPLC", "country_code": "DE",
      "country": "Germany", "country_id": 2921044,
      "admin1": "Land Berlin", "admin1_id": 2950157,
      "admin2": "...", "admin2_id": 0,
      "admin3": "...", "admin3_id": 0,
      "admin4": "...", "admin4_id": 0,
      "timezone": "Europe/Berlin", "population": 3426354,
      "postcodes": ["10967", "13347"]
    }
  ]
}
```

When there are no matches, `results` is omitted/empty (the response has no `results`
key). A `generationtime_ms` field is also included.

### 9. Geocoding lookup by id — `GET https://geocoding-api.open-meteo.com/v1/get?id={id}`

Fetch a single location record by its numeric `id` (the `id` returned from `/v1/search`).
Returns a single location object with the same fields as a `results` entry.

---

### 10. Elevation — `GET https://api.open-meteo.com/v1/elevation`

Terrain elevation from the Copernicus DEM 2021 GLO-90 (90 m) dataset.

**Parameters:** `latitude`, `longitude` — floating-point arrays; "Multiple coordinates
can be comma separated. **Up to 100 coordinates** can be requested at once."
Optional `apikey` (commercial only).
**Response:** `{ "elevation": [38.0] }` — "always an array, even if only one coordinate
is requested." The array is index-aligned to the input coordinate order.

## Probes

Live unauthenticated probes were run on 2026-06-12. Raw response bodies only are saved under
`docs/probes/`; no credential, `apikey`, `Authorization`, `Bearer`, or `customer-` value is
present in those files.

| Endpoint probed | Probe file | Observed result |
|-----------------|------------|-----------------|
| Forecast `/v1/forecast` with `current`, `hourly`, and `daily` variables | `docs/probes/forecast-current.json` | Response matched the documented envelope: top-level location/timezone/elevation fields, `current_units`/`hourly_units`/`daily_units`, and `current` containing `time`, `interval`, `temperature_2m`, and `weather_code`. |
| Archive `/v1/archive` daily range | `docs/probes/archive-daily.json` | Response matched the documented archive envelope with `daily_units` and parallel `daily.time`, `temperature_2m_max`, and `precipitation_sum` arrays. |
| Ensemble `/v1/ensemble` with `models=gfs_seamless` | `docs/probes/ensemble-hourly.json` | Response used the shared envelope and returned the base `temperature_2m` series plus per-member keys such as `temperature_2m_member01`, confirming the member-suffix pattern. |
| Climate `/v1/climate` daily projection | `docs/probes/climate-daily.json` | Response matched the daily-only climate envelope with `daily_units` and `daily.temperature_2m_max`. |
| Marine `/v1/marine` hourly wave data | `docs/probes/marine-hourly.json` | Response matched the shared envelope with `hourly.wave_height` and `hourly.wave_period`; no daily/current blocks were present because they were not requested. |
| Air Quality `/v1/air-quality` current AQI/pollution data | `docs/probes/air-quality-current.json` | Response matched the shared envelope and `current` included `time`, `interval`, `pm2_5`, and `us_aqi`. |
| Flood `/v1/flood` daily river discharge | `docs/probes/flood-daily.json` | Response matched the shared daily envelope with `daily.river_discharge`; timezone fields were present in the body. |
| Geocoding `/v1/search` for `Berlin` | `docs/probes/geocoding-search.json` | Response included `results` and `generationtime_ms`; two records were returned for `count=2`, preserving upstream relevance order. |
| Geocoding `/v1/get?id=2950159` | `docs/probes/geocoding-get.json` | Response was a single location object with the same location fields as a search result item; no `results` wrapper was present. |
| Elevation `/v1/elevation` for two coordinate pairs | `docs/probes/elevation.json` | Response was exactly `{ "elevation": [...] }`, with the array index-aligned to the two requested coordinates. |
| Forecast bad variable error | `docs/probes/forecast-error-bad-variable.json` | HTTP 400 body matched the documented error shape `{ "error": true, "reason": "..." }`; the exact `reason` text was implementation-specific. |

No probe contradicted the official documentation. The main observed details that matter for
implementation are the ensemble member suffixes, `current.interval` on current blocks,
geocoding search-vs-get wrapping differences, and the 400 error body shape.

## Limits and pagination

**Pagination:** There is no pagination model. Geocoding caps results with `count`
(default `10`, max `100`); there is no offset/cursor parameter, so results beyond `count`
are **not retrievable** via paging. Weather endpoints return the full requested time
range in one response with no paging.

**Rate limits (free tier), from the pricing page:**

| Window | Limit |
|--------|-------|
| Per minute | 600 calls |
| Per hour | 5,000 calls |
| Per day | 10,000 calls |
| Per month | 300,000 calls |

**Call weighting:** a request is not always 1 call. Requests covering "more than 10
weather variables or extending over a period of more than 2 weeks for a single location
are considered multiple API calls." Example from the docs: 2 weeks × 15 variables = 1.5
calls; 4 weeks of data = 3.0 calls. Multiple locations multiply the cost accordingly.

The pricing page also notes: "A usage statistics portal is under development. Until it is
available, monthly limits are not enforced." The mechanism used to attribute calls on the
key-less free tier (e.g. by IP) is **not documented**.

**Other documented bounds:** `forecast_days` ≤ 16 (Forecast), ≤ 35 (Ensemble), ≤ 8
(Marine), ≤ 7 (Air Quality), ≤ 210 (Flood); `past_days` ≤ 92 on the day-based endpoints;
Geocoding `count` ≤ 100; Elevation ≤ 100 coordinates per call. A maximum number of
locations per multi-coordinate weather request is **not documented**.

## Errors

Documented error behavior: "In case an error occurs, for example a URL parameter is not
correctly specified, a JSON error object is returned with a **HTTP 400 status code**."
The body shape is:

```json
{
  "error": true,
  "reason": "Cannot initialize WeatherVariable from invalid String value tempeture_2m for key hourly"
}
```

`error` is always `true` and `reason` is a human-readable message. The geocoding API
likewise returns HTTP 400 with an error JSON object on bad input.

**Rate-limit errors:** The official HTML docs error section only describes the 400 case.
However, the project's issue tracker documents that exceeding a rate limit returns
**HTTP 429 (Too Many Requests)** with the same `{ "error": true, "reason": "..." }`
shape, where `reason` is e.g. "Minutely API request limit exceeded." / "Hourly API
request limit exceeded." / "Daily API request limit exceeded." A `Retry-After`-style
header is **not documented**; the guidance is to reduce request frequency. (Source:
open-meteo GitHub issues #438/#439.)

**Notable failure modes:**
- Invalid/misspelled variable name, bad date format, or out-of-range parameter → HTTP 400
  with a descriptive `reason`.
- Geocoding `name` empty or 1 character → HTTP 200 with no/empty `results` (not an error).
- Coordinates over ocean with default `cell_selection=land` (or vice-versa) may return a
  nearest valid cell rather than an error; use `cell_selection` to control this.
- Requesting `daily` variables without supplying `timezone` is discouraged and can yield
  misaligned day boundaries (docs recommend always setting `timezone` with `daily`).
- "No uptime guarantee" on the free tier; transient `5xx`/timeouts are possible and not
  formally specified.

## Writes

**The service is entirely read-only.** Every endpoint is an HTTP `GET` that returns data.
There are no create, update, or delete operations; no resource is mutated; there are no
write bodies, idempotency keys, or bulk-write semantics to consider. Repeated identical
requests are safe and side-effect-free (subject only to rate limiting). There is nothing
to make reversible because nothing is persisted on the caller's behalf.

## Not offered

Capabilities an agent might expect but that Open-Meteo's documented free APIs do **not**
provide:

- **No authentication / user accounts / per-user data** on the free tier — it is anonymous
  and key-less; there is nothing to register, store, or personalize.
- **No write/mutation of any kind** — no saved locations, alerts, favorites, or
  subscriptions stored server-side.
- **No webhooks, push, streaming, or subscriptions** — you cannot register for
  notifications when weather changes; all access is request/response polling.
- **No weather alerts / severe-weather warnings feed** — the API returns model variables
  and WMO `weather_code`, not government warning bulletins.
- **No free-text or semantic weather search** — geocoding matches place *names* only; there
  is no "find rainy cities" style query, and weather endpoints require explicit coordinates.
- **No reverse geocoding from coordinates → place name** — `/v1/get` looks up only by the
  numeric `id` returned by `/v1/search`; there is no documented lat/lon → name endpoint.
- **No pagination/cursoring** — geocoding is capped at 100 results with no offset.
- **No historical air-quality / marine archive beyond the documented forecast+past windows**
  in those specific APIs (past data is bounded by each endpoint's `past_days`, except the
  dedicated Archive API for general weather and Flood/Climate's longer historical ranges).
- **No sub-15-minute / real-time station observations** — data is model output; the finest
  documented resolution is 15-minutely and only in select regions.
- **No SLA / uptime guarantee** on the free tier, and **no documented bulk job / async
  export API** beyond synchronous CSV/XLSX/JSON download of a single request.
- **Rate-limit response details (429 body/headers) are not in the official HTML docs** —
  only confirmed via the issue tracker (see Errors).

## Sources

- Weather Forecast API docs — https://open-meteo.com/en/docs
- Historical Weather (Archive) API docs — https://open-meteo.com/en/docs/historical-weather-api
- Ensemble Models API docs — https://open-meteo.com/en/docs/ensemble-api
- Climate Change API docs — https://open-meteo.com/en/docs/climate-api
- Marine Weather API docs — https://open-meteo.com/en/docs/marine-weather-api
- Air Quality API docs — https://open-meteo.com/en/docs/air-quality-api
- Flood API docs — https://open-meteo.com/en/docs/flood-api
- Geocoding API docs — https://open-meteo.com/en/docs/geocoding-api
- Elevation API docs — https://open-meteo.com/en/docs/elevation-api
- Pricing / rate limits — https://open-meteo.com/en/pricing
- Open-Meteo GitHub repository (README, API list) — https://github.com/open-meteo/open-meteo
- Rate-limit (HTTP 429) behavior — https://github.com/open-meteo/open-meteo/issues/438 and https://github.com/open-meteo/open-meteo/issues/439
