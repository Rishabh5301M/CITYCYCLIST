import { NextResponse } from 'next/server';
import { CACHE_TTLS } from '@/lib/constants';
import {
  OPEN_METEO_AIR_QUALITY_URL,
  OPEN_METEO_WEATHER_URL,
  USER_AGENT,
  environmentQuerySchema,
  findNearestCityId,
  loadEnvCacheSnapshot,
} from '@/lib/data/city-graph';
import { MemoryTtlCache } from '@/lib/data/rate-limit';
import { createSourceMeta } from '@/lib/utils';
import type { DataProvenance, EnvCacheSnapshot, EnvHourlyPoint } from '@/types/citycyclist';

export const runtime = 'nodejs';

interface EnvironmentApiResponse {
  status: 'ok' | 'degraded' | 'unavailable';
  provenance: DataProvenance;
  lat: number;
  lon: number;
  fetchedAt: string;
  current: EnvCacheSnapshot['current'] | null;
  hourly: EnvHourlyPoint[];
  airQualitySource: ReturnType<typeof createSourceMeta>;
  weatherSource: ReturnType<typeof createSourceMeta>;
  notices: string[];
}

const envResponseCache = new MemoryTtlCache<EnvironmentApiResponse>(120);

function pickCurrentPoint(hourly: EnvHourlyPoint[]): EnvHourlyPoint | null {
  if (hourly.length === 0) return null;
  const nowMs = Date.now();
  let best = hourly[0] ?? null;
  let bestDiff = Infinity;
  for (const pt of hourly) {
    const t = Date.parse(pt.time.endsWith('Z') ? pt.time : `${pt.time}:00Z`);
    const diff = Math.abs(t - nowMs);
    if (Number.isFinite(diff) && diff < bestDiff) {
      bestDiff = diff;
      best = pt;
    }
  }
  return best;
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const parsed = environmentQuerySchema.safeParse({
    lat: searchParams.get('lat'),
    lon: searchParams.get('lon'),
    hours: searchParams.get('hours') ?? 24,
    pastDays: searchParams.get('pastDays') ?? searchParams.get('past_days') ?? 1,
  });

  if (!parsed.success) {
    return NextResponse.json(
      {
        error: 'Invalid environment query parameters (lat, lon required).',
        issues: parsed.error.flatten().fieldErrors,
      },
      { status: 400 },
    );
  }

  const { lat, lon, hours, pastDays } = parsed.data;
  const cacheKey = `${lat.toFixed(2)}:${lon.toFixed(2)}:${hours}:${pastDays}`;
  const cached = envResponseCache.get(cacheKey);
  if (cached) {
    return NextResponse.json(cached, {
      status: 200,
      headers: {
        'Cache-Control': `public, s-maxage=${CACHE_TTLS.openMeteoWeatherS}, stale-while-revalidate=${CACHE_TTLS.openMeteoAirQualityS}`,
      },
    });
  }

  const aqUrl = new URL(OPEN_METEO_AIR_QUALITY_URL);
  aqUrl.searchParams.set('latitude', lat.toFixed(4));
  aqUrl.searchParams.set('longitude', lon.toFixed(4));
  aqUrl.searchParams.set(
    'hourly',
    'pm2_5,pm10,nitrogen_dioxide,ozone,carbon_monoxide,us_aqi,european_aqi,dust',
  );
  aqUrl.searchParams.set('past_days', String(pastDays));
  aqUrl.searchParams.set('forecast_days', hours > 24 ? '3' : '2');
  aqUrl.searchParams.set('timezone', 'GMT');

  const wxUrl = new URL(OPEN_METEO_WEATHER_URL);
  wxUrl.searchParams.set('latitude', lat.toFixed(4));
  wxUrl.searchParams.set('longitude', lon.toFixed(4));
  wxUrl.searchParams.set(
    'hourly',
    'temperature_2m,apparent_temperature,relative_humidity_2m,wind_speed_10m,wind_direction_10m,precipitation_probability,precipitation,uv_index,visibility,weather_code',
  );
  wxUrl.searchParams.set('past_days', String(pastDays));
  wxUrl.searchParams.set('forecast_days', hours > 24 ? '3' : '2');
  wxUrl.searchParams.set('timezone', 'GMT');

  const fetchedAt = new Date().toISOString();

  try {
    const [aqRes, wxRes] = await Promise.all([
      fetch(aqUrl.toString(), {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(9_000),
      }),
      fetch(wxUrl.toString(), {
        headers: { 'User-Agent': USER_AGENT },
        signal: AbortSignal.timeout(9_000),
      }),
    ]);

    if (!aqRes.ok || !wxRes.ok) {
      throw new Error(
        `Open-Meteo HTTP status AQ=${aqRes.status}, Weather=${wxRes.status}`,
      );
    }

    const aqJson = (await aqRes.json()) as {
      hourly?: Record<string, Array<number | string | null>>;
    };
    const wxJson = (await wxRes.json()) as {
      hourly?: Record<string, Array<number | string | null>>;
    };

    const aqTimes = (aqJson.hourly?.time ?? []) as string[];
    const wxTimes = (wxJson.hourly?.time ?? []) as string[];
    const aqIdx = new Map<string, number>();
    aqTimes.forEach((t, i) => aqIdx.set(t, i));
    const wxIdx = new Map<string, number>();
    wxTimes.forEach((t, i) => wxIdx.set(t, i));

    const numAt = (
      src: Record<string, Array<number | string | null>> | undefined,
      field: string,
      idx: number | undefined,
    ): number | null => {
      if (!src || idx === undefined) return null;
      const v = src[field]?.[idx];
      return typeof v === 'number' && Number.isFinite(v) ? v : null;
    };

    const allTimes = wxTimes.length > 0 ? wxTimes : aqTimes;
    const allHourly: EnvHourlyPoint[] = allTimes.map((time) => {
      const ai = aqIdx.get(time);
      const wi = wxIdx.get(time);
      return {
        time,
        pm25UgM3: numAt(aqJson.hourly, 'pm2_5', ai),
        pm10: numAt(aqJson.hourly, 'pm10', ai),
        no2: numAt(aqJson.hourly, 'nitrogen_dioxide', ai),
        o3: numAt(aqJson.hourly, 'ozone', ai),
        co: numAt(aqJson.hourly, 'carbon_monoxide', ai),
        usAqi: numAt(aqJson.hourly, 'us_aqi', ai),
        europeanAqi: numAt(aqJson.hourly, 'european_aqi', ai),
        dust: numAt(aqJson.hourly, 'dust', ai),
        temperatureC: numAt(wxJson.hourly, 'temperature_2m', wi),
        apparentTemperatureC: numAt(wxJson.hourly, 'apparent_temperature', wi),
        relativeHumidityPct: numAt(wxJson.hourly, 'relative_humidity_2m', wi),
        windSpeedKmh: numAt(wxJson.hourly, 'wind_speed_10m', wi),
        windDirectionDeg: numAt(wxJson.hourly, 'wind_direction_10m', wi),
        precipitationProbabilityPct: numAt(wxJson.hourly, 'precipitation_probability', wi),
        precipitationMm: numAt(wxJson.hourly, 'precipitation', wi),
        uvIndex: numAt(wxJson.hourly, 'uv_index', wi),
        visibilityM: numAt(wxJson.hourly, 'visibility', wi),
        weatherCode: numAt(wxJson.hourly, 'weather_code', wi),
      };
    });

    const currentPt = pickCurrentPoint(allHourly);
    const nowIdx = currentPt ? allHourly.findIndex((p) => p.time === currentPt.time) : 0;
    const sliceStart = Math.max(0, nowIdx - pastDays * 24);
    const sliceEnd = Math.min(allHourly.length, Math.max(0, nowIdx) + hours);
    const hourly = allHourly.slice(sliceStart, sliceEnd);

    const body: EnvironmentApiResponse = {
      status: 'ok',
      provenance: 'modelled',
      lat,
      lon,
      fetchedAt,
      current: currentPt
        ? {
            pm25UgM3: currentPt.pm25UgM3,
            pm10: currentPt.pm10,
            no2: currentPt.no2,
            o3: currentPt.o3,
            co: currentPt.co,
            usAqi: currentPt.usAqi,
            europeanAqi: currentPt.europeanAqi,
            dust: currentPt.dust,
            temperatureC: currentPt.temperatureC,
            apparentTemperatureC: currentPt.apparentTemperatureC,
            relativeHumidityPct: currentPt.relativeHumidityPct,
            windSpeedKmh: currentPt.windSpeedKmh,
            windDirectionDeg: currentPt.windDirectionDeg,
            precipitationProbabilityPct: currentPt.precipitationProbabilityPct,
            precipitationMm: currentPt.precipitationMm,
            uvIndex: currentPt.uvIndex,
            visibilityM: currentPt.visibilityM,
            weatherCode: currentPt.weatherCode,
          }
        : null,
      hourly,
      airQualitySource: createSourceMeta({
        provenance: 'modelled',
        source: 'Open-Meteo Air Quality (CAMS ~45 km global model)',
        timestamp: fetchedAt,
        freshnessSeconds: 0,
        ttlSeconds: CACHE_TTLS.openMeteoAirQualityS,
        license: 'CC-BY 4.0',
        note: 'CAMS global model (~45 km resolution) captures regional airshed trends, not street-canyon spikes.',
      }),
      weatherSource: createSourceMeta({
        provenance: 'modelled',
        source: 'Open-Meteo Weather Forecast',
        timestamp: fetchedAt,
        freshnessSeconds: 0,
        ttlSeconds: CACHE_TTLS.openMeteoWeatherS,
        license: 'CC-BY 4.0',
      }),
      notices: [
        'Air quality uses Open-Meteo CAMS global reanalysis/forecast (~45 km grid resolution) — tagged modelled.',
      ],
    };

    envResponseCache.set(cacheKey, body, CACHE_TTLS.openMeteoWeatherS);
    return NextResponse.json(body, {
      status: 200,
      headers: {
        'Cache-Control': `public, s-maxage=${CACHE_TTLS.openMeteoWeatherS}, stale-while-revalidate=${CACHE_TTLS.openMeteoAirQualityS}`,
      },
    });
  } catch (err) {
    // Graceful fallback to nearest cached snapshot on disk
    const nearestCityId = findNearestCityId(lat, lon);
    const fallback = await loadEnvCacheSnapshot(nearestCityId);
    const errMsg = err instanceof Error ? err.message : String(err);

    if (fallback) {
      const ageS = Math.max(
        0,
        Math.round((Date.now() - Date.parse(fallback.fetchedAt)) / 1000),
      );
      return NextResponse.json(
        {
          status: 'degraded',
          provenance: 'cached',
          lat,
          lon,
          fetchedAt: fallback.fetchedAt,
          current: fallback.current,
          hourly: fallback.hourly.slice(0, pastDays * 24 + hours),
          airQualitySource: { ...fallback.airQualitySource, freshnessSeconds: ageS },
          weatherSource: { ...fallback.weatherSource, freshnessSeconds: ageS },
          notices: [
            `Live Open-Meteo fetch failed (${errMsg}). Serving cached snapshot for ${nearestCityId} captured at ${fallback.fetchedAt}.`,
          ],
        } satisfies EnvironmentApiResponse,
        {
          status: 200,
          headers: { 'Cache-Control': 'public, s-maxage=120' },
        },
      );
    }

    return NextResponse.json(
      {
        status: 'unavailable',
        provenance: 'unknown',
        lat,
        lon,
        fetchedAt,
        current: null,
        hourly: [],
        airQualitySource: createSourceMeta({
          provenance: 'unknown',
          source: 'Open-Meteo Air Quality',
          timestamp: fetchedAt,
          note: errMsg,
        }),
        weatherSource: createSourceMeta({
          provenance: 'unknown',
          source: 'Open-Meteo Weather',
          timestamp: fetchedAt,
          note: errMsg,
        }),
        notices: [`Live Open-Meteo fetch failed (${errMsg}) and no cached snapshot is available.`],
      } satisfies EnvironmentApiResponse,
      { status: 503 },
    );
  }
}
