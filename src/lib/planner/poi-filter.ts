/**
 * CityCyclist — Module F: Pure POI Spatial Filter & Environmental Route Replay Interpolator
 *
 * Pure TypeScript using @turf/turf (zero React/DOM/Next.js imports).
 */

import distance from '@turf/distance';
import { lineString, point } from '@turf/helpers';
import pointToLineDistance from '@turf/point-to-line-distance';
import type {
  GeoCoordinate,
  POICategory,
  POIItem,
  RoutedAlternative,
} from '@/types/citycyclist';

export type PoiGroupId =
  | 'bike_infra'
  | 'essential'
  | 'support'
  | 'rest_stops'
  | 'transport'
  | 'emergency'
  | 'destinations';

export type PoiSpatialFilter = 'all' | '500m' | '1km' | 'along_route' | '5min';

export interface PoiGroupMeta {
  id: PoiGroupId;
  label: string;
  shortLabel: string;
  color: string;
  categories: POICategory[];
}

/**
 * Maps all 7 Module F groups cleanly onto real CityCyclist POICategory values.
 */
export const POI_GROUPS: PoiGroupMeta[] = [
  {
    id: 'bike_infra',
    label: 'Bicycle infrastructure',
    shortLabel: 'Bike infra',
    color: '#00E5FF',
    categories: ['bike_parking', 'repair_station', 'bikeshare_dock'],
  },
  {
    id: 'essential',
    label: 'Essential services',
    shortLabel: 'Water / WC',
    color: '#38BDF8',
    categories: ['drinking_water', 'restroom'],
  },
  {
    id: 'support',
    label: 'Cycling support',
    shortLabel: 'Bike shops',
    color: '#22C55E',
    categories: ['bike_shop', 'repair_station'],
  },
  {
    id: 'rest_stops',
    label: 'Rest stops',
    shortLabel: 'Parks / rest',
    color: '#14B8A6',
    categories: ['shade_park'],
  },
  {
    id: 'transport',
    label: 'Transport integration',
    shortLabel: 'Transit',
    color: '#A855F7',
    categories: ['transit_hub'],
  },
  {
    id: 'emergency',
    label: 'Emergency support',
    shortLabel: 'Medical',
    color: '#F43F5E',
    categories: ['medical'],
  },
  {
    id: 'destinations',
    label: 'Destinations',
    shortLabel: 'Destinations',
    color: '#F59E0B',
    categories: ['ev_charging'],
  },
];

export function getPoiGroupForCategory(category: POICategory): PoiGroupMeta {
  return (
    POI_GROUPS.find((g) => g.categories.includes(category)) ?? POI_GROUPS[0]!
  );
}

export interface FilteredPoi extends POIItem {
  groupId: PoiGroupId;
  color: string;
  computedDistanceM: number;
}

export function getSpatialFilterRadiusM(
  filter: PoiSpatialFilter,
  cruiseSpeedKmh = 19,
): number | null {
  if (filter === '500m') return 500;
  if (filter === '1km') return 1000;
  if (filter === 'along_route') return 100;
  if (filter === '5min') {
    const speedMps = Math.max(2.5, cruiseSpeedKmh / 3.6);
    return Math.round(speedMps * 300); // 5 minutes cycling
  }
  return null;
}

/**
 * Filters POIs by active Module F groups and spatial criterion using Turf.js
 * with fast bounding-box prefiltering.
 */
