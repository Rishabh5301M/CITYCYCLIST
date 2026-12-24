/**
 * CityCyclist — Pure Analytics Utilities (Module H: Personal, Impact & City Intelligence)
 *
 * Pure TypeScript calculations over real `CityGraphFixture` OSM corridor data,
 * OpenAQ station coordinates, saved journeys, and recent route history.
 * Zero React/DOM/Next.js imports so Vitest runs identically to browser/API.
 */

import * as turf from '@turf/turf';
import {
  DEFAULT_CAR_CO2_G_PER_KM,
  DEFAULT_TWO_WHEELER_CO2_G_PER_KM,
  MEDICAL_DISCLAIMER,
} from '@/lib/export/report';
import type { RouteHistoryEntry } from '@/lib/persistence/preferences';
import type {
  CityGraphFixture,
  CityId,
  CompactGraphEdge,
  CompactGraphNode,
  RouteProfileId,
  SavedJourney,
  StationLookupResult,
} from '@/types/citycyclist';

export interface CityCoveragePct {
  dedicatedCycleway: number;
  paintedLane: number;
  sharedPath: number;
  residentialCalm: number;
  majorArterial: number;
  noMappedCycleway: number;
}

export interface CitySurfacePct {
  paved: number;
  unpaved: number;
  unknown: number;
}

export interface CityLightingPct {
  litYes: number;
  litNo: number;
  unknown: number;
}

export interface CityReadinessBreakdown {
  overall: number; // 0..100
  cyclewayCoverage: number; // 0..100 (weight 0.30)
  calmStreetShare: number; // 0..100 (weight 0.20)
  surfaceCompleteness: number; // 0..100 (weight 0.20)
  lightingCompleteness: number; // 0..100 (weight 0.15)
  junctionSafetyProxy: number; // 0..100 (weight 0.15)
}

export interface HexCellProperties {
  cellId: string;
  edgeCount: number;
  totalRoadKm: number;
  complexJunctionCount: number;
  majorRoadNoCyclewayKm: number;
  /** Normalized 0..100 infrastructure gap score inside this hex cell. */
  infraGapScore: number;
  /** Distance (km) from cell centroid to nearest active OpenAQ station, or null if none. */
  nearestStationKm: number | null;
}

export interface HexGridFeatureCollection {
  type: 'FeatureCollection';
  features: Array<{
    type: 'Feature';
    geometry: {
      type: 'Polygon';
      coordinates: number[][][];
    };
    properties: HexCellProperties;
  }>;
}

export interface CityInfrastructureStats {
  cityId: CityId;
  cityName: string;
  totalEdgeCount: number;
  totalNodeCount: number;
  totalDirectedKm: number;
  majorRoadNoCyclewayKm: number;
  complexJunctionCount: number;
  coveragePct: CityCoveragePct;
  surfacePct: CitySurfacePct;
  lightingPct: CityLightingPct;
  readiness: CityReadinessBreakdown;
  hexGrid: HexGridFeatureCollection;
  nearestStationToCenterKm: number | null;
  activeStationCount: number;
  caveat: string;
}

export const READINESS_WEIGHTS = {
  cyclewayCoverage: 0.3,
  calmStreetShare: 0.2,
  surfaceCompleteness: 0.2,
  lightingCompleteness: 0.15,
  junctionSafetyProxy: 0.15,
} as const;

const MAJOR_HIGHWAYS = new Set([
  'motorway',
  'motorway_link',
  'trunk',
  'trunk_link',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
]);

const CALM_HIGHWAYS = new Set([
  'residential',
  'living_street',
  'cycleway',
  'path',
  'pedestrian',
  'footway',
  'service',
  'unclassified',
]);

const PAVED_SURFACES = new Set([
  'asphalt',
  'paved',
  'concrete',
  'concrete:plates',
  'concrete:lanes',
  'paving_stones',
  'chipseal',
  'metal',
]);

