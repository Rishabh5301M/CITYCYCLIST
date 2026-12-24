/**
 * CityCyclist — Real Geographic Data Pipeline Builder
 *
 * Fetches real OpenStreetMap cycling networks, POIs, parks, and building proxies
 * via rotating Overpass API mirrors, enriches node elevations via Open-Meteo GLO-90,
 * and saves compact timestamped JSON fixtures plus environmental snapshots for
 * Delhi, San Francisco, and Bengaluru.
 *
 * Run:
 *   npm.cmd run data:build
 *   npx.cmd tsx scripts/build-city-graphs.ts
 *   npx.cmd tsx scripts/build-city-graphs.ts --city=delhi
 *
 * Rules: Zero fabricated data. If an upstream mirror fails, logs the exact error
 * and exits cleanly without generating synthetic placeholders.
 */

import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { CITIES } from '../src/lib/constants';
import { classifyEdgeAccess } from '../src/lib/routing/access';
import {
  OPENAQ_V3_BASE_URL,
  OPEN_METEO_AIR_QUALITY_URL,
  OPEN_METEO_ELEVATION_URL,
  OPEN_METEO_WEATHER_URL,
  OVERPASS_MIRRORS,
  USER_AGENT,
  haversineDistanceM,
} from '../src/lib/data/city-graph';
import { createSourceMeta } from '../src/lib/utils';
import type {
  BoundingBox,
  CityGraphFixture,
  CityId,
  CompactGraphEdge,
  CompactGraphNode,
  EnvCacheSnapshot,
  EnvHourlyPoint,
  POICategory,
  POIItem,
} from '../src/types/citycyclist';

/* -------------------------------------------------------------------------- */
/*  Overpass Response Types                                                   */
/* -------------------------------------------------------------------------- */

interface OverpassNode {
  type: 'node';
  id: number;
  lat: number;
  lon: number;
  tags?: Record<string, string>;
}

interface OverpassWay {
  type: 'way';
  id: number;
  nodes: number[];
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

interface OverpassResponse {
  elements: Array<OverpassNode | OverpassWay>;
}

interface SpatialPoint {
  lat: number;
  lon: number;
}

/* -------------------------------------------------------------------------- */
/*  Helpers                                                                   */
/* -------------------------------------------------------------------------- */

const SLEEP = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const CYCLABLE_HIGHWAYS = new Set([
  'cycleway',
  'primary',
  'primary_link',
  'secondary',
  'secondary_link',
  'tertiary',
  'tertiary_link',
  'unclassified',
  'residential',
  'living_street',
  'service',
  'pedestrian',
  'footway',
  'path',
  'track',
  'steps',
]);

function roundCoord(v: number): number {
  return Number(v.toFixed(6));
}

function computeBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const toRad = (d: number) => (d * Math.PI) / 180;
  const toDeg = (r: number) => (r * 180) / Math.PI;
  const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
  const x =
    Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
    Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
  const deg = (toDeg(Math.atan2(y, x)) + 360) % 360;
  return Number(deg.toFixed(1));
}

function parseMaxSpeedKph(raw: string | undefined): number | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase();
  const match = lower.match(/(\d+(?:\.\d+)?)/);
  if (!match?.[1]) return null;
  const num = Number.parseFloat(match[1]);
  if (!Number.isFinite(num) || num <= 0) return null;
  if (lower.includes('mph')) return Math.round(num * 1.60934);
  return Math.round(num);
}

function parseLitTag(raw: string | undefined): boolean | null {
  if (!raw) return null;
  const v = raw.toLowerCase();
  if (v === 'yes' || v === '24/7' || v === 'automatic' || v === 'sunset-sunrise') return true;
  if (v === 'no' || v === 'disused') return false;
  return null;
}

function normalizeCyclewayTag(tags: Record<string, string>): string | null {
  if (tags.highway === 'cycleway') return 'track';
  const cw =
    tags.cycleway ??
    tags['cycleway:both'] ??
    tags['cycleway:right'] ??
    tags['cycleway:left'] ??
    null;
  if (cw) return cw;
  if (tags.bicycle === 'designated') return 'designated';
  return null;
}

function isWayCyclable(tags: Record<string, string>): boolean {
  const hw = tags.highway;
  if (!hw || !CYCLABLE_HIGHWAYS.has(hw)) return false;
  if (hw === 'service' && tags.service === 'driveway') return false;
  const cls = classifyEdgeAccess({
    highway: hw,
    access: tags.access ?? null,
    bicycle: tags.bicycle ?? null,
    cycleway: normalizeCyclewayTag(tags),
    foot: tags.foot ?? null,
    construction: tags.construction ?? null,
  });
  return cls.status !== 'excluded';
}

function classifyPoi(tags: Record<string, string>): POICategory | null {
  if (tags.amenity === 'bicycle_parking') return 'bike_parking';
  if (tags.amenity === 'bicycle_repair_station' || tags.shop === 'bicycle') return 'bike_shop';
  if (tags.amenity === 'bicycle_rental') return 'bikeshare_dock';
  if (tags.amenity === 'drinking_water') return 'drinking_water';
  if (tags.amenity === 'toilets') return 'restroom';
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') return 'medical';
  if (
    tags.railway === 'station' ||
    tags.railway === 'subway_entrance' ||
    tags.highway === 'bus_stop' ||
    tags.public_transport === 'station'
  ) {
    return 'transit_hub';
  }
  if (tags.leisure === 'park' || tags.leisure === 'garden') return 'shade_park';
  if (tags.amenity === 'cafe') return 'shade_park';
  return null;
}

