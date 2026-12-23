import { getServerEnv } from '@/lib/env';
import { OPENAQ_V3_BASE_URL, USER_AGENT, haversineDistanceM } from '@/lib/data/city-graph';
import { createSourceMeta } from '@/lib/utils';
import type { StationLookupResult } from '@/types/citycyclist';

interface OpenAqLocation {
  id: number;
  name?: string;
  coordinates?: { latitude?: number; longitude?: number };
  provider?: { name?: string };
  isMonitor?: boolean;
  datetimeLast?: { utc?: string };
  sensors?: Array<{
    id: number;
    parameter?: { name?: string; units?: string };
  }>;
}

interface OpenAqLatestResult {
  sensorsId?: number;
  value?: number;
  datetime?: { utc?: string };
  coordinates?: { latitude?: number; longitude?: number };
}

/**
 * Queries OpenAQ v3 for nearby measured ground monitoring stations.
 * Never throws or returns fake readings when OPENAQ_API_KEY is missing or upstream fails.
 */
export async function lookupOpenAqStations(params: {
  lat: number;
  lon: number;
  radiusKm: number;
  apiKeyOverride?: string | undefined;
}): Promise<StationLookupResult> {
  const { lat, lon, radiusKm } = params;
  const apiKey =
    params.apiKeyOverride !== undefined
      ? params.apiKeyOverride
      : getServerEnv().openAqApiKey;
  const nowIso = new Date().toISOString();

  if (!apiKey || apiKey.trim().length === 0) {
    return {
      status: 'unavailable',
      statusCode: 'unconfigured',
      provenance: 'unknown',
      stations: [],
      reason:
        'Unavailable — OPENAQ_API_KEY not configured on server (CAMS modelled fallback active).',
      meta: createSourceMeta({
        provenance: 'unknown',
        source: 'OpenAQ v3',
        timestamp: nowIso,
        note: 'API key missing; returning explicit unconfigured status instead of fabricated data.',
      }),
    };
  }

  try {
    const radiusM = Math.min(25_000, Math.max(1_000, Math.round(radiusKm * 1000)));
    const locUrl = `${OPENAQ_V3_BASE_URL}/locations?coordinates=${lat.toFixed(4)},${lon.toFixed(
      4,
    )}&radius=${radiusM}&limit=60&parameters_id=2`;

    const locRes = await fetch(locUrl, {
      headers: {
        'X-API-Key': apiKey,
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(9_000),
    });

    if (locRes.status === 401 || locRes.status === 403) {
      return {
        status: 'unavailable',
        statusCode: 'auth_error',
        provenance: 'unknown',
        stations: [],
        reason: `Unavailable — OpenAQ authentication failed (HTTP ${locRes.status}). Check OPENAQ_API_KEY.`,
        meta: createSourceMeta({
          provenance: 'unknown',
          source: 'OpenAQ v3',
          timestamp: nowIso,
          note: `Upstream HTTP ${locRes.status} authentication failure.`,
        }),
      };
    }

    if (locRes.status === 429) {
      return {
        status: 'unavailable',
        statusCode: 'rate_limited',
        provenance: 'unknown',
        stations: [],
        reason:
          'Unavailable — OpenAQ v3 rate limit exceeded (HTTP 429); CAMS modelled fallback active.',
        meta: createSourceMeta({
          provenance: 'unknown',
          source: 'OpenAQ v3',
          timestamp: nowIso,
          note: 'HTTP 429 rate limited.',
        }),
      };
    }

    if (!locRes.ok) {
      return {
        status: 'unavailable',
        statusCode: 'upstream_error',
        provenance: 'unknown',
        stations: [],
        reason: `Unavailable — OpenAQ v3 upstream error (HTTP ${locRes.status}).`,
        meta: createSourceMeta({
          provenance: 'unknown',
          source: 'OpenAQ v3',
          timestamp: nowIso,
          note: `Upstream HTTP ${locRes.status}.`,
        }),
      };
    }

    const locJson = (await locRes.json()) as { results?: OpenAqLocation[] };
    const locations = Array.isArray(locJson.results) ? locJson.results : [];

    // Prioritize actively reporting stations (within last 7 days) before falling back to older ones,
    // so decommissioned 2016-2024 monitors don't crowd out live sensors for Layer 3 calibration.
    const nowMs = Date.now();
    const withDist = locations
      .map((loc) => {
        const sLat = loc.coordinates?.latitude;
        const sLon = loc.coordinates?.longitude;
        if (typeof sLat !== 'number' || typeof sLon !== 'number') return null;
        const lastMs = loc.datetimeLast?.utc ? Date.parse(loc.datetimeLast.utc) : NaN;
        const ageHours = Number.isFinite(lastMs) ? (nowMs - lastMs) / 3_600_000 : Infinity;
        return {
          loc,
          lat: sLat,
          lon: sLon,
          ageHours,
          isFresh: ageHours <= 168,
          distanceKm: Number((haversineDistanceM(lat, lon, sLat, sLon) / 1000).toFixed(2)),
        };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null)
      .sort((a, b) => {
        if (a.isFresh !== b.isFresh) return a.isFresh ? -1 : 1;
        return a.distanceKm - b.distanceKm;
      })
      .slice(0, 8);

    const stations = await Promise.all(
      withDist.map(async (entry) => {
        const pm25Sensor = entry.loc.sensors?.find(
          (s) => s.parameter?.name?.toLowerCase() === 'pm25',
        );
        let pm25Val: number | null = null;
        let lastUpdated: string | null = entry.loc.datetimeLast?.utc ?? null;

        try {
          const latestUrl = `${OPENAQ_V3_BASE_URL}/locations/${entry.loc.id}/latest`;
          const latestRes = await fetch(latestUrl, {
            headers: {
              'X-API-Key': apiKey,
              'User-Agent': USER_AGENT,
              Accept: 'application/json',
            },
            signal: AbortSignal.timeout(5_000),
          });
          if (latestRes.ok) {
            const latestJson = (await latestRes.json()) as { results?: OpenAqLatestResult[] };
            const results = Array.isArray(latestJson.results) ? latestJson.results : [];
            const match = pm25Sensor
              ? results.find((r) => r.sensorsId === pm25Sensor.id)
              : results[0];
            if (match && typeof match.value === 'number' && Number.isFinite(match.value)) {
              pm25Val = Number(match.value.toFixed(1));
              lastUpdated = match.datetime?.utc ?? lastUpdated;
            }
          }
        } catch {
          // Leave pm25Val null if per-station latest fetch times out.
        }

        const paramsList = Array.from(
          new Set(
            (entry.loc.sensors ?? [])
              .map((s) => s.parameter?.name)
              .filter((p): p is string => Boolean(p)),
          ),
        );
        const sensorType: 'reference_grade' | 'air_sensor' | 'unknown' =
          entry.loc.isMonitor === true
            ? 'reference_grade'
            : entry.loc.isMonitor === false
              ? 'air_sensor'
              : 'unknown';

        return {
          id: `openaq_${entry.loc.id}`,
          name: entry.loc.name ?? `Station ${entry.loc.id}`,
          provider: entry.loc.provider?.name ?? 'OpenAQ',
          lat: entry.lat,
          lon: entry.lon,
          distanceKm: entry.distanceKm,
          pm25UgM3: pm25Val,
          lastUpdated,
          isReferenceGrade: Boolean(entry.loc.isMonitor),
          sensorType,
          parameters: paramsList,
          provenance: 'measured' as const,
        };
      }),
    );

    if (stations.length === 0) {
      return {
        status: 'unavailable',
        statusCode: 'ok_empty',
        provenance: 'unknown',
        stations: [],
        reason: `0 OpenAQ v3 stations found within ${radiusKm} km — CAMS modelled fallback active.`,
        meta: createSourceMeta({
          provenance: 'measured',
          source: 'OpenAQ v3',
          timestamp: nowIso,
          freshnessSeconds: 0,
          ttlSeconds: 900,
          license: 'CC-BY 4.0',
          note: 'Authenticated OpenAQ v3 query returned zero stations within search radius.',
        }),
      };
    }

    return {
      status: 'available',
      statusCode: 'available',
      provenance: 'measured',
      stations,
      meta: createSourceMeta({
        provenance: 'measured',
        source: 'OpenAQ v3',
        timestamp: nowIso,
        freshnessSeconds: 0,
        ttlSeconds: 900,
        license: 'CC-BY 4.0',
      }),
    };
  } catch (err) {
    return {
      status: 'unavailable',
      statusCode: 'upstream_error',
      provenance: 'unknown',
      stations: [],
      reason: `Unavailable — OpenAQ v3 upstream error (${err instanceof Error ? err.message : String(err)}).`,
      meta: createSourceMeta({
        provenance: 'unknown',
        source: 'OpenAQ v3',
        timestamp: nowIso,
      }),
    };
  }
}
