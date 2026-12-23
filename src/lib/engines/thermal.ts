/**
 * CityCyclist — Module E: Weather, NOAA Solar Position, Shade & Thermal Comfort
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Implements all 12 Module E capabilities cleanly without paid APIs.
 */

import { createSourceMeta } from '@/lib/utils';
import type {
  DataProvenance,
  DepartureWindowOption,
  EdgeShadeEstimate,
  EnvHourlyPoint,
  HeatStressClassification,
  RouteThermalDelta,
  RouteThermalSummary,
  SegmentThermalMetrics,
  SolarPosition,
  WeatherAlert,
  WetRoadRiskLevel,
  WindComponentResult,
  WindDirectionLabel,
} from '@/types/citycyclist';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/* -------------------------------------------------------------------------- */
/*  E1 — Pure-TS NOAA / Spencer Solar Position                                */
/* -------------------------------------------------------------------------- */

function getDayOfYearUtc(date: Date): number {
  const start = Date.UTC(date.getUTCFullYear(), 0, 0);
  const diff = date.getTime() - start;
  return Math.floor(diff / 86_400_000);
}

/**
 * Computes solar altitude (deg, negative = below horizon) and azimuth
 * (deg clockwise from true North 0–360°) using the NOAA/Spencer solar equations.
 */
export function computeSolarPosition(
  lat: number,
  lon: number,
  timestampMs: number,
): SolarPosition {
  const date = new Date(timestampMs);
  const doy = getDayOfYearUtc(date);
  const hourUtc =
    date.getUTCHours() + date.getUTCMinutes() / 60 + date.getUTCSeconds() / 3600;

  // Fractional year (radians)
  const gamma = ((2 * Math.PI) / 365) * (doy - 1 + (hourUtc - 12) / 24);

  // Equation of time (minutes)
  const eqTimeMin =
    229.18 *
    (0.000075 +
      0.001868 * Math.cos(gamma) -
      0.032077 * Math.sin(gamma) -
      0.014615 * Math.cos(2 * gamma) -
      0.040849 * Math.sin(2 * gamma));

  // Solar declination (radians)
  const declRad =
    0.006918 -
    0.399912 * Math.cos(gamma) +
    0.070257 * Math.sin(gamma) -
    0.006758 * Math.cos(2 * gamma) +
    0.000907 * Math.sin(2 * gamma) -
    0.002697 * Math.cos(3 * gamma) +
    0.00148 * Math.sin(3 * gamma);

  // True solar time (minutes) & hour angle (degrees)
  const timeOffsetMin = eqTimeMin + 4 * lon;
  const trueSolarTimeMin = (hourUtc * 60 + timeOffsetMin + 1440) % 1440;
  const hourAngleDeg = trueSolarTimeMin / 4 - 180;
  const hourAngleRad = hourAngleDeg * DEG_TO_RAD;

  const latRad = clamp(lat, -89.9, 89.9) * DEG_TO_RAD;

  // Zenith & altitude angles
  const cosZenith = clamp(
    Math.sin(latRad) * Math.sin(declRad) +
      Math.cos(latRad) * Math.cos(declRad) * Math.cos(hourAngleRad),
    -1,
    1,
  );
  const zenithRad = Math.acos(cosZenith);
  const sinZenith = Math.sin(zenithRad);
  const altitudeDeg = 90 - zenithRad * RAD_TO_DEG;

  // Azimuth clockwise from North (0 = N, 90 = E, 180 = S, 270 = W)
  let azimuthDeg = 180;
  if (Math.abs(sinZenith) > 1e-6) {
    const sinAz = (-Math.cos(declRad) * Math.sin(hourAngleRad)) / sinZenith;
    const cosAz =
      (Math.sin(declRad) - Math.sin(latRad) * cosZenith) /
      (Math.cos(latRad) * sinZenith);
    azimuthDeg = (Math.atan2(sinAz, cosAz) * RAD_TO_DEG + 360) % 360;
  }

  return {
    altitudeDeg: round(altitudeDeg, 2),
    azimuthDeg: round(azimuthDeg, 1),
    isNight: altitudeDeg <= 0,
    isNightOrDusk: altitudeDeg < 6,
    declinationDeg: round(declRad * RAD_TO_DEG, 2),
    equationOfTimeMin: round(eqTimeMin, 2),
  };
}

/* -------------------------------------------------------------------------- */
/*  E2 — Segment-Level Forecast Matching at ETA                               */
/* -------------------------------------------------------------------------- */