function isValidPoiForOutput(tags: Record<string, string>): {
  category: POICategory;
  label: string;
} | null {
  if (tags.amenity === 'bicycle_parking') {
    return { category: 'bike_parking', label: tags.name ?? 'Bicycle Parking' };
  }
  if (tags.amenity === 'bicycle_repair_station') {
    return { category: 'repair_station', label: tags.name ?? 'Repair Station' };
  }
  if (tags.shop === 'bicycle') {
    return { category: 'bike_shop', label: tags.name ?? 'Bicycle Shop' };
  }
  if (tags.amenity === 'bicycle_rental') {
    return { category: 'bikeshare_dock', label: tags.name ?? 'Bike Share Dock' };
  }
  if (tags.amenity === 'drinking_water') {
    return { category: 'drinking_water', label: tags.name ?? 'Drinking Water' };
  }
  if (tags.amenity === 'toilets') {
    return { category: 'restroom', label: tags.name ?? 'Public Restroom' };
  }
  if (tags.amenity === 'hospital' || tags.amenity === 'clinic') {
    return { category: 'medical', label: tags.name ?? 'Medical Facility' };
  }
  if (
    tags.railway === 'station' ||
    tags.railway === 'subway_entrance' ||
    tags.public_transport === 'station' ||
    (tags.highway === 'bus_stop' && tags.name)
  ) {
    return { category: 'transit_hub', label: tags.name ?? 'Transit Stop' };
  }
  if ((tags.leisure === 'park' || tags.leisure === 'garden') && tags.name) {
    return { category: 'shade_park', label: tags.name };
  }
  return null;
}

/* -------------------------------------------------------------------------- */
/*  Spatial Grid Index for Fast Park & Building Proxies                       */
/* -------------------------------------------------------------------------- */

class SpatialGrid {
  private readonly cellSizeDeg: number;
  private readonly cells = new Map<string, SpatialPoint[]>();

  constructor(cellSizeDeg = 0.001) {
    this.cellSizeDeg = cellSizeDeg;
  }

  private key(lat: number, lon: number): string {
    return `${Math.floor(lat / this.cellSizeDeg)}:${Math.floor(lon / this.cellSizeDeg)}`;
  }

  add(lat: number, lon: number): void {
    const k = this.key(lat, lon);
    const list = this.cells.get(k);
    if (list) list.push({ lat, lon });
    else this.cells.set(k, [{ lat, lon }]);
  }

  countWithinRadiusDeg(lat: number, lon: number, radiusCells = 1): number {
    const cy = Math.floor(lat / this.cellSizeDeg);
    const cx = Math.floor(lon / this.cellSizeDeg);
    let total = 0;
    for (let dy = -radiusCells; dy <= radiusCells; dy++) {
      for (let dx = -radiusCells; dx <= radiusCells; dx++) {
        const list = this.cells.get(`${cy + dy}:${cx + dx}`);
        if (list) total += list.length;
      }
    }
    return total;
  }

  hasWithin(lat: number, lon: number, radiusCells = 1): boolean {
    return this.countWithinRadiusDeg(lat, lon, radiusCells) > 0;
  }
}

/* -------------------------------------------------------------------------- */
/*  Overpass Fetcher with Mirror Rotation & Exponential Backoff               */
/* -------------------------------------------------------------------------- */

function buildOverpassQuery(bbox: BoundingBox): string {
  const [west, south, east, north] = bbox;
  const bb = `${south},${west},${north},${east}`;
  // Exclude pedestrian sidewalks and parking aisles; cyclists route on streets,
  // bikeways, paths, and park tracks. Buildings use `out tags center;` to keep
  // payloads compact in dense metros like San Francisco.
  return `[out:json][timeout:45];
(
  way["highway"~"^(cycleway|primary|primary_link|secondary|secondary_link|tertiary|tertiary_link|unclassified|residential|living_street|pedestrian|path|track|steps)$"](${bb});
  way["highway"="service"]["service"!~"^(parking_aisle|driveway|alley)$"](${bb});
  way["highway"="footway"]["bicycle"~"^(yes|designated|permissive|dismount)$"](${bb});
  way["leisure"~"^(park|garden|nature_reserve)$"](${bb});
  node["amenity"~"^(bicycle_parking|bicycle_repair_station|bicycle_rental|drinking_water|toilets|hospital|clinic)$"](${bb});
  node["shop"="bicycle"](${bb});
  node["railway"~"^(station|subway_entrance)$"](${bb});
  node["highway"="bus_stop"](${bb});
);
out body;
>;
out skel qt;
way["building"](${bb});
out tags center;`;
}

