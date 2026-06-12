// Per-API variable vocabularies, mirroring the Open-Meteo docs (see
// docs/toolset.md). Unknown names are rejected locally before any network call.
// Pressure-level variable names (temperature_500hPa, ...) are matched by pattern
// in openmeteo.ts (isPressureLevelVar), not enumerated here.

// --- Forecast (hourly + daily + current, merged for local name validation) ---

const FORECAST_HOURLY = [
  "temperature_2m", "relative_humidity_2m", "dew_point_2m", "apparent_temperature",
  "precipitation", "rain", "showers", "snowfall", "snow_depth", "precipitation_probability",
  "weather_code", "pressure_msl", "surface_pressure",
  "cloud_cover", "cloud_cover_low", "cloud_cover_mid", "cloud_cover_high",
  "visibility",
  "wind_speed_10m", "wind_speed_80m", "wind_speed_120m", "wind_speed_180m",
  "wind_direction_10m", "wind_direction_80m", "wind_direction_120m", "wind_direction_180m",
  "wind_gusts_10m",
  "shortwave_radiation", "direct_radiation", "diffuse_radiation", "direct_normal_irradiance",
  "global_tilted_irradiance", "terrestrial_radiation", "terrestrial_radiation_instant",
  "evapotranspiration", "et0_fao_evapotranspiration", "vapour_pressure_deficit", "cape",
  "soil_temperature_0cm", "soil_temperature_6cm", "soil_temperature_18cm", "soil_temperature_54cm",
  "soil_moisture_0_to_1cm", "soil_moisture_1_to_3cm", "soil_moisture_3_to_9cm",
  "soil_moisture_9_to_27cm", "soil_moisture_27_to_81cm",
  "is_day",
];

const FORECAST_DAILY = [
  "weather_code", "temperature_2m_max", "temperature_2m_min", "temperature_2m_mean",
  "apparent_temperature_max", "apparent_temperature_min", "apparent_temperature_mean",
  "precipitation_sum", "rain_sum", "showers_sum", "snowfall_sum", "precipitation_hours",
  "precipitation_probability_max", "precipitation_probability_mean", "precipitation_probability_min",
  "wind_speed_10m_max", "wind_gusts_10m_max", "wind_direction_10m_dominant",
  "sunrise", "sunset", "daylight_duration", "sunshine_duration",
  "shortwave_radiation_sum", "uv_index_max", "uv_index_clear_sky_max", "et0_fao_evapotranspiration",
];

const FORECAST_CURRENT = [
  "temperature_2m", "relative_humidity_2m", "apparent_temperature", "is_day",
  "precipitation", "rain", "showers", "snowfall", "weather_code", "cloud_cover",
  "pressure_msl", "surface_pressure", "wind_speed_10m", "wind_direction_10m", "wind_gusts_10m",
];

export const FORECAST_HOURLY_VARS = new Set<string>(FORECAST_HOURLY);
export const FORECAST_DAILY_VARS = new Set<string>(FORECAST_DAILY);
export const FORECAST_CURRENT_VARS = new Set<string>(FORECAST_CURRENT);
export const FORECAST_VARS = new Set<string>([...FORECAST_HOURLY, ...FORECAST_DAILY, ...FORECAST_CURRENT]);

// --- Archive: forecast vocabulary + reanalysis soil-layer names ---

const ARCHIVE_SOIL = [
  "soil_temperature_0_to_7cm", "soil_temperature_7_to_28cm",
  "soil_temperature_28_to_100cm", "soil_temperature_100_to_255cm",
  "soil_moisture_0_to_7cm", "soil_moisture_7_to_28cm",
  "soil_moisture_28_to_100cm", "soil_moisture_100_to_255cm",
];

export const ARCHIVE_VARS = new Set<string>([...FORECAST_VARS, ...ARCHIVE_SOIL]);

// --- Climate (daily only, CMIP6) ---

