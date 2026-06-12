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
  HOST_AIR_QUALITY,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { AIR_QUALITY_VARS } from "../lib/vocab.ts";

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

/**
 * Air pollution, pollen, and AQI (current + hourly) — "is it safe to run outside
 * today?". Pollutant concentrations, pollen (Europe only; null series
 * elsewhere), and US/European AQI. There is no air-quality archive beyond the
 * past_days window.
 *
 * @param location `{ points: [...] }` (1..50) or `{ place, countryCode? }`.
 * @param current Current air-quality variable names (at least one of
 *   current/hourly required).
 * @param hourly Hourly air-quality variable names.
 * @param domains "auto" (default), "cams_europe", or "cams_global".
 * @param forecast_days Future days. Default 5, range 0..7.
 * @param past_days Past days. Default 0, range 0..92.
 * @param forecast_hours Future hours (>0; overrides the day range).
 * @param past_hours Past hours (>0).
 * @param start Start date of an explicit date range.
 * @param end End date of an explicit date range.
 * @param start_hour Start of an explicit hourly range.
 * @param end_hour End of an explicit hourly range.
 * @param timezone IANA timezone name or "auto". Default "auto".
 * @param cell_selection "nearest" (default), "land", or "sea".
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
  start?: Date,
  end?: Date,
  start_hour?: Date,
  end_hour?: Date,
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
  assertDateRange(start, end, "start", "end");
  assertDateRange(start_hour, end_hour, "start_hour", "end_hour");
  if (start !== undefined && start_hour !== undefined) {
    throw omError("invalid_input", "use either start/end or start_hour/end_hour, not both");
  }

  const variableCount = distinctVariableCount(current, hourly);
  assertVariableBudget(variableCount);

  const window = { forecast_days, past_days, forecast_hours, past_hours, start, end, start_hour, end_hour };
  if (!hasExplicitWindow(window)) {
    window.forecast_days = 5;
    window.past_days = 0;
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

  const usedDateRange = !!(start && end);
  const usedHourRange = !!(start_hour && end_hour);
  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: usedDateRange || usedHourRange ? null : window.forecast_days ?? null,
    past_days: usedDateRange || usedHourRange ? null : window.past_days ?? null,
    forecast_hours: usedDateRange || usedHourRange ? null : forecast_hours ?? null,
    past_hours: usedDateRange || usedHourRange ? null : past_hours ?? null,
    forecast_minutely_15: null,
    past_minutely_15: null,
    start: start ?? null,
    end: end ?? null,
    start_hour: start_hour ?? null,
    end_hour: end_hour ?? null,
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
