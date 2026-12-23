/**
 * CityCyclist — External Corridor Fallback Adapter
 *
 * Calls Prompt 1's GET /api/external-route ONLY when origin/destination fall
 * outside all 3 cached CityCyclist city graph bounding boxes.
 * Clearly flags engineMode = "external-corridor-fallback" and degraded confidence.
 */

import { CITIES, ROUTE_PROFILES } from '@/lib/constants';
import { createSourceMeta } from '@/lib/utils';
import type {
  CityId,
  ExternalRouteResult,
  GeoCoordinate,
  RoutingSuiteResult,
} from '@/types/citycyclist';
import { isPointInsideBbox } from './graph-utils';

export function findCoveringCityId(
  fromLat: number,
  fromLon: number,
  toLat: number,
  toLon: number,
): CityId | null {
  for (const city of Object.values(CITIES)) {
    if (
      isPointInsideBbox(fromLat, fromLon, city.graphBbox, 0.005) &&
      isPointInsideBbox(toLat, toLon, city.graphBbox, 0.005)
    ) {
      return city.id;
    }
  }
  return null;
}

export async function fetchExternalCorridorFallback(params: {
  fromLat: number;
  fromLon: number;
  toLat: number;
  toLon: number;
  baseUrl?: string;
}): Promise<{
  ok: boolean;
  suite: RoutingSuiteResult | null;
  error?: string;
}> {
  const startMs = Date.now();
  const base = params.baseUrl ?? '';
  const url = `${base}/api/external-route?fromLat=${params.fromLat}&fromLon=${params.fromLon}&toLat=${params.toLat}&toLon=${params.toLon}`;

  try {
    const res = await fetch(url, { cache: 'no-store' });
    if (!res.ok) {
      const errJson = (await res.json().catch(() => null)) as { error?: string } | null;
      return {
        ok: false,
        suite: null,
        error: errJson?.error ?? `External OSRM fallback returned HTTP ${res.status}`,
      };
    }

    const data = (await res.json()) as ExternalRouteResult;
    const coords: GeoCoordinate[] = data.coordinates;
    const meta = createSourceMeta({
      provenance: 'modelled',
      source: 'OSRM External Corridor Fallback',
      note: 'Outside cached CityCyclist OSM graphs — road-level safety tags, cycleway buffer & micro-elevation are unavailable.',
    });

    return {
      ok: true,
      suite: {
        requestId: `ext_${Date.now()}`,
        cityId: 'delhi',
        engineMode: 'external-corridor-fallback',
        originSnap: null,
        destinationSnap: null,
        alternatives: [],
        paretoFrontierIds: [],
        dominatedIds: [],
        sharedEdgeIds: [],
        fastestRouteId: null,
        constraintRelaxedWarning: null,
        precomputeTimeMs: 0,
        computeTimeMs: Date.now() - startMs,
        notices: [
          `External corridor fallback active via ${data.provider}: ${(data.distanceM / 1000).toFixed(
            1,
          )} km, ${Math.round(data.durationS / 60)} min (${coords.length} coords).`,
          meta.note ?? 'Reduced confidence outside cached demo city graphs.',
          `Default profile reference: ${ROUTE_PROFILES.balanced.label}.`,
        ],
      },
    };
  } catch (err) {
    return {
      ok: false,
      suite: null,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
