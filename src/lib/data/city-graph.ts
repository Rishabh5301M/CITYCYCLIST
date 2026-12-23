import { promises as fs } from 'node:fs';
import path from 'node:path';
import { z } from 'zod';
import { CITIES } from '@/lib/constants';
import { createSourceMeta } from '@/lib/utils';
import type {
  CityGraph,
  CityGraphFixture,
  CityId,
  CycleInfrastructure,
  EnvCacheSnapshot,
  GraphEdge,
  GraphNode,
  RoadClass,
  SurfaceType,
} from '@/types/citycyclist';

/* -------------------------------------------------------------------------- */
/*  External Endpoint Constants                                               */
/* -------------------------------------------------------------------------- */

export const OVERPASS_MIRRORS = [
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://lz4.overpass-api.de/api/interpreter',
] as const;

export const OPEN_METEO_AIR_QUALITY_URL =
  'https://air-quality-api.open-meteo.com/v1/air-quality';
export const OPEN_METEO_WEATHER_URL = 'https://api.open-meteo.com/v1/forecast';
export const OPEN_METEO_ELEVATION_URL = 'https://api.open-meteo.com/v1/elevation';
export const OPENAQ_V3_BASE_URL = 'https://api.openaq.org/v3';
export const NOMINATIM_SEARCH_URL = 'https://nominatim.openstreetmap.org/search';
export const OSRM_BIKE_ROUTE_URL = 'https://router.project-osrm.org/route/v1/bike';

export const USER_AGENT =
  'CityCyclist/0.1 (UrbanForge hackathon cycling route intelligence; https://github.com/citycyclist)';

/* -------------------------------------------------------------------------- */
/*  Zod Validation Schemas                                                    */
/* -------------------------------------------------------------------------- */

export const cityIdSchema = z.enum(['delhi', 'san-francisco', 'bengaluru']);

export const environmentQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  hours: z.coerce.number().int().min(1).max(72).default(24),
  pastDays: z.coerce.number().int().min(0).max(2).default(1),
});

export const dataProvenanceSchema = z.enum([
  'measured',
  'modelled',
  'estimated',
  'cached',
  'unknown',
]);

export const dataSourceMetaSchema = z.object({
  provenance: dataProvenanceSchema,
  source: z.string().min(1),
  timestamp: z.string().min(1),
  freshnessSeconds: z.number().nullable(),
  ttlSeconds: z.number().optional(),
  license: z.string().optional(),
  referenceId: z.string().optional(),
  note: z.string().optional(),
});

export const compactGraphNodeSchema = z.object({
  id: z.string().min(1),
  lat: z.number().min(-90).max(90),
  lon: z.number().min(-180).max(180),
  eleM: z.number().nullable(),
  degree: z.number().int().min(0),
  crossing: z.boolean(),
  trafficSignals: z.boolean(),
});

export const compactGraphEdgeSchema = z.object({
  id: z.string().min(1),
  from: z.string().min(1),
  to: z.string().min(1),
  distanceM: z.number().positive(),
  highway: z.string().min(1),
  surface: z.string().nullable(),
  cycleway: z.string().nullable(),
  lit: z.boolean().nullable(),
  maxspeedKph: z.number().positive().nullable(),
  oneway: z.boolean(),
  access: z.string().nullable(),
  bicycle: z.string().nullable().optional(),
  foot: z.string().nullable().optional(),
  construction: z.string().nullable().optional(),
  sharedPath: z.boolean(),
  stairs: z.boolean(),
  name: z.string().nullable(),
  parkAdjacent: z.boolean(),
  buildingDensityProxy: z.number().min(0).max(1),
  bearingDeg: z.number().min(0).max(360),
});

export const poiCategorySchema = z.enum([
  'bike_shop',
  'repair_station',
  'bike_parking',
  'bikeshare_dock',
  'drinking_water',
  'restroom',
  'shade_park',
  'ev_charging',
  'medical',
  'transit_hub',
]);

export const poiItemSchema = z.object({
  id: z.string().min(1),
  cityId: cityIdSchema,
  name: z.string().min(1),
  category: poiCategorySchema,
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  address: z.string().optional(),
  openingHours: z.string().optional(),
  amenities: z.array(z.string()).optional(),
  distanceFromRouteM: z.number().optional(),
  meta: dataSourceMetaSchema,
});

export const cityGraphFixtureSchema = z.object({
  meta: z.object({
    cityId: cityIdSchema,
    cityName: z.string().min(1),
    corridorLabel: z.string().min(1),
    fetchedAt: z.string().min(1),
    bbox: z.tuple([z.number(), z.number(), z.number(), z.number()]),
    overpassMirror: z.string().min(1),
    attribution: z.string().min(1),
    nodeCount: z.number().int().min(0),
    edgeCount: z.number().int().min(0),
    poiCount: z.number().int().min(0),
    eleSource: z.enum(['open-meteo-glo90', 'unavailable']),
    eleNote: z.string().min(1),
    elevatedNodeRatio: z.number().min(0).max(1),
    parkPolygonCount: z.number().int().min(0),
    buildingWayCount: z.number().int().min(0),
    connectedComponents: z.object({
      count: z.number().int().min(0),
      largestComponentNodes: z.number().int().min(0),
      largestComponentRatio: z.number().min(0).max(1),
    }),
    tagCompleteness: z.object({
      cyclewayPct: z.number().min(0).max(100),
      surfacePct: z.number().min(0).max(100),
      litPct: z.number().min(0).max(100),
      maxspeedPct: z.number().min(0).max(100),
      heightPct: z.number().min(0).max(100),
    }),
    provenance: dataSourceMetaSchema,
  }),
  nodes: z.array(compactGraphNodeSchema),
  edges: z.array(compactGraphEdgeSchema),
  pois: z.array(poiItemSchema),
});

