/**
 * CityCyclist — Module C: Cycling Infrastructure & Safety Engine
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Evaluates C1 edge suitability (0–100), C3 intersection complexity intelligence,
 * and route-level safety/infrastructure aggregations.
 *
 * Caveat: Always outputs an estimated suitability score — NOT a validated crash probability.
 */

import {
  hazardSeverityLevel,
  isHazardActive,
  matchHazardsToEdge,
} from '@/lib/persistence/hazard-utils';
import { classifyEdgeAccess } from '@/lib/routing/access';
import { createSourceMeta } from '@/lib/utils';
import type {
  EdgeSafetyResult,
  HazardReport,
  IntersectionSeverity,
  RouteIntersectionAnalysis,
  RouteSafetySummary,
  SafetyEdgeInput,
  SafetyEvaluationContext,
} from '@/types/citycyclist';

export const SAFETY_CAVEAT =
  'Estimated route suitability score — not a validated crash probability.';

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 1): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

const HIGHWAY_RANK: Record<string, number> = {
  cycleway: 0,
  path: 0,
  footway: 0,
  pedestrian: 0,
  living_street: 1,
  residential: 1,
  service: 1,
  track: 1,
  unclassified: 2,
  tertiary: 3,
  tertiary_link: 3,
  secondary: 4,
  secondary_link: 4,
  primary: 5,
  primary_link: 5,
  trunk: 6,
  trunk_link: 6,
  motorway: 7,
  motorway_link: 7,
};

const HIGHWAY_BASE_ROAD_SCORE: Record<string, number> = {
  cycleway: 96,
  living_street: 92,
  pedestrian: 88,
  path: 86,
  footway: 78,
  residential: 84,
  service: 80,
  track: 72,
  unclassified: 70,
  tertiary: 62,
  tertiary_link: 58,
  secondary: 46,
  secondary_link: 42,
  primary: 30,
  primary_link: 28,
  trunk: 16,
  trunk_link: 16,
  motorway: 5,
  motorway_link: 5,
};

const SMOOTH_SURFACES = new Set(['asphalt', 'paved', 'concrete', 'concrete:plates']);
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

function isDedicatedCycleway(edge: SafetyEdgeInput): boolean {
  const hw = edge.highway.toLowerCase();
  if (hw === 'cycleway') return true;
  const cw = (edge.cycleway ?? '').toLowerCase();
  return cw.includes('track') || cw.includes('separate');
}

/* -------------------------------------------------------------------------- */
/*  C1 Edge Suitability Score (0–100)                                         */
/* -------------------------------------------------------------------------- */

/**
 * Evaluates a single directed edge:
 *   score = clamp(0, 100, w1 * I + w2 * L + w3 * R - w4 * H)
 */