export function matchHourlyForecastAtEta(
  hourly: EnvHourlyPoint[],
  etaMs: number,
): EnvHourlyPoint | null {
  if (hourly.length === 0) return null;
  let best = hourly[0] ?? null;
  let bestDiff = Infinity;

  for (const pt of hourly) {
    const iso = pt.time.endsWith('Z') ? pt.time : `${pt.time}:00Z`;
    const ts = Date.parse(iso);
    if (!Number.isFinite(ts)) continue;
    const diff = Math.abs(ts - etaMs);
    if (diff < bestDiff) {
      bestDiff = diff;
      best = pt;
    }
  }

  return best;
}

/* -------------------------------------------------------------------------- */
/*  E3 — Heat Stress Classification                                           */
/* -------------------------------------------------------------------------- */

export function classifyHeatStress(
  apparentTempC: number | null | undefined,
): HeatStressClassification {
  if (apparentTempC === null || apparentTempC === undefined || !Number.isFinite(apparentTempC)) {
    return {
      level: 'Unknown',
      guidance: 'Apparent temperature unavailable — monitor conditions directly.',
    };
  }
  if (apparentTempC >= 38) {
    return {
      level: 'Extreme',
      guidance: 'Extreme heat stress — shorten ride, seek shade, hydrate continuously.',
    };
  }
  if (apparentTempC >= 32) {
    return {
      level: 'Caution',
      guidance: 'High thermal load — favour shaded corridors and carry extra water.',
    };
  }
  if (apparentTempC >= 26) {
    return {
      level: 'Moderate',
      guidance: 'Warm cycling conditions — hydrate regularly and reduce peak climb pace.',
    };
  }
  return {
    level: 'Low',
    guidance: 'Comfortable thermal range for urban cycling.',
  };
}

/* -------------------------------------------------------------------------- */
/*  E4 — Meteorological Headwind / Tailwind / Crosswind Projection            */
/* -------------------------------------------------------------------------- */

/**
 * Computes headwind and crosswind components strictly using meteorological convention
 * where `windFromDeg` is the compass bearing the wind blows FROM.
 *   deltaRad     = (roadBearingDeg - windFromDeg) * PI / 180
 *   headwindMps  = windSpeedMps * cos(deltaRad)  (+ = headwind, - = tailwind)
 *   crosswindMps = windSpeedMps * sin(deltaRad)
 */
export function computeWindComponents(
  roadBearingDeg: number,
  windSpeedMps: number,
  windFromDeg: number,
): WindComponentResult {
  const speed = Math.max(0, Number.isFinite(windSpeedMps) ? windSpeedMps : 0);
  const deltaRad = (roadBearingDeg - windFromDeg) * DEG_TO_RAD;
  const headwindMps = round(speed * Math.cos(deltaRad), 2);
  const crosswindMps = round(speed * Math.sin(deltaRad), 2);

  let label: WindDirectionLabel = 'Calm';
  if (speed >= 0.8) {
    const absCos = Math.abs(Math.cos(deltaRad));
    if (absCos >= 0.85) {
      label = headwindMps >= 0 ? 'Headwind' : 'Tailwind';
    } else if (absCos <= 0.25) {
      label = 'Crosswind';
    } else {
      label = headwindMps >= 0 ? 'Quartering Headwind' : 'Quartering Tailwind';
    }
  }

  return {
    headwindMps,
    crosswindMps,
    windSpeedMps: round(speed, 2),
    label,
  };
}

/* -------------------------------------------------------------------------- */
/*  E6 — UV Guidance                                                          */
/* -------------------------------------------------------------------------- */

export function computeUvGuidance(
  uvIndex: number | null,
  solarAltitudeDeg: number,
  shadeFraction: number,
): { effectiveUvIndex: number | null; guidance: string } {
  if (uvIndex === null || !Number.isFinite(uvIndex)) {
    return { effectiveUvIndex: null, guidance: 'UV index unavailable.' };
  }
  if (solarAltitudeDeg <= 0) {
    return { effectiveUvIndex: 0, guidance: 'No UV exposure after sunset.' };
  }
  const effective = round(uvIndex * clamp(1 - shadeFraction * 0.65, 0.2, 1), 1);
  if (effective >= 8) return { effectiveUvIndex: effective, guidance: 'Very high UV — wear sunscreen & eyewear.' };
  if (effective >= 6) return { effectiveUvIndex: effective, guidance: 'High UV — prefer shaded streets when possible.' };
  if (effective >= 3) return { effectiveUvIndex: effective, guidance: 'Moderate UV exposure.' };
  return { effectiveUvIndex: effective, guidance: 'Low UV exposure.' };
}

