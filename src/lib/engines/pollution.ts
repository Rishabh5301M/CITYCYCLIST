/**
 * CityCyclist — Module B: Hybrid Pollution & Inhaled-Dose Engine
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Implements the 3-layer hybrid model with strict provenance separation:
 *   Layer 1: Regional background baseline (Open-Meteo CAMS ~45 km, "modelled")
 *   Layer 2: Local OSM microenvironment heuristic ("estimated" — NEVER "measured")
 *   Layer 3: Ground-station IDW bias calibration (OpenAQ v3, "measured" input)
 */

import { createSourceMeta } from '@/lib/utils';
import type {
  AqiCategory,
  ConfidenceBreakdown,
  DataConfidenceResult,
  DataProvenance,
  DepartureWindowOption,
  DomainConfidenceScore,
  EnvHourlyPoint,
  ForecastPm25IndicatorResult,
  IndiaNaqiCategory,
  IndiaNaqiResult,
  IndiaNaqiSplitResult,
  MicroenvironmentAdjustment,
  MicroenvironmentFactor,
  ObservedCpcbSubIndexResult,
  PollutionFactorBreakdown,
  PollutionHotspot,
  PollutionSegmentInput,
  PollutionTimelinePoint,
  PollutionUncertaintyBand,
  RoutePollutionSummary,
  SegmentPollutionMetrics,
  SensitivityRangeComponent,
  StationCalibrationResult,
  StationLookupResult,
} from '@/types/citycyclist';

const CAMS_NOTE = 'Open-Meteo CAMS global forecast (~45 km grid resolution)';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

/* -------------------------------------------------------------------------- */
/*  Layer 1 Helper — CPCB India NAQI Sub-Index for PM2.5                      */
/* -------------------------------------------------------------------------- */

const CPCB_PM25_BREAKPOINTS: Array<{
  cLow: number;
  cHigh: number;
  iLow: number;
  iHigh: number;
  category: IndiaNaqiCategory;
}> = [
  { cLow: 0, cHigh: 30, iLow: 0, iHigh: 50, category: 'Good' },
  { cLow: 30, cHigh: 60, iLow: 51, iHigh: 100, category: 'Satisfactory' },
  { cLow: 60, cHigh: 90, iLow: 101, iHigh: 200, category: 'Moderate' },
  { cLow: 90, cHigh: 120, iLow: 201, iHigh: 300, category: 'Poor' },
  { cLow: 120, cHigh: 250, iLow: 301, iHigh: 400, category: 'Very Poor' },
  { cLow: 250, cHigh: 500, iLow: 401, iHigh: 500, category: 'Severe' },
];

/**
 * Evaluates raw CPCB PM2.5 breakpoint bands (0–500 capped).
 */
function applyCpcbPm25Breakpoints(pm25UgM3: number): {
  aqi: number;
  category: IndiaNaqiCategory;
} {
  if (pm25UgM3 >= 250) {
    const bp = CPCB_PM25_BREAKPOINTS[CPCB_PM25_BREAKPOINTS.length - 1]!;
    const raw =
      ((bp.iHigh - bp.iLow) / (bp.cHigh - bp.cLow)) * (Math.min(pm25UgM3, 500) - bp.cLow) +
      bp.iLow;
    return { aqi: Math.min(500, Math.round(raw)), category: 'Severe' };
  }
  for (const bp of CPCB_PM25_BREAKPOINTS) {
    if (pm25UgM3 >= bp.cLow && pm25UgM3 <= bp.cHigh) {
      const aqi = ((bp.iHigh - bp.iLow) / (bp.cHigh - bp.cLow)) * (pm25UgM3 - bp.cLow) + bp.iLow;
      return { aqi: Math.round(aqi), category: bp.category };
    }
  }
  return { aqi: 500, category: 'Severe' };
}

/**
 * Output A — Official Observed CPCB 24-hr PM2.5 sub-index.
 * Strictly requires measured/observed hourly inputs over 24 h with >= 16 valid hours.
 * Never accepts modelled/forecast CAMS values.
 */
export function computeObservedCpcbPm25SubIndex(params: {
  hourlyObservedPm25UgM3?: Array<number | null> | null;
  sourceProvenance?: DataProvenance;
}): ObservedCpcbSubIndexResult {
  const REQUIRED_HOURS = 16;
  const WINDOW_HOURS = 24;
  const prov = params.sourceProvenance ?? 'measured';

  if (prov !== 'measured') {
    return {
      aqi: null,
      category: 'Unknown',
      eligible: false,
      validHoursCount: 0,
      requiredHoursCount: REQUIRED_HOURS,
      windowHours: WINDOW_HOURS,
      reason: `Modelled/${prov} input is not eligible for official Observed CPCB PM2.5 sub-index (requires 24 h measured sensor data with >= 16 valid hours).`,
      provenance: 'unknown',
    };
  }

  const windowSlice = (params.hourlyObservedPm25UgM3 ?? []).slice(-WINDOW_HOURS);
  const validValues = windowSlice.filter(
    (v): v is number => v !== null && v !== undefined && Number.isFinite(v) && v >= 0,
  );

  if (validValues.length < REQUIRED_HOURS) {
    return {
      aqi: null,
      category: 'Unknown',
      eligible: false,
      validHoursCount: validValues.length,
      requiredHoursCount: REQUIRED_HOURS,
      windowHours: WINDOW_HOURS,
      reason: `Requires 24 h observed data with >= 16 valid hourly readings (currently ${validValues.length}/16 observed hours).`,
      provenance: 'unknown',
    };
  }

  const mean24h = validValues.reduce((acc, v) => acc + v, 0) / validValues.length;
  const { aqi, category } = applyCpcbPm25Breakpoints(mean24h);
  return {
    aqi,
    category,
    eligible: true,
    validHoursCount: validValues.length,
    requiredHoursCount: REQUIRED_HOURS,
    windowHours: WINDOW_HOURS,
    reason: `Computed from 24 h measured mean (${mean24h.toFixed(1)} µg/m³ across ${validValues.length}/24 valid observed hours).`,
    provenance: 'measured',
  };
}

