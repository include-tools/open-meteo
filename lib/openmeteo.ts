// Shared Open-Meteo helpers: host map, query builder, place resolver, error
// mapper, envelope -> TimeSeries parser, WMO weather-code table, call-weight
// estimator, and the common single-location weather pipeline. Implemented and
// tested once here, then composed by the per-tool entry files in tools/.

// ---------------------------------------------------------------------------
// Hosts
// ---------------------------------------------------------------------------

export const HOST_FORECAST = "api.open-meteo.com";
export const HOST_ARCHIVE = "archive-api.open-meteo.com";
export const HOST_ENSEMBLE = "ensemble-api.open-meteo.com";
export const HOST_CLIMATE = "climate-api.open-meteo.com";
export const HOST_MARINE = "marine-api.open-meteo.com";
export const HOST_AIR_QUALITY = "air-quality-api.open-meteo.com";
export const HOST_FLOOD = "flood-api.open-meteo.com";
export const HOST_GEOCODING = "geocoding-api.open-meteo.com";

// ---------------------------------------------------------------------------
// Global bounds (see docs/toolset.md "Shared bounds")
// ---------------------------------------------------------------------------

export const MAX_POINTS = 50;
export const MAX_TIME_STEPS = 200_000;
export const MAX_VARIABLES = 60;
export const MAX_SERIES_PER_BLOCK = 4_096;
export const GEOCODING_COUNT_MAX = 100;
export const GEOCODE_POSTCODES_MAX = 100;
export const ELEVATION_POINTS_MAX = 100;

// ---------------------------------------------------------------------------
// Shared types
// ---------------------------------------------------------------------------

export interface GeoPoint {
  latitude: number;
  longitude: number;
  /** Optional 90 m DEM override for forecast.get/archive.get only. NaN disables downscaling. */
  elevation?: number;
}

export interface LocationInput {
  /** 1..MAX_POINTS explicit WGS84 coordinates (batch). */
  points?: GeoPoint[];
  /** A place name resolved via ONE geocoding lookup (count=1). */
  place?: string;
  /** Optional ISO-3166-1 alpha-2 filter applied to the place lookup. */
  countryCode?: string;
}

export interface GeocodeRecord {
  id: number;
  name: string;
  latitude: number;
  longitude: number;
  elevation: number | null;
  feature_code: string | null;
  country: string | null;
  country_code: string | null;
  country_id: number | null;
  admin1: string | null;
  admin1_id: number | null;
  admin2: string | null;
  admin2_id: number | null;
  admin3: string | null;
  admin3_id: number | null;
  admin4: string | null;
  admin4_id: number | null;
  timezone: string | null;
  population: number | null;
  postcodes: string[];
}

export interface GeocodeMatch {
  id: number;
  name: string;
  admin1: string | null;
  country: string | null;
  country_code: string | null;
  population: number | null;
}

export type LocationSource = "coordinates" | "geocoded";

export interface ResolvedLocation {
  latitude: number;
  longitude: number;
  elevation: number | null;
  timezone: string;
  timezone_abbreviation: string;
  utc_offset_seconds: number;
  source: LocationSource;
  geocoded: GeocodeMatch | null;
}

/** A single series value: numeric for most variables, Date for time-valued ones (sunrise/sunset). */
export type SeriesValue = number | Date | null;

export interface TimeSeries {
  /** Ordered UTC instants; length is bounded by MAX_TIME_STEPS. */
  time: Date[];
  /** Returned variable/member series, bounded by MAX_SERIES_PER_BLOCK. */
  values: Map<string, SeriesValue[]>;
  /** Unit strings for returned series when upstream provides them. */
  units: Map<string, string>;
  /** Only weather_code descriptions; null when no weather_code series is returned. */
  descriptions: Map<string, string[]> | null;
}

export interface WeatherLocationResult {
  location: ResolvedLocation;
  current: TimeSeries | null;
  hourly: TimeSeries | null;
  daily: TimeSeries | null;
}

export interface RequestedLimits {
  locations: number;
  variables: number;
  forecast_days: number | null;
  past_days: number | null;
  forecast_hours: number | null;
  past_hours: number | null;
  forecast_minutely_15: number | null;
  past_minutely_15: number | null;
  start: Date | null;
  end: Date | null;
  start_hour: Date | null;
  end_hour: Date | null;
  max_points: number;
  max_time_steps: number;
}