/* -------------------------------------------------------------------------- */
/*  E7 — Shade-Aware Heuristic                                                */
/* -------------------------------------------------------------------------- */

export function estimateEdgeShade(input: {
  solar: SolarPosition;
  roadBearingDeg: number;
  parkAdjacent?: boolean;
  buildingDensityProxy?: number;
  buildingHeightM?: number | null;
  cloudCoverPct?: number | null;
  precipitationMm?: number | null;
}): EdgeShadeEstimate {
  if (input.solar.isNight) {
    return {
      shadeFraction: 1,
      isNight: true,
      shadeConfidence: 'moderate',
      note: 'Sun is below horizon — full shadow/night conditions.',
      factors: [{ factor: 'night', contribution: 1, reason: 'Solar altitude ≤ 0°' }],
      provenance: 'estimated',
    };
  }

  const factors: EdgeShadeEstimate['factors'] = [];
  let shade = 0;

  // 1. Building canyon shadow driven by sun-azimuth vs road-bearing alignment
  const density = clamp(input.buildingDensityProxy ?? 0, 0, 1);
  const altDeg = clamp(input.solar.altitudeDeg, 1, 90);
  const alignFactor = Math.abs(Math.sin((input.solar.azimuthDeg - input.roadBearingDeg) * DEG_TO_RAD));
  const lowSunFactor = clamp(1 - (altDeg - 10) / 65, 0.2, 1.0);
  const heightBoost =
    input.buildingHeightM !== null && input.buildingHeightM !== undefined && input.buildingHeightM > 12
      ? clamp((input.buildingHeightM - 12) / 30, 0, 0.2)
      : 0;

  if (density > 0.05) {
    const buildingShade = clamp((density * 0.42 + heightBoost) * lowSunFactor * (0.35 + 0.65 * alignFactor), 0, 0.65);
    shade += buildingShade;
    factors.push({
      factor: 'building_shadow',
      contribution: round(buildingShade, 3),
      reason:
        alignFactor >= 0.6
          ? `Perpendicular sun casts building shadow (${Math.round(density * 100)}% density)`
          : `Sun nearly aligned with street axis — narrower building shadow`,
    });
  }

  // 2. Tree-canopy / park adjacency proxy
  if (input.parkAdjacent) {
    const canopyShade = clamp(0.42 * (0.65 + 0.35 * lowSunFactor), 0.25, 0.55);
    shade += canopyShade;
    factors.push({
      factor: 'park_canopy',
      contribution: round(canopyShade, 3),
      reason: 'Adjacent park/greenway tree canopy proxy',
    });
  }

  // 3. Optional overcast/cloud attenuation hint
  if ((input.cloudCoverPct ?? 0) >= 60 || (input.precipitationMm ?? 0) >= 0.2) {
    const cloudShade = 0.25;
    shade += cloudShade;
    factors.push({
      factor: 'cloud_cover',
      contribution: cloudShade,
      reason: 'Heavy cloud/rain diffuses direct sunlight',
    });
  }

  const hasHeight = input.buildingHeightM !== null && input.buildingHeightM !== undefined;
  const shadeConfidence: EdgeShadeEstimate['shadeConfidence'] = hasHeight ? 'moderate' : 'low';

  return {
    shadeFraction: round(clamp(shade, 0, 0.95), 3),
    isNight: false,
    shadeConfidence,
    note: hasHeight
      ? 'Estimated from NOAA solar vector, street density & mapped height.'
      : 'Low confidence: OSM building heights & tree canopy polygons are incomplete; using density/park proxies.',
    factors,
    provenance: 'estimated',
  };
}

/* -------------------------------------------------------------------------- */
/*  E8 & E9 — Heat Hotspot & Wet-Road Risk Helpers                            */
/* -------------------------------------------------------------------------- */

const SLIPPERY_SURFACES = new Set([
  'cobblestone',
  'sett',
  'metal',
  'wood',
  'paving_stones',
  'painted',
]);

