import { NextResponse } from 'next/server';
import { cityIdSchema, loadCityGraphFixture } from '@/lib/data/city-graph';
import { CACHE_TTLS } from '@/lib/constants';
import { summarizeGraphAccess } from '@/lib/routing/access';

export const runtime = 'nodejs';

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const rawCity = searchParams.get('city');
  const summaryOnly = searchParams.get('summary') === '1';

  const parsed = cityIdSchema.safeParse(rawCity);
  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid or missing city parameter.',
        validCities: ['delhi', 'san-francisco', 'bengaluru'],
      },
      { status: 400 },
    );
  }

  const cityId = parsed.data;
  try {
    const fixture = await loadCityGraphFixture(cityId);
    if (!fixture) {
      return NextResponse.json(
        {
          error: `Cached city graph for "${cityId}" has not been generated yet.`,
          hint: 'Run `npm.cmd run data:build` to fetch real OpenStreetMap data from Overpass.',
          cityId,
        },
        { status: 404 },
      );
    }

    const payload = summaryOnly
      ? { meta: fixture.meta, accessDiagnostics: summarizeGraphAccess(fixture.edges) }
      : fixture;
    return NextResponse.json(payload, {
      status: 200,
      headers: {
        'Cache-Control': `public, s-maxage=${CACHE_TTLS.cityGraphS}, stale-while-revalidate=${CACHE_TTLS.cityGraphS}`,
      },
    });
  } catch (err) {
    return NextResponse.json(
      {
        error: `Failed to load city graph for "${cityId}".`,
        detail: err instanceof Error ? err.message : String(err),
      },
      { status: 503 },
    );
  }
}
