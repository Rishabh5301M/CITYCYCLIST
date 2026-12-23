/**
 * CityCyclist — Module C2 & Environmental Map Overlay Layer Config + GeoJSON Builders
 */

import type { CityGraphFixture, RoutedAlternative } from '@/types/citycyclist';

export type MapLayerId =
  | 'cycleways'
  | 'shared_paths'
  | 'major_roads'
  | 'residential'
  | 'high_speed'
  | 'complex_intersections'
  | 'steep_sections'
  | 'poor_surface'
  | 'street_lighting'
  | 'restricted_stairs'
  | 'unmapped_infra'
  | 'route_pm25'
  | 'route_shade'
  | 'route_heat_hotspots'
  | 'openaq_stations';

export type MapLayerState = Record<MapLayerId, boolean>;

export const DEFAULT_MAP_LAYERS: MapLayerState = {
  cycleways: false,
  shared_paths: false,
  major_roads: false,
  residential: false,
  high_speed: false,
  complex_intersections: false,
  steep_sections: false,
  poor_surface: false,
  street_lighting: false,
  restricted_stairs: false,
  unmapped_infra: false,
  route_pm25: false,
  route_shade: false,
  route_heat_hotspots: false,
  openaq_stations: false,
};

export interface LayerMeta {
  id: MapLayerId;
  group: 'infra' | 'env';
  label: string;
  dotColor: string;
  note?: string;
}

export const MAP_LAYER_META: LayerMeta[] = [
  { id: 'cycleways', group: 'infra', label: 'Dedicated cycleways', dotColor: '#00E5FF' },
  { id: 'shared_paths', group: 'infra', label: 'Shared cycle / ped paths', dotColor: '#2DD4BF' },
  { id: 'major_roads', group: 'infra', label: 'Major roads', dotColor: '#F97316' },
  { id: 'residential', group: 'infra', label: 'Residential streets', dotColor: '#94A3B8' },
  { id: 'high_speed', group: 'infra', label: 'High-speed roads (≥50 km/h)', dotColor: '#EF4444' },
  { id: 'complex_intersections', group: 'infra', label: 'Complex intersections (C3)', dotColor: '#F59E0B' },
  { id: 'steep_sections', group: 'infra', label: 'Steep sections (>5% / >8%)', dotColor: '#EC4899' },
  { id: 'poor_surface', group: 'infra', label: 'Poor or unknown surfaces', dotColor: '#A16207' },
  { id: 'street_lighting', group: 'infra', label: 'Street lighting (lit / unlit)', dotColor: '#FACC15' },
  { id: 'restricted_stairs', group: 'infra', label: 'Restricted / stairs', dotColor: '#DC2626' },
  { id: 'unmapped_infra', group: 'infra', label: 'Unmapped / uncertain infra', dotColor: '#64748B' },
  { id: 'route_pm25', group: 'env', label: 'Route PM2.5 segments', dotColor: '#22C55E', note: 'Adaptive route scale' },
  { id: 'route_shade', group: 'env', label: 'Shade estimation overlay', dotColor: '#14B8A6', note: 'Low-conf. OSM proxy' },
  { id: 'route_heat_hotspots', group: 'env', label: 'Heat hotspot segments', dotColor: '#FB923C' },
  { id: 'openaq_stations', group: 'env', label: 'OpenAQ monitoring stations', dotColor: '#10B981', note: 'Measured sensors' },
];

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

/**
 * Builds one compact GeoJSON FeatureCollection for all enabled city-graph C2 layers
 * so MapLibre renders thousands of street edges on the GPU in a single source update.
 */