export function evaluateEdgeSafety(
  edge: SafetyEdgeInput,
  context: SafetyEvaluationContext,
): EdgeSafetyResult {
  const wI = context.weights?.infra ?? 0.4;
  const wL = context.weights?.lighting ?? 0.18;
  const wR = context.weights?.road ?? 0.42;
  const wH = context.weights?.hazard ?? 1.0;

  const hw = edge.highway.toLowerCase();
  const cw = (edge.cycleway ?? '').toLowerCase();
  const surface = edge.surface ? edge.surface.toLowerCase() : null;
  const unknownFields: string[] = [];
  const warnings: string[] = [];

  const accessClassification = classifyEdgeAccess({
    highway: edge.highway,
    access: edge.access,
    bicycle: edge.bicycle,
    cycleway: edge.cycleway,
    foot: edge.foot,
    construction: edge.construction,
    sharedPath: edge.sharedPath,
    stairs: edge.stairs,
  });

  if (accessClassification.status === 'excluded') {
    const reasonLabel =
      accessClassification.reason === 'construction_closed'
        ? 'Non-routable: construction or road closure.'
        : accessClassification.reason === 'bicycle_no'
          ? 'Non-routable: cycling prohibited (bicycle=no).'
          : accessClassification.reason === 'footway_unpermitted'
            ? 'Non-routable: pedestrian/footway without bicycle permission.'
            : 'Non-routable: restricted access (access=private/no).';
    return {
      edgeId: edge.id,
      score: 0,
      infraScore: 0,
      lightingScore: 0,
      roadScore: 0,
      hazardPenalty: 100,
      completenessRatio: 0,
      unknownFields,
      matchedHazardIds: [],
      isNightOrDusk: context.isNightOrDusk,
      warnings: [reasonLabel],
      accessClassification,
      caveat: SAFETY_CAVEAT,
      provenance: 'estimated',
    };
  }

  if (accessClassification.isDismount) {
    warnings.push('Dismount required (bicycle=dismount — walking speed ~4.5 km/h).');
  }

  // 1. Infrastructure score (I: 0..100)
  let infraScore = 30;
  let infraMapped = false;
  if (hw === 'cycleway' || cw.includes('track') || cw.includes('separate')) {
    infraScore = 96;
    infraMapped = true;
  } else if (cw.includes('lane')) {
    infraScore = 72;
    infraMapped = true;
  } else if (cw.includes('shared') || cw.includes('designated')) {
    infraScore = 54;
    infraMapped = true;
  } else if (edge.sharedPath || hw === 'pedestrian' || hw === 'path' || hw === 'footway') {
    infraScore = 60;
    infraMapped = true;
  } else if (hw === 'living_street' || hw === 'residential') {
    infraScore = 58;
    // Residential streets commonly omit explicit cycleway=no
    if (edge.cycleway === null || edge.cycleway === undefined) {
      unknownFields.push('cycleway');
    } else {
      infraMapped = true;
    }
  } else {
    infraScore = 24;
    if (edge.cycleway === null || edge.cycleway === undefined) {
      unknownFields.push('cycleway');
    } else {
      infraMapped = true;
    }
  }

  // 2. Lighting & visibility score (L: 0..100) — dynamic penalty at dusk/night
  let lightingScore: number;
  let litMapped = false;
  if (edge.lit === true) {
    litMapped = true;
    lightingScore = context.isNightOrDusk ? 95 : 80;
  } else if (edge.lit === false) {
    litMapped = true;
    lightingScore = context.isNightOrDusk ? 12 : 62;
    if (context.isNightOrDusk) {
      warnings.push('Unlit segment during dusk/night hours.');
    }
  } else {
    unknownFields.push('lit');
    // Keep neutral — never fabricate lit or unlit status
    lightingScore = context.isNightOrDusk ? 52 : 66;
  }

  // 3. Road class, speed, width & surface score (R: 0..100)
  let roadScore = HIGHWAY_BASE_ROAD_SCORE[hw] ?? 55;
  let maxspeedMapped = false;
  if (edge.maxspeedKph !== null && edge.maxspeedKph !== undefined && Number.isFinite(edge.maxspeedKph)) {
    maxspeedMapped = true;
    if (edge.maxspeedKph <= 30) roadScore += 10;
    else if (edge.maxspeedKph <= 40) roadScore += 4;
    else if (edge.maxspeedKph >= 60 && !isDedicatedCycleway(edge)) roadScore -= 18;
    else if (edge.maxspeedKph >= 50 && !isDedicatedCycleway(edge)) roadScore -= 10;
  } else {
    unknownFields.push('maxspeed');
  }

  if (edge.widthM !== null && edge.widthM !== undefined && Number.isFinite(edge.widthM)) {
    if (edge.widthM >= 3.0) roadScore += 6;
    else if (edge.widthM < 1.5) roadScore -= 10;
  }

  let surfaceMapped = false;
  if (surface && surface !== 'unknown') {
    surfaceMapped = true;
    if (SMOOTH_SURFACES.has(surface)) {
      roadScore += 6;
    } else if (surface === 'paving_stones' || surface === 'compacted') {
      roadScore -= 4;
    } else if (ROUGH_SURFACES.has(surface)) {
      roadScore -= 16;
      warnings.push(`Rough/unpaved surface (${surface}).`);
    }
  } else {
    unknownFields.push('surface');
  }

  if (edge.access === 'private' || edge.access === 'no') {
    roadScore -= 20;
    warnings.push(`Restricted access (${edge.access}).`);
  }

  roadScore = clamp(roadScore, 0, 100);

  // 4. Hazard penalty (H >= 0)
  let hazardPenalty = 0;
  if (edge.stairs) {
    hazardPenalty += 32;
    warnings.push('Stairs require dismounting.');
  }
  if (edge.access === 'construction' || hw === 'construction') {
    hazardPenalty += 24;
    warnings.push('Mapped construction corridor.');
  }
  const rank = HIGHWAY_RANK[hw] ?? 2;
  if (rank >= 5 && !isDedicatedCycleway(edge)) {
    const highSpeedBonus =
      edge.maxspeedKph !== null && edge.maxspeedKph !== undefined && edge.maxspeedKph >= 60
        ? 10
        : 0;
    hazardPenalty += 12 + highSpeedBonus;
    warnings.push('High-traffic arterial without separated cycleway.');
  }

  // Match active, non-expired C4 HazardReports when coordinates are available
  const matchedHazardIds: string[] = [];
  if (
    context.activeHazards &&
    context.activeHazards.length > 0 &&
    edge.fromLat !== undefined &&
    edge.fromLon !== undefined &&
    edge.toLat !== undefined &&
    edge.toLon !== undefined
  ) {
    const activeOnly = context.activeHazards.filter((h) => isHazardActive(h));
    const matches = matchHazardsToEdge(
      { lat: edge.fromLat, lon: edge.fromLon },
      { lat: edge.toLat, lon: edge.toLon },
      activeOnly,
      context.hazardMatchRadiusM ?? 25,
    );
    for (const h of matches) {
      matchedHazardIds.push(h.id);
      const sev = hazardSeverityLevel(h.severity);
      const penalty =
        h.type === 'closure'
          ? 45
          : h.type === 'construction' || h.type === 'waterlogging'
            ? sev * 10
            : sev * 7;
      hazardPenalty += penalty;
      warnings.push(`Active hazard: ${h.title} (${h.severity}).`);
    }
  }

  if (accessClassification.isDismount) {
    hazardPenalty += 12;
  }

  hazardPenalty = clamp(hazardPenalty, 0, 75);

  // Mapped completeness across the 4 key OSM safety tags
  const mappedCount =
    (infraMapped ? 1 : 0) +
    (litMapped ? 1 : 0) +
    (surfaceMapped ? 1 : 0) +
    (maxspeedMapped ? 1 : 0);
  const completenessRatio = round(mappedCount / 4, 2);

  const score = round(
    clamp(wI * infraScore + wL * lightingScore + wR * roadScore - wH * hazardPenalty, 0, 100),
    1,
  );

  return {
    edgeId: edge.id,
    score,
    infraScore: round(infraScore, 1),
    lightingScore: round(lightingScore, 1),
    roadScore: round(roadScore, 1),
    hazardPenalty: round(hazardPenalty, 1),
    completenessRatio,
    unknownFields,
    matchedHazardIds,
    isNightOrDusk: context.isNightOrDusk,
    warnings,
    accessClassification,
    caveat: SAFETY_CAVEAT,
    provenance: 'estimated',
  };
}