export function filterPois(params: {
  pois: POIItem[];
  activeGroups: Set<PoiGroupId>;
  spatialFilter: PoiSpatialFilter;
  routeCoordinates?: GeoCoordinate[] | null;
  referenceCenter: GeoCoordinate; // [lng, lat]
  cruiseSpeedKmh?: number;
}): { items: FilteredPoi[]; countsByGroup: Record<PoiGroupId, number>; radiusM: number | null } {
  const { pois, activeGroups, spatialFilter, routeCoordinates, referenceCenter } = params;
  const radiusM = getSpatialFilterRadiusM(spatialFilter, params.cruiseSpeedKmh ?? 19);

  const hasRoute = Array.isArray(routeCoordinates) && routeCoordinates.length >= 2;
  const routeLine =
    hasRoute ? lineString(routeCoordinates.map(([lng, lat]) => [lng, lat])) : null;
  const centerPt = point([referenceCenter[0], referenceCenter[1]]);

  // Precompute route/center bbox for quick rejection
  let minLng = referenceCenter[0];
  let maxLng = referenceCenter[0];
  let minLat = referenceCenter[1];
  let maxLat = referenceCenter[1];
  if (hasRoute) {
    minLng = Infinity;
    maxLng = -Infinity;
    minLat = Infinity;
    maxLat = -Infinity;
    for (const [lng, lat] of routeCoordinates!) {
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
  }
  const padDeg = radiusM !== null ? (radiusM / 111_000) * 1.45 : 180;

  const countsByGroup: Record<PoiGroupId, number> = {
    bike_infra: 0,
    essential: 0,
    support: 0,
    rest_stops: 0,
    transport: 0,
    emergency: 0,
    destinations: 0,
  };

  const items: FilteredPoi[] = [];

  for (const poi of pois) {
    // Determine distance first so counts reflect active spatial filter accurately
    let distM: number;
    if (radiusM !== null) {
      if (
        poi.lng < minLng - padDeg ||
        poi.lng > maxLng + padDeg ||
        poi.lat < minLat - padDeg ||
        poi.lat > maxLat + padDeg
      ) {
        continue;
      }
    }

    const pt = point([poi.lng, poi.lat]);
    if (routeLine) {
      distM = Math.round(pointToLineDistance(pt, routeLine, { units: 'meters' }));
    } else {
      distM = Math.round(distance(pt, centerPt, { units: 'meters' }));
    }

    if (radiusM !== null && distM > radiusM) continue;

    // Increment count for every group containing this category
    let matchedGroup: PoiGroupMeta | null = null;
    for (const grp of POI_GROUPS) {
      if (grp.categories.includes(poi.category)) {
        countsByGroup[grp.id] += 1;
        if (!matchedGroup && activeGroups.has(grp.id)) {
          matchedGroup = grp;
        }
      }
    }

    if (matchedGroup) {
      items.push({
        ...poi,
        groupId: matchedGroup.id,
        color: matchedGroup.color,
        computedDistanceM: distM,
      });
    }
  }

  items.sort((a, b) => a.computedDistanceM - b.computedDistanceM);
  return { items, countsByGroup, radiusM };
}

/* -------------------------------------------------------------------------- */
/*  Environmental Route Replay Linear Interpolation                           */
/* -------------------------------------------------------------------------- */

export interface RouteReplayState {
  progress01: number;
  distanceM: number;
  totalDistanceM: number;
  lat: number;
  lon: number;
  segmentIndex: number;
  roadName: string;
  gradePct: number;
  elevationM: number | null;
  riderPowerWatts: number;
  motorAssistWatts: number;
  veLMin: number;
  pm25UgM3: number | null;
  cumulativeDoseUg: number | null;
  shadeFraction: number;
  headwindMps: number | null;
  temperatureC: number | null;
}

/**
 * Pure linear interpolator mapping normalized progress (0..1) along a
 * RoutedAlternative to exact lat/lon & synced physiological/environmental metrics.
 */
export function interpolateRouteReplayPoint(
  alt: RoutedAlternative | null,
  progress01: number,
): RouteReplayState | null {
  if (!alt || alt.route.segments.length === 0) return null;
  const clamped = Math.max(0, Math.min(1, Number.isFinite(progress01) ? progress01 : 0));
  const segments = alt.route.segments;
  const totalDist = Math.max(1, alt.effortSummary.totalDistanceM);
  const targetDist = clamped * totalDist;

  let accumDist = 0;
  let cumDose = 0;
  let hasDose = false;

  for (let i = 0; i < segments.length; i++) {
    const seg = segments[i]!;
    const segLen = Math.max(0.5, seg.distanceM);
    const segEnd = accumDist + segLen;
    const isLast = i === segments.length - 1;

    if (targetDist <= segEnd || isLast) {
      const t = Math.max(0, Math.min(1, (targetDist - accumDist) / segLen));
      const c0 = seg.coordinates[0] ?? [0, 0];
      const c1 = seg.coordinates[seg.coordinates.length - 1] ?? c0;
      const lon = c0[0] + (c1[0] - c0[0]) * t;
      const lat = c0[1] + (c1[1] - c0[1]) * t;

      const effSeg = alt.effortSummary.segments[i];
      const pollSeg = alt.pollutionSummary.segments[i];
      const thermSeg = alt.thermalSummary.segments[i];
      const elePt = alt.route.elevationProfile[i];

      const segDose = pollSeg?.inhaledDoseUg ?? null;
      if (segDose !== null) {
        cumDose += segDose * t;
        hasDose = true;
      }

      return {
        progress01: clamped,
        distanceM: Math.round(targetDist),
        totalDistanceM: Math.round(totalDist),
        lat,
        lon,
        segmentIndex: i,
        roadName: seg.roadName ?? seg.roadClass ?? 'Unnamed segment',
        gradePct: effSeg?.gradePct ?? seg.gradePct,
        elevationM: elePt?.elevationM ?? null,
        riderPowerWatts: effSeg?.riderPowerWatts ?? (seg.powerWatts ?? 0),
        motorAssistWatts: effSeg?.motorAssistWatts ?? 0,
        veLMin: pollSeg?.veLMin ?? ((seg.ventilationM3Min ?? 0.015) * 1000),
        pm25UgM3: pollSeg?.estimatedPm25UgM3 ?? seg.pm25UgM3,
        cumulativeDoseUg: hasDose ? Number(cumDose.toFixed(2)) : null,
        shadeFraction: thermSeg?.shade.shadeFraction ?? (seg.shadeFraction ?? 0),
        headwindMps: thermSeg?.wind?.headwindMps ?? seg.headwindMps,
        temperatureC: thermSeg?.temperatureC ?? seg.temperatureC,
      };
    }

    accumDist = segEnd;
    const pollSeg = alt.pollutionSummary.segments[i];
    if (pollSeg?.inhaledDoseUg !== null && pollSeg?.inhaledDoseUg !== undefined) {
      cumDose += pollSeg.inhaledDoseUg;
      hasDose = true;
    }
  }

  return null;
}