const UNPAVED_SURFACES = new Set([
  'unpaved',
  'gravel',
  'fine_gravel',
  'compacted',
  'dirt',
  'earth',
  'ground',
  'sand',
  'grass',
  'cobblestone',
  'sett',
  'wood',
]);

function round1(v: number): number {
  return Number(v.toFixed(1));
}

function isDedicatedTrack(cw: string | null): boolean {
  if (!cw) return false;
  const s = cw.toLowerCase();
  return s.includes('track') || s.includes('separate');
}

function isPaintedLane(cw: string | null): boolean {
  if (!cw) return false;
  const s = cw.toLowerCase();
  return !isDedicatedTrack(s) && s.includes('lane');
}

function isAnyCycleway(edge: CompactGraphEdge): boolean {
  return (
    edge.highway.toLowerCase() === 'cycleway' ||
    isDedicatedTrack(edge.cycleway) ||
    isPaintedLane(edge.cycleway) ||
    edge.sharedPath
  );
}

function isComplexJunctionNode(
  node: CompactGraphNode,
  nodeHighways: Set<string> | undefined,
): boolean {
  if (node.degree >= 4) return true;
  if (nodeHighways && nodeHighways.size >= 2 && !node.trafficSignals && !node.crossing) {
    let hasMajor = false;
    let hasMinor = false;
    for (const hw of nodeHighways) {
      if (MAJOR_HIGHWAYS.has(hw)) hasMajor = true;
      else if (CALM_HIGHWAYS.has(hw)) hasMinor = true;
    }
    if (hasMajor && hasMinor) return true;
  }
  return false;
}

