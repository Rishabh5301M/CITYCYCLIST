/**
 * CityCyclist — Module A2: Precomputed Edge Context & Normalized Multi-Objective Cost
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Stores precomputed edge metrics in flat TypedArrays so A* performs zero
 * allocations per edge relaxation.
 */

import booleanIntersects from '@turf/boolean-intersects';
import { lineString, polygon } from '@turf/helpers';
import {
  calibrateBaselineWithStations,
  classifyWetRoadRisk,
  computeMicroenvironmentAdjustment,
  computeMinuteVentilation,
  computeSegmentEffort,
  computeSolarPosition,
  computeWindComponents,
  estimateEdgeShade,
  evaluateEdgeSafety,
  matchHourlyForecastAtEta,
} from '@/lib/engines';
import { isHazardActive, matchHazardsToEdge } from '@/lib/persistence/hazard-utils';
import type {
  AvoidZone,
  EnvHourlyPoint,
  HazardReport,
  ObjectiveWeights,
  RiderConfig,
  RoutingHardConstraints,
  StationLookupResult,
} from '@/types/citycyclist';
import type { IndexedRoutingGraph } from './graph-utils';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export interface NormalizedWeights {
  speed: number;
  cleanAir: number;
  safety: number;
  lowClimbing: number;
  surfaceQuality: number;
  trafficAvoidance: number;
  shade: number;
}

export function normalizeObjectiveWeights(weights: ObjectiveWeights): NormalizedWeights {
  const raw = {
    speed: Math.max(0, weights.speed),
    cleanAir: Math.max(0, weights.cleanAir),
    safety: Math.max(0, weights.safety),
    lowClimbing: Math.max(0, weights.lowClimbing),
    surfaceQuality: Math.max(0, weights.surfaceQuality),
    trafficAvoidance: Math.max(0, weights.trafficAvoidance),
    shade: Math.max(0, weights.shade),
  };
  const sum =
    raw.speed +
    raw.cleanAir +
    raw.safety +
    raw.lowClimbing +
    raw.surfaceQuality +
    raw.trafficAvoidance +
    raw.shade;
  if (sum <= 1e-6) {
    return {
      speed: 0.22,
      cleanAir: 0.22,
      safety: 0.22,
      lowClimbing: 0.12,
      surfaceQuality: 0.08,
      trafficAvoidance: 0.08,
      shade: 0.06,
    };
  }
  return {
    speed: raw.speed / sum,
    cleanAir: raw.cleanAir / sum,
    safety: raw.safety / sum,
    lowClimbing: raw.lowClimbing / sum,
    surfaceQuality: raw.surfaceQuality / sum,
    trafficAvoidance: raw.trafficAvoidance / sum,
    shade: raw.shade / sum,
  };
}

export interface EdgePrecomputeContext {
  hourly: EnvHourlyPoint[];
  stationsResult?: StationLookupResult | null;
  riderConfig: RiderConfig;
  departureMs: number;
  activeHazards?: HazardReport[];
  constraints?: RoutingHardConstraints;
}

export interface PrecomputedEdgeCache {
  edgeCount: number;
  distanceM: Float64Array;
  durationS: Float64Array;
  speedMps: Float64Array;
  gradePct: Float64Array;
  ascentM: Float64Array;
  riderPowerWatts: Float64Array;
  motorAssistWatts: Float64Array;
  pm25UgM3: Float64Array; // NaN when unavailable
  veM3Min: Float64Array;
  inhaledDoseUg: Float64Array; // NaN when unavailable
  safetyScore: Float64Array;
  shadeFraction: Float64Array;
  headwindMps: Float64Array;
  trafficPenalty: Float64Array;
  surfacePenalty: Float64Array;
  heatExposure: Float64Array;
  hardExcluded: Uint8Array;
  softExclusionPenalty: Float64Array;
  avoidZoneHit: Uint8Array;
  stairsFlag: Uint8Array;
  dismountFlag: Uint8Array;
  unpavedFlag: Uint8Array;
  noCyclewayFlag: Uint8Array;
  hasPm25: boolean;
  baselineCruiseSpeedMps: number;
  baselineDosePerMeter: number;
  heatStressFactor: number;
  isNightOrDusk: boolean;
  calibrationBiasRatio: number;
  activeForecast: EnvHourlyPoint | null;
}

const ROUGH_SURFACES = new Set([
  'cobblestone',
  'sett',
  'unpaved',
  'gravel',
  'fine_gravel',
  'pebblestone',
  'dirt',
  'earth',
  'ground',
  'grass',
  'sand',
]);

