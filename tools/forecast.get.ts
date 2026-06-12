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
  omError,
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
import { FORECAST_CURRENT_VARS, FORECAST_DAILY_VARS, FORECAST_HOURLY_VARS } from "../lib/vocab.ts";

function assertDateRange(start: Date | undefined, end: Date | undefined, startField: string, endField: string): void {
  if (start === undefined && end === undefined) return;
  if (start === undefined || end === undefined) {
    throw omError("invalid_input", `${startField} and ${endField} must be supplied together`);
  }
  if (!(start instanceof Date) || Number.isNaN(start.getTime())) {
    throw omError("invalid_input", `${startField} must be a valid Date`);
  }
  if (!(end instanceof Date) || Number.isNaN(end.getTime())) {
    throw omError("invalid_input", `${endField} must be a valid Date`);
  }
  if (start.getTime() > end.getTime()) {
    throw omError("invalid_input", `${startField} must be on or before ${endField}`);
  }
}

function assertEnum(value: string | undefined, allowed: readonly string[], field: string): void {
  if (value === undefined) return;
  if (!allowed.includes(value)) {
    throw omError("invalid_input", `${field} must be one of ${allowed.join(", ")}, got ${value}`);
  }
}

function assertOptionalStringSet(value: Set<string> | undefined, field: string): void {
  if (value === undefined) return;
  if (!(value instanceof Set)) {
    throw omError("invalid_input", `${field} must be a set of strings`);
  }
  for (const item of value) {
    if (typeof item !== "string" || item.trim().length === 0) {
      throw omError("invalid_input", `${field} must contain only non-empty strings`);
    }
  }
}

function assertTimezone(value: string | undefined): void {
  if (value === undefined) return;
  if (typeof value !== "string" || value.trim().length === 0) {
    throw omError("invalid_input", "timezone must be a non-empty IANA timezone name or auto");
  }
}

/**
 * Current conditions and short-term forecast (current / hourly / daily),
 * including solar-radiation variables, for one location or a small batch of
 * points. Pass coordinates via `location.points` or a single `location.place`
 * (resolved with one geocoding lookup). Choose variables explicitly as Sets;
 * unknown names are rejected before any network call. Times are real Dates;
 * weather_code series carry human descriptions.
 *
 * @param location Either `{ points: [{latitude, longitude, elevation?}, ...] }`
 *   (1..50) or `{ place: "Berlin", countryCode?: "DE" }`.
 * @param current Current-condition variable names.
 * @param hourly Hourly variable names (incl. solar and pressure-level).
 * @param daily Daily variable names (set `timezone` when using these).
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
  assertAtLeastOneBlock([current, hourly, daily], "current, hourly, daily");
  validateVariables(current, FORECAST_CURRENT_VARS, "current", false);
  validateVariables(hourly, FORECAST_HOURLY_VARS, "hourly", true);
  validateVariables(daily, FORECAST_DAILY_VARS, "daily", false);
  assertDayCount(forecast_days, 0, 16, "forecast_days");
  assertDayCount(past_days, 0, 92, "past_days");
  assertPositiveInt(forecast_hours, "forecast_hours");
  assertPositiveInt(past_hours, "past_hours");
  assertPositiveInt(forecast_minutely_15, "forecast_minutely_15");
  assertPositiveInt(past_minutely_15, "past_minutely_15");
  assertDateRange(start, end, "start", "end");
  assertDateRange(start_hour, end_hour, "start_hour", "end_hour");
  if (start !== undefined && start_hour !== undefined) {
    throw omError("invalid_input", "use either start/end or start_hour/end_hour, not both");
  }
  assertTimezone(timezone);
  assertEnum(temperature_unit, ["celsius", "fahrenheit"], "temperature_unit");
  assertEnum(wind_speed_unit, ["kmh", "ms", "mph", "kn"], "wind_speed_unit");
  assertEnum(precipitation_unit, ["mm", "inch"], "precipitation_unit");
  assertEnum(cell_selection, ["land", "sea", "nearest"], "cell_selection");
  assertOptionalStringSet(models, "models");

  const variableCount = distinctVariableCount(current, hourly, daily);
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
  };

  const locationCount = validateLocation(location, true, true).count;
  assertRange(requested, spanDays, locationCount);

  const usedDateRange = !!(start && end);
  const usedHourRange = !!(start_hour && end_hour);
  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: usedDateRange || usedHourRange ? null : window.forecast_days ?? null,
    past_days: usedDateRange || usedHourRange ? null : window.past_days ?? null,
    forecast_hours: usedDateRange || usedHourRange ? null : forecast_hours ?? null,
    past_hours: usedDateRange || usedHourRange ? null : past_hours ?? null,
    forecast_minutely_15: usedDateRange || usedHourRange ? null : forecast_minutely_15 ?? null,
    past_minutely_15: usedDateRange || usedHourRange ? null : past_minutely_15 ?? null,
    start: start ?? null,
    end: end ?? null,
    start_hour: start_hour ?? null,
    end_hour: end_hour ?? null,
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
    requestedVariableNames: new Set([
      ...(current ? Array.from(current) : []),
      ...(hourly ? Array.from(hourly) : []),
      ...(daily ? Array.from(daily) : []),
    ]),
    spanDays,
    requestedLimits,
    allowElevationOverride: true,
  });
}
