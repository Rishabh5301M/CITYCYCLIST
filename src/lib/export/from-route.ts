/**
 * Convenience adapters mapping live `RoutedAlternative` and `SavedJourney`
 * records into GPX, GeoJSON, and Trip Report export inputs.
 */

import { CITIES, ROUTE_PROFILES } from '@/lib/constants';
import type {
  DataProvenance,
  GeoCoordinate,
  RoutedAlternative,
  SavedJourney,
  StationLookupResult,
} from '@/types/citycyclist';
import { buildGeoJsonCollection, type GeoJsonExportInput } from './geojson';
import { buildGpxDocument, slugifyFilename } from './gpx';
import { buildTripReport } from './report';
import { openPrintableHtmlReport, triggerTextDownload } from './download';

interface LiveExportMeta {
  cityName: string;
  origin: { lat: number; lon: number; label: string };
  destination: { lat: number; lon: number; label: string };
  waypoints?: Array<{ lat: number; lon: number; label: string }>;
  departureIso: string;
  envProv: DataProvenance;
  stations: StationLookupResult | null;
}

function getAlignedElevations(alt: RoutedAlternative): Array<number | null> {
  const coords = alt.route.coordinates;
  const profile = alt.effortSummary.elevationProfile;
  if (profile.length === coords.length) {
    return profile.map((p) => p.smoothedEleM);
  }
  return coords.map(() => null);
}

function getProblematicCoord(alt: RoutedAlternative): GeoCoordinate | null {
  const ps = alt.problematicSegment;
  if (!ps) return null;
  const seg = alt.route.segments.find((s) => s.edgeId === ps.edgeId);
  if (!seg || seg.coordinates.length === 0) return null;
  return seg.coordinates[Math.floor(seg.coordinates.length / 2)] ?? null;
}

export function exportLiveRouteGpx(alt: RoutedAlternative, meta: LiveExportMeta): void {
  const name = `${meta.origin.label} to ${meta.destination.label} (${alt.route.label})`;
  const gpx = buildGpxDocument({
    name,
    description: `${meta.cityName} · ${(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km · ${(alt.effortSummary.totalDurationS / 60).toFixed(1)} min · ${alt.route.label}`,
    timeIso: meta.departureIso,
    coordinates: alt.route.coordinates,
    elevationsM: getAlignedElevations(alt),
    waypoints: [
      { lat: meta.origin.lat, lon: meta.origin.lon, name: meta.origin.label, sym: 'Flag, Green' },
      ...(meta.waypoints ?? []).map((w, idx) => ({
        lat: w.lat,
        lon: w.lon,
        name: w.label || `Stop ${idx + 1}`,
        sym: 'Flag, Blue',
      })),
      {
        lat: meta.destination.lat,
        lon: meta.destination.lon,
        name: meta.destination.label,
        sym: 'Flag, Red',
      },
    ],
  });
  triggerTextDownload(gpx, `${slugifyFilename(name)}.gpx`, 'application/gpx+xml;charset=utf-8');
}

export function exportLiveRouteGeoJson(alt: RoutedAlternative, meta: LiveExportMeta): void {
  const name = `${meta.origin.label} to ${meta.destination.label} (${alt.route.label})`;
  const payload: GeoJsonExportInput = {
    name,
    cityId: alt.route.cityId,
    profileId: alt.route.profileId,
    coordinates: alt.route.coordinates,
    elevationsM: getAlignedElevations(alt),
    distanceM: alt.effortSummary.totalDistanceM,
    durationS: alt.effortSummary.totalDurationS,
    totalAscentM: alt.effortSummary.totalAscentM,
    avgPm25UgM3: alt.pollutionSummary.avgPm25UgM3,
    inhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
    inhaledDoseUncertainty: alt.pollutionSummary.uncertainty,
    safetyScore: alt.safetySummary.avgScore,
    difficultyScore: alt.effortSummary.difficultyScore,
    avgShadeFraction: alt.thermalSummary.avgShadeFraction,
    wayTypeBreakdownPct: { ...alt.safetySummary.wayTypeBreakdownPct },
    confidenceScore: Math.round(alt.route.confidence.overall * 100),
    provenance: `OSM graph (cached), env (${meta.envProv}), OpenAQ (${alt.pollutionSummary.calibration.calibrationApplied ? 'measured' : 'unapplied'}), dose/safety/shade (estimated)`,
    points: [
      { lon: meta.origin.lon, lat: meta.origin.lat, role: 'origin', label: meta.origin.label },
      ...(meta.waypoints ?? []).map((w, i) => ({
        lon: w.lon,
        lat: w.lat,
        role: 'waypoint' as const,
        label: w.label,
        index: i + 1,
      })),
      {
        lon: meta.destination.lon,
        lat: meta.destination.lat,
        role: 'destination',
        label: meta.destination.label,
      },
    ],
    intersections: alt.safetySummary.intersections,
    problematicSegment: alt.problematicSegment,
    problematicSegmentCoord: getProblematicCoord(alt),
  };
  const collection = buildGeoJsonCollection(payload);
  triggerTextDownload(
    JSON.stringify(collection, null, 2),
    `${slugifyFilename(name)}.geojson`,
    'application/geo+json;charset=utf-8',
  );
}

