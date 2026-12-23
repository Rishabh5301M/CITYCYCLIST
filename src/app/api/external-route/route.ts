import { NextResponse } from 'next/server';
import { z } from 'zod';
import { OSRM_BIKE_ROUTE_URL, USER_AGENT } from '@/lib/data/city-graph';
import { createSourceMeta } from '@/lib/utils';
import type { ExternalRouteResult, GeoCoordinate } from '@/types/citycyclist';

export const runtime = 'nodejs';

const querySchema = z.object({
  fromLat: z.coerce.number().min(-90).max(90),
  fromLon: z.coerce.number().min(-180).max(180),
  toLat: z.coerce.number().min(-90).max(90),
  toLon: z.coerce.number().min(-180).max(180),
});

interface OsrmResponse {
  code?: string;
  routes?: Array<{
    distance: number;
    duration: number;
    geometry?: {
      type: 'LineString';
      coordinates: Array<[number, number]>;
    };
  }>;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    fromLat: searchParams.get('fromLat'),
    fromLon: searchParams.get('fromLon'),
    toLat: searchParams.get('toLat'),
    toLon: searchParams.get('toLon'),
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid external route coordinates (fromLat, fromLon, toLat, toLon required).',
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { fromLat, fromLon, toLat, toLon } = parsed.data;
  const url = `${OSRM_BIKE_ROUTE_URL}/${fromLon.toFixed(6)},${fromLat.toFixed(
    6,
  )};${toLon.toFixed(6)},${toLat.toFixed(6)}?overview=full&geometries=geojson`;

  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(9_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error: 'OSRM cycling fallback service returned an error.',
          status: res.status,
        },
        { status: 502 },
      );
    }

    const json = (await res.json()) as OsrmResponse;
    const route = json.routes?.[0];
    if (json.code !== 'Ok' || !route || !route.geometry?.coordinates) {
      return NextResponse.json(
        {
          error: 'No cycling corridor found between the requested coordinates.',
          code: json.code ?? 'Unknown',
        },
        { status: 404 },
      );
    }

    const coords: GeoCoordinate[] = route.geometry.coordinates.map(([lng, lat]) => [lng, lat]);
    const body: ExternalRouteResult = {
      mode: 'external-corridor-fallback',
      distanceM: Math.round(route.distance),
      durationS: Math.round(route.duration),
      coordinates: coords,
      provider: 'router.project-osrm.org (bike profile)',
      note: 'External corridor fallback for points outside the 3 cached CityCyclist demo graphs.',
      meta: createSourceMeta({
        provenance: 'modelled',
        source: 'OSRM Public Cycling Router',
        freshnessSeconds: 0,
        ttlSeconds: 300,
        license: 'ODbL 1.0',
        note: 'External corridor fallback — not scored against cached graph edge tags.',
      }),
    };

    return NextResponse.json(body, {
      status: 200,
      headers: { 'Cache-Control': 'public, s-maxage=300, stale-while-revalidate=600' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'External OSRM cycling router unavailable or timed out.',
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 503 },
    );
  }
}
