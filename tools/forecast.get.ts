import {
  Query,
  assertAtLeastOneBlock,
  assertDateRange,
  assertDayCount,
  assertEnum,
  assertPositiveInt,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  distinctVariableCount,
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
 * including solar-radiation variables, for coordinates or one geocoded place.
 * Choose variables explicitly as Sets; unknown names are rejected before any
 * network call. Times are real Dates; weather_code series carry human
 * descriptions. Hour-count windows take precedence over day counts when both
 * are supplied.
 *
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
  start_date?: Date,
  end_date?: Date,
  start_datetime?: Date,
  end_datetime?: Date,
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
  assertDateRange(start_date, end_date, "start_date", "end_date");
  assertDateRange(start_datetime, end_datetime, "start_datetime", "end_datetime");
  if (
    (start_date !== undefined || end_date !== undefined) &&
    (start_datetime !== undefined || end_datetime !== undefined)
  ) {
    throw omError("invalid_input", "use either start_date/end_date or start_datetime/end_datetime, not both");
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
    start: start_date,
    end: end_date,
    start_hour: start_datetime,
    end_hour: end_datetime,
  };
  const usedDateRange = !!(start_date && end_date);
  const usedHourRange = !!(start_datetime && end_datetime);
  const usedHourCount = forecast_hours !== undefined || past_hours !== undefined;
  if (!usedDateRange && !usedHourRange && !usedHourCount) {
    window.forecast_days = forecast_days ?? 7;
    window.past_days = past_days ?? 0;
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

  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: usedDateRange || usedHourRange ? null : window.forecast_days ?? null,
    past_days: usedDateRange || usedHourRange ? null : window.past_days ?? null,
    forecast_hours: usedDateRange || usedHourRange ? null : forecast_hours ?? null,
    past_hours: usedDateRange || usedHourRange ? null : past_hours ?? null,
    forecast_minutely_15: null,
    past_minutely_15: null,
    start: start_date ?? null,
    end: end_date ?? null,
    start_hour: start_datetime ?? null,
    end_hour: end_datetime ?? null,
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