/**
 * Output B — Forecast-derived PM2.5 indicator (Proxy — not official CPCB AQI).
 */
export function computeForecastPm25Indicator(
  pm25UgM3: number | null,
  provenance: DataProvenance = 'modelled',
): ForecastPm25IndicatorResult {
  const note =
    'Proxy — not official CPCB AQI (derived from hourly modelled PM2.5 using CPCB 24-hr breakpoint bands).';

  if (pm25UgM3 === null || !Number.isFinite(pm25UgM3) || pm25UgM3 < 0) {
    return {
      aqi: null,
      category: 'Unknown',
      label: 'Proxy — not official CPCB AQI',
      provenance: 'unknown',
      note,
    };
  }

  const { aqi, category } = applyCpcbPm25Breakpoints(pm25UgM3);
  return {
    aqi,
    category,
    label: 'Proxy — not official CPCB AQI',
    provenance: provenance === 'measured' ? 'estimated' : provenance,
    note,
  };
}

export function evaluateIndiaNaqiSplit(params: {
  hourlyObservedPm25UgM3?: Array<number | null> | null;
  observedProvenance?: DataProvenance;
  hourlyModelledPm25UgM3: number | null;
  modelledProvenance?: DataProvenance;
}): IndiaNaqiSplitResult {
  return {
    observedCpcbPm25SubIndex: computeObservedCpcbPm25SubIndex({
      hourlyObservedPm25UgM3: params.hourlyObservedPm25UgM3,
      sourceProvenance: params.observedProvenance ?? 'measured',
    }),
    forecastPm25Indicator: computeForecastPm25Indicator(
      params.hourlyModelledPm25UgM3,
      params.modelledProvenance ?? 'modelled',
    ),
  };
}

/**
 * Backwards-compatible Forecast-derived PM2.5 indicator wrapper.
 * Explicitly tagged as Proxy — not official CPCB AQI.
 */
export function computeIndiaNaqiPm25(
  pm25UgM3: number | null,
  provenance: DataProvenance = 'modelled',
): IndiaNaqiResult {
  const indicator = computeForecastPm25Indicator(pm25UgM3, provenance);
  return {
    aqi: indicator.aqi,
    category: indicator.category,
    note: indicator.note,
    provenance: indicator.provenance,
  };
}

function classifyUsAqi(aqi: number | null): AqiCategory {
  if (aqi === null || !Number.isFinite(aqi)) return 'unknown';
  if (aqi <= 50) return 'good';
  if (aqi <= 100) return 'moderate';
  if (aqi <= 150) return 'sensitive';
  if (aqi <= 200) return 'unhealthy';
  if (aqi <= 300) return 'very_unhealthy';
  return 'hazardous';
}

/* -------------------------------------------------------------------------- */
/*  Layer 2 — Local OSM Microenvironment Heuristic ("estimated")              */
/* -------------------------------------------------------------------------- */

const ROAD_CLASS_EFFECT: Record<string, { effect: number; reason: string }> = {
  motorway: { effect: 0.34, reason: 'Motorway corridor high exhaust exposure' },
  motorway_link: { effect: 0.3, reason: 'Motorway slip road exhaust exposure' },
  trunk: { effect: 0.28, reason: 'Trunk arterial high traffic exhaust' },
  trunk_link: { effect: 0.24, reason: 'Trunk arterial connector' },
  primary: { effect: 0.18, reason: 'Primary arterial roadside exhaust penalty' },
  primary_link: { effect: 0.14, reason: 'Primary road link traffic' },
  secondary: { effect: 0.1, reason: 'Secondary road moderate traffic' },
  secondary_link: { effect: 0.08, reason: 'Secondary road connector' },
  tertiary: { effect: 0.03, reason: 'Tertiary street light arterial traffic' },
  unclassified: { effect: -0.02, reason: 'Unclassified local street' },
  service: { effect: -0.03, reason: 'Service access road' },
  residential: { effect: -0.06, reason: 'Low-traffic residential street' },
  living_street: { effect: -0.09, reason: 'Traffic-calmed living street' },
  cycleway: { effect: -0.12, reason: 'Dedicated cycleway away from vehicle lanes' },
  path: { effect: -0.12, reason: 'Car-free path corridor' },
  footway: { effect: -0.1, reason: 'Pedestrian-priority corridor' },
  pedestrian: { effect: -0.1, reason: 'Car-free pedestrian zone' },
  track: { effect: -0.08, reason: 'Low-traffic unpaved/park track' },
};

const DUSTY_SURFACES = new Set(['unpaved', 'dirt', 'earth', 'ground', 'gravel', 'fine_gravel', 'sand']);