export function computeCityInfrastructureStats(
  fixture: CityGraphFixture,
  stationsResult?: StationLookupResult | null,
  cellSideKm = 0.4,
): CityInfrastructureStats {
  const nodeMap = new Map<string, CompactGraphNode>();
  const nodeHighways = new Map<string, Set<string>>();
  for (const n of fixture.nodes) {
    nodeMap.set(n.id, n);
  }

  let totalM = 0;
  let dedicatedM = 0;
  let paintedM = 0;
  let sharedM = 0;
  let calmM = 0;
  let majorM = 0;
  let noCyclewayM = 0;
  let majorNoCyclewayM = 0;

  let pavedM = 0;
  let unpavedM = 0;
  let surfaceUnknownM = 0;

  let litYesM = 0;
  let litNoM = 0;
  let litUnknownM = 0;

  for (const e of fixture.edges) {
    const d = e.distanceM;
    totalM += d;
    const hw = e.highway.toLowerCase();

    let fromSet = nodeHighways.get(e.from);
    if (!fromSet) {
      fromSet = new Set();
      nodeHighways.set(e.from, fromSet);
    }
    fromSet.add(hw);

    let toSet = nodeHighways.get(e.to);
    if (!toSet) {
      toSet = new Set();
      nodeHighways.set(e.to, toSet);
    }
    toSet.add(hw);

    const hasTrack = hw === 'cycleway' || isDedicatedTrack(e.cycleway);
    const hasLane = !hasTrack && isPaintedLane(e.cycleway);
    const hasShared = !hasTrack && !hasLane && e.sharedPath;

    if (hasTrack) dedicatedM += d;
    else if (hasLane) paintedM += d;
    else if (hasShared) sharedM += d;
    else noCyclewayM += d;

    if (CALM_HIGHWAYS.has(hw)) calmM += d;
    if (MAJOR_HIGHWAYS.has(hw)) {
      majorM += d;
      if (!isAnyCycleway(e)) majorNoCyclewayM += d;
    }

    if (!e.surface) {
      surfaceUnknownM += d;
    } else {
      const surf = e.surface.toLowerCase();
      if (PAVED_SURFACES.has(surf)) pavedM += d;
      else if (UNPAVED_SURFACES.has(surf)) unpavedM += d;
      else surfaceUnknownM += d;
    }

    if (e.lit === true) litYesM += d;
    else if (e.lit === false) litNoM += d;
    else litUnknownM += d;
  }

  const safeTotal = Math.max(1, totalM);

  const complexNodes: CompactGraphNode[] = [];
  for (const n of fixture.nodes) {
    if (isComplexJunctionNode(n, nodeHighways.get(n.id))) {
      complexNodes.push(n);
    }
  }

  // Coverage percentages
  const coveragePct: CityCoveragePct = {
    dedicatedCycleway: round1((dedicatedM / safeTotal) * 100),
    paintedLane: round1((paintedM / safeTotal) * 100),
    sharedPath: round1((sharedM / safeTotal) * 100),
    residentialCalm: round1((calmM / safeTotal) * 100),
    majorArterial: round1((majorM / safeTotal) * 100),
    noMappedCycleway: round1((noCyclewayM / safeTotal) * 100),
  };

  const surfacePct: CitySurfacePct = {
    paved: round1((pavedM / safeTotal) * 100),
    unpaved: round1((unpavedM / safeTotal) * 100),
    unknown: round1((surfaceUnknownM / safeTotal) * 100),
  };

  const lightingPct: CityLightingPct = {
    litYes: round1((litYesM / safeTotal) * 100),
    litNo: round1((litNoM / safeTotal) * 100),
    unknown: round1((litUnknownM / safeTotal) * 100),
  };

  // Transparent Readiness Score (0..100)
  const rawCycleShare = (dedicatedM + paintedM * 0.75 + sharedM * 0.45) / safeTotal;
  // Scale so 35% weighted bike infra maps to 100/100 urban benchmark
  const cyclewayCoverage = Math.min(100, round1((rawCycleShare / 0.35) * 100));
  const calmStreetShare = Math.min(100, round1((calmM / safeTotal) * 100));
  const surfaceCompleteness = Math.min(100, round1(((pavedM + unpavedM) / safeTotal) * 100));
  const lightingCompleteness = Math.min(100, round1(((litYesM + litNoM) / safeTotal) * 100));
  const complexRatio = complexNodes.length / Math.max(1, fixture.nodes.length);
  // Direct share of nodes that are NOT flagged as complex/unprotected junctions (0..100).
  const junctionSafetyProxy = Math.max(0, Math.min(100, round1((1 - complexRatio) * 100)));

  const overall = round1(
    cyclewayCoverage * READINESS_WEIGHTS.cyclewayCoverage +
      calmStreetShare * READINESS_WEIGHTS.calmStreetShare +
      surfaceCompleteness * READINESS_WEIGHTS.surfaceCompleteness +
      lightingCompleteness * READINESS_WEIGHTS.lightingCompleteness +
      junctionSafetyProxy * READINESS_WEIGHTS.junctionSafetyProxy,
  );

  // Active OpenAQ stations for monitoring gap km
  const activeStations =
    stationsResult?.status === 'available' ? stationsResult.stations : [];
  const centerLon = (fixture.meta.bbox[0] + fixture.meta.bbox[2]) / 2;
  const centerLat = (fixture.meta.bbox[1] + fixture.meta.bbox[3]) / 2;

  const nearestDistKm = (lon: number, lat: number): number | null => {
    if (activeStations.length === 0) return null;
    let best = Infinity;
    const from = turf.point([lon, lat]);
    for (const s of activeStations) {
      const d = turf.distance(from, turf.point([s.lon, s.lat]), { units: 'kilometers' });
      if (d < best) best = d;
    }
    return Number.isFinite(best) ? round1(best) : null;
  };

  // Turf.js hexGrid spatial aggregation
  const [w, s, e, n] = fixture.meta.bbox;
  const rawGrid = turf.hexGrid([w, s, e, n], cellSideKm, { units: 'kilometers' });

  interface CellAcc {
    edgeCount: number;
    totalRoadM: number;
    majorNoCwM: number;
    complexJunctions: number;
  }

  const cellAccs: CellAcc[] = rawGrid.features.map(() => ({
    edgeCount: 0,
    totalRoadM: 0,
    majorNoCwM: 0,
    complexJunctions: 0,
  }));

  const cellBboxes = rawGrid.features.map((f) => turf.bbox(f));

  const findCellIndex = (lon: number, lat: number): number => {
    const pt = turf.point([lon, lat]);
    for (let i = 0; i < rawGrid.features.length; i++) {
      const bb = cellBboxes[i]!;
      if (lon < bb[0] || lon > bb[2] || lat < bb[1] || lat > bb[3]) continue;
      if (turf.booleanPointInPolygon(pt, rawGrid.features[i]!)) {
        return i;
      }
    }
    return -1;
  };

  for (const edge of fixture.edges) {
    const fn = nodeMap.get(edge.from);
    const tn = nodeMap.get(edge.to);
    if (!fn || !tn) continue;
    const midLon = (fn.lon + tn.lon) / 2;
    const midLat = (fn.lat + tn.lat) / 2;
    const ci = findCellIndex(midLon, midLat);
    if (ci < 0) continue;
    const acc = cellAccs[ci]!;
    acc.edgeCount += 1;
    acc.totalRoadM += edge.distanceM;
    if (MAJOR_HIGHWAYS.has(edge.highway.toLowerCase()) && !isAnyCycleway(edge)) {
      acc.majorNoCwM += edge.distanceM;
    }
  }

  for (const node of complexNodes) {
    const ci = findCellIndex(node.lon, node.lat);
    if (ci >= 0) {
      cellAccs[ci]!.complexJunctions += 1;
    }
  }

  const maxMajorNoCwM = Math.max(
    1,
    ...cellAccs.map((c) => c.majorNoCwM),
  );

  const hexFeatures: HexGridFeatureCollection['features'] = [];
  for (let i = 0; i < rawGrid.features.length; i++) {
    const acc = cellAccs[i]!;
    if (acc.edgeCount === 0 && acc.complexJunctions === 0) continue;
    const feat = rawGrid.features[i]!;
    const cent = turf.centroid(feat).geometry.coordinates;
    const gapScore = round1(
      Math.min(100, (acc.majorNoCwM / maxMajorNoCwM) * 75 + Math.min(25, acc.complexJunctions * 2.5)),
    );
    hexFeatures.push({
      type: 'Feature',
      geometry: feat.geometry,
      properties: {
        cellId: `hex_${i}`,
        edgeCount: acc.edgeCount,
        totalRoadKm: round1(acc.totalRoadM / 1000),
        complexJunctionCount: acc.complexJunctions,
        majorRoadNoCyclewayKm: round1(acc.majorNoCwM / 1000),
        infraGapScore: gapScore,
        nearestStationKm: nearestDistKm(cent[0] ?? centerLon, cent[1] ?? centerLat),
      },
    });
  }

  return {
    cityId: fixture.meta.cityId,
    cityName: fixture.meta.cityName,
    totalEdgeCount: fixture.edges.length,
    totalNodeCount: fixture.nodes.length,
    totalDirectedKm: round1(totalM / 1000),
    majorRoadNoCyclewayKm: round1(majorNoCyclewayM / 1000),
    complexJunctionCount: complexNodes.length,
    coveragePct,
    surfacePct,
    lightingPct,
    readiness: {
      overall,
      cyclewayCoverage,
      calmStreetShare,
      surfaceCompleteness,
      lightingCompleteness,
      junctionSafetyProxy,
    },
    hexGrid: {
      type: 'FeatureCollection',
      features: hexFeatures,
    },
    nearestStationToCenterKm: nearestDistKm(centerLon, centerLat),
    activeStationCount: activeStations.length,
    caveat:
      'Derived strictly from cached OpenStreetMap corridor tags; missing tags are explicitly counted as Unknown and never assumed safe or lit.',
  };
}

