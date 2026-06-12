import {
  Query,
  assertAtLeastOneBlock,
  assertDayCount,
  assertEnum,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  distinctVariableCount,
  omError,
  runWeather,
  validateLocation,
  validateVariables,
  HOST_ENSEMBLE,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { ENSEMBLE_MODELS, FORECAST_DAILY_VARS, FORECAST_HOURLY_VARS } from "../lib/vocab.ts";

/**
 * Probabilistic per-member ensemble forecasts to report spread/confidence.
 * Requires one or more ensemble models. Each member is returned as a separate
 * suffixed series (e.g. temperature_2m_member01); the exact member-suffix keys
 * are preserved verbatim from the upstream response so callers can compute
 * spread/percentiles across them.
 *
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  models: Set<string>,
  hourly?: Set<string>,
  daily?: Set<string>,
  forecast_days?: number,
  past_days?: number,
  temperature_unit?: "celsius" | "fahrenheit",
  wind_speed_unit?: "kmh" | "ms" | "mph" | "kn",
  precipitation_unit?: "mm" | "inch",
  timezone?: string,
  cell_selection?: "land" | "sea" | "nearest",
): Promise<WeatherResult> {
  if (!(models instanceof Set) || models.size === 0) {
    throw omError("invalid_input", "models is required and must be a non-empty set of ensemble models");
  }
  const badModels = Array.from(models).filter((m) => !ENSEMBLE_MODELS.has(m));
  if (badModels.length > 0) {
    throw omError("invalid_input", `unknown ensemble model(s): ${badModels.join(", ")}`);
  }
  assertAtLeastOneBlock([hourly, daily], "hourly, daily");
  validateVariables(hourly, FORECAST_HOURLY_VARS, "hourly", true);
  validateVariables(daily, FORECAST_DAILY_VARS, "daily", false);
  assertDayCount(forecast_days, 0, 35, "forecast_days");
  assertDayCount(past_days, 0, 92, "past_days");
  assertEnum(temperature_unit, ["celsius", "fahrenheit"], "temperature_unit");
  assertEnum(wind_speed_unit, ["kmh", "ms", "mph", "kn"], "wind_speed_unit");
  assertEnum(precipitation_unit, ["mm", "inch"], "precipitation_unit");
  assertEnum(cell_selection, ["land", "sea", "nearest"], "cell_selection");

  const variableCount = distinctVariableCount(hourly, daily);
  assertVariableBudget(variableCount);

  const window = { forecast_days: forecast_days ?? 7, past_days: past_days ?? 0 };

  const q = new Query();
  q.set("models", csv(models));
  if (hourly && hourly.size > 0) q.set("hourly", csv(hourly));
  if (daily && daily.size > 0) q.set("daily", csv(daily));
  q.set("temperature_unit", temperature_unit ?? "celsius");
  q.set("wind_speed_unit", wind_speed_unit ?? "kmh");
  q.set("precipitation_unit", precipitation_unit ?? "mm");
  q.set("timezone", timezone ?? "auto");
  q.set("cell_selection", cell_selection ?? "land");

  const spanDays = buildTimeWindow(q, window);

  const requested = {
    current: false,
    hourly: !!hourly && hourly.size > 0,
    daily: !!daily && daily.size > 0,
  };

  const locationCount = validateLocation(location, true).count;
  assertRange(requested, spanDays, locationCount);

  const requestedLimits: RequestedLimits = {
    locations: locationCount,
    variables: variableCount,
    forecast_days: window.forecast_days ?? null,
    past_days: window.past_days ?? null,
    forecast_hours: null,
    past_hours: null,
    forecast_minutely_15: null,
    past_minutely_15: null,
    start: null,
    end: null,
    start_hour: null,
    end_hour: null,
    max_points: MAX_POINTS,
    max_time_steps: MAX_TIME_STEPS,
  };

  return runWeather({
    host: HOST_ENSEMBLE,
    path: "/v1/ensemble",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    requestedVariableNames: new Set([
      ...(hourly ? Array.from(hourly) : []),
      ...(daily ? Array.from(daily) : []),
    ]),
    memberSeriesAccounting: true,
    spanDays,
    requestedLimits,
  });
}