export function computeMicroenvironmentAdjustment(input: {
  highway: string;
  cycleway?: string | null;
  surface?: string | null;
  parkAdjacent?: boolean;
  buildingDensityProxy?: number;
  windSpeedKmh?: number | null;
  precipitationMm?: number | null;
}): MicroenvironmentAdjustment {
  const factors: MicroenvironmentFactor[] = [];
  let rawDelta = 0;

  // 1. Road-class vehicle proximity factor
  const hwKey = input.highway.toLowerCase();
  const roadAdj = ROAD_CLASS_EFFECT[hwKey];
  if (roadAdj) {
    rawDelta += roadAdj.effect;
    factors.push({ factor: 'road_class', effect: roadAdj.effect, reason: roadAdj.reason });
  }

  // 2. Separated cycleway buffer bonus (only if highway itself wasn't already cycleway)
  if (hwKey !== 'cycleway' && input.cycleway) {
    const cw = input.cycleway.toLowerCase();
    if (cw.includes('track') || cw.includes('separate')) {
      rawDelta -= 0.08;
      factors.push({
        factor: 'cycleway_buffer',
        effect: -0.08,
        reason: 'Protected/separated cycle track kerb buffer',
      });
    } else if (cw.includes('lane')) {
      rawDelta -= 0.04;
      factors.push({
        factor: 'cycleway_buffer',
        effect: -0.04,
        reason: 'Marked bike lane slight lateral setback',
      });
    }
  }

  // 3. Park / green-space buffer
  if (input.parkAdjacent) {
    rawDelta -= 0.14;
    factors.push({
      factor: 'park_adjacent',
      effect: -0.14,
      reason: 'Adjacent park/green canopy reduces localized particulates',
    });
  }

  // 4. Urban street-canyon building density trapping proxy
  const density = clamp(input.buildingDensityProxy ?? 0, 0, 1);
  if (density >= 0.45) {
    const canyonPenalty = round((density - 0.3) * 0.14, 3);
    rawDelta += canyonPenalty;
    factors.push({
      factor: 'street_canyon',
      effect: canyonPenalty,
      reason: `High surrounding building density (${Math.round(density * 100)}% proxy) limits dispersion`,
    });
  }

  // 5. Dry unpaved dust resuspension modifier (suppressed when raining)
  const surfaceClean = (input.surface ?? '').toLowerCase();
  const rainMm = input.precipitationMm ?? 0;
  if (DUSTY_SURFACES.has(surfaceClean)) {
    const isWet = rainMm >= 0.2;
    const dustPenalty = isWet ? 0.02 : 0.12;
    rawDelta += dustPenalty;
    factors.push({
      factor: 'surface_dust',
      effect: dustPenalty,
      reason: isWet
        ? 'Unpaved surface dust suppressed by active precipitation'
        : 'Dry unpaved/gravel surface increases resuspended road dust',
    });
  }

  // 6. Wind-speed dispersion damping: stronger wind pulls roadside deviation toward 1.0
  const windKmh = input.windSpeedKmh ?? null;
  let dampedDelta = rawDelta;
  if (windKmh !== null && Number.isFinite(windKmh) && windKmh > 6) {
    const damping = clamp(1 - (windKmh - 6) * 0.022, 0.45, 1.0);
    dampedDelta = rawDelta * damping;
    if (damping < 0.98) {
      factors.push({
        factor: 'wind_dispersion',
        effect: round(dampedDelta - rawDelta, 3),
        reason: `Wind (${Math.round(windKmh)} km/h) disperses localized peaks toward background`,
      });
    }
  }

  return {
    multiplier: round(clamp(1 + dampedDelta, 0.55, 1.65), 3),
    factors,
    provenance: 'estimated',
  };
}

/* -------------------------------------------------------------------------- */
/*  Layer 3 — Ground-Station IDW Bias Calibration (OpenAQ v3 "measured")      */
/* -------------------------------------------------------------------------- */

export function calibrateBaselineWithStations(
  baselinePm25UgM3: number | null,
  stationsResult?: StationLookupResult | null,
): StationCalibrationResult {
  if (baselinePm25UgM3 === null || !Number.isFinite(baselinePm25UgM3) || baselinePm25UgM3 <= 0) {
    return {
      calibrationApplied: false,
      biasRatio: 1,
      stationWeight: 0,
      idwPm25UgM3: null,
      nearestStationKm: null,
      oldestReadingMinutes: null,
      stationsUsed: 0,
      reason: 'Regional PM2.5 baseline unavailable; Layer 3 calibration skipped.',
      provenance: 'unknown',
    };
  }

  if (!stationsResult || stationsResult.status !== 'available' || stationsResult.stations.length === 0) {
    return {
      calibrationApplied: false,
      biasRatio: 1,
      stationWeight: 0,
      idwPm25UgM3: null,
      nearestStationKm: null,
      oldestReadingMinutes: null,
      stationsUsed: 0,
      reason:
        stationsResult?.reason ??
        'No measured OpenAQ stations available — using uncalibrated CAMS baseline.',
      provenance: 'modelled',
    };
  }

  const nowMs = Date.now();
  const valid = stationsResult.stations
    .filter((s) => s.pm25UgM3 !== null && Number.isFinite(s.pm25UgM3) && s.pm25UgM3 >= 0)
    .map((s) => {
      const ageMin = s.lastUpdated
        ? Math.max(0, (nowMs - Date.parse(s.lastUpdated)) / 60_000)
        : 60;
      return { station: s, pm25: s.pm25UgM3 as number, ageMin };
    })
    // Reject readings older than 6 hours for live bias calibration
    .filter((entry) => Number.isFinite(entry.ageMin) && entry.ageMin <= 360);

  if (valid.length === 0) {
    return {
      calibrationApplied: false,
      biasRatio: 1,
      stationWeight: 0,
      idwPm25UgM3: null,
      nearestStationKm: null,
      oldestReadingMinutes: null,
      stationsUsed: 0,
      reason: 'Nearby OpenAQ stations had stale (>6 h) or null PM2.5 readings.',
      provenance: 'modelled',
    };
  }

  let weightedSum = 0;
  let weightTotal = 0;
  let nearestKm = Infinity;
  let oldestMin = 0;

  for (const item of valid) {
    const dist = Math.max(0.5, item.station.distanceKm);
    const refBonus = item.station.isReferenceGrade ? 1.5 : 1.0;
    const freshnessFactor = clamp(1 - item.ageMin / 360, 0.3, 1.0);
    const w = (refBonus * freshnessFactor) / (dist * dist);
    weightedSum += item.pm25 * w;
    weightTotal += w;
    if (item.station.distanceKm < nearestKm) nearestKm = item.station.distanceKm;
    if (item.ageMin > oldestMin) oldestMin = item.ageMin;
  }

  if (weightTotal <= 0) {
    return {
      calibrationApplied: false,
      biasRatio: 1,
      stationWeight: 0,
      idwPm25UgM3: null,
      nearestStationKm: null,
      oldestReadingMinutes: null,
      stationsUsed: 0,
      reason: 'Unable to compute IDW station weights.',
      provenance: 'modelled',
    };
  }

  const idwPm25 = weightedSum / weightTotal;
  const rawRatio = idwPm25 / Math.max(1, baselinePm25UgM3);
  // Distance-based blend weight: strongest when nearest station <= 3 km
  const stationWeight = round(clamp(1 - nearestKm / 20, 0.15, 0.85), 2);
  const blendedRatio = 1 + (clamp(rawRatio, 0.45, 2.0) - 1) * stationWeight;

  return {
    calibrationApplied: true,
    biasRatio: round(blendedRatio, 3),
    stationWeight,
    idwPm25UgM3: round(idwPm25, 1),
    nearestStationKm: round(nearestKm, 2),
    oldestReadingMinutes: Math.round(oldestMin),
    stationsUsed: valid.length,
    reason: `Calibrated with ${valid.length} OpenAQ station(s) via IDW (nearest ${round(
      nearestKm,
      1,
    )} km, blend weight ${Math.round(stationWeight * 100)}%).`,
    provenance: 'measured',
  };
}