export function buildCityOverlayGeoJson(
  fixture: CityGraphFixture | null,
  layers: MapLayerState,
): GeoJSON.FeatureCollection {
  if (!fixture) return { type: 'FeatureCollection', features: [] };

  const anyGraphLayer =
    layers.cycleways ||
    layers.shared_paths ||
    layers.major_roads ||
    layers.residential ||
    layers.high_speed ||
    layers.poor_surface ||
    layers.street_lighting ||
    layers.restricted_stairs ||
    layers.unmapped_infra;

  if (!anyGraphLayer) return { type: 'FeatureCollection', features: [] };

  const nodeMap = new Map(fixture.nodes.map((n) => [n.id, n]));
  const seenUndir = new Set<string>();
  const features: GeoJSON.Feature[] = [];

  for (const e of fixture.edges) {
    // Deduplicate bidirectional edges between the same node pair to halve GPU vertices
    const uKey = e.from < e.to ? `${e.from}:${e.to}` : `${e.to}:${e.from}`;
    if (seenUndir.has(uKey)) continue;
    seenUndir.add(uKey);

    const a = nodeMap.get(e.from);
    const b = nodeMap.get(e.to);
    if (!a || !b) continue;

    const hw = e.highway.toLowerCase();
    const cw = (e.cycleway ?? '').toLowerCase();
    const surf = (e.surface ?? '').toLowerCase();

    let color: string | null = null;
    let width = 2.0;
    let dashed = false;

    if (layers.restricted_stairs && (e.stairs || e.access === 'private' || e.access === 'no')) {
      color = '#DC2626';
      width = 3.2;
    } else if (layers.cycleways && (hw === 'cycleway' || cw.includes('track') || cw.includes('lane'))) {
      color = cw.includes('track') || hw === 'cycleway' ? '#00E5FF' : '#22C55E';
      width = 3.2;
    } else if (layers.high_speed && ((e.maxspeedKph ?? 0) >= 50 || hw === 'trunk' || hw === 'motorway')) {
      color = '#EF4444';
      width = 2.6;
    } else if (layers.shared_paths && e.sharedPath) {
      color = '#2DD4BF';
      width = 2.4;
    } else if (layers.poor_surface && (!surf || ROUGH_SURFACES.has(surf))) {
      color = surf ? '#B45309' : '#64748B';
      width = 2.2;
      dashed = !surf;
    } else if (layers.street_lighting) {
      if (e.lit === true) {
        color = '#FACC15';
        width = 2.4;
      } else if (e.lit === false) {
        color = '#8B5CF6';
        width = 2.4;
      } else {
        color = '#475569';
        width = 1.4;
        dashed = true;
      }
    } else if (layers.major_roads && (hw === 'primary' || hw === 'secondary' || hw === 'tertiary')) {
      color = '#F97316';
      width = 2.0;
    } else if (layers.residential && (hw === 'residential' || hw === 'living_street')) {
      color = '#64748B';
      width = 1.3;
    } else if (layers.unmapped_infra && (!e.cycleway && !e.surface && e.lit === null)) {
      color = '#475569';
      width = 1.5;
      dashed = true;
    }

    if (!color) continue;
    features.push({
      type: 'Feature',
      properties: { color, width, dashed: dashed ? 1 : 0 },
      geometry: {
        type: 'LineString',
        coordinates: [
          [a.lon, a.lat],
          [b.lon, b.lat],
        ],
      },
    });
  }

  return { type: 'FeatureCollection', features };
}

/**
 * Builds active-route segment overlays for Steep, PM2.5 (adaptive min–max scale),
 * Shade estimation, and Heat hotspots.
 */
export function buildActiveRouteOverlayGeoJson(
  alt: RoutedAlternative | null,
  layers: MapLayerState,
): {
  fc: GeoJSON.FeatureCollection;
  pm25Range: { min: number; max: number } | null;
} {
  if (!alt) return { fc: { type: 'FeatureCollection', features: [] }, pm25Range: null };

  const features: GeoJSON.Feature[] = [];
  let pm25Range: { min: number; max: number } | null = null;

  if (layers.route_pm25) {
    const vals = alt.pollutionSummary.segments
      .map((s) => s.estimatedPm25UgM3)
      .filter((v): v is number => v !== null && Number.isFinite(v));
    if (vals.length > 0) {
      const min = Math.min(...vals);
      const max = Math.max(...vals);
      pm25Range = { min: Number(min.toFixed(1)), max: Number(max.toFixed(1)) };
      const span = Math.max(0.5, max - min);
      alt.route.segments.forEach((seg, idx) => {
        const val = alt.pollutionSummary.segments[idx]?.estimatedPm25UgM3;
        if (val === null || val === undefined) return;
        const t = (val - min) / span;
        const color =
          t < 0.25
            ? '#22C55E'
            : t < 0.5
              ? '#EAB308'
              : t < 0.75
                ? '#F97316'
                : '#EF4444';
        features.push({
          type: 'Feature',
          properties: { color, width: 6 },
          geometry: {
            type: 'LineString',
            coordinates: seg.coordinates.map(([lng, lat]) => [lng, lat]),
          },
        });
      });
    }
  } else if (layers.route_shade) {
    alt.route.segments.forEach((seg, idx) => {
      const shade = alt.thermalSummary.segments[idx]?.shade.shadeFraction ?? 0;
      const color =
        shade >= 0.65
          ? '#0D9488'
          : shade >= 0.4
            ? '#2DD4BF'
            : shade >= 0.2
              ? '#FCD34D'
              : '#F59E0B';
      features.push({
        type: 'Feature',
        properties: { color, width: 6 },
        geometry: {
          type: 'LineString',
          coordinates: seg.coordinates.map(([lng, lat]) => [lng, lat]),
        },
      });
    });
  } else if (layers.route_heat_hotspots) {
    alt.route.segments.forEach((seg, idx) => {
      if (!alt.thermalSummary.segments[idx]?.isHeatHotspot) return;
      features.push({
        type: 'Feature',
        properties: { color: '#FB923C', width: 7.5 },
        geometry: {
          type: 'LineString',
          coordinates: seg.coordinates.map(([lng, lat]) => [lng, lat]),
        },
      });
    });
  } else if (layers.steep_sections) {
    alt.route.segments.forEach((seg, idx) => {
      const g = Math.abs(alt.effortSummary.segments[idx]?.gradePct ?? seg.gradePct);
      if (g <= 5) return;
      features.push({
        type: 'Feature',
        properties: { color: g > 8 ? '#EF4444' : '#F59E0B', width: 7.5 },
        geometry: {
          type: 'LineString',
          coordinates: seg.coordinates.map(([lng, lat]) => [lng, lat]),
        },
      });
    });
  }

  return { fc: { type: 'FeatureCollection', features }, pm25Range };
}