const TRAFFIC_PENALTY_BY_HW: Record<string, number> = {
  cycleway: 0.0,
  path: 0.05,
  pedestrian: 0.08,
  footway: 0.1,
  living_street: 0.12,
  track: 0.12,
  residential: 0.2,
  service: 0.22,
  unclassified: 0.35,
  tertiary: 0.48,
  tertiary_link: 0.5,
  secondary: 0.68,
  secondary_link: 0.72,
  primary: 0.88,
  primary_link: 0.9,
  trunk: 0.98,
  trunk_link: 0.98,
  motorway: 1.0,
  motorway_link: 1.0,
};

function surfacePenaltyFor(surface: string | null, stairs: boolean): number {
  if (stairs) return 2.2;
  if (!surface) return 0.15;
  const s = surface.toLowerCase();
  if (s === 'asphalt' || s === 'paved') return 0.0;
  if (s === 'concrete' || s.startsWith('concrete:')) return 0.05;
  if (s === 'paving_stones' || s === 'compacted') return 0.35;
  if (s === 'fine_gravel' || s === 'sett') return 0.6;
  if (s === 'cobblestone' || s === 'gravel') return 0.85;
  if (s === 'dirt' || s === 'earth' || s === 'ground' || s === 'unpaved' || s === 'sand') return 1.1;
  return 0.2;
}

function edgeIntersectsAvoidZone(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
  zone: AvoidZone,
): boolean {
  if (!zone.active) return false;
  if (zone.expiresAt) {
    const exp = Date.parse(zone.expiresAt);
    if (Number.isFinite(exp) && exp <= Date.now()) return false;
  }

  if (zone.shape.type === 'circle') {
    const [zLon, zLat] = zone.shape.center;
    const radiusM = zone.shape.radiusM;
    const radiusDeg = radiusM / 111_000;
    const minLat = Math.min(fromLat, toLat) - radiusDeg;
    const maxLat = Math.max(fromLat, toLat) + radiusDeg;
    const minLon = Math.min(fromLon, toLon) - radiusDeg * 1.4;
    const maxLon = Math.max(fromLon, toLon) + radiusDeg * 1.4;
    if (zLat < minLat || zLat > maxLat || zLon < minLon || zLon > maxLon) return false;

    const midLat = (fromLat + toLat) * 0.5;
    const midLon = (fromLon + toLon) * 0.5;
    const cosLat = Math.cos(zLat * (Math.PI / 180));
    const check = (lat: number, lon: number) => {
      const dx = (lon - zLon) * (Math.PI / 180) * cosLat * 6_371_000;
      const dy = (lat - zLat) * (Math.PI / 180) * 6_371_000;
      return Math.hypot(dx, dy) <= radiusM;
    };
    return check(fromLat, fromLon) || check(midLat, midLon) || check(toLat, toLon);
  }

  // Polygon avoid zone: fast bbox prefilter then @turf/boolean-intersects
  const coords = zone.shape.coordinates;
  if (coords.length < 4) return false;
  let zMinLon = Infinity;
  let zMaxLon = -Infinity;
  let zMinLat = Infinity;
  let zMaxLat = -Infinity;
  for (const [lng, lat] of coords) {
    if (lng < zMinLon) zMinLon = lng;
    if (lng > zMaxLon) zMaxLon = lng;
    if (lat < zMinLat) zMinLat = lat;
    if (lat > zMaxLat) zMaxLat = lat;
  }
  const eMinLon = Math.min(fromLon, toLon);
  const eMaxLon = Math.max(fromLon, toLon);
  const eMinLat = Math.min(fromLat, toLat);
  const eMaxLat = Math.max(fromLat, toLat);
  if (eMaxLon < zMinLon || eMinLon > zMaxLon || eMaxLat < zMinLat || eMinLat > zMaxLat) {
    return false;
  }

  try {
    const segLine = lineString([
      [fromLon, fromLat],
      [toLon, toLat],
    ]);
    const poly = polygon([coords.map(([lng, lat]) => [lng, lat])]);
    return booleanIntersects(segLine, poly);
  } catch {
    return false;
  }
}

/**
 * Precomputes Modules D, B, C, E edge costs once per routing query into flat TypedArrays.
 */