/* -------------------------------------------------------------------------- */
/*  B3 Ventilation & Inhaled Dose Model                                       */
/* -------------------------------------------------------------------------- */

/**
 * Bridges mechanical rider power (excluding e-bike motor watts!) to minute ventilation.
 *   vo2LMin = 0.25 + 0.0108 * riderPowerWatts
 *   veLMin  = clamp(vo2LMin * 25, 10, 90)
 */
export function computeMinuteVentilation(riderPowerWatts: number): {
  vo2LMin: number;
  veLMin: number;
  veM3Min: number;
} {
  const safePower = Math.max(0, Number.isFinite(riderPowerWatts) ? riderPowerWatts : 0);
  const vo2LMin = 0.25 + 0.0108 * safePower;
  const veLMin = clamp(vo2LMin * 25, 10, 90);
  return {
    vo2LMin: round(vo2LMin, 3),
    veLMin: round(veLMin, 2),
    veM3Min: round(veLMin / 1000, 5),
  };
}

export function evaluateRoutePollution(params: {
  segments: PollutionSegmentInput[];
  stationsResult?: StationLookupResult | null;
  sourceProvenance?: DataProvenance;
}): RoutePollutionSummary {
  const baseProv: DataProvenance = params.sourceProvenance ?? 'modelled';
  const validBaselineValues = params.segments
    .map((s) => s.baselinePm25UgM3)
    .filter((v): v is number => v !== null && Number.isFinite(v) && v >= 0);

  const routeBaselineMean =
    validBaselineValues.length > 0
      ? validBaselineValues.reduce((a, b) => a + b, 0) / validBaselineValues.length
      : null;

  const calibration = calibrateBaselineWithStations(routeBaselineMean, params.stationsResult);

  let totalDistanceM = 0;
  let totalDurationS = 0;
  let weightedConc = 0;
  let concDurationS = 0;
  let peakPm25 = -Infinity;
  let exposureSum = 0;
  let doseSum = 0;
  let doseValid = false;
  let veWeightedSum = 0;
  let peakVe = 0;

  let primaryArterialWeighted = 0;
  let residentialWeighted = 0;
  let cyclewayWeighted = 0;
  let parkWeighted = 0;
  let otherContextWeighted = 0;
  let microMultiplierWeighted = 0;

  const evaluatedSegments: SegmentPollutionMetrics[] = params.segments.map((seg, idx) => {
    const { vo2LMin, veLMin, veM3Min } = computeMinuteVentilation(seg.riderPowerWatts);
    const micro = computeMicroenvironmentAdjustment({
      highway: seg.highway,
      cycleway: seg.cycleway,
      surface: seg.surface,
      parkAdjacent: seg.parkAdjacent,
      buildingDensityProxy: seg.buildingDensityProxy,
      windSpeedKmh: seg.windSpeedKmh,
      precipitationMm: seg.precipitationMm,
    });

    const segDist = Math.max(0, seg.distanceM);
    totalDistanceM += segDist;
    totalDurationS += Math.max(0, seg.durationS);
    veWeightedSum += veLMin * Math.max(0, seg.durationS);
    if (veLMin > peakVe) peakVe = veLMin;

    microMultiplierWeighted += micro.multiplier * segDist;
    const hwLower = seg.highway.toLowerCase();
    for (const f of micro.factors) {
      if (f.factor === 'road_class') {
        if (hwLower === 'cycleway') {
          cyclewayWeighted += f.effect * segDist;
        } else if (f.effect > 0) {
          primaryArterialWeighted += f.effect * segDist;
        } else {
          residentialWeighted += f.effect * segDist;
        }
      } else if (f.factor === 'cycleway_buffer') {
        cyclewayWeighted += f.effect * segDist;
      } else if (f.factor === 'park_adjacent') {
        parkWeighted += f.effect * segDist;
      } else {
        otherContextWeighted += f.effect * segDist;
      }
    }

    const hasBaseline =
      seg.baselinePm25UgM3 !== null &&
      Number.isFinite(seg.baselinePm25UgM3) &&
      seg.baselinePm25UgM3 >= 0;

    if (!hasBaseline) {
      return {
        segmentId: seg.segmentId ?? `seg_${idx}`,
        roadName: seg.roadName ?? null,
        distanceM: round(seg.distanceM, 1),
        durationS: round(seg.durationS, 2),
        riderPowerWatts: round(seg.riderPowerWatts, 1),
        vo2LMin,
        veLMin,
        veM3Min,
        baselinePm25UgM3: null,
        estimatedPm25UgM3: null,
        exposureUgMinM3: null,
        inhaledDoseUg: null,
        microenvironment: micro,
        provenance: 'unknown',
      };
    }

    const baseVal = seg.baselinePm25UgM3 as number;
    const estPm25 = round(baseVal * micro.multiplier * calibration.biasRatio, 2);
    const durationMin = Math.max(0, seg.durationS) / 60;
    const exposure = round(estPm25 * durationMin, 3);
    const dose = round(estPm25 * veM3Min * durationMin, 3);

    weightedConc += estPm25 * Math.max(0, seg.durationS);
    concDurationS += Math.max(0, seg.durationS);
    if (estPm25 > peakPm25) peakPm25 = estPm25;
    exposureSum += exposure;
    doseSum += dose;
    doseValid = true;

    return {
      segmentId: seg.segmentId ?? `seg_${idx}`,
      roadName: seg.roadName ?? null,
      distanceM: round(seg.distanceM, 1),
      durationS: round(seg.durationS, 2),
      riderPowerWatts: round(seg.riderPowerWatts, 1),
      vo2LMin,
      veLMin,
      veM3Min,
      baselinePm25UgM3: round(baseVal, 2),
      estimatedPm25UgM3: estPm25,
      exposureUgMinM3: exposure,
      inhaledDoseUg: dose,
      microenvironment: micro,
      provenance: 'estimated', // Layer 2 microenvironment adjustment applied
    };
  });

  const avgPm25UgM3 = concDurationS > 0 ? round(weightedConc / concDurationS, 2) : null;
  const peakPm25UgM3 = doseValid && peakPm25 >= 0 ? round(peakPm25, 2) : null;
  const inhaledDoseUg = doseValid ? round(doseSum, 2) : null;
  const exposureUgMinM3 = doseValid ? round(exposureSum, 2) : null;
  const dosePerKmUg =
    inhaledDoseUg !== null && totalDistanceM > 0
      ? round(inhaledDoseUg / (totalDistanceM / 1000), 2)
      : null;

  // Estimated exposure sensitivity range widens when OpenAQ calibration is absent, CAMS is cached, or heuristic applied
  const drivers: string[] = [];
  const components: SensitivityRangeComponent[] = [];
  let halfWidthPct = 18; // Baseline biomechanical VE + dispersion assumption
  drivers.push('Minute ventilation & biomechanical model (±18%)');
  components.push({
    id: 'biomechanical_ve',
    label: 'Minute ventilation & biomechanical model',
    pct: 18,
  });
  if (!calibration.calibrationApplied) {
    halfWidthPct += 16;
    drivers.push('No local OpenAQ ground-station bias calibration (+16%)');
    components.push({
      id: 'missing_openaq_calibration',
      label: 'Missing OpenAQ station calibration',
      pct: 16,
    });
  }
  if (baseProv === 'cached') {
    halfWidthPct += 12;
    drivers.push('Cached atmospheric snapshot used instead of live fetch (+12%)');
    components.push({
      id: 'cached_baseline',
      label: 'Cached atmospheric baseline snapshot',
      pct: 12,
    });
  }
  drivers.push('Layer 2 OSM microenvironment heuristic (+10%)');
  components.push({
    id: 'osm_heuristic',
    label: 'OSM microenvironment road-context heuristic',
    pct: 10,
  });
  halfWidthPct += 10;

  const uncertainty: PollutionUncertaintyBand = {
    low: inhaledDoseUg !== null ? round(inhaledDoseUg * Math.max(0.2, 1 - halfWidthPct / 100), 2) : null,
    mid: inhaledDoseUg,
    high: inhaledDoseUg !== null ? round(inhaledDoseUg * (1 + halfWidthPct / 100), 2) : null,
    relativeHalfWidthPct: halfWidthPct,
    drivers,
    components,
    disclaimer:
      'Estimated exposure sensitivity range reflects transparent model assumptions (not a statistically derived confidence interval).',
  };

  const toPct = (weighted: number): number | null =>
    totalDistanceM > 0 ? round((weighted / totalDistanceM) * 100, 1) : null;

  const stationResidualUgM3 =
    calibration.calibrationApplied &&
    calibration.idwPm25UgM3 !== null &&
    routeBaselineMean !== null
      ? round(routeBaselineMean - calibration.idwPm25UgM3, 2)
      : null;

  const factorBreakdown: PollutionFactorBreakdown = {
    baselineCamsPm25UgM3: routeBaselineMean !== null ? round(routeBaselineMean, 2) : null,
    primaryArterialAdjustmentPct: toPct(primaryArterialWeighted),
    residentialAdjustmentPct: toPct(residentialWeighted),
    cyclewayAdjustmentPct: toPct(cyclewayWeighted),
    parkAdjacencyAdjustmentPct: toPct(parkWeighted),
    otherContextAdjustmentPct: toPct(otherContextWeighted),
    overallMicroenvironmentMultiplier:
      totalDistanceM > 0 ? round(microMultiplierWeighted / totalDistanceM, 3) : 1,
    openAqCalibration: {
      applied: calibration.calibrationApplied,
      statusLabel: calibration.calibrationApplied
        ? `Applied (${calibration.stationsUsed} station${calibration.stationsUsed === 1 ? '' : 's'})`
        : 'Not applied — no live station',
      biasRatio: calibration.biasRatio,
      offsetPct: round((calibration.biasRatio - 1) * 100, 1),
      stationResidualUgM3,
      measuredStationPm25UgM3: calibration.idwPm25UgM3,
      nearestStationKm: calibration.nearestStationKm,
    },
    methodologyNote:
      'Estimated microenvironment heuristics derived from OSM road/park context and CAMS baseline — not an empirically validated street-level dispersion model.',
  };

  const overallProv: DataProvenance = !doseValid
    ? 'unknown'
    : baseProv === 'cached'
      ? 'cached'
      : 'estimated';

  return {
    avgPm25UgM3,
    peakPm25UgM3,
    exposureUgMinM3,
    inhaledDoseUg,
    dosePerKmUg,
    avgVeLMin: totalDurationS > 0 ? round(veWeightedSum / totalDurationS, 2) : null,
    peakVeLMin: peakVe > 0 ? round(peakVe, 2) : null,
    uncertainty,
    factorBreakdown,
    calibration,
    indiaNaqi: computeIndiaNaqiPm25(avgPm25UgM3, baseProv === 'cached' ? 'cached' : 'modelled'),
    cpcbSplit: evaluateIndiaNaqiSplit({
      hourlyObservedPm25UgM3: null,
      observedProvenance: 'unknown',
      hourlyModelledPm25UgM3: avgPm25UgM3,
      modelledProvenance: baseProv === 'cached' ? 'cached' : 'modelled',
    }),
    segments: evaluatedSegments,
    provenance: overallProv,
    meta: createSourceMeta({
      provenance: overallProv,
      source: calibration.calibrationApplied
        ? 'Hybrid CAMS + OSM Heuristic + OpenAQ IDW'
        : 'Hybrid CAMS + OSM Heuristic',
      note: `${CAMS_NOTE}. Layer 2 applies bounded OSM microenvironment heuristics (estimated, not measured).`,
    }),
  };
}