/* -------------------------------------------------------------------------- */
/*  C3 Intersection Complexity Intelligence                                   */
/* -------------------------------------------------------------------------- */

/** Shortest signed turn angle magnitude in degrees [0, 180]. */
export function computeTurnAngleDeg(inBearingDeg: number, outBearingDeg: number): number {
  const diff = Math.abs(outBearingDeg - inBearingDeg) % 360;
  return round(diff > 180 ? 360 - diff : diff, 1);
}

function describeTurnDirection(inBearingDeg: number, outBearingDeg: number): 'left' | 'right' {
  const delta = ((outBearingDeg - inBearingDeg) + 360) % 360;
  return delta > 0 && delta < 180 ? 'right' : 'left';
}

export interface RouteNodeForAnalysis {
  id: string;
  lat: number;
  lon: number;
  degree: number;
  crossing: boolean;
  trafficSignals: boolean;
}

export interface RouteEdgeForAnalysis {
  highway: string;
  cycleway?: string | null;
  bearingDeg: number;
}

/**
 * Analyzes intermediate junctions along an ordered route path for complexity triggers:
 * multi-way junctions, hierarchy jumps, unprotected arterial entries, sharp turns,
 * and cycleway continuity loss.
 */
export function analyzeRouteIntersections(
  nodes: RouteNodeForAnalysis[],
  edges: RouteEdgeForAnalysis[],
): RouteIntersectionAnalysis[] {
  const results: RouteIntersectionAnalysis[] = [];
  if (nodes.length < 3 || edges.length < 2) return results;

  for (let i = 1; i < nodes.length - 1; i++) {
    const node = nodes[i];
    const inEdge = edges[i - 1];
    const outEdge = edges[i];
    if (!node || !inEdge || !outEdge) continue;

    const reasons: string[] = [];
    let severityPoints = 0;

    // 1. Multi-way junction
    if (node.degree >= 5) {
      reasons.push(`${node.degree}-way junction`);
      severityPoints += 2;
    } else if (node.degree >= 4) {
      reasons.push(`${node.degree}-way junction`);
      severityPoints += 1;
    }

    // 2. Road hierarchy jump (e.g. residential/cycleway entering primary/trunk)
    const inRank = HIGHWAY_RANK[inEdge.highway.toLowerCase()] ?? 2;
    const outRank = HIGHWAY_RANK[outEdge.highway.toLowerCase()] ?? 2;
    if (outRank >= 5 && inRank <= 2) {
      reasons.push(`Joins ${outEdge.highway.toLowerCase()} arterial`);
      severityPoints += 2;
    } else if (outRank - inRank >= 2 && outRank >= 4) {
      reasons.push(`Steps up to ${outEdge.highway.toLowerCase()} road`);
      severityPoints += 1;
    }

    // 3. Unprotected junction on arterial
    if (node.degree >= 3 && outRank >= 4 && !node.trafficSignals && !node.crossing) {
      reasons.push('No mapped crossing or signal');
      severityPoints += 2;
    }

    // 4. Sharp turn angle (> 45°)
    const turnAngle = computeTurnAngleDeg(inEdge.bearingDeg, outEdge.bearingDeg);
    if (turnAngle > 45) {
      const dir = describeTurnDirection(inEdge.bearingDeg, outEdge.bearingDeg);
      reasons.push(`Sharp ${dir} turn (${Math.round(turnAngle)}°)`);
      severityPoints += turnAngle >= 75 ? 1 : 0;
    }

    // 5. Loss of cycleway continuity
    const inHasCycleway =
      inEdge.highway.toLowerCase() === 'cycleway' ||
      (inEdge.cycleway ?? '').toLowerCase().includes('track') ||
      (inEdge.cycleway ?? '').toLowerCase().includes('lane');
    const outHasCycleway =
      outEdge.highway.toLowerCase() === 'cycleway' ||
      (outEdge.cycleway ?? '').toLowerCase().includes('track') ||
      (outEdge.cycleway ?? '').toLowerCase().includes('lane');
    if (inHasCycleway && !outHasCycleway && outRank >= 3) {
      reasons.push('Dedicated cycleway ends onto mixed traffic');
      severityPoints += 1;
    }

    if (reasons.length === 0) continue;

    const severity: IntersectionSeverity =
      severityPoints >= 4 ? 'high' : severityPoints >= 2 ? 'moderate' : 'low';

    results.push({
      nodeId: node.id,
      nodeIndex: i,
      lat: node.lat,
      lon: node.lon,
      degree: node.degree,
      crossing: node.crossing,
      trafficSignals: node.trafficSignals,
      turnAngleDeg: turnAngle,
      incomingHighway: inEdge.highway,
      outgoingHighway: outEdge.highway,
      severity,
      reasons,
    });
  }

  return results;
}

