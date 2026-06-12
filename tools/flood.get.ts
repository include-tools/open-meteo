import {
  Query,
  assertDayCount,
  assertEnum,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  omError,
  runWeather,
  validateLocation,
  validateVariables,
  HOST_FLOOD,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { FLOOD_VARS } from "../lib/vocab.ts";

const FLOOD_EARLIEST = Date.parse("1984-01-01T00:00:00Z");
const FLOOD_FORECAST_HORIZON_DAYS = 210;

function utcDayStartMs(d: Date): number {
  return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function latestFloodDateMs(): number {
  const now = new Date();
  return Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + FLOOD_FORECAST_HORIZON_DAYS);
}

function assertFloodDateRange(start_date: Date | undefined, end_date: Date | undefined): void {
  if (start_date === undefined && end_date === undefined) return;
  if (start_date === undefined || end_date === undefined) {
    throw omError("invalid_input", "start_date and end_date must be supplied together");
  }
  if (!(start_date instanceof Date) || Number.isNaN(start_date.getTime())) {
    throw omError("invalid_input", "start_date must be a valid Date");
  }
  if (!(end_date instanceof Date) || Number.isNaN(end_date.getTime())) {
    throw omError("invalid_input", "end_date must be a valid Date");
  }

  const startDay = utcDayStartMs(start_date);
  const endDay = utcDayStartMs(end_date);
  if (startDay > endDay) {
    throw omError("invalid_input", "start_date must be on or before end_date");
  }
  if (startDay < FLOOD_EARLIEST) {
    throw omError("invalid_input", "start_date must be on or after 1984-01-01");
  }
  if (endDay > latestFloodDateMs()) {
    throw omError("invalid_input", "end_date must be within the 210-day flood forecast horizon");
  }
}

/**
 * GloFAS river-discharge (daily) for flood awareness — flag elevated discharge,
 * optionally with ensemble percentiles. This is hydrological discharge (m³/s),
 * not rainfall. Ensemble-statistic variables are forecast-only and may be null
 * for purely historical ranges.
 *
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  daily: Set<string>,
  forecast_days?: number,
  past_days?: number,
  ensemble?: boolean,
  start_date?: Date,
  end_date?: Date,
  cell_selection?: "land" | "sea" | "nearest",
): Promise<WeatherResult> {
  if (!(daily instanceof Set) || daily.size === 0) {
    throw omError("invalid_input", "daily is required and must be a non-empty set of variable names");
  }
  validateVariables(daily, FLOOD_VARS, "daily", false);
  assertDayCount(forecast_days, 0, 210, "forecast_days");
  assertDayCount(past_days, 0, 92, "past_days");
  assertFloodDateRange(start_date, end_date);
  assertEnum(cell_selection, ["land", "sea", "nearest"], "cell_selection");

  const variableCount = daily.size;
  assertVariableBudget(variableCount);

  const usedRange = !!(start_date && end_date);
  const q = new Query();
  q.set("daily", csv(daily));
  if (ensemble === true) q.set("ensemble", "true");
  q.set("cell_selection", cell_selection ?? "nearest");

  const window = usedRange
    ? { start: start_date, end: end_date }
    : { forecast_days: forecast_days ?? 92, past_days: past_days ?? 0 };
  const spanDays = buildTimeWindow(q, window);

  const requested = { current: false, hourly: false, daily: true };

  const locationCount = validateLocation(location, true).count;
  assertRange(requested, spanDays, locationCount);

  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: usedRange ? null : forecast_days ?? 92,
    past_days: usedRange ? null : past_days ?? 0,
    forecast_hours: null,
    past_hours: null,
    forecast_minutely_15: null,
    past_minutely_15: null,
    start: start_date ?? null,
    end: end_date ?? null,
    start_hour: null,
    end_hour: null,
    max_points: MAX_POINTS,
    max_time_steps: MAX_TIME_STEPS,
  };

  return runWeather({
    host: HOST_FLOOD,
    path: "/v1/flood",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    requestedVariableNames: daily,
    memberSeriesAccounting: ensemble === true,
    spanDays,
    requestedLimits,
  });
}