/* -------------------------------------------------------------------------- */
/*  B4 Analysis Helpers & Confidence Breakdown                                */
/* -------------------------------------------------------------------------- */

export function extractPollutionHotspots(
  segments: SegmentPollutionMetrics[],
  topN = 5,
): PollutionHotspot[] {
  return segments
    .filter(
      (s): s is SegmentPollutionMetrics & { estimatedPm25UgM3: number; inhaledDoseUg: number } =>
        s.estimatedPm25UgM3 !== null && s.inhaledDoseUg !== null,
    )
    .sort((a, b) => b.estimatedPm25UgM3 - a.estimatedPm25UgM3)
    .slice(0, Math.max(1, topN))
    .map((s, idx) => {
      const topFactor = [...s.microenvironment.factors].sort(
        (a, b) => Math.abs(b.effect) - Math.abs(a.effect),
      )[0];
      return {
        rank: idx + 1,
        segmentId: s.segmentId,
        roadName: s.roadName,
        distanceM: s.distanceM,
        estimatedPm25UgM3: s.estimatedPm25UgM3,
        inhaledDoseUg: s.inhaledDoseUg,
        multiplier: s.microenvironment.multiplier,
        primaryReason: topFactor?.reason ?? 'Regional background baseline',
      };
    });
}

export function buildPollutionTimeline(
  segments: SegmentPollutionMetrics[],
): PollutionTimelinePoint[] {
  let cumDist = 0;
  let cumDose = 0;
  let hasDose = false;

  return segments.map((s, idx) => {
    cumDist += s.distanceM;
    if (s.inhaledDoseUg !== null) {
      cumDose += s.inhaledDoseUg;
      hasDose = true;
    }
    return {
      segmentIndex: idx,
      segmentId: s.segmentId,
      cumulativeDistanceM: round(cumDist, 1),
      pm25UgM3: s.estimatedPm25UgM3,
      veLMin: s.veLMin,
      segmentDoseUg: s.inhaledDoseUg,
      cumulativeDoseUg: hasDose ? round(cumDose, 2) : null,
    };
  });
}

