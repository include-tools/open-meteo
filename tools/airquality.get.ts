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
  HOST_AIR_QUALITY,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { AIR_QUALITY_VARS } from "../lib/vocab.ts";

/**
 * Air pollution, pollen, and AQI (current + hourly) — "is it safe to run outside
 * today?". Pollutant concentrations, pollen (Europe only; null series
 * elsewhere), and US/European AQI. There is no air-quality archive beyond the
 * past_days window.
 *
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  current?: Set<string>,
  hourly?: Set<string>,
  domains?: "auto" | "cams_europe" | "cams_global",
  forecast_days?: number,
  past_days?: number,
  forecast_hours?: number,
  past_hours?: number,
  start_date?: Date,
  end_date?: Date,
  start_datetime?: Date,
  end_datetime?: Date,
  timezone?: string,
  cell_selection?: "land" | "sea" | "nearest",
): Promise<WeatherResult> {
  assertAtLeastOneBlock([current, hourly], "current, hourly");
  validateVariables(current, AIR_QUALITY_VARS, "current", false);
  validateVariables(hourly, AIR_QUALITY_VARS, "hourly", false);
  assertDayCount(forecast_days, 0, 7, "forecast_days");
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
  assertEnum(domains, ["auto", "cams_europe", "cams_global"], "domains");
  assertEnum(cell_selection, ["nearest", "land", "sea"], "cell_selection");

  const variableCount = distinctVariableCount(current, hourly);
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
    window.forecast_days = forecast_days ?? 5;
    window.past_days = past_days ?? 0;
  }

  const q = new Query();
  if (current && current.size > 0) q.set("current", csv(current));
  if (hourly && hourly.size > 0) q.set("hourly", csv(hourly));
  q.set("domains", domains ?? "auto");
  q.set("timezone", timezone ?? "auto");
  q.set("cell_selection", cell_selection ?? "nearest");

  const spanDays = buildTimeWindow(q, window);

  const requested = {
    current: !!current && current.size > 0,
    hourly: !!hourly && hourly.size > 0,
    daily: false,
  };

  const locationCount = validateLocation(location, true).count;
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
    host: HOST_AIR_QUALITY,
    path: "/v1/air-quality",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    spanDays,
    requestedLimits,
  });
}