export function classifyWetRoadRisk(params: {
  precipitationMm: number | null | undefined;
  precipitationProbabilityPct: number | null | undefined;
  surface?: string | null;
}): WetRoadRiskLevel {
  const mm = params.precipitationMm;
  const prob = params.precipitationProbabilityPct;
  const hasMm = mm !== null && mm !== undefined && Number.isFinite(mm);
  const hasProb = prob !== null && prob !== undefined && Number.isFinite(prob);

  if (!hasMm && !hasProb) {
    return 'unknown';
  }

  const isWet = (hasMm && mm > 0.1) || (hasProb && prob >= 50);
  if (!isWet) return 'low';

  const surf = (params.surface ?? '').toLowerCase();
  const isSlippery = !surf || surf === 'unknown' || SLIPPERY_SURFACES.has(surf);
  if ((hasMm && mm >= 1.5) || (isWet && isSlippery)) return 'high';
  return 'moderate';
}

export function isSegmentHeatHotspot(params: {
  apparentTemperatureC: number | null;
  shadeFraction: number;
  highway: string;
}): boolean {
  if (params.apparentTemperatureC === null || params.apparentTemperatureC < 31) return false;
  const hw = params.highway.toLowerCase();
  const isExposedArterial =
    hw === 'primary' || hw === 'trunk' || hw === 'secondary' || hw === 'motorway';
  return params.shadeFraction < 0.35 && isExposedArterial;
}

/* -------------------------------------------------------------------------- */
/*  E10 & E11 — Alerts & Optimal Departure Summary                            */
/* -------------------------------------------------------------------------- */

export function generateWeatherAlerts(params: {
  apparentTemperatureC: number | null;
  precipitationMm: number | null;
  precipitationProbabilityPct: number | null;
  uvIndex: number | null;
  windSpeedMps: number | null;
  visibilityM?: number | null;
  provenance?: DataProvenance;
}): WeatherAlert[] {
  const prov = params.provenance ?? 'modelled';
  const alerts: WeatherAlert[] = [];

  if (params.apparentTemperatureC !== null && params.apparentTemperatureC >= 32) {
    alerts.push({
      id: 'alert_heat',
      type: 'heat_stress',
      severity: params.apparentTemperatureC >= 38 ? 'critical' : 'warning',
      title: params.apparentTemperatureC >= 38 ? 'Extreme Heat Stress' : 'Heat Stress Caution',
      detail: `Feels like ${Math.round(params.apparentTemperatureC)}°C — prioritize shaded park corridors and carry water.`,
      provenance: prov,
    });
  }

  const mm = params.precipitationMm;
  const prob = params.precipitationProbabilityPct;
  const hasMm = mm !== null && mm !== undefined && Number.isFinite(mm);
  const hasProb = prob !== null && prob !== undefined && Number.isFinite(prob);
  if ((hasMm && mm > 0.1) || (hasProb && prob >= 50)) {
    alerts.push({
      id: 'alert_wet',
      type: 'wet_road',
      severity: (hasMm && mm >= 2) || (hasProb && prob >= 75) ? 'warning' : 'info',
      title: 'Wet Road & Braking Risk',
      detail:
        hasMm && mm > 0.1
          ? `Active rain (${mm.toFixed(1)} mm/h) — lengthen braking distance on paint/cobbles.`
          : `Rain probability ${Math.round(hasProb ? prob : 0)}% — expect damp or slippery patches.`,
      provenance: prov,
    });
  }

  if (params.uvIndex !== null && params.uvIndex >= 7) {
    alerts.push({
      id: 'alert_uv',
      type: 'high_uv',
      severity: params.uvIndex >= 9 ? 'warning' : 'info',
      title: `High UV Index (${params.uvIndex.toFixed(0)})`,
      detail: 'Strong solar radiation — use sunscreen, sunglasses, or shaded streets.',
      provenance: prov,
    });
  }

  if (params.windSpeedMps !== null && params.windSpeedMps >= 8.5) {
    alerts.push({
      id: 'alert_wind',
      type: 'strong_wind',
      severity: params.windSpeedMps >= 12 ? 'warning' : 'info',
      title: 'Strong Wind / Crosswind',
      detail: `Sustained wind ${Math.round(params.windSpeedMps * 3.6)} km/h — expect gusts near open intersections.`,
      provenance: prov,
    });
  }

  if (
    params.visibilityM !== null &&
    params.visibilityM !== undefined &&
    params.visibilityM < 2000
  ) {
    alerts.push({
      id: 'alert_vis',
      type: 'low_visibility',
      severity: params.visibilityM < 800 ? 'critical' : 'warning',
      title: 'Low Visibility (Haze / Fog)',
      detail: `Visibility ${(params.visibilityM / 1000).toFixed(1)} km — use front/rear lights even during daytime.`,
      provenance: prov,
    });
  }

  return alerts;
}