export const CLIMATE_DAILY_VARS = new Set<string>([
  "temperature_2m_max", "temperature_2m_min", "temperature_2m_mean",
  "relative_humidity_2m_max", "relative_humidity_2m_min", "relative_humidity_2m_mean",
  "wind_speed_10m_mean", "wind_speed_10m_max",
  "cloud_cover_mean",
  "precipitation_sum", "rain_sum", "snowfall_sum",
  "shortwave_radiation_sum",
  "pressure_msl_mean",
  "soil_moisture_0_to_10cm",
]);

export const CLIMATE_MODELS = new Set<string>([
  "CMCC_CM2_VHR4", "FGOALS_f3_H", "HiRAM_SIT_HR", "MRI_AGCM3_2_S",
  "EC_Earth3P_HR", "MPI_ESM1_2_XR", "NICAM16_8S",
]);

// --- Air quality (current + hourly) ---

export const AIR_QUALITY_VARS = new Set<string>([
  "pm10", "pm2_5", "carbon_monoxide", "nitrogen_dioxide", "sulphur_dioxide", "ozone",
  "carbon_dioxide", "ammonia", "methane", "dust", "aerosol_optical_depth",
  "uv_index", "uv_index_clear_sky",
  "alder_pollen", "birch_pollen", "grass_pollen", "mugwort_pollen", "olive_pollen", "ragweed_pollen",
  "european_aqi", "european_aqi_pm2_5", "european_aqi_pm10", "european_aqi_nitrogen_dioxide",
  "european_aqi_ozone", "european_aqi_sulphur_dioxide",
  "us_aqi", "us_aqi_pm2_5", "us_aqi_pm10", "us_aqi_nitrogen_dioxide", "us_aqi_ozone",
  "us_aqi_sulphur_dioxide", "us_aqi_carbon_monoxide",
]);

// --- Marine (hourly + daily + current) ---

const MARINE_HOURLY = [
  "wave_height", "wind_wave_height", "swell_wave_height",
  "secondary_swell_wave_height", "tertiary_swell_wave_height",
  "wave_direction", "wind_wave_direction", "swell_wave_direction",
  "secondary_swell_wave_direction", "tertiary_swell_wave_direction",
  "wave_period", "wind_wave_period", "swell_wave_period",
  "secondary_swell_wave_period", "tertiary_swell_wave_period",
  "wind_wave_peak_period", "swell_wave_peak_period",
  "ocean_current_velocity", "ocean_current_direction",
  "sea_surface_temperature", "sea_level_height_msl", "invert_barometer_height",
];

const MARINE_DAILY = [
  "wave_height_max", "wind_wave_height_max", "swell_wave_height_max",
  "wave_direction_dominant", "wind_wave_direction_dominant", "swell_wave_direction_dominant",
  "wave_period_max", "wind_wave_period_max", "swell_wave_period_max",
  "wind_wave_peak_period_max", "swell_wave_peak_period_max",
];

export const MARINE_CURRENT_VARS = new Set<string>(MARINE_HOURLY);
export const MARINE_HOURLY_VARS = new Set<string>(MARINE_HOURLY);
export const MARINE_DAILY_VARS = new Set<string>(MARINE_DAILY);
export const MARINE_VARS = new Set<string>([...MARINE_HOURLY, ...MARINE_DAILY]);

// --- Flood (daily river discharge) ---

export const FLOOD_VARS = new Set<string>([
  "river_discharge",
  "river_discharge_mean", "river_discharge_median", "river_discharge_max",
  "river_discharge_min", "river_discharge_p25", "river_discharge_p75",
]);

// --- Ensemble: documented ensemble model ids ---

export const ENSEMBLE_MODELS = new Set<string>([
  "icon_seamless_eps", "icon_global_eps", "icon_eu_eps", "icon_d2_eps",
  "gfs_seamless", "gfs_025", "gfs_05", "ecmwf_ifs04", "ecmwf_aifs04",
  "gem_global", "bom_access_global", "ukmo_global_20km",
  "meteoswiss_icon_ch1", "meteoswiss_icon_ch2",
]);