export function exportLiveRouteReport(
  alt: RoutedAlternative,
  meta: LiveExportMeta,
  format: 'html' | 'markdown' | 'json' = 'html',
): void {
  const title = `${meta.origin.label} → ${meta.destination.label} (${alt.route.label})`;
  const openAqStatus =
    meta.stations?.status === 'available'
      ? `${meta.stations.stations.length} active measured station(s); calibration ${alt.pollutionSummary.calibration.calibrationApplied ? `applied (bias ${alt.pollutionSummary.calibration.biasRatio.toFixed(2)}×)` : 'not applied'}`
      : `Unavailable (${meta.stations?.reason ?? 'no key or upstream error'})`;

  const report = buildTripReport({
    title,
    cityName: meta.cityName,
    originLabel: meta.origin.label,
    destinationLabel: meta.destination.label,
    departureIso: meta.departureIso,
    profileLabel: alt.route.label,
    bikeType: alt.route.riderConfig.bikeType,
    cyclistProfile: alt.route.riderConfig.cyclistProfile,
    distanceM: alt.effortSummary.totalDistanceM,
    durationS: alt.effortSummary.totalDurationS,
    totalAscentM: alt.effortSummary.totalAscentM,
    totalDescentM: alt.effortSummary.totalDescentM,
    avgRiderPowerWatts: alt.effortSummary.avgRiderPowerWatts,
    avgMotorAssistWatts: alt.effortSummary.avgMotorAssistWatts,
    totalWorkKj: alt.effortSummary.totalWorkKj,
    energyKcal: alt.effortSummary.energyKcal,
    avgVeLMin: alt.pollutionSummary.avgVeLMin,
    avgPm25UgM3: alt.pollutionSummary.avgPm25UgM3,
    inhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
    uncertainty: alt.pollutionSummary.uncertainty,
    factorBreakdown: alt.pollutionSummary.factorBreakdown ?? null,
    surfaceConfidence: alt.effortSummary.surfaceConfidence ?? null,
    safetyScore: alt.safetySummary.avgScore,
    avgShadeFraction: alt.thermalSummary.avgShadeFraction,
    wayTypeBreakdownPct: alt.safetySummary.wayTypeBreakdownPct,
    surfaceBreakdownPct: alt.safetySummary.surfaceBreakdownPct,
    complexJunctionCount: alt.safetySummary.complexJunctionCount,
    highSeverityJunctionCount: alt.safetySummary.highSeverityJunctionCount,
    avgCompletenessRatio: alt.safetySummary.avgCompletenessRatio,
    confidenceOverall: alt.route.confidence.overall,
    provenanceSummary: `OSM graph (cached), weather/AQ (${meta.envProv}), dose/safety/shade (estimated)`,
    openAqStatus,
    vsFastest: alt.route.explanation.vsFastest
      ? {
          durationDeltaS: alt.route.explanation.vsFastest.durationDeltaS,
          distanceDeltaM: alt.route.explanation.vsFastest.distanceDeltaM,
          ascentDeltaM: alt.route.explanation.vsFastest.elevationGainDeltaM,
          inhaledDoseDeltaPct: alt.route.explanation.vsFastest.inhaledDoseDeltaPct,
          safetyDelta: alt.route.explanation.vsFastest.safetyScoreDelta,
          shadeDeltaPct: alt.route.explanation.vsFastest.shadeDeltaPct,
        }
      : null,
  });

  const slug = slugifyFilename(title);
  if (format === 'markdown') {
    triggerTextDownload(report.markdown, `${slug}-report.md`, 'text/markdown;charset=utf-8');
    return;
  }
  if (format === 'json') {
    triggerTextDownload(
      JSON.stringify(report.json, null, 2),
      `${slug}-report.json`,
      'application/json;charset=utf-8',
    );
    return;
  }
  openPrintableHtmlReport(report.html, `${slug}-report.html`);
}