export const envHourlyPointSchema = z.object({
  time: z.string(),
  pm25UgM3: z.number().nullable(),
  pm10: z.number().nullable(),
  no2: z.number().nullable(),
  o3: z.number().nullable(),
  co: z.number().nullable(),
  usAqi: z.number().nullable(),
  europeanAqi: z.number().nullable(),
  dust: z.number().nullable(),
  temperatureC: z.number().nullable(),
  apparentTemperatureC: z.number().nullable(),
  relativeHumidityPct: z.number().nullable(),
  windSpeedKmh: z.number().nullable(),
  windDirectionDeg: z.number().nullable(),
  precipitationProbabilityPct: z.number().nullable(),
  precipitationMm: z.number().nullable(),
  uvIndex: z.number().nullable(),
  visibilityM: z.number().nullable(),
  weatherCode: z.number().nullable(),
});

export const envCacheSnapshotSchema = z.object({
  cityId: cityIdSchema,
  lat: z.number(),
  lon: z.number(),
  fetchedAt: z.string(),
  provenance: dataProvenanceSchema,
  airQualitySource: dataSourceMetaSchema,
  weatherSource: dataSourceMetaSchema,
  note: z.string(),
  current: z.object({
    pm25UgM3: z.number().nullable(),
    pm10: z.number().nullable(),
    no2: z.number().nullable(),
    o3: z.number().nullable(),
    co: z.number().nullable(),
    usAqi: z.number().nullable(),
    europeanAqi: z.number().nullable(),
    dust: z.number().nullable(),
    temperatureC: z.number().nullable(),
    apparentTemperatureC: z.number().nullable(),
    relativeHumidityPct: z.number().nullable(),
    windSpeedKmh: z.number().nullable(),
    windDirectionDeg: z.number().nullable(),
    precipitationProbabilityPct: z.number().nullable(),
    precipitationMm: z.number().nullable(),
    uvIndex: z.number().nullable(),
    visibilityM: z.number().nullable(),
    weatherCode: z.number().nullable(),
  }),
  hourly: z.array(envHourlyPointSchema),
  stationsAttempted: z
    .object({
      status: z.enum(['available', 'unavailable']),
      reason: z.string().optional(),
      stationCount: z.number().int().min(0),
    })
    .optional(),
});

/* -------------------------------------------------------------------------- */
/*  Geo & Adapter Helpers                                                     */
/* -------------------------------------------------------------------------- */

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const R = 6_371_000;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) *
      Math.cos(toRad(lat2)) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function findNearestCityId(lat: number, lon: number): CityId {
  let best: CityId = 'delhi';
  let bestDist = Infinity;
  for (const city of Object.values(CITIES)) {
    const d = haversineDistanceM(lat, lon, city.center[1], city.center[0]);
    if (d < bestDist) {
      bestDist = d;
      best = city.id;
    }
  }
  return best;
}

const ROAD_CLASSES = new Set<RoadClass>([
  'cycleway',
  'path',
  'footway',
  'living_street',
  'residential',
  'service',
  'unclassified',
  'tertiary',
  'secondary',
  'primary',
  'trunk',
  'track',
  'unknown',
]);

function normalizeRoadClass(highway: string): RoadClass {
  const clean = highway.replace(/_link$/, '') as RoadClass;
  return ROAD_CLASSES.has(clean) ? clean : 'unknown';
}

function normalizeSurface(surface: string | null): SurfaceType {
  if (!surface) return 'unknown';
  const s = surface.toLowerCase();
  if (s === 'asphalt' || s === 'paved') return 'asphalt';
  if (s === 'concrete' || s.startsWith('concrete:')) return 'concrete';
  if (s === 'paving_stones' || s === 'sett') return 'paving_stones';
  if (s === 'compacted') return 'compacted';
  if (s === 'fine_gravel') return 'fine_gravel';
  if (s === 'gravel' || s === 'pebblestone') return 'gravel';
  if (s === 'dirt' || s === 'earth' || s === 'ground') return 'dirt';
  if (s === 'cobblestone') return 'cobblestone';
  if (s === 'unpaved' || s === 'grass' || s === 'sand') return 'unpaved';
  return 'unknown';
}