export function computeDataConfidence(inputs: {
  pm25Available: boolean;
  envStatus: 'live' | 'cached' | 'unavailable';
  envFreshnessSeconds?: number | null;
  openAqAvailable: boolean;
  openAqStationsUsed?: number;
  osmCompleteness?: {
    cyclewayPct: number;
    surfacePct: number;
    litPct: number;
    maxspeedPct: number;
  };
  eleSource?: 'open-meteo-glo90' | 'unavailable';
}): DataConfidenceResult {
  const nowIso = new Date().toISOString();
  const notices: string[] = [];

  // AQ Confidence
  let aqScore = 0.05;
  let aqProv: DataProvenance = 'unknown';
  const aqWarnings: string[] = [];
  if (!inputs.pm25Available || inputs.envStatus === 'unavailable') {
    aqWarnings.push('PM2.5 baseline unavailable from upstream APIs.');
    notices.push('Air quality unavailable — inhaled dose omitted.');
  } else if (inputs.envStatus === 'cached') {
    aqScore = inputs.openAqAvailable ? 0.62 : 0.42;
    aqProv = 'cached';
    aqWarnings.push('Using cached CAMS snapshot instead of live forecast.');
    notices.push('Cached environmental snapshot active.');
  } else {
    aqScore = inputs.openAqAvailable ? 0.86 : 0.64;
    aqProv = inputs.openAqAvailable ? 'measured' : 'modelled';
    if (!inputs.openAqAvailable) {
      aqWarnings.push('No live OpenAQ calibration — relying on ~45 km CAMS grid.');
      notices.push('OpenAQ calibration unavailable — CAMS global modelled baseline used.');
    }
  }

  // Elevation confidence
  const hasEle = inputs.eleSource === 'open-meteo-glo90';
  const eleScore = hasEle ? 0.72 : 0.15;
  if (hasEle) {
    notices.push('Elevation uses Open-Meteo GLO-90 (~90 m grid); smoothed for micro grades.');
  } else {
    notices.push('Elevation dataset unavailable.');
  }

  // OSM Safety & Surface completeness
  const comp = inputs.osmCompleteness;
  const surfaceScore = comp ? clamp(0.25 + (comp.surfacePct / 100) * 0.75, 0.25, 1) : 0.45;
  const safetyScore = comp
    ? clamp(
        0.3 +
          ((comp.cyclewayPct + comp.litPct + comp.maxspeedPct) / 300) * 0.7,
        0.3,
        1,
      )
    : 0.45;

  const routingScore = 0.88;
  const wxScore =
    inputs.envStatus === 'live' ? 0.8 : inputs.envStatus === 'cached' ? 0.5 : 0.1;

  const makeDomain = (
    score: number,
    provenance: DataProvenance,
    source: string,
    warnings: string[],
  ): DomainConfidenceScore => ({
    score: round(score, 2),
    provenance,
    coverageRatio: round(score, 2),
    source,
    timestamp: nowIso,
    freshnessSeconds: inputs.envFreshnessSeconds ?? null,
    warnings,
  });

  const overall01 =
    aqScore * 0.34 +
    eleScore * 0.18 +
    safetyScore * 0.18 +
    surfaceScore * 0.1 +
    routingScore * 0.1 +
    wxScore * 0.1;

  const score100 = Math.round(clamp(overall01 * 100, 0, 100));
  const label: ConfidenceBreakdown['label'] =
    score100 >= 75
      ? 'high'
      : score100 >= 55
        ? 'moderate'
        : score100 >= 35
          ? 'low'
          : 'degraded';

  return {
    score: score100,
    breakdown: {
      overall: round(overall01, 2),
      label,
      routing: makeDomain(routingScore, 'cached', 'OpenStreetMap Overpass', []),
      elevation: makeDomain(
        eleScore,
        hasEle ? 'modelled' : 'unknown',
        hasEle ? 'Open-Meteo GLO-90' : 'Unavailable',
        hasEle ? ['Coarse ~90 m grid; distance-weighted smoothing applied.'] : ['DEM unavailable.'],
      ),
      airQuality: makeDomain(
        aqScore,
        aqProv,
        inputs.openAqAvailable ? 'Open-Meteo CAMS + OpenAQ v3' : 'Open-Meteo CAMS',
        aqWarnings,
      ),
      safety: makeDomain(
        safetyScore,
        'estimated',
        'OSM Tag Heuristic',
        comp && comp.litPct < 20 ? ['Low OSM street-lighting tag coverage.'] : [],
      ),
      surface: makeDomain(surfaceScore, 'estimated', 'OSM Surface Tags', []),
      weatherAndShade: makeDomain(
        wxScore,
        inputs.envStatus === 'live' ? 'modelled' : inputs.envStatus === 'cached' ? 'cached' : 'unknown',
        'Open-Meteo Weather',
        [],
      ),
      degraded: inputs.envStatus !== 'live' || !inputs.openAqAvailable || !hasEle,
      notices,
    },
  };
}

