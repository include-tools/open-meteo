import {
  Query,
  fetchJson,
  normalizeGeocodeRecord,
  omError,
  GEOCODING_COUNT_MAX,
  HOST_GEOCODING,
  type GeocodeRecord,
} from "../lib/openmeteo.ts";

interface GeocodingSearchResult {
  results: GeocodeRecord[];
  requested_limits: { count: number; language: string; country_code: string | null };
  actual_counts: { results_returned: number; truncated: boolean };
  generationtime_ms: number | null;
}

/**
 * Resolve a human place name into ranked candidate locations with enough
 * metadata to choose a match for downstream weather tools. There is no
 * pagination: matches beyond the requested count are unretrievable and surfaced
 * only through `actual_counts.truncated`.
 *
 * @effect readOnly
 */
export default async function tool(
  name: string,
  count?: number,
  language?: string,
  countryCode?: string,
): Promise<GeocodingSearchResult> {
  if (typeof name !== "string") {
    throw omError("invalid_input", "name is required and must be a string");
  }
  const c = count ?? 10;
  if (!Number.isInteger(c) || c < 1 || c > GEOCODING_COUNT_MAX) {
    throw omError("invalid_input", `count must be an integer between 1 and ${GEOCODING_COUNT_MAX}, got ${count}`);
  }
  if (countryCode !== undefined && !/^[A-Za-z]{2}$/.test(countryCode)) {
    throw omError("invalid_input", `countryCode must be a 2-letter ISO-3166-1 code, got "${countryCode}"`);
  }
  if (language !== undefined && (typeof language !== "string" || language.trim().length === 0)) {
    throw omError("invalid_input", "language must be a non-empty string when provided");
  }
  const lang = language === undefined ? "en" : language.trim();

  const q = new Query();
  q.set("name", name.trim());
  q.set("count", String(c));
  q.set("language", lang);
  q.set("format", "json");
  if (countryCode) q.set("countryCode", countryCode);

  const data = await fetchJson(`https://${HOST_GEOCODING}/v1/search?${q}`);
  const rawResults = Array.isArray(data?.results) ? data.results : [];
  const results = rawResults.map(normalizeGeocodeRecord);

  return {
    results,
    requested_limits: { count: c, language: lang, country_code: countryCode ?? null },
    actual_counts: { results_returned: results.length, truncated: results.length === c },
    generationtime_ms: typeof data?.generationtime_ms === "number" ? data.generationtime_ms : null,
  };
}