export function precomputeEdgeContext(
  graph: IndexedRoutingGraph,
  ctx: EdgePrecomputeContext,
): PrecomputedEdgeCache {
  const n = graph.edges.length;
  const distanceM = new Float64Array(n);
  const durationS = new Float64Array(n);
  const speedMps = new Float64Array(n);
  const gradePct = new Float64Array(n);
  const ascentM = new Float64Array(n);
  const riderPowerWatts = new Float64Array(n);
  const motorAssistWatts = new Float64Array(n);
  const pm25UgM3 = new Float64Array(n).fill(Number.NaN);
  const veM3Min = new Float64Array(n);
  const inhaledDoseUg = new Float64Array(n).fill(Number.NaN);
  const safetyScore = new Float64Array(n);
  const shadeFraction = new Float64Array(n);
  const headwindMps = new Float64Array(n);
  const trafficPenalty = new Float64Array(n);
  const surfacePenalty = new Float64Array(n);
  const heatExposure = new Float64Array(n);
  const hardExcluded = new Uint8Array(n);
  const softExclusionPenalty = new Float64Array(n);
  const avoidZoneHit = new Uint8Array(n);
  const stairsFlag = new Uint8Array(n);
  const dismountFlag = new Uint8Array(n);
  const unpavedFlag = new Uint8Array(n);
  const noCyclewayFlag = new Uint8Array(n);

  const centerLon = (graph.bbox[0] + graph.bbox[2]) * 0.5;
  const centerLat = (graph.bbox[1] + graph.bbox[3]) * 0.5;
  const forecast = matchHourlyForecastAtEta(ctx.hourly, ctx.departureMs);
  const solar = computeSolarPosition(centerLat, centerLon, ctx.departureMs);
  const basePm25 = forecast?.pm25UgM3 ?? null;
  const hasPm25 = basePm25 !== null && Number.isFinite(basePm25) && basePm25 >= 0;

  const cal = calibrateBaselineWithStations(basePm25, ctx.stationsResult);
  const windSpeedMps =
    forecast?.windSpeedKmh !== null && forecast?.windSpeedKmh !== undefined
      ? forecast.windSpeedKmh / 3.6
      : null;
  const appTemp = forecast?.apparentTemperatureC ?? forecast?.temperatureC ?? null;
  const heatStressFactor =
    appTemp === null ? 0.55 : clamp((appTemp - 18) / 22, 0.35, 1.45);

  const baselineCruiseSpeedMps = Math.max(2.5, ctx.riderConfig.targetCruiseSpeedKmh / 3.6);
  const baseEffort = computeSegmentEffort(
    { distanceM: 1000, gradePct: 0, surface: 'asphalt' },
    ctx.riderConfig,
  );
  const baseVe = computeMinuteVentilation(baseEffort.riderPowerWatts).veM3Min;
  const baselineDosePerMeter = hasPm25
    ? Math.max(1e-6, (basePm25 * cal.biasRatio * baseVe) / (baselineCruiseSpeedMps * 60))
    : 1;

  const activeHazards = (ctx.activeHazards ?? []).filter((h) => isHazardActive(h));
  const constraints = ctx.constraints ?? {};
  const avoidZones = (constraints.avoidZones ?? []).filter((z) => z.active);

  for (let i = 0; i < n; i++) {
    const edge = graph.edges[i]!;
    const raw = edge.raw;
    const fromNode = graph.nodes[edge.fromIdx]!;
    const toNode = graph.nodes[edge.toIdx]!;
    const dist = Math.max(1, raw.distanceM);

    // Damped edge grade proxy for routing across coarse 200 m GLO-90 grid
    let edgeGrade = 0;
    let eleGain = 0;
    if (fromNode.eleM !== null && toNode.eleM !== null) {
      const dEle = toNode.eleM - fromNode.eleM;
      // Short edges (<80m) across coarse GLO-90 plateaus get damped so single steps don't spike
      const damp = dist < 80 ? dist / 80 : 1;
      edgeGrade = clamp(((dEle / dist) * 100) * damp, -15, 15);
      if (dEle > 0) eleGain = dEle;
    }

    const wind =
      windSpeedMps !== null &&
      forecast?.windDirectionDeg !== null &&
      forecast?.windDirectionDeg !== undefined
        ? computeWindComponents(raw.bearingDeg, windSpeedMps, forecast.windDirectionDeg)
        : null;
    const hwMps = wind?.headwindMps ?? 0;

    // Module D physics effort
    const eff = computeSegmentEffort(
      {
        segmentId: raw.id,
        distanceM: dist,
        gradePct: edgeGrade,
        surface: raw.surface,
        highway: raw.highway,
        headwindMps: hwMps,
        isDismount: edge.access.isDismount,
      },
      ctx.riderConfig,
    );

    // Module B microenvironment & inhaled dose
    const { veM3Min: edgeVe } = computeMinuteVentilation(eff.riderPowerWatts);
    const micro = computeMicroenvironmentAdjustment({
      highway: raw.highway,
      cycleway: raw.cycleway,
      surface: raw.surface,
      parkAdjacent: raw.parkAdjacent,
      buildingDensityProxy: raw.buildingDensityProxy,
      windSpeedKmh: forecast?.windSpeedKmh ?? null,
      precipitationMm: forecast?.precipitationMm ?? null,
    });

    if (hasPm25) {
      const segPm25 = basePm25 * micro.multiplier * cal.biasRatio;
      pm25UgM3[i] = segPm25;
      inhaledDoseUg[i] = segPm25 * edgeVe * (eff.durationS / 60);
    }

    // Module C safety (with pre-filtered C4 hazards)
    const nearbyHazards =
      activeHazards.length > 0
        ? matchHazardsToEdge(fromNode, toNode, activeHazards, 25)
        : undefined;
    const safeRes = evaluateEdgeSafety(
      {
        id: raw.id,
        highway: raw.highway,
        surface: raw.surface,
        cycleway: raw.cycleway,
        lit: raw.lit,
        maxspeedKph: raw.maxspeedKph,
        access: raw.access,
        bicycle: raw.bicycle,
        foot: raw.foot,
        construction: raw.construction,
        sharedPath: raw.sharedPath,
        stairs: raw.stairs,
        distanceM: dist,
        name: raw.name,
        fromLat: fromNode.lat,
        fromLon: fromNode.lon,
        toLat: toNode.lat,
        toLon: toNode.lon,
      },
      {
        isNightOrDusk: solar.isNightOrDusk,
        activeHazards: nearbyHazards,
      },
    );

    // Module E shade & wet-road risk
    const shade = estimateEdgeShade({
      solar,
      roadBearingDeg: raw.bearingDeg,
      parkAdjacent: raw.parkAdjacent,
      buildingDensityProxy: raw.buildingDensityProxy,
      precipitationMm: forecast?.precipitationMm ?? null,
    });
    const wetRisk = classifyWetRoadRisk({
      precipitationMm: forecast?.precipitationMm ?? null,
      precipitationProbabilityPct: forecast?.precipitationProbabilityPct ?? null,
      surface: raw.surface,
    });
    const wetBonus = wetRisk === 'high' ? 0.35 : wetRisk === 'moderate' ? 0.15 : 0;

    // Flags & constraint checks
    const isUnpaved =
      raw.surface !== null && ROUGH_SURFACES.has(raw.surface.toLowerCase());
    const hasCycleway =
      raw.highway.toLowerCase() === 'cycleway' ||
      (raw.cycleway ?? '').toLowerCase().includes('track') ||
      (raw.cycleway ?? '').toLowerCase().includes('lane');

    distanceM[i] = dist;
    durationS[i] = eff.durationS;
    speedMps[i] = eff.speedMps;
    gradePct[i] = edgeGrade;
    ascentM[i] = eleGain;
    riderPowerWatts[i] = eff.riderPowerWatts;
    motorAssistWatts[i] = eff.motorAssistWatts;
    veM3Min[i] = edgeVe;
    safetyScore[i] = safeRes.score;
    shadeFraction[i] = shade.shadeFraction;
    headwindMps[i] = hwMps;
    trafficPenalty[i] = TRAFFIC_PENALTY_BY_HW[raw.highway.toLowerCase()] ?? 0.4;
    surfacePenalty[i] = surfacePenaltyFor(raw.surface, raw.stairs);
    heatExposure[i] = (1 - shade.shadeFraction) * heatStressFactor + wetBonus;
    stairsFlag[i] = raw.stairs ? 1 : 0;
    dismountFlag[i] = edge.access.isDismount ? 1 : 0;
    unpavedFlag[i] = isUnpaved ? 1 : 0;
    noCyclewayFlag[i] = hasCycleway ? 0 : 1;

    // Hard/soft exclusions
    let excl = edge.access.status === 'excluded' ? 1 : 0;
    let softPen = edge.access.status === 'excluded' ? 100 : 1;
    if (constraints.avoidDismount && edge.access.isDismount) {
      excl = 1;
      softPen = Math.max(softPen, 6);
    }
    if (constraints.avoidStairs && raw.stairs) {
      excl = 1;
      softPen = Math.max(softPen, 8);
    }
    if (constraints.avoidUnpaved && isUnpaved) {
      excl = 1;
      softPen = Math.max(softPen, 5);
    }
    if (
      constraints.avoidSteepPct !== null &&
      constraints.avoidSteepPct !== undefined &&
      edgeGrade > constraints.avoidSteepPct
    ) {
      excl = 1;
      softPen = Math.max(softPen, 6);
    }
    if (constraints.avoidNoCycleway && !hasCycleway) {
      excl = 1;
      softPen = Math.max(softPen, 4);
    }

    for (const zone of avoidZones) {
      if (edgeIntersectsAvoidZone(fromNode.lat, fromNode.lon, toNode.lat, toNode.lon, zone)) {
        avoidZoneHit[i] = 1;
        if (zone.mode === 'hard') {
          excl = 1;
          softPen = Math.max(softPen, Math.max(12, zone.penaltyFactor));
        } else {
          softPen = Math.max(softPen, Math.max(2, zone.penaltyFactor));
        }
      }
    }

    hardExcluded[i] = excl;
    softExclusionPenalty[i] = softPen;
  }

  return {
    edgeCount: n,
    distanceM,
    durationS,
    speedMps,
    gradePct,
    ascentM,
    riderPowerWatts,
    motorAssistWatts,
    pm25UgM3,
    veM3Min,
    inhaledDoseUg,
    safetyScore,
    shadeFraction,
    headwindMps,
    trafficPenalty,
    surfacePenalty,
    heatExposure,
    hardExcluded,
    softExclusionPenalty,
    avoidZoneHit,
    stairsFlag,
    dismountFlag,
    unpavedFlag,
    noCyclewayFlag,
    hasPm25,
    baselineCruiseSpeedMps,
    baselineDosePerMeter,
    heatStressFactor,
    isNightOrDusk: solar.isNightOrDusk,
    calibrationBiasRatio: cal.biasRatio,
    activeForecast: forecast,
  };
}

