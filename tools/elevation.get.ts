import {
  Query,
  fetchJson,
  omError,
  ELEVATION_POINTS_MAX,
  HOST_FORECAST,
  type GeoPoint,
} from "../lib/openmeteo.ts";

interface ElevationResult {
  latitude: number;
  longitude: number;
  elevation: number | null;
}

interface ElevationGetResult {
  results: ElevationResult[];
  requested_limits: { points: number; max_points: number };
  actual_counts: { points_returned: number; elevations_returned: number };
}

/**
 * Terrain elevation (Copernicus DEM 2021 GLO-90, 90 m) for up to 100 coordinate
 * pairs in one call — hiking profiles, terrain context, or correcting model
 * elevation on weather calls. Coordinate-only: it does not geocode place names.
 *
 * @param points 1..100 WGS84 coordinate pairs. The optional `elevation` field on
 *   each point is ignored here.
 * @effect readOnly
 * @idempotent
 */
export default async function tool(points: GeoPoint[]): Promise<ElevationGetResult> {
  if (!Array.isArray(points) || points.length === 0) {
    throw omError("invalid_input", "points must be a non-empty array of {latitude, longitude}");
  }
  if (points.length > ELEVATION_POINTS_MAX) {
    throw omError("invalid_input", `too many points: ${points.length} exceeds the maximum of ${ELEVATION_POINTS_MAX}`);
  }
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!p || typeof p.latitude !== "number" || !Number.isFinite(p.latitude) || p.latitude < -90 || p.latitude > 90) {
      throw omError("invalid_input", `points[${i}].latitude must be a number in [-90, 90]`);
    }
    if (typeof p.longitude !== "number" || !Number.isFinite(p.longitude) || p.longitude < -180 || p.longitude > 180) {
      throw omError("invalid_input", `points[${i}].longitude must be a number in [-180, 180]`);
    }
  }

  const q = new Query();
  q.set("latitude", points.map((p) => p.latitude).join(","));
  q.set("longitude", points.map((p) => p.longitude).join(","));

  const data = await fetchJson(`https://${HOST_FORECAST}/v1/elevation?${q}`);
  const elevations: any[] = Array.isArray(data?.elevation) ? data.elevation : [];

  const results: ElevationResult[] = points.map((p, i) => ({
    latitude: p.latitude,
    longitude: p.longitude,
    elevation: typeof elevations[i] === "number" ? elevations[i] : null,
  }));

  return {
    results,
    requested_limits: { points: points.length, max_points: ELEVATION_POINTS_MAX },
    actual_counts: {
      points_returned: results.length,
      elevations_returned: results.filter((r) => r.elevation !== null).length,
    },
  };
}
