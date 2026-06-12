# Open-Meteo Weather API — agent use cases

Each use case maps only to capabilities documented in
[`service-research.md`](./service-research.md). All access is read-only, key-less `GET`
requests.

## Location resolution

1. **Resolve a place name to coordinates.** Given "Berlin" or "Paris, FR", call Geocoding
   `/v1/search?name=…&count=…&countryCode=…` and return the top match's
   `latitude`/`longitude`, `country`, `admin1`, `timezone`, and `population`. This is the
   entry point for every weather use case below, which all require explicit coordinates.
   *(Geocoding search.)*

2. **Disambiguate between same-named places.** Return several `results` (e.g. the multiple
   "Springfield"s) with their `admin1`/`country`/`population` so the agent or user can pick
   the right one, then optionally re-fetch the chosen record by `id` via `/v1/get`.
   *(Geocoding search + lookup by id.)*

## Current and short-term forecast

3. **Report current conditions for a location.** Call Forecast with
   `current=temperature_2m,relative_humidity_2m,apparent_temperature,weather_code,wind_speed_10m,is_day`
   and translate `weather_code` to a human description. *(Forecast API, `current`.)*

4. **Give a multi-day daily forecast / "what's the week look like."** Forecast with
   `daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_sum,precipitation_probability_max,wind_speed_10m_max`,
   `forecast_days` up to 16, and `timezone=auto`. *(Forecast API, `daily`.)*

5. **Hour-by-hour planning (e.g. "when will it rain today?").** Forecast with
   `hourly=precipitation,precipitation_probability,temperature_2m,wind_speed_10m` and scan
   the parallel arrays for the rain window. In supported regions, request
   `forecast_minutely_15` to constrain the 15-minute step count. *(Forecast API, `hourly`.)*

6. **"Should I bring a jacket / sunscreen?" style advice.** Combine `apparent_temperature`,
   `precipitation_probability`, `uv_index_max` (daily), and `wind_gusts_10m` into a simple
   recommendation. *(Forecast API.)*

7. **Sunrise/sunset and daylight planning.** Forecast `daily=sunrise,sunset,daylight_duration,sunshine_duration`
   for golden-hour, gardening, or solar use. *(Forecast API, `daily`.)*

## Historical and trend analysis

8. **Compare today vs. a historical baseline.** Pull a date range from the Archive API
   (`/v1/archive`, data back to 1940) for the same location and compute averages or
   anomalies (e.g. "this week is 4 °C warmer than the 1991–2020 mean for these dates").
   *(Historical Weather API.)*

9. **Backfill weather features for a dataset.** For a list of (lat, lon, date) records,
   fetch historical `temperature_2m`, `precipitation`, `wind_speed_10m`, etc. to enrich
   analytics, ML training data, or event post-mortems. *(Historical Weather API.)*

10. **Long-horizon climate projection lookups.** Use the Climate Change API
    (`/v1/climate`, 1950–2050, CMIP6 models) to answer "how much hotter is this location
    projected to be by 2050" using downscaled daily temperature/precipitation. *(Climate
    Change API.)*

## Specialized domains

11. **Air-quality and pollen briefing.** Air Quality API with
    `current`/`hourly=pm2_5,pm10,ozone,nitrogen_dioxide,us_aqi,european_aqi` plus pollen
    variables (Europe) to answer "is it safe to run outside today?" *(Air Quality API.)*

12. **Marine / surf / sailing conditions.** Marine API with
    `hourly=wave_height,wave_period,wave_direction,swell_wave_height,ocean_current_velocity,sea_surface_temperature`
    and `daily=wave_height_max` for boating, surfing, or coastal planning. *(Marine
    Weather API.)*

13. **River-flood awareness.** Flood API daily `river_discharge` (plus ensemble
    percentiles `river_discharge_p25`/`_p75`/`_max`) to flag elevated discharge for a
    catchment. *(Flood API.)*

14. **Probabilistic / confidence-aware forecasts.** Ensemble API with a chosen `models`
    set to report the spread across members (e.g. "70% of members keep tomorrow below
    5 mm of rain"). *(Ensemble Models API.)*

## Geospatial helpers

15. **Elevation lookup for points or a route.** Elevation API for up to 100
    `latitude`/`longitude` pairs in one call — useful for hiking profiles, terrain
    context, or correcting model elevation via the `elevation` parameter on Forecast/Archive calls.
    *(Elevation API.)*

16. **Solar-energy / irradiance estimates.** Forecast `hourly` solar variables
    (`shortwave_radiation`, `direct_normal_irradiance`, `global_tilted_irradiance`) with
    panel tilt/azimuth to estimate generation for a PV install. *(Forecast API, solar
    radiation variables.)*

## Convenience / unit handling

17. **Localized, unit-aware output.** Honor user preferences via `temperature_unit`
    (`fahrenheit`), `wind_speed_unit` (`mph`/`kn`/`ms`), `precipitation_unit` (`inch`),
    and `timezone=auto` so responses are returned in the user's locale without client-side
    conversion. *(Shared parameters across the weather APIs.)*

---

### Out of scope (per research)

These are **not** buildable on this service and should not be promised: real-time severe
weather *alerts/warnings* feeds, push/webhook notifications, saved locations or any
server-side write, reverse geocoding from coordinates to a place name, free-text weather
search ("find me a sunny city"), and paginated geocoding beyond 100 results. See the
**Not offered** section of `service-research.md`.