export function formatOptimalDepartureSummary(
  windows: DepartureWindowOption[],
): string | null {
  const best = windows.find((w) => w.isRecommended) ?? windows[0];
  if (!best) return null;
  const parts = [`Best window: ${best.localLabel} (score ${Math.round(best.recommendationScore)}/100)`];
  if (best.predictedPm25UgM3 !== null) parts.push(`PM2.5 ~${best.predictedPm25UgM3} µg/m³`);
  if (best.apparentTemperatureC !== null) parts.push(`feels ${Math.round(best.apparentTemperatureC)}°C`);
  return parts.join(' · ');
}

/* -------------------------------------------------------------------------- */
/*  E12 — Route Thermal Aggregator & Comparator                               */
/* -------------------------------------------------------------------------- */

export interface ThermalSegmentInput {
  segmentId: string;
  distanceM: number;
  durationS: number;
  lat: number;
  lon: number;
  roadBearingDeg: number;
  highway: string;
  surface?: string | null;
  parkAdjacent?: boolean;
  buildingDensityProxy?: number;
  buildingHeightM?: number | null;
}

export function evaluateRouteThermal(params: {
  segments: ThermalSegmentInput[];
  hourly: EnvHourlyPoint[];
  departureMs: number;
  provenance?: DataProvenance;
  departureWindows?: DepartureWindowOption[];
}): RouteThermalSummary {
  const prov = params.provenance ?? (params.hourly.length > 0 ? 'modelled' : 'unknown');
  let cumMs = params.departureMs;
  let totalDist = 0;
  let tempW = 0;
  let tempDist = 0;
  let peakTemp = -Infinity;
  let appW = 0;
  let appDist = 0;
  let peakApp = -Infinity;
  let shadeW = 0;
  let headwindW = 0;
  let windDist = 0;
  let wetDist = 0;
  let heatHotspotCount = 0;
  let peakUv = -Infinity;
  let firstForecast: EnvHourlyPoint | null = null;

  const evaluated: SegmentThermalMetrics[] = params.segments.map((seg) => {
    const dist = Math.max(1, seg.distanceM);
    const etaMs = cumMs;
    cumMs += Math.max(0, seg.durationS) * 1000;

    const forecast = matchHourlyForecastAtEta(params.hourly, etaMs);
    if (!firstForecast && forecast) firstForecast = forecast;

    const solar = computeSolarPosition(seg.lat, seg.lon, etaMs);
    const shade = estimateEdgeShade({
      solar,
      roadBearingDeg: seg.roadBearingDeg,
      parkAdjacent: seg.parkAdjacent,
      buildingDensityProxy: seg.buildingDensityProxy,
      buildingHeightM: seg.buildingHeightM,
      precipitationMm: forecast?.precipitationMm ?? null,
    });

    const windSpeedMps =
      forecast?.windSpeedKmh !== null && forecast?.windSpeedKmh !== undefined
        ? forecast.windSpeedKmh / 3.6
        : null;
    const wind =
      windSpeedMps !== null &&
      forecast?.windDirectionDeg !== null &&
      forecast?.windDirectionDeg !== undefined
        ? computeWindComponents(seg.roadBearingDeg, windSpeedMps, forecast.windDirectionDeg)
        : null;

    const tempC = forecast?.temperatureC ?? null;
    const appC = forecast?.apparentTemperatureC ?? tempC;
    const uv = forecast?.uvIndex ?? null;
    const { effectiveUvIndex, guidance: uvGuidance } = computeUvGuidance(
      uv,
      solar.altitudeDeg,
      shade.shadeFraction,
    );
    const wetRoadRisk = classifyWetRoadRisk({
      precipitationMm: forecast?.precipitationMm ?? null,
      precipitationProbabilityPct: forecast?.precipitationProbabilityPct ?? null,
      surface: seg.surface,
    });
    const isHotspot = isSegmentHeatHotspot({
      apparentTemperatureC: appC,
      shadeFraction: shade.shadeFraction,
      highway: seg.highway,
    });

    totalDist += dist;
    shadeW += shade.shadeFraction * dist;
    if (tempC !== null) {
      tempW += tempC * dist;
      tempDist += dist;
      if (tempC > peakTemp) peakTemp = tempC;
    }
    if (appC !== null) {
      appW += appC * dist;
      appDist += dist;
      if (appC > peakApp) peakApp = appC;
    }
    if (wind) {
      headwindW += wind.headwindMps * dist;
      windDist += dist;
    }
    if (wetRoadRisk === 'moderate' || wetRoadRisk === 'high') wetDist += dist;
    if (isHotspot) heatHotspotCount += 1;
    if (effectiveUvIndex !== null && effectiveUvIndex > peakUv) peakUv = effectiveUvIndex;

    return {
      segmentId: seg.segmentId,
      distanceM: round(dist, 1),
      etaIso: new Date(etaMs).toISOString(),
      temperatureC: tempC,
      apparentTemperatureC: appC,
      heatStress: classifyHeatStress(appC),
      uvIndex: uv,
      effectiveUvIndex,
      uvGuidance,
      precipitationMm: forecast?.precipitationMm ?? null,
      precipitationProbabilityPct: forecast?.precipitationProbabilityPct ?? null,
      wetRoadRisk,
      isHeatHotspot: isHotspot,
      wind,
      solar,
      shade,
      provenance: forecast ? prov : 'unknown',
    };
  });

  const avgTemp = tempDist > 0 ? round(tempW / tempDist, 1) : null;
  const avgApp = appDist > 0 ? round(appW / appDist, 1) : null;
  const avgShade = totalDist > 0 ? round(shadeW / totalDist, 3) : 0;
  const avgHeadwind = windDist > 0 ? round(headwindW / windDist, 2) : null;

  const refForecast = firstForecast as EnvHourlyPoint | null;
  const alerts = generateWeatherAlerts({
    apparentTemperatureC: Number.isFinite(peakApp) ? peakApp : avgApp,
    precipitationMm: refForecast?.precipitationMm ?? null,
    precipitationProbabilityPct: refForecast?.precipitationProbabilityPct ?? null,
    uvIndex: Number.isFinite(peakUv) ? peakUv : null,
    windSpeedMps:
      refForecast?.windSpeedKmh !== null && refForecast?.windSpeedKmh !== undefined
        ? refForecast.windSpeedKmh / 3.6
        : null,
    visibilityM: refForecast?.visibilityM ?? null,
    provenance: prov,
  });

  return {
    totalDistanceM: round(totalDist, 1),
    avgTemperatureC: avgTemp,
    peakTemperatureC: Number.isFinite(peakTemp) ? round(peakTemp, 1) : null,
    avgApparentTemperatureC: avgApp,
    peakApparentTemperatureC: Number.isFinite(peakApp) ? round(peakApp, 1) : null,
    heatStress: classifyHeatStress(Number.isFinite(peakApp) ? peakApp : avgApp),
    avgShadeFraction: avgShade,
    avgHeadwindMps: avgHeadwind,
    wetRoadDistancePct: totalDist > 0 ? round((wetDist / totalDist) * 100, 1) : 0,
    heatHotspotCount,
    peakUvIndex: Number.isFinite(peakUv) ? round(peakUv, 1) : null,
    alerts,
    optimalDepartureSummary: params.departureWindows
      ? formatOptimalDepartureSummary(params.departureWindows)
      : null,
    segments: evaluated,
    provenance: prov,
    meta: createSourceMeta({
      provenance: prov,
      source: 'NOAA Solar Position + Open-Meteo Weather',
      freshnessSeconds: 0,
      note: 'Shade fraction uses low-confidence density/park proxies when OSM heights/canopy are incomplete.',
    }),
  };
}

export function compareRouteThermal(
  candidate: RouteThermalSummary,
  reference: RouteThermalSummary,
): RouteThermalDelta {
  return {
    tempDeltaC:
      candidate.avgTemperatureC !== null && reference.avgTemperatureC !== null
        ? round(candidate.avgTemperatureC - reference.avgTemperatureC, 1)
        : null,
    apparentTempDeltaC:
      candidate.avgApparentTemperatureC !== null && reference.avgApparentTemperatureC !== null
        ? round(candidate.avgApparentTemperatureC - reference.avgApparentTemperatureC, 1)
        : null,
    shadeDeltaPct: round((candidate.avgShadeFraction - reference.avgShadeFraction) * 100, 1),
    headwindDeltaMps:
      candidate.avgHeadwindMps !== null && reference.avgHeadwindMps !== null
        ? round(candidate.avgHeadwindMps - reference.avgHeadwindMps, 2)
        : null,
    wetRoadDistanceDeltaPct: round(
      candidate.wetRoadDistancePct - reference.wetRoadDistancePct,
      1,
    ),
    heatHotspotDelta: candidate.heatHotspotCount - reference.heatHotspotCount,
  };
}