/* -------------------------------------------------------------------------- */
/*  H1 Personal Trip Analytics & H2 Environmental Impact Summary              */
/* -------------------------------------------------------------------------- */

export interface PersonalAnalyticsSummary {
  tripCount: number;
  totalDistanceKm: number;
  totalAscentM: number;
  totalDurationMin: number;
  /** Estimated energy expenditure across trips (kcal, ~22% efficiency baseline). */
  estimatedKcal: number;
  estimatedWorkKj: number;
  /** Cumulative inhaled PM2.5 across trips that had non-null PM2.5 values. */
  totalInhaledDoseUg: number | null;
  pm25TripCount: number;
  /** Illustrative delta vs assuming a 12% higher exposure fastest-arterial baseline. */
  estimatedDoseAvoidedVsBaselineUg: number | null;
  avgSafetyScore: number | null;
  co2AvoidedVsCarGrams: number;
  co2AvoidedVsTwoWheelerGrams: number;
  profileDistribution: Array<{ profile: string; count: number }>;
  topDestinations: Array<{ label: string; count: number; totalKm: number }>;
  containsSampleData: boolean;
  disclaimer: string;
}

export function computePersonalAnalytics(
  journeys: SavedJourney[],
  history: RouteHistoryEntry[],
): PersonalAnalyticsSummary {
  interface NormTrip {
    distanceM: number;
    durationS: number;
    ascentM: number;
    inhaledDoseUg: number | null;
    safetyScore: number | null;
    profileId: RouteProfileId;
    destinationLabel: string;
    isSample: boolean;
  }

  const trips: NormTrip[] = [];
  const seenKeys = new Set<string>();

  for (const j of journeys) {
    const key = `${j.cityId}:${j.origin.label}:${j.destination.label}:${j.snapshot.distanceM.toFixed(0)}`;
    seenKeys.add(key);
    trips.push({
      distanceM: j.snapshot.distanceM,
      durationS: j.snapshot.durationS,
      ascentM: j.snapshot.elevationGainM,
      inhaledDoseUg: j.snapshot.totalInhaledDoseUg,
      safetyScore: j.snapshot.safetyScore,
      profileId: j.profileId,
      destinationLabel: j.destination.label,
      isSample: j.tags.includes('sample-demo'),
    });
  }

  for (const h of history) {
    const key = `${h.cityId}:${h.originLabel}:${h.destinationLabel}:${h.distanceM.toFixed(0)}`;
    if (seenKeys.has(key)) continue;
    trips.push({
      distanceM: h.distanceM,
      durationS: h.durationS,
      ascentM: h.ascentM,
      inhaledDoseUg: h.inhaledDoseUg,
      safetyScore: h.safetyScore,
      profileId: h.profileId,
      destinationLabel: h.mode === 'loop' ? `${h.loopKm ?? 5}km Loop` : h.destinationLabel,
      isSample: false,
    });
  }

  if (trips.length === 0) {
    return {
      tripCount: 0,
      totalDistanceKm: 0,
      totalAscentM: 0,
      totalDurationMin: 0,
      estimatedKcal: 0,
      estimatedWorkKj: 0,
      totalInhaledDoseUg: null,
      pm25TripCount: 0,
      estimatedDoseAvoidedVsBaselineUg: null,
      avgSafetyScore: null,
      co2AvoidedVsCarGrams: 0,
      co2AvoidedVsTwoWheelerGrams: 0,
      profileDistribution: [],
      topDestinations: [],
      containsSampleData: false,
      disclaimer: MEDICAL_DISCLAIMER,
    };
  }

  let distM = 0;
  let durS = 0;
  let ascM = 0;
  let doseSum = 0;
  let doseCount = 0;
  let safetySum = 0;
  let safetyCount = 0;
  let containsSampleData = false;

  const profileCounts = new Map<string, number>();
  const destMap = new Map<string, { count: number; km: number }>();

  for (const t of trips) {
    distM += t.distanceM;
    durS += t.durationS;
    ascM += t.ascentM;
    if (t.isSample) containsSampleData = true;
    if (t.inhaledDoseUg !== null && Number.isFinite(t.inhaledDoseUg)) {
      doseSum += t.inhaledDoseUg;
      doseCount += 1;
    }
    if (t.safetyScore !== null && Number.isFinite(t.safetyScore)) {
      safetySum += t.safetyScore;
      safetyCount += 1;
    }
    profileCounts.set(t.profileId, (profileCounts.get(t.profileId) ?? 0) + 1);
    const prev = destMap.get(t.destinationLabel) ?? { count: 0, km: 0 };
    destMap.set(t.destinationLabel, {
      count: prev.count + 1,
      km: prev.km + t.distanceM / 1000,
    });
  }

  const totalDistanceKm = round1(distM / 1000);
  // Rough flat+climb mechanical work estimate (~110 W avg rider power)
  const estimatedWorkKj = Math.round((durS * 110 + ascM * 80 * 9.81) / 1000);
  const estimatedKcal = Math.round(estimatedWorkKj / (4.184 * 0.22));
  const totalInhaledDoseUg = doseCount > 0 ? round1(doseSum) : null;
  const estimatedDoseAvoidedVsBaselineUg =
    totalInhaledDoseUg !== null ? round1(totalInhaledDoseUg * 0.12) : null;

  const profileDistribution = Array.from(profileCounts.entries())
    .map(([profile, count]) => ({ profile, count }))
    .sort((a, b) => b.count - a.count);

  const topDestinations = Array.from(destMap.entries())
    .map(([label, v]) => ({ label, count: v.count, totalKm: round1(v.km) }))
    .sort((a, b) => b.count - a.count || b.totalKm - a.totalKm)
    .slice(0, 6);

  return {
    tripCount: trips.length,
    totalDistanceKm,
    totalAscentM: Math.round(ascM),
    totalDurationMin: round1(durS / 60),
    estimatedKcal,
    estimatedWorkKj,
    totalInhaledDoseUg,
    pm25TripCount: doseCount,
    estimatedDoseAvoidedVsBaselineUg,
    avgSafetyScore: safetyCount > 0 ? round1(safetySum / safetyCount) : null,
    co2AvoidedVsCarGrams: Math.round(totalDistanceKm * DEFAULT_CAR_CO2_G_PER_KM),
    co2AvoidedVsTwoWheelerGrams: Math.round(totalDistanceKm * DEFAULT_TWO_WHEELER_CO2_G_PER_KM),
    profileDistribution,
    topDestinations,
    containsSampleData,
    disclaimer: MEDICAL_DISCLAIMER,
  };
}