export interface ActualCounts {
  locations_returned: number;
  time_steps_returned: number;
  variables_returned: number;
  member_series_returned: number | null;
  estimated_api_calls: number;
  current_interval_seconds: number | null;
}

export interface WeatherResult {
  status: "success";
  locations: WeatherLocationResult[];
  requested_limits: RequestedLimits;
  actual_counts: ActualCounts;
  generationtime_ms: number | null;
}

// ---------------------------------------------------------------------------
// Errors — the machine-readable code travels as a message prefix because
// native Error objects do not round-trip as typed values across jswire.
// ---------------------------------------------------------------------------

export type ErrorCode =
  | "invalid_input"
  | "range_too_large"
  | "location_not_found"
  | "bad_request"
  | "rate_limited"
  | "upstream_unavailable";

export function omError(code: ErrorCode, message: string): Error {
  return new Error(`${code}: ${message}`);
}

function errMessage(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

// ---------------------------------------------------------------------------
// Query builder (avoids relying on URLSearchParams in the sandbox runtime)
// ---------------------------------------------------------------------------

export class Query {
  private parts: string[] = [];
  set(key: string, value: string): void {
    this.parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  toString(): string {
    return this.parts.join("&");
  }
}

export function csv(set: Set<string>): string {
  return Array.from(set).join(",");
}

// ---------------------------------------------------------------------------
// Date helpers
// ---------------------------------------------------------------------------

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

/** Format a Date as yyyy-mm-dd in UTC. */
export function formatDate(d: Date): string {
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** Format a Date as yyyy-mm-ddThh:mm in UTC. */
export function formatDateHour(d: Date): string {
  return `${formatDate(d)}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}

export function dateDiffDays(start: Date, end: Date): number {
  return Math.round((end.getTime() - start.getTime()) / 86_400_000);
}

/**
 * Parse an Open-Meteo iso8601 string (local wall-clock, no zone) into a correct
 * UTC instant using the returned utc_offset_seconds. Daily dates ("2022-07-01")
 * are treated as local midnight.
 */
export function parseIso(s: string, utcOffsetSeconds: number): Date {
  let iso = s.trim();
  if (iso.length === 10) iso += "T00:00:00";
  else if (/T\d{2}:\d{2}$/.test(iso)) iso += ":00";
  const asUtc = Date.parse(`${iso}Z`);
  if (Number.isNaN(asUtc)) {
    const fallback = Date.parse(iso);
    if (Number.isNaN(fallback)) {
      throw omError("upstream_unavailable", `unparseable timestamp "${s}" in Open-Meteo response`);
    }
    return new Date(fallback - utcOffsetSeconds * 1000);
  }
  return new Date(asUtc - utcOffsetSeconds * 1000);
}

// ---------------------------------------------------------------------------
// WMO weather interpretation codes (Open-Meteo Forecast docs)
// ---------------------------------------------------------------------------

export const WMO_WEATHER_CODES: Record<number, string> = {
  0: "Clear sky",
  1: "Mainly clear",
  2: "Partly cloudy",
  3: "Overcast",
  45: "Fog",
  48: "Depositing rime fog",
  51: "Drizzle: light",
  53: "Drizzle: moderate",
  55: "Drizzle: dense",
  56: "Freezing drizzle: light",
  57: "Freezing drizzle: dense",
  61: "Rain: slight",
  63: "Rain: moderate",
  65: "Rain: heavy",
  66: "Freezing rain: light",
  67: "Freezing rain: heavy",
  71: "Snow fall: slight",
  73: "Snow fall: moderate",
  75: "Snow fall: heavy",
  77: "Snow grains",
  80: "Rain showers: slight",
  81: "Rain showers: moderate",
  82: "Rain showers: violent",
  85: "Snow showers: slight",
  86: "Snow showers: heavy",
  95: "Thunderstorm: slight or moderate",
  96: "Thunderstorm with slight hail",
  99: "Thunderstorm with heavy hail",
};

export function weatherCodeDescription(code: SeriesValue): string {
  if (typeof code === "number" && WMO_WEATHER_CODES[code] !== undefined) {
    return WMO_WEATHER_CODES[code];
  }
  if (typeof code === "number") return `Unknown weather code ${code}`;
  return "Unknown";
}

// ---------------------------------------------------------------------------
// Pressure-level variable matching (forecast/ensemble)
// ---------------------------------------------------------------------------

const PRESSURE_LEVEL_RE =
  /^(temperature|relative_humidity|cloud_cover|wind_speed|wind_direction|geopotential_height|vertical_velocity|dew_point)_(1000|975|950|925|900|850|800|700|600|500|400|300|250|200|150|100|70|50|30)hPa$/;

export function isPressureLevelVar(name: string): boolean {
  return PRESSURE_LEVEL_RE.test(name);
}

// ---------------------------------------------------------------------------
// Validation helpers
// ---------------------------------------------------------------------------

export function validateVariables(
  set: Set<string> | undefined,
  vocab: Set<string>,
  label: string,
  allowPressure: boolean,
): void {
  if (!set) return;
  const bad: string[] = [];
  for (const name of set) {
    if (vocab.has(name)) continue;
    if (allowPressure && isPressureLevelVar(name)) continue;
    bad.push(name);
  }
  if (bad.length > 0) {
    throw omError("invalid_input", `unknown ${label} variable name(s): ${bad.join(", ")}`);
  }
}

export function distinctVariableCount(...sets: Array<Set<string> | undefined>): number {
  const all = new Set<string>();
  for (const s of sets) if (s) for (const v of s) all.add(v);
  return all.size;
}

export function assertAtLeastOneBlock(sets: Array<Set<string> | undefined>, fields: string): void {
  const any = sets.some((s) => s !== undefined && s.size > 0);
  if (!any) {
    throw omError("invalid_input", `at least one of ${fields} must be a non-empty set of variable names`);
  }
}

export function assertVariableBudget(total: number): void {
  if (total > MAX_VARIABLES) {
    throw omError("invalid_input", `too many distinct variables: ${total} exceeds MAX_VARIABLES=${MAX_VARIABLES}`);
  }
}

export function assertDayCount(
  value: number | undefined,
  min: number,
  max: number,
  field: string,
): void {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value < min || value > max) {
    throw omError("invalid_input", `${field} must be an integer between ${min} and ${max}, got ${value}`);
  }
}

export function assertPositiveInt(value: number | undefined, field: string): void {
  if (value === undefined) return;
  if (!Number.isInteger(value) || value <= 0) {
    throw omError("invalid_input", `${field} must be a positive integer, got ${value}`);
  }
}

export function assertEnum(value: string | undefined, allowed: readonly string[], field: string): void {
  if (value === undefined) return;
  if (!allowed.includes(value)) {
    throw omError("invalid_input", `${field} must be one of ${allowed.join(", ")}, got ${value}`);
  }
}

export function assertDateRange(
  start: Date | undefined,
  end: Date | undefined,
  startField: string,
  endField: string,
): void {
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

export interface RequestedBlocks {
  current: boolean;
  hourly: boolean;
  daily: boolean;
}

export function stepsPerLocation(blocks: RequestedBlocks, spanDays: number): number {
  const days = Math.max(1, Math.ceil(spanDays));
  let steps = 0;
  if (blocks.current) steps += 1;
  if (blocks.daily) steps += days;
  if (blocks.hourly) steps += days * 24;
  return Math.max(1, steps);
}

export function assertRange(blocks: RequestedBlocks, spanDays: number, locations: number): void {
  const total = stepsPerLocation(blocks, spanDays) * locations;
  if (total > MAX_TIME_STEPS) {
    throw omError(
      "range_too_large",
      `estimated ${total} time steps (steps x locations) exceeds MAX_TIME_STEPS=${MAX_TIME_STEPS}; narrow the range, the granularity, or the number of points`,
    );
  }
}

// ---------------------------------------------------------------------------
// Call-weight estimate (docs: >10 variables OR >2 weeks => multiple calls;
// 2 weeks x 15 vars = 1.5; 4 weeks x 15 vars = 3.0). Estimate only.
// ---------------------------------------------------------------------------

export function perLocationCallWeight(variables: number, spanDays: number): number {
  const v = Math.max(1, Math.ceil(variables / 10));
  const d = Math.max(1, spanDays / 14);
  return v * d;
}

// ---------------------------------------------------------------------------
// HTTP + error mapping
// ---------------------------------------------------------------------------

export async function fetchJson(url: string): Promise<any> {
  let resp: Response;
  try {
    resp = await fetch(url);
  } catch (e) {
    throw omError("upstream_unavailable", `network error contacting Open-Meteo: ${errMessage(e)}`);
  }
  if (resp.status === 200) {
    try {
      return await resp.json();
    } catch {
      throw omError("upstream_unavailable", "Open-Meteo returned an empty or non-JSON body");
    }
  }
  let reason = "";
  try {
    const body = await resp.json();
    if (body && typeof body.reason === "string") reason = body.reason;
  } catch {
    // body may be empty / non-JSON on some error responses
  }
  if (resp.status === 400) {
    throw omError("bad_request", reason || "Open-Meteo rejected the request (HTTP 400)");
  }
  if (resp.status === 429) {
    throw omError(
      "rate_limited",
      reason || "Open-Meteo rate limit exceeded (HTTP 429); reduce request frequency",
    );
  }
  if (resp.status >= 500) {
    throw omError(
      "upstream_unavailable",
      `Open-Meteo server error (HTTP ${resp.status})${reason ? `: ${reason}` : ""}`,
    );
  }
  throw omError("bad_request", reason || `Open-Meteo returned HTTP ${resp.status}`);
}

// ---------------------------------------------------------------------------
// Geocoding record normalisation
// ---------------------------------------------------------------------------

function asNumber(v: any): number | null {
  return typeof v === "number" && Number.isFinite(v) ? v : null;
}
function asString(v: any): string | null {
  return typeof v === "string" ? v : null;
}

export function normalizeGeocodeRecord(raw: any): GeocodeRecord {
  return {
    id: typeof raw?.id === "number" ? raw.id : 0,
    name: typeof raw?.name === "string" ? raw.name : "",
    latitude: typeof raw?.latitude === "number" ? raw.latitude : NaN,
    longitude: typeof raw?.longitude === "number" ? raw.longitude : NaN,
    elevation: asNumber(raw?.elevation),
    feature_code: asString(raw?.feature_code),
    country: asString(raw?.country),
    country_code: asString(raw?.country_code),
    country_id: asNumber(raw?.country_id),
    admin1: asString(raw?.admin1),
    admin1_id: asNumber(raw?.admin1_id),
    admin2: asString(raw?.admin2),
    admin2_id: asNumber(raw?.admin2_id),
    admin3: asString(raw?.admin3),
    admin3_id: asNumber(raw?.admin3_id),
    admin4: asString(raw?.admin4),
    admin4_id: asNumber(raw?.admin4_id),
    timezone: asString(raw?.timezone),
    population: asNumber(raw?.population),
    postcodes: Array.isArray(raw?.postcodes)
      ? raw.postcodes.filter((p: any): p is string => typeof p === "string").slice(0, GEOCODE_POSTCODES_MAX)
      : [],
  };
}

export function toGeocodeMatch(r: GeocodeRecord): GeocodeMatch {
  return {
    id: r.id,
    name: r.name,
    admin1: r.admin1,
    country: r.country,
    country_code: r.country_code,
    population: r.population,
  };
}

/** One geocoding lookup with count=1; returns the top match or null. */
export async function geocodeOne(name: string, countryCode?: string): Promise<GeocodeRecord | null> {
  const q = new Query();
  q.set("name", name);
  q.set("count", "1");
  q.set("language", "en");
  q.set("format", "json");
  if (countryCode) q.set("countryCode", countryCode);
  const data = await fetchJson(`https://${HOST_GEOCODING}/v1/search?${q}`);
  const results = Array.isArray(data?.results) ? data.results : [];
  if (results.length === 0) return null;
  return normalizeGeocodeRecord(results[0]);
}

// ---------------------------------------------------------------------------
// Location validation + resolution
// ---------------------------------------------------------------------------

export interface ResolvedSet {
  latitudes: number[];
  longitudes: number[];
  elevationParam: string | null;
  sources: LocationSource[];
  geocoded: Array<GeocodeMatch | null>;
  count: number;
}

/** Pure local validation; returns the queried-location count without any network call. */
export function validateLocation(
  loc: LocationInput | undefined,
  allowPlace: boolean,
  allowElevationOverride = false,
): { kind: "place" | "points"; count: number } {
  if (!loc || typeof loc !== "object") {
    throw omError("invalid_input", "location is required: provide points[] or a place string");
  }
  const hasPoints = Array.isArray(loc.points) && loc.points.length > 0;
  const hasPlace = typeof loc.place === "string" && loc.place.trim().length > 0;
  if (hasPoints && hasPlace) {
    throw omError("invalid_input", "location must specify either points or place, not both");
  }
  if (!hasPoints && !hasPlace) {
    throw omError("invalid_input", "location requires a non-empty points[] array or a place string");
  }
  if (hasPlace) {
    if (!allowPlace) {
      throw omError("invalid_input", "this tool does not accept a place; provide explicit points[]");
    }
    if (loc.countryCode !== undefined && !/^[A-Za-z]{2}$/.test(loc.countryCode)) {
      throw omError("invalid_input", `countryCode must be a 2-letter ISO-3166-1 code, got "${loc.countryCode}"`);
    }
    return { kind: "place", count: 1 };
  }
  const pts = loc.points as GeoPoint[];
  if (pts.length > MAX_POINTS) {
    throw omError("invalid_input", `too many points: ${pts.length} exceeds MAX_POINTS=${MAX_POINTS}`);
  }
  let withElevation = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    if (!p || typeof p.latitude !== "number" || !Number.isFinite(p.latitude) || p.latitude < -90 || p.latitude > 90) {
      throw omError("invalid_input", `points[${i}].latitude must be a number in [-90, 90]`);
    }
    if (typeof p.longitude !== "number" || !Number.isFinite(p.longitude) || p.longitude < -180 || p.longitude > 180) {
      throw omError("invalid_input", `points[${i}].longitude must be a number in [-180, 180]`);
    }
    if (p.elevation !== undefined) {
      if (!allowElevationOverride) {
        throw omError("invalid_input", "per-point elevation override is only supported by forecast.get and archive.get");
      }
      if (typeof p.elevation !== "number" || (!Number.isFinite(p.elevation) && !Number.isNaN(p.elevation))) {
        throw omError("invalid_input", `points[${i}].elevation must be a number or NaN`);
      }
      withElevation++;
    }
  }
  if (withElevation > 0 && pts.length !== 1) {
    throw omError("invalid_input", "per-point elevation override is only allowed when exactly one point is provided");
  }
  return { kind: "points", count: pts.length };
}

/** Validate, then resolve a place via one geocoding call or pass points through. */
export async function resolveLocations(
  loc: LocationInput,
  allowPlace: boolean,
  allowElevationOverride = false,
): Promise<ResolvedSet> {
  const v = validateLocation(loc, allowPlace, allowElevationOverride);
  if (v.kind === "place") {
    const name = loc.place!.trim();
    const rec = await geocodeOne(name, loc.countryCode);
    if (!rec) {
      throw omError("location_not_found", `no geocoding match for place "${name}"`);
    }
    return {
      latitudes: [rec.latitude],
      longitudes: [rec.longitude],
      elevationParam: null,
      sources: ["geocoded"],
      geocoded: [toGeocodeMatch(rec)],
      count: 1,
    };
  }
  const pts = loc.points!;
  let elevationParam: string | null = null;
  if (pts.length === 1 && pts[0].elevation !== undefined) {
    const e = pts[0].elevation as number;
    elevationParam = Number.isNaN(e) ? "nan" : String(e);
  }
  return {
    latitudes: pts.map((p) => p.latitude),
    longitudes: pts.map((p) => p.longitude),
    elevationParam,
    sources: pts.map(() => "coordinates" as const),
    geocoded: pts.map(() => null),
    count: pts.length,
  };
}

// ---------------------------------------------------------------------------
// Envelope -> TimeSeries parsing
// ---------------------------------------------------------------------------

function coerceValue(v: any, utcOffsetSeconds: number): SeriesValue {
  if (v === null || v === undefined) return null;
  if (typeof v === "number") return v;
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string") return parseIso(v, utcOffsetSeconds);
  return null;
}

export function parseTimeSeries(block: any, units: any, utcOffsetSeconds: number, single: boolean): TimeSeries {
  const rawTime = block?.time;
  const timeArr: any[] = single ? [rawTime] : Array.isArray(rawTime) ? rawTime : [];
  if (timeArr.length > MAX_TIME_STEPS) {
    throw omError("upstream_unavailable", `Open-Meteo returned ${timeArr.length} time steps, exceeding MAX_TIME_STEPS=${MAX_TIME_STEPS}`);
  }
  const time = timeArr.map((s) => parseIso(String(s), utcOffsetSeconds));

  const values = new Map<string, SeriesValue[]>();
  const unitMap = new Map<string, string>();
  const valueKeys = Object.keys(block ?? {}).filter((key) => key !== "time" && key !== "interval");
  if (valueKeys.length > MAX_SERIES_PER_BLOCK) {
    throw omError("upstream_unavailable", `Open-Meteo returned ${valueKeys.length} series in one block, exceeding MAX_SERIES_PER_BLOCK=${MAX_SERIES_PER_BLOCK}`);
  }
  for (const key of valueKeys) {
    const rawVal = block[key];
    const arr: any[] = single ? [rawVal] : Array.isArray(rawVal) ? rawVal : [];
    if (arr.length !== time.length) {
      throw omError("upstream_unavailable", `Open-Meteo returned mismatched time/value lengths for ${key}`);
    }
    values.set(key, arr.map((x) => coerceValue(x, utcOffsetSeconds)));
    if (units && typeof units[key] === "string") unitMap.set(key, units[key]);
  }

  let descriptions: Map<string, string[]> | null = null;
  const codeSeries = values.get("weather_code");
  if (codeSeries) {
    descriptions = new Map<string, string[]>();
    descriptions.set(
      "weather_code",
      codeSeries.map((c) => weatherCodeDescription(c)),
    );
  }

  return { time, values, units: unitMap, descriptions };
}

function buildResolvedLocation(env: any, source: LocationSource, geocoded: GeocodeMatch | null): ResolvedLocation {
  return {
    latitude: typeof env?.latitude === "number" ? env.latitude : NaN,
    longitude: typeof env?.longitude === "number" ? env.longitude : NaN,
    elevation: asNumber(env?.elevation),
    timezone: typeof env?.timezone === "string" ? env.timezone : "GMT",
    timezone_abbreviation: typeof env?.timezone_abbreviation === "string" ? env.timezone_abbreviation : "",
    utc_offset_seconds: typeof env?.utc_offset_seconds === "number" ? env.utc_offset_seconds : 0,
    source,
    geocoded,
  };
}

// ---------------------------------------------------------------------------
// Time-window builder shared across the day/hour-based weather tools
// ---------------------------------------------------------------------------

export interface TimeWindow {
  forecast_days?: number;
  past_days?: number;
  forecast_hours?: number;
  past_hours?: number;
  start?: Date;
  end?: Date;
  start_hour?: Date;
  end_hour?: Date;
}

export function hasExplicitWindow(w: TimeWindow): boolean {
  return (
    w.start !== undefined ||
    w.end !== undefined ||
    w.start_hour !== undefined ||
    w.end_hour !== undefined ||
    w.forecast_hours !== undefined ||
    w.past_hours !== undefined ||
    w.forecast_days !== undefined ||
    w.past_days !== undefined
  );
}

/** Emit the relevant time-window query params and return an estimated span in days. */
export function buildTimeWindow(q: Query, w: TimeWindow): number {
  if (w.start && w.end) {
    q.set("start_date", formatDate(w.start));
    q.set("end_date", formatDate(w.end));
    return Math.max(1, dateDiffDays(w.start, w.end) + 1);
  }
  if (w.start_hour && w.end_hour) {
    q.set("start_hour", formatDateHour(w.start_hour));
    q.set("end_hour", formatDateHour(w.end_hour));
    return Math.max(1, Math.ceil((w.end_hour.getTime() - w.start_hour.getTime()) / 86_400_000));
  }
  if (w.forecast_hours !== undefined || w.past_hours !== undefined) {
    if (w.forecast_hours !== undefined) q.set("forecast_hours", String(w.forecast_hours));
    if (w.past_hours !== undefined) q.set("past_hours", String(w.past_hours));
    return Math.max(1, ((w.forecast_hours ?? 0) + (w.past_hours ?? 0)) / 24);
  }
  let days = 0;
  if (w.forecast_days !== undefined || w.past_days !== undefined) {
    if (w.forecast_days !== undefined) q.set("forecast_days", String(w.forecast_days));
    if (w.past_days !== undefined) q.set("past_days", String(w.past_days));
    days += (w.forecast_days ?? 0) + (w.past_days ?? 0);
  }
  return Math.max(1, days);
}

// ---------------------------------------------------------------------------
// The common single-location weather pipeline
// ---------------------------------------------------------------------------

export interface WeatherRunOptions {
  host: string;
  path: string;
  location: LocationInput;
  allowPlace: boolean;
  /** Query params excluding latitude/longitude/timeformat (added here). */
  query: Query;
  requested: RequestedBlocks;
  /** Distinct requested variable names (for accounting + call weight). */
  variableCount: number;
  /** Base variable names requested; fan-out accounting treats other returned keys as member series. */
  requestedVariableNames?: Set<string>;
  memberSeriesAccounting?: boolean;
  /** Estimated range span in days (for the call-weight estimate). */
  spanDays: number;
  requestedLimits: RequestedLimits;
  /** Only Forecast and Archive document the scalar elevation request parameter. */
  allowElevationOverride?: boolean;
}

export async function runWeather(opts: WeatherRunOptions): Promise<WeatherResult> {
  const resolved = await resolveLocations(opts.location, opts.allowPlace, opts.allowElevationOverride === true);

  opts.query.set("latitude", resolved.latitudes.join(","));
  opts.query.set("longitude", resolved.longitudes.join(","));
  if (resolved.elevationParam !== null) opts.query.set("elevation", resolved.elevationParam);
  opts.query.set("timeformat", "iso8601");

  const data = await fetchJson(`https://${opts.host}${opts.path}?${opts.query}`);
  const envelopes: any[] = Array.isArray(data) ? data : [data];

  const locations: WeatherLocationResult[] = [];
  for (let i = 0; i < envelopes.length; i++) {
    const env = envelopes[i];
    const source = resolved.sources[i] ?? "coordinates";
    const geocoded = resolved.geocoded[i] ?? null;
    const utcOffset = typeof env?.utc_offset_seconds === "number" ? env.utc_offset_seconds : 0;
    locations.push({
      location: buildResolvedLocation(env, source, geocoded),
      current: opts.requested.current && env?.current ? parseTimeSeries(env.current, env.current_units, utcOffset, true) : null,
      hourly: opts.requested.hourly && env?.hourly ? parseTimeSeries(env.hourly, env.hourly_units, utcOffset, false) : null,
      daily: opts.requested.daily && env?.daily ? parseTimeSeries(env.daily, env.daily_units, utcOffset, false) : null,
    });
  }

  let timeSteps = 0;
  for (const loc of locations) {
    for (const ts of [loc.current, loc.hourly, loc.daily]) {
      if (ts) timeSteps += ts.time.length;
    }
  }

  let variablesReturned = 0;
  const first = locations[0];
  if (first) {
    for (const ts of [first.current, first.hourly, first.daily]) {
      if (ts) variablesReturned += ts.values.size;
    }
  }

  let memberSeriesReturned: number | null = null;
  if (opts.memberSeriesAccounting === true) {
    memberSeriesReturned = 0;
    const requestedNames = opts.requestedVariableNames ?? new Set<string>();
    if (first) {
      for (const ts of [first.current, first.hourly, first.daily]) {
        if (!ts) continue;
        for (const key of ts.values.keys()) {
          if (!requestedNames.has(key)) memberSeriesReturned++;
        }
      }
    }
  }

  const currentInterval =
    opts.requested.current && typeof envelopes[0]?.current?.interval === "number"
      ? envelopes[0].current.interval
      : null;

  const actual_counts: ActualCounts = {
    locations_returned: locations.length,
    time_steps_returned: timeSteps,
    variables_returned: variablesReturned,
    member_series_returned: memberSeriesReturned,
    estimated_api_calls: perLocationCallWeight(opts.variableCount, opts.spanDays) * locations.length,
    current_interval_seconds: currentInterval,
  };

  return {
    status: "success",
    locations,
    requested_limits: opts.requestedLimits,
    actual_counts,
    generationtime_ms: typeof envelopes[0]?.generationtime_ms === "number" ? envelopes[0].generationtime_ms : null,
  };
}