/* -------------------------------------------------------------------------- */
/*  B5 Departure-Window Scorer                                                */
/* -------------------------------------------------------------------------- */

function extractLocalHour(isoStr: string, timezoneOffsetHours = 0): number {
  const parsed = Date.parse(isoStr.endsWith('Z') ? isoStr : `${isoStr}:00Z`);
  if (!Number.isFinite(parsed)) return 12;
  const date = new Date(parsed + timezoneOffsetHours * 3_600_000);
  return date.getUTCHours();
}

function formatHourLabel(isoStr: string, timezoneOffsetHours = 0, tzLabel = 'UTC'): string {
  const parsed = Date.parse(isoStr.endsWith('Z') ? isoStr : `${isoStr}:00Z`);
  if (!Number.isFinite(parsed)) return isoStr.slice(11, 16);
  const date = new Date(parsed + timezoneOffsetHours * 3_600_000);
  const hh = String(date.getUTCHours()).padStart(2, '0');
  const mm = String(date.getUTCMinutes()).padStart(2, '0');
  return `${hh}:${mm} ${tzLabel}`;
}

export function scoreDepartureWindows(params: {
  hourly: EnvHourlyPoint[];
  routeDurationS: number;
  avgRiderPowerWatts: number;
  microMultiplier?: number;
  calibrationBiasRatio?: number;
  timezoneOffsetHours?: number;
  tzLabel?: string;
  provenance?: DataProvenance;
}): DepartureWindowOption[] {
  const { hourly, routeDurationS, avgRiderPowerWatts } = params;
  if (hourly.length === 0) return [];

  const microMult = params.microMultiplier ?? 1.0;
  const biasRatio = params.calibrationBiasRatio ?? 1.0;
  const tzOffset = params.timezoneOffsetHours ?? 0;
  const tzLabel = params.tzLabel ?? 'UTC';
  const prov = params.provenance ?? 'modelled';

  const { veM3Min } = computeMinuteVentilation(avgRiderPowerWatts);
  const durationMin = Math.max(1, routeDurationS) / 60;

  // Prefer daytime/evening cycling hours 05:00..22:00 local time
  const daytimeCandidates = hourly.filter((h) => {
    const hr = extractLocalHour(h.time, tzOffset);
    return hr >= 5 && hr <= 22;
  });
  const pool = daytimeCandidates.length >= 4 ? daytimeCandidates : hourly;

  // Compute min/max PM2.5 across pool for fair relative normalization
  const pmValues = pool
    .map((h) => h.pm25UgM3)
    .filter((v): v is number => v !== null && Number.isFinite(v));
  const minPm = pmValues.length > 0 ? Math.min(...pmValues) : 0;
  const maxPm = pmValues.length > 0 ? Math.max(...pmValues) : 1;
  const pmSpan = Math.max(1, maxPm - minPm);

  const nowMs = Date.now();
  const scored = pool.map((h) => {
    const isoZ = h.time.endsWith('Z') ? h.time : `${h.time}:00Z`;
    const tsMs = Date.parse(isoZ);
    const hoursFromNow = Number.isFinite(tsMs) ? round((tsMs - nowMs) / 3_600_000, 1) : 0;

    const estPm25 = h.pm25UgM3 !== null ? h.pm25UgM3 * microMult * biasRatio : null;
    const estDoseUg = estPm25 !== null ? round(estPm25 * veM3Min * durationMin, 2) : null;

    // Component penalties in [0, 1] (0 = ideal, 1 = harsh)
    const pmPenalty = h.pm25UgM3 !== null ? clamp((h.pm25UgM3 - minPm) / pmSpan, 0, 1) : 0.5;
    const appTemp = h.apparentTemperatureC ?? h.temperatureC;
    const heatPenalty =
      appTemp !== null
        ? appTemp > 26
          ? clamp((appTemp - 26) / 16, 0, 1)
          : appTemp < 6
            ? clamp((6 - appTemp) / 12, 0, 0.55)
            : 0
        : 0.15;
    const rainProb = h.precipitationProbabilityPct ?? 0;
    const rainMm = h.precipitationMm ?? 0;
    const rainPenalty = clamp((rainProb / 100) * 0.7 + Math.min(1, rainMm / 4) * 0.3, 0, 1);
    const windPenalty =
      h.windSpeedKmh !== null ? clamp((h.windSpeedKmh - 12) / 28, 0, 1) : 0.1;
    const uvPenalty = h.uvIndex !== null ? clamp((h.uvIndex - 4) / 8, 0, 1) : 0;

    const totalPenalty =
      pmPenalty * 0.48 +
      rainPenalty * 0.22 +
      heatPenalty * 0.16 +
      windPenalty * 0.08 +
      uvPenalty * 0.06;

    const recommendationScore = round(clamp((1 - totalPenalty) * 100, 0, 100), 1);

    const reasons: string[] = [];
    if (h.pm25UgM3 !== null && pmPenalty <= 0.25) reasons.push('lowest PM2.5 window');
    else if (h.pm25UgM3 !== null && pmPenalty >= 0.75) reasons.push('peak particulate concentration');
    if (rainPenalty >= 0.45) reasons.push(`elevated rain risk (${Math.round(rainProb)}%)`);
    if (appTemp !== null && appTemp >= 32) reasons.push(`heat stress (${Math.round(appTemp)}°C feels like)`);
    else if (appTemp !== null && appTemp >= 14 && appTemp <= 25) reasons.push('comfortable temperature');
    if (h.uvIndex !== null && h.uvIndex >= 7) reasons.push(`high UV (${h.uvIndex.toFixed(0)})`);

    return {
      departureIso: isoZ,
      localLabel: formatHourLabel(h.time, tzOffset, tzLabel),
      hoursFromNow,
      isRecommended: false as boolean,
      recommendationScore,
      predictedPm25UgM3: h.pm25UgM3 !== null ? round(h.pm25UgM3, 1) : null,
      predictedPm10: h.pm10 !== null ? round(h.pm10, 1) : null,
      predictedNo2: h.no2 !== null ? round(h.no2, 1) : null,
      predictedO3: h.o3 !== null ? round(h.o3, 1) : null,
      predictedAqi: h.usAqi !== null ? Math.round(h.usAqi) : null,
      aqiCategory: classifyUsAqi(h.usAqi),
      temperatureC: h.temperatureC !== null ? round(h.temperatureC, 1) : null,
      apparentTemperatureC:
        h.apparentTemperatureC !== null ? round(h.apparentTemperatureC, 1) : null,
      windSpeedMps: h.windSpeedKmh !== null ? round(h.windSpeedKmh / 3.6, 2) : null,
      windDirectionDeg: h.windDirectionDeg,
      precipitationProbabilityPct: h.precipitationProbabilityPct,
      uvIndex: h.uvIndex,
      solarElevationDeg: null,
      estimatedInhaledDoseUg: estDoseUg,
      estimatedDurationS: Math.round(routeDurationS),
      estimatedShadeFraction: null,
      rationale:
        reasons.length > 0
          ? reasons.join(' · ')
          : 'Balanced particulate, temperature, and wind conditions.',
      meta: createSourceMeta({
        provenance: h.pm25UgM3 === null ? 'unknown' : prov,
        source: 'Open-Meteo CAMS + Weather Forecast',
        note: CAMS_NOTE,
      }),
    } satisfies DepartureWindowOption;
  });

  scored.sort((a, b) => b.recommendationScore - a.recommendationScore);
  if (scored[0]) {
    scored[0].isRecommended = true;
  }

  return scored;
}
