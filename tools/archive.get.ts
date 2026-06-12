import {
  Query,
  assertAtLeastOneBlock,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  dateDiffDays,
  distinctVariableCount,
  omError,
  runWeather,
  validateLocation,
  validateVariables,
  HOST_ARCHIVE,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { ARCHIVE_VARS } from "../lib/vocab.ts";

const ARCHIVE_EARLIEST = Date.parse("1940-01-01T00:00:00Z");

/**
 * Historical (reanalysis) weather for an explicit past date range, with data
 * back to 1940 — for comparing against a baseline or backfilling features. Note
 * a ~5-day reanalysis lag: the most recent days may be absent or provisional
 * (returned as null series entries), not an error.
 *
 * @param location `{ points: [...] }` (1..50) or `{ place, countryCode? }`.
 * @param start Start date of the range (required; >= 1940-01-01).
 * @param end End date of the range (required; >= start).
 * @param hourly Hourly variable names (at least one of hourly/daily required).
 * @param daily Daily variable names.
 * @param timezone IANA timezone name or "auto". Default "auto".
 * @param temperature_unit "celsius" (default) or "fahrenheit".
 * @param wind_speed_unit "kmh" (default), "ms", "mph", or "kn".
 * @param precipitation_unit "mm" (default) or "inch".
 * @param cell_selection "land" (default), "sea", or "nearest".
 * @param models Specific reanalysis model(s); defaults to Best Match.
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  start: Date,
  end: Date,
  hourly?: Set<string>,
  daily?: Set<string>,
  timezone?: string,
  temperature_unit?: "celsius" | "fahrenheit",
  wind_speed_unit?: "kmh" | "ms" | "mph" | "kn",
  precipitation_unit?: "mm" | "inch",
  cell_selection?: "land" | "sea" | "nearest",
  models?: Set<string>,
): Promise<WeatherResult> {
  assertAtLeastOneBlock([hourly, daily], "hourly, daily");
  validateVariables(hourly, ARCHIVE_VARS, "hourly", true);
  validateVariables(daily, ARCHIVE_VARS, "daily", true);

  if (!(start instanceof Date) || Number.isNaN(start.getTime())) {
    throw omError("invalid_input", "start is required and must be a valid date");
  }
  if (!(end instanceof Date) || Number.isNaN(end.getTime())) {
    throw omError("invalid_input", "end is required and must be a valid date");
  }
  if (start.getTime() > end.getTime()) {
    throw omError("invalid_input", "start must be on or before end");
  }
  if (start.getTime() < ARCHIVE_EARLIEST) {
    throw omError("invalid_input", "start must be on or after 1940-01-01");
  }

  const variableCount = distinctVariableCount(hourly, daily);
  assertVariableBudget(variableCount);

  const q = new Query();
  if (hourly && hourly.size > 0) q.set("hourly", csv(hourly));
  if (daily && daily.size > 0) q.set("daily", csv(daily));
  q.set("timezone", timezone ?? "auto");
  q.set("temperature_unit", temperature_unit ?? "celsius");
  q.set("wind_speed_unit", wind_speed_unit ?? "kmh");
  q.set("precipitation_unit", precipitation_unit ?? "mm");
  q.set("cell_selection", cell_selection ?? "land");
  if (models && models.size > 0) q.set("models", csv(models));

  const spanDays = buildTimeWindow(q, { start, end });

  const requested = {
    current: false,
    hourly: !!hourly && hourly.size > 0,
    daily: !!daily && daily.size > 0,
  };

  const locationCount = validateLocation(location, true, true).count;
  assertRange(requested, dateDiffDays(start, end) + 1, locationCount);

  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: null,
    past_days: null,
    forecast_hours: null,
    past_hours: null,
    forecast_minutely_15: null,
    past_minutely_15: null,
    start,
    end,
    start_hour: null,
    end_hour: null,
    max_points: MAX_POINTS,
    max_time_steps: MAX_TIME_STEPS,
  };

  return runWeather({
    host: HOST_ARCHIVE,
    path: "/v1/archive",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    spanDays,
    requestedLimits,
    allowElevationOverride: true,
  });
}
