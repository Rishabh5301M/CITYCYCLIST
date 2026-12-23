/**
 * CityCyclist — Standards-Compliant GeoJSON FeatureCollection Exporter
 *
 * Exports the main route LineString (with full provenance & multi-objective
 * properties) plus Point features for origin, waypoints, destination, complex
 * junctions (C3), and any flagged problematic segment.
 */

import type {
  GeoCoordinate,
  ProblematicSegmentInfo,
  RouteIntersectionAnalysis,
  RouteProfileId,
} from '@/types/citycyclist';

export interface GeoJsonPointInput {
  lon: number;
  lat: number;
  role: 'origin' | 'destination' | 'waypoint';
  label: string;
  index?: number;
}

export interface GeoJsonExportInput {
  name: string;
  cityId: string;
  profileId: RouteProfileId | string;
  coordinates: GeoCoordinate[];
  elevationsM?: Array<number | null>;
  distanceM: number;
  durationS: number;
  totalAscentM: number;
  avgPm25UgM3: number | null;
  inhaledDoseUg: number | null;
  inhaledDoseUncertainty?: {
    low: number | null;
    mid: number | null;
    high: number | null;
  } | null;
  safetyScore: number | null;
  difficultyScore?: number | null;
  avgShadeFraction?: number | null;
  wayTypeBreakdownPct?: Record<string, number> | null;
  confidenceScore?: number | null;
  provenance: string;
  assumptions?: string[];
  points?: GeoJsonPointInput[];
  intersections?: RouteIntersectionAnalysis[];
  problematicSegment?: ProblematicSegmentInfo | null;
  problematicSegmentCoord?: GeoCoordinate | null;
  exportedAtIso?: string;
}

export interface CityCyclistGeoJsonFeature {
  type: 'Feature';
  geometry:
    | {
        type: 'LineString';
        coordinates: Array<[number, number] | [number, number, number]>;
      }
    | {
        type: 'Point';
        coordinates: [number, number];
      };
  properties: Record<string, unknown>;
}

export interface CityCyclistGeoJsonCollection {
  type: 'FeatureCollection';
  name: string;
  features: CityCyclistGeoJsonFeature[];
}

export function buildGeoJsonCollection(
  input: GeoJsonExportInput,
): CityCyclistGeoJsonCollection {
  const exportedAt = input.exportedAtIso ?? new Date().toISOString();
  const lineCoords: Array<[number, number] | [number, number, number]> = input.coordinates.map(
    ([lon, lat], idx) => {
      const ele = input.elevationsM?.[idx];
      if (typeof ele === 'number' && Number.isFinite(ele)) {
        return [Number(lon.toFixed(6)), Number(lat.toFixed(6)), Number(ele.toFixed(1))];
      }
      return [Number(lon.toFixed(6)), Number(lat.toFixed(6))];
    },
  );

  const features: CityCyclistGeoJsonFeature[] = [
    {
      type: 'Feature',
      geometry: {
        type: 'LineString',
        coordinates: lineCoords,
      },
      properties: {
        featureType: 'route',
        name: input.name,
        cityId: input.cityId,
        profileId: input.profileId,
        distanceM: Number(input.distanceM.toFixed(1)),
        durationS: Number(input.durationS.toFixed(1)),
        totalAscentM: Number(input.totalAscentM.toFixed(1)),
        avgPm25UgM3: input.avgPm25UgM3,
        inhaledDoseUg: input.inhaledDoseUg,
        inhaledDoseUncertainty: input.inhaledDoseUncertainty ?? null,
        safetyScore: input.safetyScore,
        difficultyScore: input.difficultyScore ?? null,
        shadePct:
          input.avgShadeFraction !== null && input.avgShadeFraction !== undefined
            ? Math.round(input.avgShadeFraction * 100)
            : null,
        wayTypeBreakdownPct: input.wayTypeBreakdownPct ?? null,
        confidenceScore: input.confidenceScore ?? null,
        provenance: input.provenance,
        assumptions: input.assumptions ?? [
          'CAMS regional PM2.5 grid resolution (~45 km).',
          'Open-Meteo GLO-90 elevation (~90 m, smoothed onto ~200 m grid).',
          'Estimated safety suitability score is not a validated crash probability.',
        ],
        attribution:
          'OpenStreetMap (ODbL), Open-Meteo (Weather, CAMS AQ, GLO-90 Elevation), OpenAQ v3.',
        exportedAt,
      },
    },
  ];

  for (const pt of input.points ?? []) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(pt.lon.toFixed(6)), Number(pt.lat.toFixed(6))],
      },
      properties: {
        featureType: pt.role,
        label: pt.label,
        ...(pt.index !== undefined ? { index: pt.index } : {}),
      },
    });
  }

  for (const j of input.intersections ?? []) {
    if (!Number.isFinite(j.lat) || !Number.isFinite(j.lon)) continue;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(j.lon.toFixed(6)), Number(j.lat.toFixed(6))],
      },
      properties: {
        featureType: 'complex_junction',
        nodeId: j.nodeId,
        severity: j.severity,
        degree: j.degree,
        turnAngleDeg: j.turnAngleDeg,
        crossing: j.crossing,
        trafficSignals: j.trafficSignals,
        reasons: j.reasons,
      },
    });
  }

  if (input.problematicSegment && input.problematicSegmentCoord) {
    const [lon, lat] = input.problematicSegmentCoord;
    features.push({
      type: 'Feature',
      geometry: {
        type: 'Point',
        coordinates: [Number(lon.toFixed(6)), Number(lat.toFixed(6))],
      },
      properties: {
        featureType: 'problematic_segment',
        edgeId: input.problematicSegment.edgeId,
        roadName: input.problematicSegment.roadName,
        category: input.problematicSegment.category,
        reason: input.problematicSegment.reason,
        severityScore: input.problematicSegment.severityScore,
      },
    });
  }

  return {
    type: 'FeatureCollection',
    name: input.name,
    features,
  };
}
