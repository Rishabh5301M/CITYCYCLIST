import { NextResponse } from 'next/server';
import { z } from 'zod';
import { NOMINATIM_SEARCH_URL, USER_AGENT } from '@/lib/data/city-graph';
import { checkRateLimit, getClientIp, MemoryTtlCache } from '@/lib/data/rate-limit';
import { createSourceMeta } from '@/lib/utils';

export const runtime = 'nodejs';

const querySchema = z.object({
  q: z.string().trim().min(3, 'Query must be at least 3 characters.').max(160),
  limit: z.coerce.number().int().min(1).max(8).default(5),
});

interface NominatimItem {
  place_id: number;
  display_name: string;
  lat: string;
  lon: string;
  type?: string;
  class?: string;
}

interface GeocodeResponse {
  query: string;
  results: Array<{
    id: string;
    label: string;
    lat: number;
    lon: number;
    type?: string;
    category?: string;
  }>;
  meta: ReturnType<typeof createSourceMeta>;
}

const geocodeCache = new MemoryTtlCache<GeocodeResponse>(250);

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = querySchema.safeParse({
    q: searchParams.get('q') ?? '',
    limit: searchParams.get('limit') ?? 5,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid geocode query.',
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { q, limit } = parsed.data;
  const cacheKey = `${q.toLowerCase()}:${limit}`;
  const cached = geocodeCache.get(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      status: 200,
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' },
    });
  }

  const ip = getClientIp(request);
  const rl = checkRateLimit(`geocode:${ip}`, 10, 10_000);
  if (!rl.allowed) {
    return NextResponse.json(
      {
        error: 'Rate limit exceeded for geocoding proxy. Please slow down.',
        retryAfterMs: rl.retryAfterMs,
      },
      { status: 429 },
    );
  }

  try {
    const url = new URL(NOMINATIM_SEARCH_URL);
    url.searchParams.set('q', q);
    url.searchParams.set('format', 'jsonv2');
    url.searchParams.set('limit', String(limit));
    url.searchParams.set('addressdetails', '0');

    const res = await fetch(url.toString(), {
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8_000),
    });

    if (!res.ok) {
      return NextResponse.json(
        {
          error: 'Nominatim geocoding service returned an error.',
          status: res.status,
        },
        { status: res.status === 429 ? 429 : 502 },
      );
    }

    const items = (await res.json()) as NominatimItem[];
    const responseBody: GeocodeResponse = {
      query: q,
      results: (Array.isArray(items) ? items : [])
        .map((item) => ({
          id: String(item.place_id),
          label: item.display_name,
          lat: Number.parseFloat(item.lat),
          lon: Number.parseFloat(item.lon),
          type: item.type,
          category: item.class,
        }))
        .filter((r) => Number.isFinite(r.lat) && Number.isFinite(r.lon)),
      meta: createSourceMeta({
        provenance: 'measured',
        source: 'OpenStreetMap Nominatim',
        freshnessSeconds: 0,
        ttlSeconds: 3600,
        license: 'ODbL 1.0',
      }),
    };

    geocodeCache.set(cacheKey, responseBody, 3600);
    return NextResponse.json(responseBody, {
      status: 200,
      headers: { 'Cache-Control': 'public, s-maxage=3600, stale-while-revalidate=7200' },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: 'Geocoding upstream unavailable or timed out.',
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 503 },
    );
  }
}