/**
 * Computes normalized per-meter composite cost for edge `edgeIdx`.
 * Returns cost >= epsilon * distanceM so A* remains strictly well-behaved.
 */
export function computePerMeterEdgeCost(
  cache: PrecomputedEdgeCache,
  edgeIdx: number,
  w: NormalizedWeights,
  isEbike: boolean,
): number {
  const dist = cache.distanceM[edgeIdx]!;
  const baseDurPerM = 1 / cache.baselineCruiseSpeedMps;
  const T = (cache.durationS[edgeIdx]! / dist) / baseDurPerM;

  // Climb penalty scales with ascent per meter and positive grade (de-weighted slightly on e-bike)
  const climbScale = isEbike ? 0.35 : 1.0;
  const grade = Math.max(0, cache.gradePct[edgeIdx]!);
  const A = climbScale * ((cache.ascentM[edgeIdx]! / dist) * 18 + (grade / 10) * 1.4);

  // Normalized inhaled dose per meter (neutral constant 1 if PM2.5 unavailable)
  const dose = cache.inhaledDoseUg[edgeIdx]!;
  const P =
    cache.hasPm25 && Number.isFinite(dose)
      ? clamp(dose / (dist * cache.baselineDosePerMeter), 0.15, 4.5)
      : 1.0;

  const S = (100 - cache.safetyScore[edgeIdx]!) / 100;
  const traffic = cache.trafficPenalty[edgeIdx]!;
  const U = cache.surfacePenalty[edgeIdx]!;
  const H = cache.heatExposure[edgeIdx]!;

  // Small baseline floor keeps even 100%-safety edges strictly positive per meter
  const composite =
    0.15 +
    w.speed * T +
    w.lowClimbing * A +
    w.cleanAir * P +
    w.safety * S +
    w.trafficAvoidance * traffic +
    w.surfaceQuality * U +
    w.shade * H;

  return Math.max(0.05, composite);
}

/**
 * Exact admissible lower bound per meter across all active edges for the weight vector.
 */
export function computeMinCostPerMeter(
  cache: PrecomputedEdgeCache,
  w: NormalizedWeights,
  isEbike: boolean,
): number {
  let minVal = Infinity;
  for (let i = 0; i < cache.edgeCount; i++) {
    const c = computePerMeterEdgeCost(cache, i, w, isEbike);
    if (c < minVal) minVal = c;
  }
  return Number.isFinite(minVal) && minVal > 0 ? minVal : 0.05;
}