export function exportSavedJourneyGpx(journey: SavedJourney): void {
  const gpx = buildGpxDocument({
    name: journey.name,
    description: `${CITIES[journey.cityId].name} · ${ROUTE_PROFILES[journey.profileId].label} · Saved snapshot`,
    timeIso: journey.snapshot.savedFromTimestamp,
    coordinates: journey.snapshot.coordinates,
    waypoints: [
      { lat: journey.origin.lat, lon: journey.origin.lng, name: journey.origin.label, sym: 'Flag, Green' },
      ...journey.viaWaypoints.map((w, i) => ({
        lat: w.lat,
        lon: w.lng,
        name: w.label || `Stop ${i + 1}`,
        sym: 'Flag, Blue',
      })),
      {
        lat: journey.destination.lat,
        lon: journey.destination.lng,
        name: journey.destination.label,
        sym: 'Flag, Red',
      },
    ],
  });
  triggerTextDownload(gpx, `${slugifyFilename(journey.name)}.gpx`, 'application/gpx+xml;charset=utf-8');
}

export function exportSavedJourneyGeoJson(journey: SavedJourney): void {
  const collection = buildGeoJsonCollection({
    name: journey.name,
    cityId: journey.cityId,
    profileId: journey.profileId,
    coordinates: journey.snapshot.coordinates,
    distanceM: journey.snapshot.distanceM,
    durationS: journey.snapshot.durationS,
    totalAscentM: journey.snapshot.elevationGainM,
    avgPm25UgM3: journey.snapshot.avgPm25UgM3,
    inhaledDoseUg: journey.snapshot.totalInhaledDoseUg,
    safetyScore: journey.snapshot.safetyScore,
    avgShadeFraction: journey.snapshot.avgShadeFraction,
    confidenceScore: Math.round(journey.snapshot.confidenceOverall * 100),
    provenance: 'Saved journey snapshot (cached OSM geometry + environmental estimates at save time)',
    points: [
      { lon: journey.origin.lng, lat: journey.origin.lat, role: 'origin', label: journey.origin.label },
      ...journey.viaWaypoints.map((w, i) => ({
        lon: w.lng,
        lat: w.lat,
        role: 'waypoint' as const,
        label: w.label,
        index: i + 1,
      })),
      {
        lon: journey.destination.lng,
        lat: journey.destination.lat,
        role: 'destination',
        label: journey.destination.label,
      },
    ],
  });
  triggerTextDownload(
    JSON.stringify(collection, null, 2),
    `${slugifyFilename(journey.name)}.geojson`,
    'application/geo+json;charset=utf-8',
  );
}

export function exportSavedJourneyReport(journey: SavedJourney): void {
  const report = buildTripReport({
    title: journey.name,
    cityName: CITIES[journey.cityId].name,
    originLabel: journey.origin.label,
    destinationLabel: journey.destination.label,
    departureIso: journey.snapshot.savedFromTimestamp,
    profileLabel: ROUTE_PROFILES[journey.profileId].label,
    bikeType: journey.riderConfig.bikeType,
    cyclistProfile: journey.riderConfig.cyclistProfile,
    distanceM: journey.snapshot.distanceM,
    durationS: journey.snapshot.durationS,
    totalAscentM: journey.snapshot.elevationGainM,
    avgPm25UgM3: journey.snapshot.avgPm25UgM3,
    inhaledDoseUg: journey.snapshot.totalInhaledDoseUg,
    safetyScore: journey.snapshot.safetyScore,
    avgShadeFraction: journey.snapshot.avgShadeFraction,
    confidenceOverall: journey.snapshot.confidenceOverall,
    provenanceSummary: 'Saved journey snapshot (captured locally from live/cached computation)',
    openAqStatus: 'Snapshot reflects station availability at save time.',
  });
  openPrintableHtmlReport(report.html, `${slugifyFilename(journey.name)}-report.html`);
}