async function fetchOverpassWithFallback(
  bbox: BoundingBox,
  cityId: CityId,
): Promise<{ data: OverpassResponse; mirror: string }> {
  const query = buildOverpassQuery(bbox);
  const errors: string[] = [];

  for (let round = 0; round < 2; round++) {
    for (const mirror of OVERPASS_MIRRORS) {
      const attempt = round + 1;
      try {
        console.log(`[${cityId}] Overpass attempt ${attempt} -> ${mirror}`);
        const res = await fetch(mirror, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded; charset=UTF-8',
            'User-Agent': USER_AGENT,
          },
          body: `data=${encodeURIComponent(query)}`,
          signal: AbortSignal.timeout(70_000),
        });

        if (!res.ok) {
          throw new Error(`HTTP ${res.status} ${res.statusText}`);
        }

        const json = (await res.json()) as OverpassResponse;
        if (!Array.isArray(json.elements) || json.elements.length === 0) {
          throw new Error('Overpass returned zero elements.');
        }

        console.log(
          `[${cityId}] Overpass success (${mirror}): ${json.elements.length} raw elements.`,
        );
        return { data: json, mirror };
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        errors.push(`${mirror} (attempt ${attempt}): ${msg}`);
        console.warn(`[${cityId}] Mirror failed (${mirror}): ${msg}`);
        await SLEEP(1500 * attempt);
      }
    }
  }

  throw new Error(
    `All Overpass mirrors failed for ${cityId}:\n${errors.map((e) => `  - ${e}`).join('\n')}`,
  );
}

/* -------------------------------------------------------------------------- */
/*  Connected Components (Undirected BFS)                                     */
/* -------------------------------------------------------------------------- */

function computeConnectedComponents(
  nodes: CompactGraphNode[],
  edges: CompactGraphEdge[],
): { count: number; largestComponentNodes: number; largestComponentRatio: number } {
  if (nodes.length === 0) {
    return { count: 0, largestComponentNodes: 0, largestComponentRatio: 0 };
  }

  const adj = new Map<string, string[]>();
  for (const n of nodes) adj.set(n.id, []);
  for (const e of edges) {
    adj.get(e.from)?.push(e.to);
    adj.get(e.to)?.push(e.from);
  }

  const visited = new Set<string>();
  let count = 0;
  let largest = 0;

  for (const n of nodes) {
    if (visited.has(n.id)) continue;
    count += 1;
    let size = 0;
    const queue: string[] = [n.id];
    visited.add(n.id);

    while (queue.length > 0) {
      const curr = queue.shift();
      if (!curr) continue;
      size += 1;
      for (const next of adj.get(curr) ?? []) {
        if (!visited.has(next)) {
          visited.add(next);
          queue.push(next);
        }
      }
    }

    if (size > largest) largest = size;
  }

  return {
    count,
    largestComponentNodes: largest,
    largestComponentRatio: Number((largest / nodes.length).toFixed(4)),
  };
}

/* -------------------------------------------------------------------------- */
/*  Elevation Enrichment (Open-Meteo GLO-90, cell-deduplicated + polite pace) */
/* -------------------------------------------------------------------------- */

async function fetchWith429Retry(
  url: string,
  init: RequestInit,
  label: string,
  maxAttempts = 4,
): Promise<Response> {
  let delayMs = 2000;
  for (let attempt = 1; attempt <= maxAttempts; attempt++) {
    const res = await fetch(url, init);
    if (res.status !== 429 || attempt === maxAttempts) {
      return res;
    }
    const retryAfterHeader = res.headers.get('retry-after');
    const waitMs = retryAfterHeader
      ? Math.min(30_000, Number.parseInt(retryAfterHeader, 10) * 1000 || delayMs)
      : delayMs;
    console.warn(`[${label}] HTTP 429 on attempt ${attempt}, waiting ${(waitMs / 1000).toFixed(1)}s...`);
    await SLEEP(waitMs);
    delayMs = Math.min(20_000, delayMs * 2);
  }
  throw new Error(`${label}: exhausted retries`);
}

async function enrichElevations(
  nodes: CompactGraphNode[],
  cityId: CityId,
): Promise<{ eleSource: 'open-meteo-glo90' | 'unavailable'; elevatedRatio: number }> {
  // Copernicus GLO-90 is ~90 m (~0.0009°) per cell. Deduplicating nodes onto a
  // 0.002° (~200 m) coarse request grid avoids redundant calls and respects rate limits.
  const GRID_DEG = 0.002;
  const cellToNodes = new Map<string, CompactGraphNode[]>();
  const cellCoords: Array<{ key: string; lat: number; lon: number }> = [];

  for (const node of nodes) {
    const gLat = Math.round(node.lat / GRID_DEG) * GRID_DEG;
    const gLon = Math.round(node.lon / GRID_DEG) * GRID_DEG;
    const key = `${gLat.toFixed(4)}:${gLon.toFixed(4)}`;
    const existing = cellToNodes.get(key);
    if (existing) {
      existing.push(node);
    } else {
      cellToNodes.set(key, [node]);
      cellCoords.push({ key, lat: gLat, lon: gLon });
    }
  }

  console.log(
    `[${cityId}] Deduplicated ${nodes.length} nodes into ${cellCoords.length} GLO-90 query cells.`,
  );

  const BATCH_SIZE = 80;
  let succeededCells = 0;
  let failedBatches = 0;

  for (let start = 0; start < cellCoords.length; start += BATCH_SIZE) {
    const slice = cellCoords.slice(start, start + BATCH_SIZE);
    const lats = slice.map((c) => c.lat.toFixed(4)).join(',');
    const lons = slice.map((c) => c.lon.toFixed(4)).join(',');
    const url = `${OPEN_METEO_ELEVATION_URL}?latitude=${lats}&longitude=${lons}`;

    try {
      const res = await fetchWith429Retry(
        url,
        {
          headers: { 'User-Agent': USER_AGENT },
          signal: AbortSignal.timeout(20_000),
        },
        `${cityId} ele-batch-${Math.floor(start / BATCH_SIZE) + 1}`,
        3,
      );
      if (!res.ok) {
        throw new Error(`HTTP ${res.status}`);
      }
      const json = (await res.json()) as { elevation?: Array<number | null> };
      const values = json.elevation ?? [];
      for (let i = 0; i < slice.length; i++) {
        const cell = slice[i];
        const ele = values[i];
        if (cell && typeof ele === 'number' && Number.isFinite(ele)) {
          const rounded = Number(ele.toFixed(1));
          const members = cellToNodes.get(cell.key) ?? [];
          for (const n of members) {
            n.eleM = rounded;
          }
          succeededCells += 1;
        }
      }
    } catch (err) {
      failedBatches += 1;
      console.warn(
        `[${cityId}] Elevation batch ${Math.floor(start / BATCH_SIZE) + 1} failed: ${
          err instanceof Error ? err.message : String(err)
        }`,
      );
      if (failedBatches >= 2) break;
    }

    await SLEEP(1200);
  }

  const elevatedNodes = nodes.filter((n) => n.eleM !== null).length;
  const ratio = nodes.length > 0 ? Number((elevatedNodes / nodes.length).toFixed(4)) : 0;
  return {
    eleSource: succeededCells > 0 ? 'open-meteo-glo90' : 'unavailable',
    elevatedRatio: ratio,
  };
}