/* -------------------------------------------------------------------------- */
/*  Route-Level Safety Aggregator                                             */
/* -------------------------------------------------------------------------- */

export function evaluateRouteSafety(params: {
  edges: SafetyEdgeInput[];
  context: SafetyEvaluationContext;
  routeNodes?: RouteNodeForAnalysis[];
  routeEdgesForTurns?: RouteEdgeForAnalysis[];
}): RouteSafetySummary {
  const { edges, context } = params;

  let totalDist = 0;
  let weightedScore = 0;
  let minScore = Infinity;
  let maxScore = -Infinity;
  let worstEdgeId: string | null = null;
  let worstEdgeName: string | null = null;
  let minCompleteness = Infinity;
  let completenessWeighted = 0;
  let dismountCount = 0;
  let dismountDistanceM = 0;
  const uniqueHazards = new Set<string>();

  const wayDist = {
    dedicatedCycleway: 0,
    sharedPath: 0,
    residential: 0,
    tertiarySecondary: 0,
    primaryTrunk: 0,
    unknown: 0,
  };
  const surfaceDist = {
    smoothPaved: 0,
    roughOrUnpaved: 0,
    unknown: 0,
  };
  const litDist = {
    lit: 0,
    unlit: 0,
    unknown: 0,
  };

  for (const edge of edges) {
    const dist = Math.max(1, edge.distanceM ?? 1);
    const res = evaluateEdgeSafety(edge, context);

    totalDist += dist;
    weightedScore += res.score * dist;
    completenessWeighted += res.completenessRatio * dist;
    if (res.completenessRatio < minCompleteness) minCompleteness = res.completenessRatio;
    if (res.score < minScore) {
      minScore = res.score;
      worstEdgeId = edge.id;
      worstEdgeName = edge.name ?? null;
    }
    if (res.score > maxScore) maxScore = res.score;
    for (const hid of res.matchedHazardIds) uniqueHazards.add(hid);
    if (res.accessClassification?.isDismount) {
      dismountCount += 1;
      dismountDistanceM += dist;
    }

    // Way-type bucket
    const hw = edge.highway.toLowerCase();
    if (isDedicatedCycleway(edge)) wayDist.dedicatedCycleway += dist;
    else if (edge.sharedPath || hw === 'pedestrian' || hw === 'path' || hw === 'footway')
      wayDist.sharedPath += dist;
    else if (hw === 'residential' || hw === 'living_street' || hw === 'service')
      wayDist.residential += dist;
    else if (
      hw === 'tertiary' ||
      hw === 'tertiary_link' ||
      hw === 'secondary' ||
      hw === 'secondary_link' ||
      hw === 'unclassified'
    )
      wayDist.tertiarySecondary += dist;
    else if (
      hw === 'primary' ||
      hw === 'primary_link' ||
      hw === 'trunk' ||
      hw === 'trunk_link' ||
      hw === 'motorway'
    )
      wayDist.primaryTrunk += dist;
    else wayDist.unknown += dist;

    // Surface bucket
    const surf = edge.surface ? edge.surface.toLowerCase() : null;
    if (!surf || surf === 'unknown') surfaceDist.unknown += dist;
    else if (SMOOTH_SURFACES.has(surf)) surfaceDist.smoothPaved += dist;
    else surfaceDist.roughOrUnpaved += dist;

    // Lighting bucket
    if (edge.lit === true) litDist.lit += dist;
    else if (edge.lit === false) litDist.unlit += dist;
    else litDist.unknown += dist;
  }

  const pct = (v: number) => (totalDist > 0 ? round((v / totalDist) * 100, 1) : 0);

  const intersections =
    params.routeNodes && params.routeEdgesForTurns
      ? analyzeRouteIntersections(params.routeNodes, params.routeEdgesForTurns)
      : [];

  return {
    avgScore: totalDist > 0 ? round(weightedScore / totalDist, 1) : 0,
    minScore: Number.isFinite(minScore) ? minScore : 0,
    maxScore: Number.isFinite(maxScore) ? maxScore : 0,
    worstEdgeId,
    worstEdgeName,
    totalDistanceM: round(totalDist, 1),
    wayTypeBreakdownPct: {
      dedicatedCycleway: pct(wayDist.dedicatedCycleway),
      sharedPath: pct(wayDist.sharedPath),
      residential: pct(wayDist.residential),
      tertiarySecondary: pct(wayDist.tertiarySecondary),
      primaryTrunk: pct(wayDist.primaryTrunk),
      unknown: pct(wayDist.unknown),
    },
    surfaceBreakdownPct: {
      smoothPaved: pct(surfaceDist.smoothPaved),
      roughOrUnpaved: pct(surfaceDist.roughOrUnpaved),
      unknown: pct(surfaceDist.unknown),
    },
    lightingBreakdownPct: {
      lit: pct(litDist.lit),
      unlit: pct(litDist.unlit),
      unknown: pct(litDist.unknown),
    },
    complexJunctionCount: intersections.length,
    highSeverityJunctionCount: intersections.filter((x) => x.severity === 'high').length,
    minCompletenessRatio: Number.isFinite(minCompleteness) ? minCompleteness : 0,
    avgCompletenessRatio: totalDist > 0 ? round(completenessWeighted / totalDist, 2) : 0,
    matchedHazardCount: uniqueHazards.size,
    dismountCount,
    dismountDistanceM: round(dismountDistanceM, 1),
    caveat: SAFETY_CAVEAT,
    provenance: 'estimated',
    intersections,
    meta: createSourceMeta({
      provenance: 'estimated',
      source: 'OSM Infrastructure & Safety Heuristic',
      freshnessSeconds: 0,
      note: SAFETY_CAVEAT,
    }),
  };
}