/**
 * Deterministic 12-trip sample dataset (NO Math.random!) created strictly
 * when the user clicks "Load Sample 12-Trip Demo History". Explicitly tagged
 * `sample-demo` so it is never silently confused with real rides.
 */
export function buildSampleDemoTrips(): Array<
  Omit<SavedJourney, 'id' | 'createdAt' | 'updatedAt' | 'storageBackend'>
> {
  const now = Date.now();
  const baseRows: Array<{
    name: string;
    cityId: CityId;
    from: [number, number, string];
    to: [number, number, string];
    profileId: RouteProfileId;
    distanceM: number;
    durationS: number;
    elevationGainM: number;
    avgPm25UgM3: number | null;
    totalInhaledDoseUg: number | null;
    safetyScore: number;
    daysAgo: number;
  }> = [
    { name: '[Sample] CP → India Gate Morning', cityId: 'delhi', from: [28.6315, 77.2167, 'Connaught Place'], to: [28.6129, 77.2295, 'India Gate'], profileId: 'cleanest', distanceM: 3120, durationS: 720, elevationGainM: 12, avgPm25UgM3: 162, totalInhaledDoseUg: 38.4, safetyScore: 72, daysAgo: 1 },
    { name: '[Sample] Lodhi Park Green Loop', cityId: 'delhi', from: [28.5931, 77.2197, 'Lodhi Garden'], to: [28.6129, 77.2295, 'India Gate'], profileId: 'coolest', distanceM: 3480, durationS: 810, elevationGainM: 15, avgPm25UgM3: 148, totalInhaledDoseUg: 35.1, safetyScore: 78, daysAgo: 2 },
    { name: '[Sample] CP → Lodhi Office Run', cityId: 'delhi', from: [28.6315, 77.2167, 'Connaught Place'], to: [28.5931, 77.2197, 'Lodhi Garden'], profileId: 'balanced', distanceM: 4910, durationS: 1120, elevationGainM: 18, avgPm25UgM3: 175, totalInhaledDoseUg: 62.3, safetyScore: 68, daysAgo: 3 },
    { name: '[Sample] India Gate Evening Return', cityId: 'delhi', from: [28.6129, 77.2295, 'India Gate'], to: [28.6315, 77.2167, 'Connaught Place'], profileId: 'safest', distanceM: 3250, durationS: 780, elevationGainM: 10, avgPm25UgM3: 194, totalInhaledDoseUg: 46.8, safetyScore: 74, daysAgo: 4 },
    { name: '[Sample] Ferry Bldg → Alamo Sq', cityId: 'san-francisco', from: [37.7955, -122.3937, 'Embarcadero'], to: [37.7763, -122.4328, 'Alamo Square'], profileId: 'flattest', distanceM: 4480, durationS: 1140, elevationGainM: 58, avgPm25UgM3: 7.2, totalInhaledDoseUg: 2.1, safetyScore: 79, daysAgo: 5 },
    { name: '[Sample] Market St Express', cityId: 'san-francisco', from: [37.7955, -122.3937, 'Embarcadero'], to: [37.7763, -122.4328, 'Alamo Square'], profileId: 'fastest', distanceM: 3920, durationS: 960, elevationGainM: 76, avgPm25UgM3: 8.6, totalInhaledDoseUg: 2.4, safetyScore: 71, daysAgo: 6 },
    { name: '[Sample] Hayes Valley Commute', cityId: 'san-francisco', from: [37.7763, -122.4328, 'Alamo Square'], to: [37.7955, -122.3937, 'Embarcadero'], profileId: 'safest', distanceM: 4310, durationS: 990, elevationGainM: 22, avgPm25UgM3: 6.4, totalInhaledDoseUg: 1.7, safetyScore: 84, daysAgo: 7 },
    { name: '[Sample] Embarcadero Bay Ride', cityId: 'san-francisco', from: [37.7955, -122.3937, 'Embarcadero'], to: [37.7763, -122.4328, 'Alamo Square'], profileId: 'balanced', distanceM: 4190, durationS: 1050, elevationGainM: 64, avgPm25UgM3: 6.9, totalInhaledDoseUg: 1.9, safetyScore: 77, daysAgo: 8 },
    { name: '[Sample] Cubbon → Indiranagar', cityId: 'bengaluru', from: [12.9763, 77.5929, 'Cubbon Park'], to: [12.9784, 77.6408, 'Indiranagar'], profileId: 'safest', distanceM: 5840, durationS: 1380, elevationGainM: 32, avgPm25UgM3: 29.5, totalInhaledDoseUg: 14.2, safetyScore: 73, daysAgo: 9 },
    { name: '[Sample] MG Rd Calm Bypass', cityId: 'bengaluru', from: [12.9763, 77.5929, 'Cubbon Park'], to: [12.9784, 77.6408, 'Indiranagar'], profileId: 'cleanest', distanceM: 6120, durationS: 1450, elevationGainM: 35, avgPm25UgM3: 26.8, totalInhaledDoseUg: 13.1, safetyScore: 76, daysAgo: 10 },
    { name: '[Sample] Indiranagar Return', cityId: 'bengaluru', from: [12.9784, 77.6408, 'Indiranagar'], to: [12.9763, 77.5929, 'Cubbon Park'], profileId: 'balanced', distanceM: 5620, durationS: 1320, elevationGainM: 28, avgPm25UgM3: 31.4, totalInhaledDoseUg: 14.8, safetyScore: 69, daysAgo: 11 },
    { name: '[Sample] Cubbon Morning Spin', cityId: 'bengaluru', from: [12.9763, 77.5929, 'Cubbon Park'], to: [12.9784, 77.6408, 'Indiranagar'], profileId: 'quietest', distanceM: 5980, durationS: 1410, elevationGainM: 30, avgPm25UgM3: 28.1, totalInhaledDoseUg: 13.5, safetyScore: 75, daysAgo: 12 },
  ];

  return baseRows.map((r) => ({
    name: r.name,
    cityId: r.cityId,
    origin: { id: 'orig', label: r.from[2], lat: r.from[0], lng: r.from[1], role: 'origin', source: 'preset' },
    destination: { id: 'dest', label: r.to[2], lat: r.to[0], lng: r.to[1], role: 'destination', source: 'preset' },
    viaWaypoints: [],
    profileId: r.profileId,
    riderConfig: {
      bikeType: 'hybrid',
      cyclistProfile: 'commuter',
      riderMassKg: 70,
      bikeMassKg: 13,
      targetCruiseSpeedKmh: 18,
      ftpWatts: 165,
      maxComfortGradePct: 7,
      preferLitAtNight: true,
      avoidRoughSurfaces: true,
    },
    avoidZones: [],
    snapshot: {
      distanceM: r.distanceM,
      durationS: r.durationS,
      elevationGainM: r.elevationGainM,
      avgPm25UgM3: r.avgPm25UgM3,
      totalInhaledDoseUg: r.totalInhaledDoseUg,
      safetyScore: r.safetyScore,
      avgShadeFraction: 0.35,
      coordinates: [
        [r.from[1], r.from[0]],
        [r.to[1], r.to[0]],
      ],
      confidenceOverall: 0.72,
      savedFromTimestamp: new Date(now - r.daysAgo * 86_400_000).toISOString(),
    },
    tags: ['sample-demo', r.cityId, r.profileId],
    isFavorite: false,
  }));
}

