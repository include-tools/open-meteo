import {
  Query,
  assertRange,
  assertVariableBudget,
  buildTimeWindow,
  csv,
  dateDiffDays,
  omError,
  runWeather,
  validateLocation,
  validateVariables,
  HOST_CLIMATE,
  MAX_POINTS,
  MAX_TIME_STEPS,
  type LocationInput,
  type RequestedLimits,
  type WeatherResult,
} from "../lib/openmeteo.ts";
import { CLIMATE_DAILY_VARS, CLIMATE_MODELS } from "../lib/vocab.ts";

const CLIMATE_EARLIEST = Date.parse("1950-01-01T00:00:00Z");
const CLIMATE_LATEST = Date.parse("2050-01-01T00:00:00Z");

function assertEnum(value: string | undefined, allowed: readonly string[], field: string): void {
  if (value === undefined) return;
  if (!allowed.includes(value)) {
    throw omError("invalid_input", `${field} must be one of ${allowed.join(", ")}, got ${value}`);
  }
}

/**
 * Downscaled CMIP6 daily climate projections (1950–2050) from named climate
 * models — for long-horizon questions like "how much hotter by 2050". Daily
 * only. Response series are preserved exactly under the field names returned by
 * upstream; the documented Climate API contract names `models` as a request
 * parameter but does not specify a per-model output-key suffix contract.
 *
 * @param location `{ points: [...] }` (1..50) or `{ place, countryCode? }`.
 * @param start Start date (required; within 1950-01-01..2050-01-01).
 * @param end End date (required; >= start, within bounds).
 * @param models Required set of climate models: CMCC_CM2_VHR4, FGOALS_f3_H,
 *   HiRAM_SIT_HR, MRI_AGCM3_2_S, EC_Earth3P_HR, MPI_ESM1_2_XR, NICAM16_8S.
 * @param daily Required set of daily climate variable names.
 * @param temperature_unit "celsius" (default) or "fahrenheit".
 * @param wind_speed_unit "kmh" (default), "ms", "mph", or "kn".
 * @param precipitation_unit "mm" (default) or "inch".
 * @param disable_bias_correction When true, disables ERA5-Land statistical
 *   downscaling/bias correction. Default false.
 * @effect readOnly
 */
export default async function tool(
  location: LocationInput,
  start: Date,
  end: Date,
  models: Set<string>,
  daily: Set<string>,
  temperature_unit?: "celsius" | "fahrenheit",
  wind_speed_unit?: "kmh" | "ms" | "mph" | "kn",
  precipitation_unit?: "mm" | "inch",
  disable_bias_correction?: boolean,
): Promise<WeatherResult> {
  if (!(models instanceof Set) || models.size === 0) {
    throw omError("invalid_input", "models is required and must be a non-empty set of climate models");
  }
  const badModels = Array.from(models).filter((m) => !CLIMATE_MODELS.has(m));
  if (badModels.length > 0) {
    throw omError("invalid_input", `unknown climate model(s): ${badModels.join(", ")}`);
  }
  if (!(daily instanceof Set) || daily.size === 0) {
    throw omError("invalid_input", "daily is required and must be a non-empty set of variable names");
  }
  validateVariables(daily, CLIMATE_DAILY_VARS, "daily", false);

  if (!(start instanceof Date) || Number.isNaN(start.getTime())) {
    throw omError("invalid_input", "start is required and must be a valid date");
  }
  if (!(end instanceof Date) || Number.isNaN(end.getTime())) {
    throw omError("invalid_input", "end is required and must be a valid date");
  }
  if (start.getTime() > end.getTime()) {
    throw omError("invalid_input", "start must be on or before end");
  }
  if (start.getTime() < CLIMATE_EARLIEST || end.getTime() > CLIMATE_LATEST) {
    throw omError("invalid_input", "start/end must be within 1950-01-01..2050-01-01");
  }
  assertEnum(temperature_unit, ["celsius", "fahrenheit"], "temperature_unit");
  assertEnum(wind_speed_unit, ["kmh", "ms", "mph", "kn"], "wind_speed_unit");
  assertEnum(precipitation_unit, ["mm", "inch"], "precipitation_unit");

  const variableCount = daily.size;
  assertVariableBudget(variableCount);

  const q = new Query();
  q.set("models", csv(models));
  q.set("daily", csv(daily));
  q.set("temperature_unit", temperature_unit ?? "celsius");
  q.set("wind_speed_unit", wind_speed_unit ?? "kmh");
  q.set("precipitation_unit", precipitation_unit ?? "mm");
  if (disable_bias_correction === true) q.set("disable_bias_correction", "true");

  const spanDays = buildTimeWindow(q, { start, end });

  const requested = { current: false, hourly: false, daily: true };

  const locationCount = validateLocation(location, true).count;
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
    host: HOST_CLIMATE,
    path: "/v1/climate",
    location,
    allowPlace: true,
    query: q,
    requested,
    variableCount,
    spanDays,
    requestedLimits,
  });
}