function normalizeInfrastructure(
  highway: string,
  cycleway: string | null,
  sharedPath: boolean,
): CycleInfrastructure {
  if (highway === 'cycleway') return 'protected_track';
  const cw = (cycleway ?? '').toLowerCase();
  if (cw.includes('track') || cw.includes('separate')) return 'protected_track';
  if (cw.includes('lane')) return 'painted_lane';
  if (cw.includes('share_busway')) return 'shared_bus_lane';
  if (cw.includes('shared')) return 'shared_lane';
  if (sharedPath) return 'greenway';
  if (highway === 'living_street' || highway === 'residential') return 'mixed_traffic';
  if (cw === 'no') return 'mixed_traffic';
  return 'unknown';
}

/**
 * Converts a compact cached CityGraphFixture into the full Prompt 0 CityGraph contract.
 */
export function toCityGraph(fixture: CityGraphFixture): CityGraph {
  const nodes: Record<string, GraphNode> = {};
  const edges: Record<string, GraphEdge> = {};

  for (const n of fixture.nodes) {
    nodes[n.id] = {
      id: n.id,
      lat: n.lat,
      lng: n.lon,
      elevationM: n.eleM,
      elevationMeta: createSourceMeta({
        provenance: n.eleM !== null ? 'modelled' : 'unknown',
        source: fixture.meta.eleSource,
        timestamp: fixture.meta.fetchedAt,
        note: fixture.meta.eleNote,
      }),
      intersection:
        n.trafficSignals || n.crossing
          ? {
              hasTrafficSignal: n.trafficSignals,
              hasStopSign: false,
              hasCrossing: n.crossing,
              isRoundabout: false,
              turnCount: n.degree,
              conflictRisk: n.trafficSignals ? 0.45 : n.crossing ? 0.3 : 0.15,
              estimatedWaitSeconds: n.trafficSignals ? 25 : n.crossing ? 8 : 0,
              provenance: fixture.meta.provenance,
            }
          : undefined,
      outgoingEdgeIds: [],
    };
  }

  for (const e of fixture.edges) {
    const fromNode = nodes[e.from];
    const toNode = nodes[e.to];
    if (!fromNode || !toNode) continue;
    const eleDelta =
      fromNode.elevationM !== null && toNode.elevationM !== null
        ? Number((toNode.elevationM - fromNode.elevationM).toFixed(2))
        : null;
    const gradePct =
      eleDelta !== null && e.distanceM > 0
        ? Number(((eleDelta / e.distanceM) * 100).toFixed(2))
        : null;

    edges[e.id] = {
      id: e.id,
      fromNodeId: e.from,
      toNodeId: e.to,
      coordinates: [
        [fromNode.lng, fromNode.lat],
        [toNode.lng, toNode.lat],
      ],
      lengthM: e.distanceM,
      roadClass: normalizeRoadClass(e.highway),
      name: e.name ?? undefined,
      oneWay: e.oneway,
      surface: normalizeSurface(e.surface),
      infrastructure: normalizeInfrastructure(e.highway, e.cycleway, e.sharedPath),
      lit: e.lit,
      maxSpeedKmh: e.maxspeedKph,
      trafficLoad: null,
      canopyShadeBase: e.parkAdjacent ? 0.65 : e.buildingDensityProxy * 0.35,
      elevationDeltaM: eleDelta,
      gradePct,
      flags: e.stairs ? ['dismount_required'] : [],
      meta: fixture.meta.provenance,
    };

    fromNode.outgoingEdgeIds.push(e.id);
  }

  return {
    cityId: fixture.meta.cityId,
    bbox: fixture.meta.bbox,
    builtAt: fixture.meta.fetchedAt,
    version: '1.0.0',
    nodes,
    edges,
    nodeCount: fixture.meta.nodeCount,
    edgeCount: fixture.meta.edgeCount,
    meta: fixture.meta.provenance,
  };
}

/* -------------------------------------------------------------------------- */
/*  In-Memory Cached File Loaders (Server-Side)                               */
/* -------------------------------------------------------------------------- */

const cityGraphMemoryCache = new Map<CityId, CityGraphFixture>();
const envCacheMemoryCache = new Map<CityId, EnvCacheSnapshot>();

export async function loadCityGraphFixture(cityId: CityId): Promise<CityGraphFixture | null> {
  const cached = cityGraphMemoryCache.get(cityId);
  if (cached) return cached;

  const filePath = path.join(process.cwd(), 'public', 'data', 'cities', `${cityId}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = cityGraphFixtureSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) {
      throw new Error(`Invalid city graph fixture for ${cityId}: ${parsed.error.message}`);
    }
    cityGraphMemoryCache.set(cityId, parsed.data as CityGraphFixture);
    return parsed.data as CityGraphFixture;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
      return null;
    }
    throw err;
  }
}

export async function loadEnvCacheSnapshot(cityId: CityId): Promise<EnvCacheSnapshot | null> {
  const cached = envCacheMemoryCache.get(cityId);
  if (cached) return cached;

  const filePath = path.join(process.cwd(), 'public', 'data', 'env-cache', `${cityId}.json`);
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    const parsed = envCacheSnapshotSchema.safeParse(JSON.parse(raw));
    if (!parsed.success) return null;
    envCacheMemoryCache.set(cityId, parsed.data as EnvCacheSnapshot);
    return parsed.data as EnvCacheSnapshot;
  } catch {
    return null;
  }
}
