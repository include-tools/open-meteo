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
  HOST_MARINE,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { MARINE_CURRENT_VARS, MARINE_DAILY_VARS, MARINE_HOURLY_VARS } from "../lib/vocab.ts";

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
 * Wave, swell, and ocean-current conditions for boating, surfing, or coastal
 * planning. Defaults to sea cells; wave heights are governed by `length_unit`
 * (not a precipitation unit).
 *
 * @param location `{ points: [...] }` (1..50) or `{ place, countryCode? }`.
 * @param current Current marine variable names (at least one of
 *   current/hourly/daily required).
 * @param hourly Hourly marine variable names.
 * @param daily Daily marine variable names.
 * @param forecast_days Future days. Default 5, range 0..8.
 * @param past_days Past days. Default 0, range 0..92.
 * @param forecast_hours Future hours. No default; must be >0 when supplied.
 * @param past_hours Past hours. No default; must be >0 when supplied.
 * @param start Start date of an explicit date range. No default; valid Date supplied with end, start <= end.
 * @param end End date of an explicit date range. No default; valid Date supplied with start.
 * @param start_hour Start of an explicit hourly range. No default; valid Date supplied with end_hour, start_hour <= end_hour.
 * @param end_hour End of an explicit hourly range. No default; valid Date supplied with start_hour.
 * @param length_unit "metric" (default) or "imperial".
 * @param timezone IANA timezone name or "auto". Default "auto".
 * @param cell_selection "sea" (default), "land", or "nearest".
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
  start?: Date,
  end?: Date,
  start_hour?: Date,
  end_hour?: Date,
  length_unit?: "metric" | "imperial",
  timezone?: string,
  cell_selection?: "land" | "sea" | "nearest",
): Promise<WeatherResult> {
  assertAtLeastOneBlock([current, hourly, daily], "current, hourly, daily");
  validateVariables(current, MARINE_CURRENT_VARS, "current", false);
  validateVariables(hourly, MARINE_HOURLY_VARS, "hourly", false);
  validateVariables(daily, MARINE_DAILY_VARS, "daily", false);
  assertDayCount(forecast_days, 0, 8, "forecast_days");
  assertDayCount(past_days, 0, 92, "past_days");
  assertPositiveInt(forecast_hours, "forecast_hours");
  assertPositiveInt(past_hours, "past_hours");
  assertDateRange(start, end, "start", "end");
  assertDateRange(start_hour, end_hour, "start_hour", "end_hour");
  if (start !== undefined && start_hour !== undefined) {
    throw omError("invalid_input", "use either start/end or start_hour/end_hour, not both");
  }

  const variableCount = distinctVariableCount(current, hourly, daily);
  assertVariableBudget(variableCount);

  const window = { forecast_days, past_days, forecast_hours, past_hours, start, end, start_hour, end_hour };
  if (!hasExplicitWindow(window)) {
    window.forecast_days = 5;
    window.past_days = 0;
  }

  const q = new Query();
  if (current && current.size > 0) q.set("current", csv(current));
  if (hourly && hourly.size > 0) q.set("hourly", csv(hourly));
  if (daily && daily.size > 0) q.set("daily", csv(daily));
  q.set("length_unit", length_unit ?? "metric");
  q.set("timezone", timezone ?? "auto");
  q.set("cell_selection", cell_selection ?? "sea");

  const spanDays = buildTimeWindow(q, window);

  const requested = {
    current: !!current && current.size > 0,
    hourly: !!hourly && hourly.size > 0,
    daily: !!daily && daily.size > 0,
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
    host: HOST_MARINE,
    path: "/v1/marine",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    spanDays,
    requestedLimits,
  });
}
