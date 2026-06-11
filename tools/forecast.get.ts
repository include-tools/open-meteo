import {
  Query,
  assertAtLeastOneBlock,
  assertDayCount,
  assertPositiveInt,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  distinctVariableCount,
  hasExplicitWindow,
  runWeather,
  validateLocation,
  validateVariables,
  HOST_FORECAST,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { FORECAST_VARS } from "../lib/vocab.ts";

/**
 * Current conditions and short-term forecast (current / hourly / daily /
 * 15-minutely), including solar-radiation variables, for one location or a small
 * batch of points. Pass coordinates via `location.points` or a single
 * `location.place` (resolved with one geocoding lookup). Choose variables
 * explicitly as Sets; unknown names are rejected before any network call. Times
 * are real Dates; weather_code series carry human descriptions.
 *
 * @param location Either `{ points: [{latitude, longitude, elevation?}, ...] }`
 *   (1..50) or `{ place: "Berlin", countryCode?: "DE" }`.
 * @param current Current-condition variable names.
 * @param hourly Hourly variable names (incl. solar and pressure-level).
 * @param daily Daily variable names (set `timezone` when using these).
 * @param minutely_15 15-minutely variable names (select regions only).
 * @param forecast_days Future days to return. Default 7, range 0..16.
 * @param past_days Recent past days to include. Default 0, range 0..92.
 * @param forecast_hours Future hours to return (>0; overrides the day range).
 * @param past_hours Past hours to include (>0).
 * @param forecast_minutely_15 Future 15-min steps (>0).
 * @param past_minutely_15 Past 15-min steps (>0).
 * @param start Start date of an explicit date range (overrides day counts).
 * @param end End date of an explicit date range.
 * @param start_hour Start of an explicit hourly range.
 * @param end_hour End of an explicit hourly range.
 * @param timezone IANA timezone name or "auto". Default "auto".
 * @param temperature_unit "celsius" (default) or "fahrenheit".
 * @param wind_speed_unit "kmh" (default), "ms", "mph", or "kn".
 * @param precipitation_unit "mm" (default) or "inch".
 * @param cell_selection "land" (default), "sea", or "nearest".
 * @param models Specific weather model(s); defaults to Best Match.
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  current?: Set<string>,
  hourly?: Set<string>,
  daily?: Set<string>,
  minutely_15?: Set<string>,
  forecast_days?: number,
  past_days?: number,
  forecast_hours?: number,
  past_hours?: number,
  forecast_minutely_15?: number,
  past_minutely_15?: number,
  start?: Date,
  end?: Date,
  start_hour?: Date,
  end_hour?: Date,
  timezone?: string,
  temperature_unit?: "celsius" | "fahrenheit",
  wind_speed_unit?: "kmh" | "ms" | "mph" | "kn",
  precipitation_unit?: "mm" | "inch",
  cell_selection?: "land" | "sea" | "nearest",
  models?: Set<string>,
): Promise<WeatherResult> {
  assertAtLeastOneBlock([current, hourly, daily, minutely_15], "current, hourly, daily, minutely_15");
  validateVariables(current, FORECAST_VARS, "current", true);
  validateVariables(hourly, FORECAST_VARS, "hourly", true);
  validateVariables(daily, FORECAST_VARS, "daily", true);
  validateVariables(minutely_15, FORECAST_VARS, "minutely_15", true);
  assertDayCount(forecast_days, 0, 16, "forecast_days");
  assertDayCount(past_days, 0, 92, "past_days");
  assertPositiveInt(forecast_hours, "forecast_hours");
  assertPositiveInt(past_hours, "past_hours");
  assertPositiveInt(forecast_minutely_15, "forecast_minutely_15");
  assertPositiveInt(past_minutely_15, "past_minutely_15");

  const variableCount = distinctVariableCount(current, hourly, daily, minutely_15);
  assertVariableBudget(variableCount);

  const window = {
    forecast_days,
    past_days,
    forecast_hours,
    past_hours,
    forecast_minutely_15,
    past_minutely_15,
    start,
    end,
    start_hour,
    end_hour,
  };
  if (!hasExplicitWindow(window)) {
    window.forecast_days = 7;
    window.past_days = 0;
  }

  const q = new Query();
  if (current && current.size > 0) q.set("current", csv(current));
  if (hourly && hourly.size > 0) q.set("hourly", csv(hourly));
  if (daily && daily.size > 0) q.set("daily", csv(daily));
  if (minutely_15 && minutely_15.size > 0) q.set("minutely_15", csv(minutely_15));
  q.set("timezone", timezone ?? "auto");
  q.set("temperature_unit", temperature_unit ?? "celsius");
  q.set("wind_speed_unit", wind_speed_unit ?? "kmh");
  q.set("precipitation_unit", precipitation_unit ?? "mm");
  q.set("cell_selection", cell_selection ?? "land");
  if (models && models.size > 0) q.set("models", csv(models));

  const spanDays = buildTimeWindow(q, window);

  const requested = {
    current: !!current && current.size > 0,
    hourly: !!hourly && hourly.size > 0,
    daily: !!daily && daily.size > 0,
    minutely_15: !!minutely_15 && minutely_15.size > 0,
  };

  const locationCount = validateLocation(location, true).count;
  assertRange(requested, spanDays, locationCount);

  const usedRange = !!(start && end);
  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: usedRange ? null : window.forecast_days ?? null,
    past_days: usedRange ? null : window.past_days ?? null,
    start: start ?? null,
    end: end ?? null,
    max_points: MAX_POINTS,
    max_time_steps: MAX_TIME_STEPS,
  };

  return runWeather({
    host: HOST_FORECAST,
    path: "/v1/forecast",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    spanDays,
    requestedLimits,
  });
}