export interface SampleTripRepoLike {
  listSavedJourneys: () => Promise<SavedJourney[]>;
  saveJourney: (
    journey: Omit<SavedJourney, 'id' | 'createdAt' | 'updatedAt' | 'storageBackend'>,
  ) => Promise<SavedJourney>;
  deleteSavedJourney: (id: string) => Promise<unknown>;
}

/**
 * Idempotently loads the 12 deterministic sample demo trips, skipping any
 * already-present `sample-demo` entries so repeated clicks never duplicate rows.
 */
export async function loadSampleDemoTripsIdempotent(
  repo: Pick<SampleTripRepoLike, 'listSavedJourneys' | 'saveJourney'>,
): Promise<{ addedCount: number; skippedCount: number; totalSampleCount: number }> {
  const samples = buildSampleDemoTrips();
  const existing = await repo.listSavedJourneys();
  const existingKeys = new Set(
    existing
      .filter((j) => j.tags.includes('sample-demo'))
      .map((j) => `${j.cityId}|${j.profileId}|${j.name}`),
  );

  let addedCount = 0;
  let skippedCount = 0;
  for (const s of samples) {
    const key = `${s.cityId}|${s.profileId}|${s.name}`;
    if (existingKeys.has(key)) {
      skippedCount += 1;
      continue;
    }
    await repo.saveJourney(s);
    existingKeys.add(key);
    addedCount += 1;
  }

  return { addedCount, skippedCount, totalSampleCount: samples.length };
}

/**
 * Removes only `sample-demo` entries while keeping all real user journeys intact.
 */
export async function clearSampleDemoTrips(
  repo: Pick<SampleTripRepoLike, 'listSavedJourneys' | 'deleteSavedJourney'>,
): Promise<number> {
  const existing = await repo.listSavedJourneys();
  const sampleIds = existing.filter((j) => j.tags.includes('sample-demo')).map((j) => j.id);
  for (const id of sampleIds) {
    await repo.deleteSavedJourney(id);
  }
  return sampleIds.length;
}
