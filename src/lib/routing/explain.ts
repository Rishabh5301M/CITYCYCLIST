/**
 * CityCyclist — Module A5: Full Multi-Engine Evaluation, Explainability & Smart Detours
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Passes every candidate path through Modules D, B, C, and E so metrics match
 * the exact smoothed physical engines across the entire application.
 */

import { CITIES, NORMALIZATION_REFS, ROUTE_PROFILES } from '@/lib/constants';
import {
  analyzeRouteIntersections,
  compareEffortVsPollution,
  computeDataConfidence,
  evaluateRouteEffort,
  evaluateRoutePollution,
  evaluateRouteSafety,
  evaluateRouteThermal,
} from '@/lib/engines';
import { isHazardActive } from '@/lib/persistence/hazard-utils';
import { createSourceMeta } from '@/lib/utils';
import type {
  BoundingBox,
  ComputedRoute,
  ElevationProfilePoint,
  EnvHourlyPoint,
  GeoCoordinate,
  HazardReport,
  ObjectiveWeights,
  ProblematicSegmentInfo,
  RiderConfig,
  RoundTripResult,
  RouteExplanation,
  RouteProfileId,
  RoutedAlternative,
  RoutingHardConstraints,
  RoutingSuiteResult,
  SegmentFlag,
  SegmentMetrics,
  SmartDetourResult,
  StationLookupResult,
  Waypoint,
} from '@/types/citycyclist';
import {
  findPathAStar,
  generateCandidatePaths,
  generateRoundTripPath,
  type CandidatePathEntry,
} from './astar';
import {
  precomputeEdgeContext,
  type PrecomputedEdgeCache,
} from './cost';
import {
  snapToNearestRoutableNode,
  type IndexedRoutingGraph,
} from './graph-utils';
import { applyParetoFrontier } from './pareto';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round(v: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

function computeBbox(coords: GeoCoordinate[]): BoundingBox {
  let minLon = Infinity;
  let minLat = Infinity;
  let maxLon = -Infinity;
  let maxLat = -Infinity;
  for (const [lon, lat] of coords) {
    if (lon < minLon) minLon = lon;
    if (lon > maxLon) maxLon = lon;
    if (lat < minLat) minLat = lat;
    if (lat > maxLat) maxLat = lat;
  }
  if (!Number.isFinite(minLon)) return [0, 0, 0, 0];
  return [minLon, minLat, maxLon, maxLat];
}

function nowMs(): number {
  return typeof performance !== 'undefined' ? performance.now() : Date.now();
}

/* -------------------------------------------------------------------------- */
/*  Full Candidate Route Evaluator (Modules D + B + C + E)                    */
/* -------------------------------------------------------------------------- */

export function evaluateCandidateRoute(params: {
  id: string;
  graph: IndexedRoutingGraph;
  cache: PrecomputedEdgeCache;
  entry: CandidatePathEntry;
  riderConfig: RiderConfig;
  departureMs: number;
  hourly: EnvHourlyPoint[];
  stationsResult?: StationLookupResult | null;
  activeHazards?: HazardReport[];
  envProvenance?: 'modelled' | 'cached' | 'unknown';
  waypoints: Waypoint[];
}): RoutedAlternative {
  const { graph, cache, entry, riderConfig, departureMs, hourly, stationsResult } = params;
  const activeHazards = (params.activeHazards ?? []).filter((h) => isHazardActive(h));
  const envProv = params.envProvenance ?? (cache.hasPm25 ? 'modelled' : 'unknown');

  const routeEdges = entry.edgeIndices.map((idx) => graph.edges[idx]!);
  const routeNodes = entry.nodeIndices.map((idx) => graph.nodes[idx]!);
  const coordinates: GeoCoordinate[] = routeNodes.map((n) => [n.lon, n.lat]);

  // Build cumulative elevation samples for Module D rolling smoothing
  let cumDist = 0;
  const elevationSamples = routeNodes.map((node, i) => {
    if (i > 0) {
      const e = routeEdges[i - 1];
      if (e) cumDist += Math.max(1, e.raw.distanceM);
    }
    const nextEdge = routeEdges[i];
    return {
      distanceM: cumDist,
      rawEleM: node.eleM,
      surface: nextEdge?.raw.surface ?? null,
      highway: nextEdge?.raw.highway,
    };
  });

  // Build smoothed effort segments
  const segmentEffortInputs = routeEdges.map((edge, i) => ({
    segmentId: edge.id,
    distanceM: Math.max(1, edge.raw.distanceM),
    gradePct: cache.gradePct[edge.index] ?? 0,
    surface: edge.raw.surface,
    highway: edge.raw.highway,
    headwindMps: cache.headwindMps[edge.index] ?? 0,
    isDismount: edge.access.isDismount,
  }));

  const effortSummary = evaluateRouteEffort({
    elevationSamples,
    segmentInputs: segmentEffortInputs,
    riderConfig,
    eleSource: graph.eleSource,
  });

  // Module B pollution summary using Module D rider watts (excluding motor watts)
  const pollInputs = routeEdges.map((edge, i) => {
    const effSeg = effortSummary.segments[i];
    return {
      segmentId: edge.id,
      roadName: edge.raw.name,
      distanceM: Math.max(1, edge.raw.distanceM),
      durationS: effSeg?.durationS ?? (cache.durationS[edge.index] ?? 10),
      riderPowerWatts: effSeg?.riderPowerWatts ?? (cache.riderPowerWatts[edge.index] ?? 90),
      highway: edge.raw.highway,
      cycleway: edge.raw.cycleway,
      surface: edge.raw.surface,
      parkAdjacent: edge.raw.parkAdjacent,
      buildingDensityProxy: edge.raw.buildingDensityProxy,
      baselinePm25UgM3: cache.activeForecast?.pm25UgM3 ?? null,
      windSpeedKmh: cache.activeForecast?.windSpeedKmh ?? null,
      precipitationMm: cache.activeForecast?.precipitationMm ?? null,
    };
  });
  const pollutionSummary = evaluateRoutePollution({
    segments: pollInputs,
    stationsResult,
    sourceProvenance: envProv,
  });

  // Module C safety & intersections
  const safetyEdgeInputs = routeEdges.map((edge) => {
    const fn = graph.nodes[edge.fromIdx]!;
    const tn = graph.nodes[edge.toIdx]!;
    return {
      id: edge.id,
      highway: edge.raw.highway,
      surface: edge.raw.surface,
      cycleway: edge.raw.cycleway,
      lit: edge.raw.lit,
      maxspeedKph: edge.raw.maxspeedKph,
      access: edge.raw.access,
      bicycle: edge.raw.bicycle,
      foot: edge.raw.foot,
      construction: edge.raw.construction,
      sharedPath: edge.raw.sharedPath,
      stairs: edge.raw.stairs,
      distanceM: Math.max(1, edge.raw.distanceM),
      name: edge.raw.name,
      fromLat: fn.lat,
      fromLon: fn.lon,
      toLat: tn.lat,
      toLon: tn.lon,
    };
  });
  const nodeAnalysis = routeNodes.map((n) => ({
    id: n.id,
    lat: n.lat,
    lon: n.lon,
    degree: n.degree,
    crossing: n.crossing,
    trafficSignals: n.trafficSignals,
  }));
  const edgeAnalysis = routeEdges.map((e) => ({
    highway: e.raw.highway,
    cycleway: e.raw.cycleway,
    bearingDeg: e.raw.bearingDeg,
  }));

  const safetySummary = evaluateRouteSafety({
    edges: safetyEdgeInputs,
    context: {
      isNightOrDusk: cache.isNightOrDusk,
      activeHazards,
    },
    routeNodes: nodeAnalysis,
    routeEdgesForTurns: edgeAnalysis,
  });

  // Module E thermal & shade summary
  const thermalInputs = routeEdges.map((edge, i) => {
    const fn = graph.nodes[edge.fromIdx]!;
    const tn = graph.nodes[edge.toIdx]!;
    const effSeg = effortSummary.segments[i];
    return {
      segmentId: edge.id,
      distanceM: Math.max(1, edge.raw.distanceM),
      durationS: effSeg?.durationS ?? (cache.durationS[edge.index] ?? 10),
      lat: (fn.lat + tn.lat) * 0.5,
      lon: (fn.lon + tn.lon) * 0.5,
      roadBearingDeg: edge.raw.bearingDeg,
      highway: edge.raw.highway,
      surface: edge.raw.surface,
      parkAdjacent: edge.raw.parkAdjacent,
      buildingDensityProxy: edge.raw.buildingDensityProxy,
    };
  });
  const thermalSummary = evaluateRouteThermal({
    segments: thermalInputs,
    hourly,
    departureMs,
    provenance: envProv,
  });

  // Confidence breakdown
  const confidenceRes = computeDataConfidence({
    pm25Available: cache.hasPm25,
    envStatus:
      envProv === 'modelled' ? 'live' : envProv === 'cached' ? 'cached' : 'unavailable',
    openAqAvailable: pollutionSummary.calibration.calibrationApplied,
    openAqStationsUsed: pollutionSummary.calibration.stationsUsed,
    osmCompleteness: graph.tagCompleteness,
    eleSource: graph.eleSource,
  });

  // Build SegmentMetrics[] & ElevationProfilePoint[]
  const baseRoutingMeta = createSourceMeta({
    provenance: 'cached',
    source: `OpenStreetMap (${graph.cityId})`,
    freshnessSeconds: 0,
    license: 'ODbL 1.0',
  });
  const elevationMeta = effortSummary.provenance;
  const aqMeta = pollutionSummary.meta;
  const safetyMeta = safetySummary.meta;
  const thermalMeta = thermalSummary.meta;

  let cumDose = 0;
  let hasDose = false;
  const elevationProfile: ElevationProfilePoint[] = [];

  const segments: SegmentMetrics[] = routeEdges.map((edge, i) => {
    const fn = graph.nodes[edge.fromIdx]!;
    const tn = graph.nodes[edge.toIdx]!;
    const effSeg = effortSummary.segments[i]!;
    const pollSeg = pollutionSummary.segments[i]!;
    const thermSeg = thermalSummary.segments[i]!;
    const smoothedPt = effortSummary.elevationProfile[i + 1];

    const flags: SegmentFlag[] = [];
    if (effSeg.gradePct > 5) flags.push('steep_climb');
    if (effSeg.gradePct < -5) flags.push('steep_descent');
    if (edge.raw.stairs || edge.access.isDismount) flags.push('dismount_required');
    if (pollSeg.estimatedPm25UgM3 !== null && pollSeg.estimatedPm25UgM3 > 90) flags.push('high_pm25');
    if (edge.raw.parkAdjacent) flags.push('shaded_corridor');
    if (thermSeg.isHeatHotspot) flags.push('heat_exposure');
    if (edge.raw.lit === false && cache.isNightOrDusk) flags.push('unlit_at_night');
    if ((cache.headwindMps[edge.index] ?? 0) > 4) flags.push('headwind');

    if (pollSeg.inhaledDoseUg !== null) {
      cumDose += pollSeg.inhaledDoseUg;
      hasDose = true;
    }

    elevationProfile.push({
      distanceM: smoothedPt?.distanceM ?? effSeg.distanceM,
      elevationM: smoothedPt?.smoothedEleM ?? tn.eleM,
      gradePct: smoothedPt?.gradePct ?? effSeg.gradePct,
      pm25UgM3: pollSeg.estimatedPm25UgM3,
      safetyScore: cache.safetyScore[edge.index] ?? null,
      shadeFraction: thermSeg.shade.shadeFraction,
      powerWatts: effSeg.riderPowerWatts,
      inhaledDoseCumulativeUg: hasDose ? round(cumDose, 2) : null,
    });

    const isCycleway =
      edge.raw.highway === 'cycleway' || (edge.raw.cycleway ?? '').includes('track');

    return {
      segmentId: edge.id,
      edgeId: edge.id,
      edgeIndex: edge.index,
      coordinates: [
        [fn.lon, fn.lat],
        [tn.lon, tn.lat],
      ],
      roadName: edge.raw.name ?? undefined,
      roadClass: (edge.raw.highway.replace(/_link$/, '') as SegmentMetrics['roadClass']) ?? 'unknown',
      surface: (edge.raw.surface as SegmentMetrics['surface']) ?? 'unknown',
      infrastructure: isCycleway
        ? 'protected_track'
        : (edge.raw.cycleway ?? '').includes('lane')
          ? 'painted_lane'
          : edge.raw.sharedPath
            ? 'greenway'
            : 'mixed_traffic',
      distanceM: effSeg.distanceM,
      durationS: effSeg.durationS,
      elevationGainM: Math.max(0, (tn.eleM ?? 0) - (fn.eleM ?? 0)),
      elevationLossM: Math.max(0, (fn.eleM ?? 0) - (tn.eleM ?? 0)),
      gradePct: effSeg.gradePct,
      pm25UgM3: pollSeg.estimatedPm25UgM3,
      pm10: cache.activeForecast?.pm10 ?? null,
      no2: cache.activeForecast?.no2 ?? null,
      o3: cache.activeForecast?.o3 ?? null,
      co: cache.activeForecast?.co ?? null,
      aqi: cache.activeForecast?.usAqi ?? null,
      ventilationM3Min: pollSeg.veM3Min,
      inhaledDoseUg: pollSeg.inhaledDoseUg,
      powerWatts: effSeg.riderPowerWatts,
      safetyScore: cache.safetyScore[edge.index] ?? null,
      shadeFraction: thermSeg.shade.shadeFraction,
      headwindMps: thermSeg.wind?.headwindMps ?? null,
      temperatureC: thermSeg.temperatureC,
      flags,
      provenance: {
        routing: baseRoutingMeta,
        elevation: elevationMeta,
        airQuality: aqMeta,
        effort: elevationMeta,
        safety: safetyMeta,
        shade: thermalMeta,
        weather: thermalMeta,
      },
    };
  });

  // Identify most problematic segment deterministically
  let problematicSegment: ProblematicSegmentInfo | null = null;
  let worstScore = -1;

  for (let i = 0; i < routeEdges.length; i++) {
    const edge = routeEdges[i]!;
    const effSeg = effortSummary.segments[i]!;
    const pollSeg = pollutionSummary.segments[i]!;
    const safeVal = cache.safetyScore[edge.index] ?? 60;
    const thermSeg = thermalSummary.segments[i]!;

    const checks: Array<ProblematicSegmentInfo> = [];
    if (edge.raw.stairs) {
      checks.push({
        edgeId: edge.id,
        segmentIndex: i,
        roadName: edge.raw.name,
        reason: `Stairs require dismounting (${Math.round(edge.raw.distanceM)} m)`,
        category: 'stairs',
        severityScore: 98,
      });
    }
    if (safeVal < 40) {
      checks.push({
        edgeId: edge.id,
        segmentIndex: i,
        roadName: edge.raw.name,
        reason: `Low suitability score (${safeVal.toFixed(0)}/100) on ${edge.raw.highway}`,
        category: 'safety',
        severityScore: 100 - safeVal,
      });
    }
    if (effSeg.gradePct > 5) {
      checks.push({
        edgeId: edge.id,
        segmentIndex: i,
        roadName: edge.raw.name,
        reason: `Steep climb (${effSeg.gradePct.toFixed(1)}% grade)`,
        category: 'climb',
        severityScore: 40 + effSeg.gradePct * 6,
      });
    }
    if (pollSeg.estimatedPm25UgM3 !== null && pollSeg.estimatedPm25UgM3 > 60) {
      checks.push({
        edgeId: edge.id,
        segmentIndex: i,
        roadName: edge.raw.name,
        reason: `Elevated PM2.5 (${pollSeg.estimatedPm25UgM3.toFixed(1)} µg/m³)`,
        category: 'pollution',
        severityScore: 25 + Math.min(60, pollSeg.estimatedPm25UgM3 / 4),
      });
    }
    if (thermSeg.isHeatHotspot) {
      checks.push({
        edgeId: edge.id,
        segmentIndex: i,
        roadName: edge.raw.name,
        reason: 'Exposed arterial heat hotspot (low shade)',
        category: 'heat',
        severityScore: 60,
      });
    }

    for (const c of checks) {
      if (c.severityScore > worstScore) {
        worstScore = c.severityScore;
        problematicSegment = c;
      }
    }
  }

  // Also check worst high-severity intersection
  const worstJunc = safetySummary.intersections.find((j) => j.severity === 'high');
  if (worstJunc && worstScore < 72) {
    const edgeIdx = Math.min(routeEdges.length - 1, Math.max(0, worstJunc.nodeIndex - 1));
    const juncEdge = routeEdges[edgeIdx];
    if (juncEdge) {
      problematicSegment = {
        edgeId: juncEdge.id,
        segmentIndex: edgeIdx,
        roadName: juncEdge.raw.name,
        reason: `Complex junction: ${worstJunc.reasons.join(', ')}`,
        category: 'intersection',
        severityScore: 76,
      };
    }
  }

  // Normalized 0..1 scores for UI radar/balanced ranking
  const distKm = Math.max(0.1, effortSummary.totalDistanceM / 1000);
  const avgSpeedKmh =
    effortSummary.totalDurationS > 0
      ? (effortSummary.totalDistanceM / effortSummary.totalDurationS) * 3.6
      : 0;
  const speedNorm = clamp(avgSpeedKmh / NORMALIZATION_REFS.speedRefKmh, 0, 1);
  const cleanAirNorm =
    pollutionSummary.avgPm25UgM3 !== null
      ? clamp(1 - pollutionSummary.avgPm25UgM3 / NORMALIZATION_REFS.pm25CeilingUgM3, 0, 1)
      : 0.5;
  const safetyNorm = clamp(safetySummary.avgScore / 100, 0, 1);
  const lowClimbNorm = clamp(
    1 - effortSummary.totalAscentM / (distKm * NORMALIZATION_REFS.gainPerKmCeilingM),
    0,
    1,
  );
  const surfaceNorm = clamp(1 - safetySummary.surfaceBreakdownPct.roughOrUnpaved / 100, 0, 1);
  const trafficNorm = clamp(1 - safetySummary.wayTypeBreakdownPct.primaryTrunk / 100, 0, 1);
  const shadeNorm = clamp(thermalSummary.avgShadeFraction, 0, 1);

  const w = entry.weightsUsed;
  const wSum = Math.max(
    1e-6,
    w.speed + w.cleanAir + w.safety + w.lowClimbing + w.surfaceQuality + w.trafficAvoidance + w.shade,
  );
  const composite =
    (w.speed * speedNorm +
      w.cleanAir * cleanAirNorm +
      w.safety * safetyNorm +
      w.lowClimbing * lowClimbNorm +
      w.surfaceQuality * surfaceNorm +
      w.trafficAvoidance * trafficNorm +
      w.shade * shadeNorm) /
    wSum;

  const profileMeta = ROUTE_PROFILES[entry.primaryProfileId];
  const primaryLabel =
    entry.matchedProfiles.length > 0 ? profileMeta.label : 'Diverse Alternative';

  const explanation: RouteExplanation = {
    summary: `${primaryLabel} · ${(effortSummary.totalDistanceM / 1000).toFixed(2)} km in ${Math.round(
      effortSummary.totalDurationS / 60,
    )} min`,
    strengths: [],
    tradeOffs: [],
    warnings: entry.constraintRelaxedWarning ? [entry.constraintRelaxedWarning] : [],
    vsFastest: null,
    dominantObjectives: ['speed', 'cleanAir', 'safety'],
    provenanceNote:
      'Derived from OSM cached corridor graph, Open-Meteo GLO-90 (smoothed), CAMS ~45 km forecast, and Module C/E heuristics.',
  };

  const computedRoute: ComputedRoute = {
    id: params.id,
    cityId: graph.cityId,
    profileId: entry.primaryProfileId,
    label: primaryLabel,
    color: profileMeta.color,
    isParetoOptimal: false,
    dominatedByRouteId: null,
    coordinates,
    bbox: computeBbox(coordinates),
    waypoints: params.waypoints,
    weightsUsed: entry.weightsUsed,
    riderConfig,
    departureIso: new Date(departureMs).toISOString(),
    totals: {
      distanceM: effortSummary.totalDistanceM,
      durationS: effortSummary.totalDurationS,
      avgSpeedKmh: round(avgSpeedKmh, 1),
      elevationGainM: effortSummary.totalAscentM,
      elevationLossM: effortSummary.totalDescentM,
      maxGradePct: effortSummary.maxGradePct,
      avgGradePct: effortSummary.avgGradePct,
      avgPm25UgM3: pollutionSummary.avgPm25UgM3,
      maxPm25UgM3: pollutionSummary.peakPm25UgM3,
      avgPm10: cache.activeForecast?.pm10 ?? null,
      avgNo2: cache.activeForecast?.no2 ?? null,
      avgO3: cache.activeForecast?.o3 ?? null,
      avgCo: cache.activeForecast?.co ?? null,
      avgAqi: cache.activeForecast?.usAqi ?? null,
      peakAqi: cache.activeForecast?.usAqi ?? null,
      avgVentilationM3Min:
        pollutionSummary.avgVeLMin !== null ? round(pollutionSummary.avgVeLMin / 1000, 4) : null,
      totalInhaledDoseUg: pollutionSummary.inhaledDoseUg,
      avgPowerWatts: effortSummary.avgRiderPowerWatts,
      maxPowerWatts: effortSummary.peakRiderPowerWatts,
      estimatedEnergyWh: round((effortSummary.totalWorkKj + effortSummary.components.motorAssistKj) / 3.6, 1),
      estimatedKcal: effortSummary.energyKcal,
      safetyScore: safetySummary.avgScore,
      minSafetyScore: safetySummary.minScore,
      avgShadeFraction: thermalSummary.avgShadeFraction,
      avgHeadwindMps: thermalSummary.avgHeadwindMps,
      avgTemperatureC: thermalSummary.avgTemperatureC,
      protectedLaneRatio: round(safetySummary.wayTypeBreakdownPct.dedicatedCycleway / 100, 2),
      pavedRatio: round(safetySummary.surfaceBreakdownPct.smoothPaved / 100, 2),
      litRatio: round(safetySummary.lightingBreakdownPct.lit / 100, 2),
      intersectionCount: safetySummary.intersections.length,
      trafficSignalCount: routeNodes.filter((n) => n.trafficSignals).length,
      trafficExposure: round(safetySummary.wayTypeBreakdownPct.primaryTrunk / 100, 2),
    },
    normalizedScores: {
      speed: round(speedNorm, 3),
      cleanAir: round(cleanAirNorm, 3),
      safety: round(safetyNorm, 3),
      lowClimbing: round(lowClimbNorm, 3),
      surfaceQuality: round(surfaceNorm, 3),
      trafficAvoidance: round(trafficNorm, 3),
      shade: round(shadeNorm, 3),
      composite: round(composite, 3),
    },
    segments,
    elevationProfile,
    explanation,
    confidence: confidenceRes.breakdown,
    computedAt: new Date().toISOString(),
    computeDurationMs: 0,
    cacheKey: `${graph.cityId}:${entry.primaryProfileId}:${entry.edgeIndices.length}:${Math.round(effortSummary.totalDistanceM)}`,
  };

  return {
    route: computedRoute,
    edgeIds: routeEdges.map((e) => e.id),
    matchedProfiles: [...entry.matchedProfiles],
    winnerBadges: [],
    dominatedByIds: [],
    paretoRank: 1,
    sharedEdgeIds: [],
    uniqueEdgeRatio: 1,
    problematicSegment,
    whySelected: [],
    effortSummary,
    pollutionSummary,
    safetySummary,
    thermalSummary,
    constraintRelaxedWarning: entry.constraintRelaxedWarning,
    engineMode: 'local-graph',
  };
}

/* -------------------------------------------------------------------------- */
/*  Shared Edges, Deltas vs Fastest & Deterministic whySelected[] Bullets     */
/* -------------------------------------------------------------------------- */

function populateExplainability(
  alternatives: RoutedAlternative[],
  fastestRouteId: string | null,
): string[] {
  if (alternatives.length === 0) return [];

  // Shared edge IDs common across ALL alternatives
  const firstSet = new Set(alternatives[0]!.edgeIds);
  const sharedEdgeIds: string[] = [];
  if (alternatives.length > 1) {
    for (const eid of firstSet) {
      if (alternatives.every((a) => a.edgeIds.includes(eid))) {
        sharedEdgeIds.push(eid);
      }
    }
  }
  const sharedSet = new Set(sharedEdgeIds);
  const fastestAlt = alternatives.find((a) => a.route.id === fastestRouteId) ?? alternatives[0]!;

  for (const alt of alternatives) {
    alt.sharedEdgeIds = sharedEdgeIds;
    const uniqueCount = alt.edgeIds.filter((eid) => !sharedSet.has(eid)).length;
    alt.uniqueEdgeRatio =
      alt.edgeIds.length > 0 ? round(uniqueCount / alt.edgeIds.length, 2) : 0;

    const delta = compareEffortVsPollution(
      {
        distanceM: alt.effortSummary.totalDistanceM,
        durationS: alt.effortSummary.totalDurationS,
        totalAscentM: alt.effortSummary.totalAscentM,
        totalWorkKj: alt.effortSummary.totalWorkKj,
        inhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
      },
      {
        distanceM: fastestAlt.effortSummary.totalDistanceM,
        durationS: fastestAlt.effortSummary.totalDurationS,
        totalAscentM: fastestAlt.effortSummary.totalAscentM,
        totalWorkKj: fastestAlt.effortSummary.totalWorkKj,
        inhaledDoseUg: fastestAlt.pollutionSummary.inhaledDoseUg,
      },
    );

    const safetyDelta = round(
      alt.safetySummary.avgScore - fastestAlt.safetySummary.avgScore,
      1,
    );
    const shadeDeltaPct = round(
      (alt.thermalSummary.avgShadeFraction - fastestAlt.thermalSummary.avgShadeFraction) * 100,
      1,
    );

    alt.route.explanation.vsFastest = {
      durationDeltaS: delta.durationDeltaS,
      distanceDeltaM: delta.distanceDeltaM,
      inhaledDoseDeltaPct: delta.inhaledDoseDeltaPct,
      pm25DeltaPct: delta.dosePerKmDeltaPct,
      elevationGainDeltaM: delta.ascentDeltaM,
      safetyScoreDelta: safetyDelta,
      shadeDeltaPct,
    };

    const bullets: string[] = [];
    const cwPct = alt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway;
    const cwKm = (alt.effortSummary.totalDistanceM * (cwPct / 100)) / 1000;
    if (cwPct >= 5) {
      bullets.push(`${cwKm.toFixed(2)} km on dedicated cycleway (${cwPct.toFixed(0)}% of route)`);
    } else {
      const calmPct =
        alt.safetySummary.wayTypeBreakdownPct.residential +
        alt.safetySummary.wayTypeBreakdownPct.sharedPath;
      bullets.push(`${calmPct.toFixed(0)}% on calm residential or shared paths`);
    }

    if (alt.route.id !== fastestAlt.route.id) {
      const minDelta = delta.durationDeltaS / 60;
      const parts: string[] = [`${minDelta >= 0 ? '+' : ''}${minDelta.toFixed(1)} min vs fastest`];
      if (delta.inhaledDoseDeltaPct !== null && Math.abs(delta.inhaledDoseDeltaPct) >= 1) {
        parts.push(
          `${delta.inhaledDoseDeltaPct > 0 ? '+' : ''}${delta.inhaledDoseDeltaPct.toFixed(0)}% est. inhaled PM2.5`,
        );
      }
      bullets.push(parts.join(', '));
    } else {
      bullets.push(
        `Fastest travel time (${Math.round(alt.effortSummary.totalDurationS / 60)} min, ${alt.effortSummary.avgRiderPowerWatts.toFixed(0)} W avg)`,
      );
    }

    if (alt.safetySummary.complexJunctionCount > 0) {
      bullets.push(
        `${alt.safetySummary.complexJunctionCount} complex junction${
          alt.safetySummary.complexJunctionCount === 1 ? '' : 's'
        } identified`,
      );
    }

    if ((alt.safetySummary.dismountCount ?? 0) > 0) {
      bullets.push(
        `${alt.safetySummary.dismountCount} dismount segment(s) (${Math.round(
          alt.safetySummary.dismountDistanceM ?? 0,
        )} m at ~4.5 km/h walk speed)`,
      );
    }

    if (alt.effortSummary.totalAscentM > 0) {
      bullets.push(
        `${alt.effortSummary.totalAscentM.toFixed(0)} m climb (${alt.effortSummary.climbDifficultyLabel}, difficulty ${alt.effortSummary.difficultyScore}/10)`,
      );
    }

    if (alt.winnerBadges.length > 0) {
      bullets.push(`Best on: ${alt.winnerBadges.join(', ')}`);
    }

    alt.whySelected = bullets;
    alt.route.explanation.strengths = bullets;
  }

  return sharedEdgeIds;
}

/* -------------------------------------------------------------------------- */
/*  Main Suite Orchestrator                                                   */
/* -------------------------------------------------------------------------- */

export interface ComputeRoutingSuiteParams {
  requestId?: string;
  graph: IndexedRoutingGraph;
  origin: { lat: number; lon: number; label?: string };
  destination: { lat: number; lon: number; label?: string };
  viaWaypoints?: Array<{ lat: number; lon: number; label?: string }>;
  hourly: EnvHourlyPoint[];
  stationsResult?: StationLookupResult | null;
  riderConfig: RiderConfig;
  departureMs: number;
  activeHazards?: HazardReport[];
  customWeights?: ObjectiveWeights;
  constraints?: RoutingHardConstraints;
  envProvenance?: 'modelled' | 'cached' | 'unknown';
}

export function computeRoutingSuite(params: ComputeRoutingSuiteParams): RoutingSuiteResult {
  const tStart = nowMs();
  const { graph, origin, destination, viaWaypoints, riderConfig, departureMs, hourly } = params;
  const notices: string[] = [];

  // 1. Snap strictly inside largest SCC
  const originSnap = snapToNearestRoutableNode(graph, origin.lat, origin.lon);
  const destSnap = snapToNearestRoutableNode(graph, destination.lat, destination.lon);
  const viaSnaps = (viaWaypoints ?? []).map((vp) =>
    snapToNearestRoutableNode(graph, vp.lat, vp.lon),
  );

  if (originSnap.outsideBboxWarning || destSnap.outsideBboxWarning) {
    notices.push(
      `One or more points fall near/outside the ${CITIES[graph.cityId].name} corridor bbox and were snapped to the nearest routable street.`,
    );
  }

  const tPreStart = nowMs();
  const cache = precomputeEdgeContext(graph, {
    hourly,
    stationsResult: params.stationsResult,
    riderConfig,
    departureMs,
    activeHazards: params.activeHazards,
    constraints: params.constraints,
  });
  const precomputeTimeMs = round(nowMs() - tPreStart, 1);

  if (!cache.hasPm25) {
    notices.push('PM2.5 baseline unavailable — pollution excluded from Pareto dominance.');
  }

  const waypointNodeIndices = [
    originSnap.nodeIndex,
    ...viaSnaps.map((v) => v.nodeIndex),
    destSnap.nodeIndex,
  ];
  const isEbike = riderConfig.bikeType === 'ebike' && (riderConfig.ebikeAssist?.enabled ?? true);

  const candidates = generateCandidatePaths({
    graph,
    cache,
    waypointNodeIndices,
    customWeights: params.customWeights,
    isEbike,
  });

  const waypoints: Waypoint[] = [
    {
      id: 'orig',
      label: origin.label ?? 'Origin',
      lat: originSnap.lat,
      lng: originSnap.lon,
      role: 'origin',
      source: 'preset',
    },
    ...(viaSnaps.map((vs, idx) => ({
      id: `via_${idx}`,
      label: viaWaypoints?.[idx]?.label ?? `Stop ${idx + 1}`,
      lat: vs.lat,
      lng: vs.lon,
      role: 'via' as const,
      source: 'preset' as const,
    }))),
    {
      id: 'dest',
      label: destination.label ?? 'Destination',
      lat: destSnap.lat,
      lng: destSnap.lon,
      role: 'destination',
      source: 'preset',
    },
  ];

  const alternatives: RoutedAlternative[] = candidates.map((entry, idx) =>
    evaluateCandidateRoute({
      id: `rt_${entry.primaryProfileId}_${idx}`,
      graph,
      cache,
      entry,
      riderConfig,
      departureMs,
      hourly,
      stationsResult: params.stationsResult,
      activeHazards: params.activeHazards,
      envProvenance: params.envProvenance,
      waypoints,
    }),
  );

  const { paretoFrontierIds, dominatedIds, fastestRouteId } = applyParetoFrontier(alternatives);
  const sharedEdgeIds = populateExplainability(alternatives, fastestRouteId);

  const maxDismount = Math.max(0, ...alternatives.map((a) => a.safetySummary.dismountCount ?? 0));
  if (maxDismount > 0) {
    notices.push(
      `Includes ${maxDismount} bicycle=dismount segment(s) modeled at ~4.5 km/h walking speed.`,
    );
  }

  const constraintWarning =
    alternatives.find((a) => a.constraintRelaxedWarning)?.constraintRelaxedWarning ?? null;
  if (constraintWarning) notices.push(constraintWarning);

  // Order Pareto frontier first, then by composite score descending
  alternatives.sort((a, b) => {
    if (a.paretoRank !== b.paretoRank) return a.paretoRank - b.paretoRank;
    return b.route.normalizedScores.composite - a.route.normalizedScores.composite;
  });

  const computeTimeMs = round(nowMs() - tStart, 1);

  return {
    requestId: params.requestId ?? `req_${Date.now()}`,
    cityId: graph.cityId,
    engineMode: 'local-graph',
    originSnap,
    destinationSnap: destSnap,
    alternatives,
    paretoFrontierIds,
    dominatedIds,
    sharedEdgeIds,
    fastestRouteId,
    constraintRelaxedWarning: constraintWarning,
    precomputeTimeMs,
    computeTimeMs,
    accessDiagnostics: graph.accessDiagnostics,
    notices,
  };
}

/* -------------------------------------------------------------------------- */
/*  Round-Trip Suite Helper                                                   */
/* -------------------------------------------------------------------------- */

export function computeRoundTripSuite(params: {
  graph: IndexedRoutingGraph;
  origin: { lat: number; lon: number; label?: string };
  targetDistanceM: number;
  weights: ObjectiveWeights;
  headingBiasDeg?: number;
  hourly: EnvHourlyPoint[];
  stationsResult?: StationLookupResult | null;
  riderConfig: RiderConfig;
  departureMs: number;
  activeHazards?: HazardReport[];
  envProvenance?: 'modelled' | 'cached' | 'unknown';
}): RoundTripResult {
  const t0 = nowMs();
  const originSnap = snapToNearestRoutableNode(params.graph, params.origin.lat, params.origin.lon);
  const cache = precomputeEdgeContext(params.graph, {
    hourly: params.hourly,
    stationsResult: params.stationsResult,
    riderConfig: params.riderConfig,
    departureMs: params.departureMs,
    activeHazards: params.activeHazards,
  });

  const isEbike =
    params.riderConfig.bikeType === 'ebike' && (params.riderConfig.ebikeAssist?.enabled ?? true);

  const loop = generateRoundTripPath({
    graph: params.graph,
    cache,
    originIdx: originSnap.nodeIndex,
    targetDistanceM: params.targetDistanceM,
    weights: params.weights,
    headingBiasDeg: params.headingBiasDeg,
    isEbike,
  });

  if (!loop.found) {
    return {
      feasible: false,
      alternative: null,
      targetDistanceM: params.targetDistanceM,
      achievedDistanceM: 0,
      overlapRatio: 1,
      outboundHubId: null,
      note: loop.note,
      computeTimeMs: round(nowMs() - t0, 1),
    };
  }

  const alt = evaluateCandidateRoute({
    id: `loop_${Date.now()}`,
    graph: params.graph,
    cache,
    entry: {
      edgeIndices: loop.edgeIndices,
      nodeIndices: loop.nodeIndices,
      totalCost: 0,
      matchedProfiles: ['balanced'],
      primaryProfileId: 'balanced',
      weightsUsed: params.weights,
      constraintRelaxedWarning: null,
    },
    riderConfig: params.riderConfig,
    departureMs: params.departureMs,
    hourly: params.hourly,
    stationsResult: params.stationsResult,
    activeHazards: params.activeHazards,
    envProvenance: params.envProvenance,
    waypoints: [
      {
        id: 'loop_orig',
        label: params.origin.label ?? 'Loop Start/Finish',
        lat: originSnap.lat,
        lng: originSnap.lon,
        role: 'origin',
        source: 'preset',
      },
    ],
  });
  alt.route.isParetoOptimal = true;
  alt.route.label = `Round-Trip Loop (${(loop.achievedDistanceM / 1000).toFixed(1)} km)`;
  alt.whySelected = [
    loop.note,
    `${alt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway.toFixed(0)}% dedicated cycleway`,
    `${alt.effortSummary.totalAscentM.toFixed(0)} m climb`,
  ];

  return {
    feasible: true,
    alternative: alt,
    targetDistanceM: params.targetDistanceM,
    achievedDistanceM: loop.achievedDistanceM,
    overlapRatio: loop.overlapRatio,
    outboundHubId: loop.outboundHubId,
    note: loop.note,
    computeTimeMs: round(nowMs() - t0, 1),
  };
}

/* -------------------------------------------------------------------------- */
/*  Smart Detour Calculator                                                   */
/* -------------------------------------------------------------------------- */

export function computeSmartDetour(params: {
  graph: IndexedRoutingGraph;
  referenceAlternative: RoutedAlternative;
  blockedEdgeId: string;
  hourly: EnvHourlyPoint[];
  stationsResult?: StationLookupResult | null;
  riderConfig: RiderConfig;
  departureMs: number;
  activeHazards?: HazardReport[];
  envProvenance?: 'modelled' | 'cached' | 'unknown';
}): SmartDetourResult {
  const { graph, referenceAlternative, blockedEdgeId } = params;
  const blocked = graph.edgeById.get(blockedEdgeId);
  if (!blocked) {
    return {
      feasible: false,
      detourAlternative: null,
      avoidedEdgeId: blockedEdgeId,
      deltaDistanceM: null,
      deltaDurationS: null,
      deltaInhaledDoseUg: null,
      deltaSafetyScore: null,
      note: `Edge ${blockedEdgeId} not found in graph.`,
    };
  }

  // Block both directions between the same node pair so detour truly avoids that street segment
  const excluded = new Set<number>([blocked.index]);
  for (const e of graph.edges) {
    if (e.fromIdx === blocked.toIdx && e.toIdx === blocked.fromIdx) {
      excluded.add(e.index);
    }
  }

  const orig = referenceAlternative.route.waypoints[0];
  const dest =
    referenceAlternative.route.waypoints[referenceAlternative.route.waypoints.length - 1];
  if (!orig || !dest) {
    return {
      feasible: false,
      detourAlternative: null,
      avoidedEdgeId: blockedEdgeId,
      deltaDistanceM: null,
      deltaDurationS: null,
      deltaInhaledDoseUg: null,
      deltaSafetyScore: null,
      note: 'Missing origin/destination waypoints on reference route.',
    };
  }

  const origSnap = snapToNearestRoutableNode(graph, orig.lat, orig.lng);
  const destSnap = snapToNearestRoutableNode(graph, dest.lat, dest.lng);

  const cache = precomputeEdgeContext(graph, {
    hourly: params.hourly,
    stationsResult: params.stationsResult,
    riderConfig: params.riderConfig,
    departureMs: params.departureMs,
    activeHazards: params.activeHazards,
  });

  const path = findPathAStar(
    graph,
    cache,
    origSnap.nodeIndex,
    destSnap.nodeIndex,
    referenceAlternative.route.weightsUsed,
    {
      excludedEdgeIndices: excluded,
      allowSoftRelax: false,
    },
  );

  if (!path.found) {
    return {
      feasible: false,
      detourAlternative: null,
      avoidedEdgeId: blockedEdgeId,
      deltaDistanceM: null,
      deltaDurationS: null,
      deltaInhaledDoseUg: null,
      deltaSafetyScore: null,
      note: `No feasible detour avoids ${blocked.raw.name ?? blockedEdgeId} without isolating destination.`,
    };
  }

  const detourAlt = evaluateCandidateRoute({
    id: `detour_${blockedEdgeId}`,
    graph,
    cache,
    entry: {
      edgeIndices: path.edgeIndices,
      nodeIndices: path.nodeIndices,
      totalCost: path.totalCost,
      matchedProfiles: [referenceAlternative.route.profileId],
      primaryProfileId: referenceAlternative.route.profileId,
      weightsUsed: referenceAlternative.route.weightsUsed,
      constraintRelaxedWarning: null,
    },
    riderConfig: params.riderConfig,
    departureMs: params.departureMs,
    hourly: params.hourly,
    stationsResult: params.stationsResult,
    activeHazards: params.activeHazards,
    envProvenance: params.envProvenance,
    waypoints: referenceAlternative.route.waypoints,
  });
  detourAlt.route.label = `Detour (avoids ${blocked.raw.name ?? blockedEdgeId})`;

  const dDist = round(
    detourAlt.effortSummary.totalDistanceM - referenceAlternative.effortSummary.totalDistanceM,
    1,
  );
  const dDur = round(
    detourAlt.effortSummary.totalDurationS - referenceAlternative.effortSummary.totalDurationS,
    1,
  );
  const dDose =
    detourAlt.pollutionSummary.inhaledDoseUg !== null &&
    referenceAlternative.pollutionSummary.inhaledDoseUg !== null
      ? round(
          detourAlt.pollutionSummary.inhaledDoseUg -
            referenceAlternative.pollutionSummary.inhaledDoseUg,
          2,
        )
      : null;
  const dSafety = round(
    detourAlt.safetySummary.avgScore - referenceAlternative.safetySummary.avgScore,
    1,
  );

  detourAlt.whySelected = [
    `Avoids ${blocked.raw.name ?? blockedEdgeId}`,
    `${dDist >= 0 ? '+' : ''}${Math.round(dDist)} m, ${dDur >= 0 ? '+' : ''}${(dDur / 60).toFixed(1)} min vs original`,
    `Safety ${dSafety >= 0 ? '+' : ''}${dSafety.toFixed(1)} pts`,
  ];

  return {
    feasible: true,
    detourAlternative: detourAlt,
    avoidedEdgeId: blockedEdgeId,
    deltaDistanceM: dDist,
    deltaDurationS: dDur,
    deltaInhaledDoseUg: dDose,
    deltaSafetyScore: dSafety,
    note: `Rerouted around ${blocked.raw.name ?? blockedEdgeId} (${dDist >= 0 ? '+' : ''}${Math.round(
      dDist,
    )} m, ${dDur >= 0 ? '+' : ''}${(dDur / 60).toFixed(1)} min).`,
  };
}
