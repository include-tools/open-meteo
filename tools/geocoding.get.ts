import {
  Query,
  fetchJson,
  normalizeGeocodeRecord,
  omError,
  HOST_GEOCODING,
  type GeocodeRecord,
} from "../lib/openmeteo.ts";

interface GeocodingGetResult {
  result: GeocodeRecord;
}

/**
 * Re-fetch a single canonical location record by the numeric `id` returned from
 * geocoding.search — e.g. after the user picked one of several "Springfield"s.
 * This is a lookup by id only; there is no reverse geocoding from coordinates.
 *
 * @param id The numeric location id from geocoding.search (positive integer).
 * @effect readOnly
 */
export default async function tool(id: number): Promise<GeocodingGetResult> {
  if (!Number.isInteger(id) || id <= 0) {
    throw omError("invalid_input", `id must be a positive integer, got ${id}`);
  }

  const q = new Query();
  q.set("id", String(id));
  const data = await fetchJson(`https://${HOST_GEOCODING}/v1/get?${q}`);

  return { result: normalizeGeocodeRecord(data) };
}