/* -------------------------------------------------------------------------- */
/*  Environmental Cache Snapshot Fetcher                                      */
/* -------------------------------------------------------------------------- */

async function fetchEnvCacheSnapshot(cityId: CityId): Promise<EnvCacheSnapshot> {
  const city = CITIES[cityId];
  const [lon, lat] = city.center;
  const fetchedAt = new Date().toISOString();

  const aqUrl = new URL(OPEN_METEO_AIR_QUALITY_URL);
  aqUrl.searchParams.set('latitude', lat.toFixed(4));
  aqUrl.searchParams.set('longitude', lon.toFixed(4));
  aqUrl.searchParams.set(
    'hourly',
    'pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,us_aqi,european_aqi,dust',
  );
  aqUrl.searchParams.set('past_days', '1');
  aqUrl.searchParams.set('forecast_days', '2');
  aqUrl.searchParams.set('timezone', 'GMT');

  const wxUrl = new URL(OPEN_METEO_WEATHER_URL);
  wxUrl.searchParams.set('latitude', lat.toFixed(4));
  wxUrl.searchParams.set('longitude', lon.toFixed(4));
  wxUrl.searchParams.set(
    'hourly',
    'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation_probability,precipitation,uv_index,visibility,weather_code',
  );
  wxUrl.searchParams.set('past_days', '1');
  wxUrl.searchParams.set('forecast_days', '2');
  wxUrl.searchParams.set('timezone', 'GMT');

  const [aqRes, wxRes] = await Promise.all([
    fetchWith429Retry(
      aqUrl.toString(),
      {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      },
      `${cityId} open-meteo-aq`,
      4,
    ),
    fetchWith429Retry(
      wxUrl.toString(),
      {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(15_000),
      },
      `${cityId} open-meteo-wx`,
      4,
    ),
  ]);

  if (!aqRes.ok) throw new Error(`Open-Meteo AQ HTTP ${aqRes.status}`);
  if (!wxRes.ok) throw new Error(`Open-Meteo Weather HTTP ${wxRes.status}`);

  const aqData = (await aqRes.json()) as {
    hourly?: {
      time?: string[];
      pm2_5?: Array<number | null>;
      pm10?: Array<number | null>;
      nitrogen_dioxide?: Array<number | null>;
      ozone?: Array<number | null>;
      carbon_monoxide?: Array<number | null>;
      us_aqi?: Array<number | null>;
      european_aqi?: Array<number | null>;
      dust?: Array<number | null>;
    };
  };

  const wxData = (await wxRes.json()) as {
    hourly?: {
      time?: string[];
      temperature_2m?: Array<number | null>;
      apparent_temperature?: Array<number | null>;
      relative_humidity_2m?: Array<number | null>;
      wind_speed_10m?: Array<number | null>;
      wind_direction_10m?: Array<number | null>;
      precipitation_probability?: Array<number | null>;
      precipitation?: Array<number | null>;
      uv_index?: Array<number | null>;
      visibility?: Array<number | null>;
      weather_code?: Array<number | null>;
    };
  };

  const aqHourly = aqData.hourly ?? {};
  const wxHourly = wxData.hourly ?? {};
  const times = wxHourly.time ?? aqHourly.time ?? [];

  const wxIdxByTime = new Map<string, number>();
  (wxHourly.time ?? []).forEach((t, i) => wxIdxByTime.set(t, i));
  const aqIdxByTime = new Map<string, number>();
  (aqHourly.time ?? []).forEach((t, i) => aqIdxByTime.set(t, i));

  const hourly: EnvHourlyPoint[] = times.map((time) => {
    const ai = aqIdxByTime.get(time);
    const wi = wxIdxByTime.get(time);
    return {
      time,
      pm25UgM3: ai !== undefined ? (aqHourly.pm2_5?.[ai] ?? null) : null,
      pm10: ai !== undefined ? (aqHourly.pm10?.[ai] ?? null) : null,
      no2: ai !== undefined ? (aqHourly.nitrogen_dioxide?.[ai] ?? null) : null,
      o3: ai !== undefined ? (aqHourly.ozone?.[ai] ?? null) : null,
      co: ai !== undefined ? (aqHourly.carbon_monoxide?.[ai] ?? null) : null,
      usAqi: ai !== undefined ? (aqHourly.us_aqi?.[ai] ?? null) : null,
      europeanAqi: ai !== undefined ? (aqHourly.european_aqi?.[ai] ?? null) : null,
      dust: ai !== undefined ? (aqHourly.dust?.[ai] ?? null) : null,
      temperatureC: wi !== undefined ? (wxHourly.temperature_2m?.[wi] ?? null) : null,
      apparentTemperatureC: wi !== undefined ? (wxHourly.apparent_temperature?.[wi] ?? null) : null,
      relativeHumidityPct: wi !== undefined ? (wxHourly.relative_humidity_2m?.[wi] ?? null) : null,
      windSpeedKmh: wi !== undefined ? (wxHourly.wind_speed_10m?.[wi] ?? null) : null,
      windDirectionDeg: wi !== undefined ? (wxHourly.wind_direction_10m?.[wi] ?? null) : null,
      precipitationProbabilityPct:
        wi !== undefined ? (wxHourly.precipitation_probability?.[wi] ?? null) : null,
      precipitationMm: wi !== undefined ? (wxHourly.precipitation?.[wi] ?? null) : null,
      uvIndex: wi !== undefined ? (wxHourly.uv_index?.[wi] ?? null) : null,
      visibilityM: wi !== undefined ? (wxHourly.visibility?.[wi] ?? null) : null,
      weatherCode: wi !== undefined ? (wxHourly.weather_code?.[wi] ?? null) : null,
    };
  });

  // Pick entry nearest current UTC hour
  const nowMs = Date.now();
  let bestPoint = hourly[0];
  let bestDiff = Infinity;
  for (const pt of hourly) {
    const diff = Math.abs(Date.parse(`${pt.time}:00Z`) - nowMs);
    if (Number.isFinite(diff) && diff < bestDiff) {
      bestDiff = diff;
      bestPoint = pt;
    }
  }

  // Attempt OpenAQ v3 only if OPENAQ_API_KEY is configured
  let stationsAttempted: EnvCacheSnapshot['stationsAttempted'];
  const openAqKey = process.env.OPENAQ_API_KEY?.trim();
  if (!openAqKey) {
    stationsAttempted = {
      status: 'unavailable',
      reason: 'OPENAQ_API_KEY not configured in environment.',
      stationCount: 0,
    };
  } else {
    try {
      const sUrl = `${OPENAQ_V3_BASE_URL}/locations?coordinates=${lat.toFixed(4)},${lon.toFixed(
        4,
      )}&radius=15000&limit=10`;
      const sRes = await fetch(sUrl, {
        headers: { 'X-API-Key': openAqKey, 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(10_000),
      });
      if (!sRes.ok) throw new Error(`OpenAQ HTTP ${sRes.status}`);
      const sJson = (await sRes.json()) as { results?: unknown[] };
      stationsAttempted = {
        status: 'available',
        stationCount: Array.isArray(sJson.results) ? sJson.results.length : 0,
      };
    } catch (err) {
      stationsAttempted = {
        status: 'unavailable',
        reason: err instanceof Error ? err.message : String(err),
        stationCount: 0,
      };
    }
  }

  return {
    cityId,
    lat,
    lon,
    fetchedAt,
    provenance: 'cached',
    airQualitySource: createSourceMeta({
      provenance: 'cached',
      source: 'Open-Meteo Air Quality (CAMS ~45km modelled)',
      timestamp: fetchedAt,
      freshnessSeconds: 0,
      ttlSeconds: 1800,
      license: 'CC-BY 4.0',
      note: 'Cached snapshot for API-outage continuity (underlying grid is CAMS global ~45 km resolution).',
    }),
    weatherSource: createSourceMeta({
      provenance: 'cached',
      source: 'Open-Meteo Weather Forecast',
      timestamp: fetchedAt,
      freshnessSeconds: 0,
      ttlSeconds: 600,
      license: 'CC-BY 4.0',
      note: 'Cached snapshot for API-outage continuity.',
    }),
    note: 'Cached snapshot for API-outage continuity',
    current: bestPoint
      ? {
          pm25UgM3: bestPoint.pm25UgM3,
          pm10: bestPoint.pm10,
          no2: bestPoint.no2,
          o3: bestPoint.o3,
          co: bestPoint.co,
          usAqi: bestPoint.usAqi,
          europeanAqi: bestPoint.europeanAqi,
          dust: bestPoint.dust,
          temperatureC: bestPoint.temperatureC,
          apparentTemperatureC: bestPoint.apparentTemperatureC,
          relativeHumidityPct: bestPoint.relativeHumidityPct,
          windSpeedKmh: bestPoint.windSpeedKmh,
          windDirectionDeg: bestPoint.windDirectionDeg,
          precipitationProbabilityPct: bestPoint.precipitationProbabilityPct,
          precipitationMm: bestPoint.precipitationMm,
          uvIndex: bestPoint.uvIndex,
          visibilityM: bestPoint.visibilityM,
          weatherCode: bestPoint.weatherCode,
        }
      : {
          pm25UgM3: null,
          pm10: null,
          no2: null,
          o3: null,
          co: null,
          usAqi: null,
          europeanAqi: null,
          dust: null,
          temperatureC: null,
          apparentTemperatureC: null,
          relativeHumidityPct: null,
          windSpeedKmh: null,
          windDirectionDeg: null,
          precipitationProbabilityPct: null,
          precipitationMm: null,
          uvIndex: null,
          visibilityM: null,
          weatherCode: null,
        },
    hourly,
    stationsAttempted,
  };
}

/* -------------------------------------------------------------------------- */
/*  City Graph Builder Pipeline                                               */
/* -------------------------------------------------------------------------- */

async function buildCity(cityId: CityId): Promise<void> {
  const city = CITIES[cityId];
  const bbox = city.graphBbox;
  const fetchedAt = new Date().toISOString();

  console.log(`\n=== Building ${city.name} (${cityId}) — ${city.corridorLabel} ===`);
  const { data, mirror } = await fetchOverpassWithFallback(bbox, cityId);

  const rawNodes = new Map<number, OverpassNode>();
  const roadWays: OverpassWay[] = [];
  const parkWays: OverpassWay[] = [];
  const buildingWays: OverpassWay[] = [];
  const poiNodes: OverpassNode[] = [];

  for (const el of data.elements) {
    if (el.type === 'node') {
      rawNodes.set(el.id, el);
      if (el.tags && classifyPoi(el.tags)) {
        poiNodes.push(el);
      }
    } else if (el.type === 'way' && el.tags) {
      if (el.tags.highway && isWayCyclable(el.tags)) {
        roadWays.push(el);
      } else if (
        el.tags.leisure === 'park' ||
        el.tags.leisure === 'garden' ||
        el.tags.leisure === 'nature_reserve' ||
        el.tags.landuse === 'forest' ||
        el.tags.landuse === 'grass' ||
        el.tags.landuse === 'recreation_ground' ||
        el.tags.landuse === 'meadow'
      ) {
        parkWays.push(el);
      } else if (el.tags.building) {
        buildingWays.push(el);
      }
    }
  }

  // Build spatial grids for park adjacency & building density proxy
  const parkGrid = new SpatialGrid(0.0008); // ~85m cells
  for (const pw of parkWays) {
    for (const nid of pw.nodes) {
      const rn = rawNodes.get(nid);
      if (rn) parkGrid.add(rn.lat, rn.lon);
    }
  }

  const buildingGrid = new SpatialGrid(0.001); // ~110m cells
  let buildingsWithHeight = 0;
  for (const bw of buildingWays) {
    if (bw.tags?.height || bw.tags?.['building:levels']) {
      buildingsWithHeight += 1;
    }
    if (bw.center && Number.isFinite(bw.center.lat) && Number.isFinite(bw.center.lon)) {
      buildingGrid.add(bw.center.lat, bw.center.lon);
      continue;
    }
    let sumLat = 0;
    let sumLon = 0;
    let cnt = 0;
    for (const nid of bw.nodes ?? []) {
      const rn = rawNodes.get(nid);
      if (rn) {
        sumLat += rn.lat;
        sumLon += rn.lon;
        cnt += 1;
      }
    }
    if (cnt > 0) {
      buildingGrid.add(sumLat / cnt, sumLon / cnt);
    }
  }

  // Count how many times each node appears in road ways (to preserve intersections & endpoints)
  const nodeUsage = new Map<number, number>();
  for (const w of roadWays) {
    for (let i = 0; i < w.nodes.length; i++) {
      const nid = w.nodes[i];
      if (nid === undefined) continue;
      // Endpoints always count heavily
      const weight = i === 0 || i === w.nodes.length - 1 ? 2 : 1;
      nodeUsage.set(nid, (nodeUsage.get(nid) ?? 0) + weight);
    }
  }

  // Keep intersections, endpoints, traffic signals, crossings — skip redundant collinear mid-nodes
  // to keep city JSON super compact while preserving exact cumulative segment distances.
  const keptNodes = new Map<string, CompactGraphNode>();
  const ensureNode = (osmId: number): CompactGraphNode | null => {
    const id = `n${osmId}`;
    const existing = keptNodes.get(id);
    if (existing) return existing;
    const raw = rawNodes.get(osmId);
    if (!raw) return null;
    const tags = raw.tags ?? {};
    const node: CompactGraphNode = {
      id,
      lat: roundCoord(raw.lat),
      lon: roundCoord(raw.lon),
      eleM: null,
      degree: 0,
      crossing: tags.highway === 'crossing' || Boolean(tags.crossing),
      trafficSignals: tags.highway === 'traffic_signals',
    };
    keptNodes.set(id, node);
    return node;
  };

  const edges: CompactGraphEdge[] = [];
  let maxBuildingDensity = 1;
  const rawBuildingCounts: number[] = [];

  for (const w of roadWays) {
    const tags = w.tags ?? {};
    const highway = tags.highway ?? 'unclassified';
    const surface = tags.surface ?? null;
    const cycleway = normalizeCyclewayTag(tags);
    const lit = parseLitTag(tags.lit);
    const maxspeedKph = parseMaxSpeedKph(tags.maxspeed);
    const access = tags.access ?? null;
    const bicycle = tags.bicycle ?? null;
    const foot = tags.foot ?? null;
    const construction = tags.construction ?? null;
    const stairs = highway === 'steps';
    const sharedPath =
      highway === 'pedestrian' ||
      highway === 'footway' ||
      (highway === 'path' && tags.bicycle !== 'designated');
    const name = tags.name ?? null;

    // One-way logic respecting OSM cycling exemptions
    const onewayRaw = (tags.oneway ?? '').toLowerCase();
    const isOneWayGeneral =
      onewayRaw === 'yes' || onewayRaw === '1' || onewayRaw === 'true' || tags.junction === 'roundabout';
    const isReverseOneWay = onewayRaw === '-1';
    const bicycleExempt =
      tags['oneway:bicycle'] === 'no' ||
      (tags.cycleway ?? '').includes('opposite') ||
      (tags['cycleway:left'] ?? '').includes('opposite');

    const allowForward = !isReverseOneWay || bicycleExempt;
    const allowBackward = !isOneWayGeneral || bicycleExempt || isReverseOneWay;

    // Split way at kept anchor nodes (endpoints, junctions >= 2 usages, signals/crossings)
    let anchorIdx = 0;
    while (anchorIdx < w.nodes.length - 1) {
      const startOsmId = w.nodes[anchorIdx];
      if (startOsmId === undefined) break;
      const startNode = rawNodes.get(startOsmId);
      if (!startNode) {
        anchorIdx += 1;
        continue;
      }

      let dist = 0;
      let prev = startNode;
      let endIdx = anchorIdx + 1;

      while (endIdx < w.nodes.length) {
        const currOsmId = w.nodes[endIdx];
        const curr = currOsmId !== undefined ? rawNodes.get(currOsmId) : undefined;
        if (!curr) {
          endIdx += 1;
          continue;
        }
        dist += haversineDistanceM(prev.lat, prev.lon, curr.lat, curr.lon);
        prev = curr;

        const isLast = endIdx === w.nodes.length - 1;
        const isJunction = (nodeUsage.get(curr.id) ?? 0) >= 2;
        const isSignalOrCrossing =
          curr.tags?.highway === 'traffic_signals' || curr.tags?.highway === 'crossing';

        if (isLast || isJunction || isSignalOrCrossing) {
          break;
        }
        endIdx += 1;
      }

      const endOsmId = w.nodes[Math.min(endIdx, w.nodes.length - 1)];
      if (endOsmId !== undefined && endOsmId !== startOsmId && dist >= 1) {
        const nFrom = ensureNode(startOsmId);
        const nTo = ensureNode(endOsmId);
        if (nFrom && nTo) {
          const midLat = (nFrom.lat + nTo.lat) / 2;
          const midLon = (nFrom.lon + nTo.lon) / 2;
          const parkAdjacent = parkGrid.hasWithin(midLat, midLon, 1);
          const bCount = buildingGrid.countWithinRadiusDeg(midLat, midLon, 1);
          if (bCount > maxBuildingDensity) maxBuildingDensity = bCount;

          const baseProps = {
            distanceM: Number(dist.toFixed(1)),
            highway,
            surface,
            cycleway,
            lit,
            maxspeedKph,
            oneway: isOneWayGeneral && !bicycleExempt,
            access,
            bicycle,
            foot,
            construction,
            sharedPath,
            stairs,
            name,
            parkAdjacent,
          };

          if (allowForward) {
            edges.push({
              id: `e${w.id}_${anchorIdx}_f`,
              from: nFrom.id,
              to: nTo.id,
              ...baseProps,
              buildingDensityProxy: bCount,
              bearingDeg: computeBearingDeg(nFrom.lat, nFrom.lon, nTo.lat, nTo.lon),
            });
            rawBuildingCounts.push(bCount);
            nFrom.degree += 1;
            nTo.degree += 1;
          }

          if (allowBackward) {
            edges.push({
              id: `e${w.id}_${anchorIdx}_r`,
              from: nTo.id,
              to: nFrom.id,
              ...baseProps,
              buildingDensityProxy: bCount,
              bearingDeg: computeBearingDeg(nTo.lat, nTo.lon, nFrom.lat, nFrom.lon),
            });
            rawBuildingCounts.push(bCount);
            nFrom.degree += 1;
            nTo.degree += 1;
          }
        }
      }

      anchorIdx = endIdx;
    }
  }

  // Normalize building density proxy to [0, 1] using 95th-percentile ceiling
  const sortedB = [...rawBuildingCounts].sort((a, b) => a - b);
  const p95 = sortedB[Math.floor(sortedB.length * 0.95)] ?? maxBuildingDensity;
  const normDenom = Math.max(1, p95);
  for (const e of edges) {
    e.buildingDensityProxy = Number(Math.min(1, e.buildingDensityProxy / normDenom).toFixed(3));
  }

  const nodes = Array.from(keptNodes.values());

  // Build POIs (deduplicated, capped to keep fixture compact)
  const pois: POIItem[] = [];
  const seenPoiKeys = new Set<string>();
  const poiMeta = createSourceMeta({
    provenance: 'measured',
    source: 'OpenStreetMap (Overpass API)',
    timestamp: fetchedAt,
    freshnessSeconds: 0,
    ttlSeconds: 86_400,
    license: 'ODbL 1.0',
  });

  for (const pn of poiNodes) {
    const info = pn.tags ? isValidPoiForOutput(pn.tags) : null;
    if (!info) continue;
    const dedupKey = `${info.category}:${pn.lat.toFixed(4)}:${pn.lon.toFixed(4)}`;
    if (seenPoiKeys.has(dedupKey)) continue;
    seenPoiKeys.add(dedupKey);
    pois.push({
      id: `poi_${pn.id}`,
      cityId,
      name: info.label,
      category: info.category,
      lat: roundCoord(pn.lat),
      lng: roundCoord(pn.lon),
      openingHours: pn.tags?.opening_hours,
      meta: poiMeta,
    });
    if (pois.length >= 250) break;
  }

  // Enrich node elevations via Open-Meteo GLO-90
  console.log(`[${cityId}] Enriching elevations for ${nodes.length} nodes via Open-Meteo GLO-90...`);
  const { eleSource, elevatedRatio } = await enrichElevations(nodes, cityId);

  // Connected components & tag completeness stats
  const connectedComponents = computeConnectedComponents(nodes, edges);
  const edgeTotal = Math.max(1, edges.length);
  const pct = (count: number) => Number(((count / edgeTotal) * 100).toFixed(1));

  const tagCompleteness = {
    cyclewayPct: pct(edges.filter((e) => e.cycleway !== null).length),
    surfacePct: pct(edges.filter((e) => e.surface !== null).length),
    litPct: pct(edges.filter((e) => e.lit !== null).length),
    maxspeedPct: pct(edges.filter((e) => e.maxspeedKph !== null).length),
    heightPct:
      buildingWays.length > 0
        ? Number(((buildingsWithHeight / buildingWays.length) * 100).toFixed(1))
        : 0,
  };

  const fixture: CityGraphFixture = {
    meta: {
      cityId,
      cityName: city.name,
      corridorLabel: city.corridorLabel,
      fetchedAt,
      bbox,
      overpassMirror: mirror,
      attribution: '© OpenStreetMap contributors (ODbL 1.0)',
      nodeCount: nodes.length,
      edgeCount: edges.length,
      poiCount: pois.length,
      eleSource,
      eleNote:
        'Open-Meteo Elevation API uses Copernicus GLO-90 (~90 m grid); coarse for micro street grades and overpasses.',
      elevatedNodeRatio: elevatedRatio,
      parkPolygonCount: parkWays.length,
      buildingWayCount: buildingWays.length,
      connectedComponents,
      tagCompleteness,
      provenance: createSourceMeta({
        provenance: 'cached',
        source: `OpenStreetMap via ${new URL(mirror).hostname}`,
        timestamp: fetchedAt,
        freshnessSeconds: 0,
        ttlSeconds: 86_400,
        license: 'ODbL 1.0',
        note: 'Pre-cached real OSM corridor graph for fast browser/serverless routing.',
      }),
    },
    nodes,
    edges,
    pois,
  };

  const citiesDir = path.join(process.cwd(), 'public', 'data', 'cities');
  const envDir = path.join(process.cwd(), 'public', 'data', 'env-cache');
  await mkdir(citiesDir, { recursive: true });
  await mkdir(envDir, { recursive: true });

  const cityFile = path.join(citiesDir, `${cityId}.json`);
  await writeFile(cityFile, JSON.stringify(fixture), 'utf8');
  console.log(
    `[${cityId}] Saved ${cityFile} (${nodes.length} nodes, ${edges.length} directed edges, ${pois.length} POIs, largest CC ${(
      connectedComponents.largestComponentRatio * 100
    ).toFixed(1)}%).`,
  );

  // Fetch & save real environmental cache snapshot
  try {
    console.log(`[${cityId}] Fetching Open-Meteo AQ + Weather cache snapshot...`);
    const envSnapshot = await fetchEnvCacheSnapshot(cityId);
    const envFile = path.join(envDir, `${cityId}.json`);
    await writeFile(envFile, JSON.stringify(envSnapshot), 'utf8');
    console.log(
      `[${cityId}] Saved ${envFile} (PM2.5: ${envSnapshot.current.pm25UgM3 ?? 'n/a'}, Temp: ${
        envSnapshot.current.temperatureC ?? 'n/a'
      }°C).`,
    );
  } catch (err) {
    console.error(
      `[${cityId}] Env cache snapshot failed: ${err instanceof Error ? err.message : String(err)}`,
    );
  }
}

async function main(): Promise<void> {
  const cityArg = process.argv.find((a) => a.startsWith('--city='))?.split('=')[1];
  const targets: CityId[] = cityArg
    ? (cityArg.split(',').map((s) => s.trim()).filter(Boolean) as CityId[])
    : ['delhi', 'san-francisco', 'bengaluru'];

  for (const id of targets) {
    if (!CITIES[id]) {
      console.error(`Unknown city "${id}". Valid options: delhi, san-francisco, bengaluru`);
      process.exitCode = 1;
      continue;
    }
    try {
      await buildCity(id);
    } catch (err) {
      console.error(`[${id}] FAILED:`, err instanceof Error ? err.message : String(err));
      process.exitCode = 1;
    }
    await SLEEP(2000);
  }
}

main();
