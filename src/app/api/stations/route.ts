import { NextResponse } from 'next/server';
import { z } from 'zod';
import { CACHE_TTLS } from '@/lib/constants';
import { MemoryTtlCache } from '@/lib/data/rate-limit';
import { lookupOpenAqStations } from '@/lib/data/stations-service';
import type { StationLookupResult } from '@/types/citycyclist';

export const runtime = 'nodejs';

const querySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
  radiusKm: z.coerce.number().min(1).max(25).default(15),
});

const stationsCache = new MemoryTtlCache<StationLookupResult>(120);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    lat: searchParams.get('lat'),
    lon: searchParams.get('lon'),
    radiusKm: searchParams.get('radiusKm') ?? 15,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid station lookup parameters (lat, lon required).',
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { lat, lon, radiusKm } = parsed.data;
  const cacheKey = `${lat.toFixed(2)}:${lon.toFixed(2)}:${radiusKm}`;
  const cached = stationsCache.get(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      status: 200,
      headers: {
        'Cache-Control': `public, s-maxage=${CACHE_TTLS.openAqStationsS}, stale-while-revalidate=${CACHE_TTLS.openAqStationsS}`,
      },
    });
  }

  const result = await lookupOpenAqStations({ lat, lon, radiusKm });
  // Cache available results for 15 min, unavailable briefly (60s) to avoid hammering
  stationsCache.set(cacheKey, result, result.status === 'available' ? CACHE_TTLS.openAqStationsS : 60);

  return NextResponse.json(result, {
    status: 200,
    headers: {
      'Cache-Control':
        result.status === 'available'
          ? `public, s-maxage=${CACHE_TTLS.openAqStationsS}`
          : 'no-store',
    },
  });
}
