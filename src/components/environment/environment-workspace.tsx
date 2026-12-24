'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceArea,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ArrowRight,
  CloudFog,
  CloudRain,
  CloudSun,
  Droplets,
  Eye,
  MapPin,
  Radio,
  Search,
  Sun,
  Thermometer,
  Wind,
} from 'lucide-react';
import { z } from 'zod';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { CITIES, CITY_LIST } from '@/lib/constants';
import {
  classifyHeatStress,
  classifyWetRoadRisk,
  computeIndiaNaqiPm25,
} from '@/lib/engines';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  EnvHourlyPoint,
  StationLookupResult,
  WetRoadRiskLevel,
} from '@/types/citycyclist';
import type { EnvMetricLayer } from './environment-map';

const EnvironmentMap = dynamic(
  () => import('./environment-map').then((m) => m.EnvironmentMap),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[260px] w-full rounded-lg md:h-[420px]" />,
  },
);

const coordFormSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

type EnvPrimaryTab = 'air' | 'weather' | 'stations';

const POLLUTANT_PILLS: Array<{
  id: EnvMetricLayer;
  label: string;
  unit: string;
  extract: (pt: EnvHourlyPoint) => number | null;
}> = [
  { id: 'pm25', label: 'PM₂.₅', unit: 'µg/m³', extract: (p) => p.pm25UgM3 },
  { id: 'pm10', label: 'PM₁₀', unit: 'µg/m³', extract: (p) => p.pm10 },
  { id: 'no2', label: 'NO₂', unit: 'µg/m³', extract: (p) => p.no2 },
  { id: 'o3', label: 'O₃', unit: 'µg/m³', extract: (p) => p.o3 },
  { id: 'co', label: 'CO', unit: 'µg/m³', extract: (p) => p.co },
  { id: 'aqi', label: 'AQI', unit: '', extract: (p) => p.usAqi },
];

const ALL_METRICS: Record<
  EnvMetricLayer,
  { label: string; unit: string; extract: (pt: EnvHourlyPoint) => number | null }
> = {
  pm25: { label: 'PM₂.₅', unit: 'µg/m³', extract: (p) => p.pm25UgM3 },
  pm10: { label: 'PM₁₀', unit: 'µg/m³', extract: (p) => p.pm10 },
  no2: { label: 'NO₂', unit: 'µg/m³', extract: (p) => p.no2 },
  o3: { label: 'O₃', unit: 'µg/m³', extract: (p) => p.o3 },
  co: { label: 'CO', unit: 'µg/m³', extract: (p) => p.co },
  aqi: { label: 'AQI', unit: '', extract: (p) => p.usAqi },
  temp: {
    label: 'Temp & Feels-Like',
    unit: '°C',
    extract: (p) => p.apparentTemperatureC ?? p.temperatureC,
  },
  wind: { label: 'Wind', unit: 'km/h', extract: (p) => p.windSpeedKmh },
};

function fmtNum(v: number | null | undefined, digits = 1): string {
  return v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : 'Unknown';
}

function getWetRiskBadge(level: WetRoadRiskLevel): {
  label: string;
  variant: 'measured' | 'estimated' | 'unknown' | 'outline';
  guidance: string;
} {
  switch (level) {
    case 'high':
      return {
        label: 'High',
        variant: 'estimated',
        guidance: 'Heavy rain or wet slippery surface forecast — extend braking distance and avoid painted lines.',
      };
    case 'moderate':
      return {
        label: 'Moderate',
        variant: 'estimated',
        guidance: 'Wet patches possible — moderate cornering speed on smooth pavement.',
      };
    case 'low':
      return {
        label: 'Low',
        variant: 'measured',
        guidance: 'No significant precipitation indicated in the current forecast window.',
      };
    case 'unknown':
    default:
      return {
        label: 'Unknown',
        variant: 'unknown',
        guidance: 'Precipitation inputs unavailable — check local road conditions directly.',
      };
  }
}

function describeOpenAqStatus(
  stations: StationLookupResult | null,
  loading: boolean,
): {
  code: string;
  title: string;
  detail: string;
  tone: 'success' | 'warning' | 'neutral';
} {
  if (loading && !stations) {
    return {
      code: 'checking',
      title: 'Checking OpenAQ v3 stations',
      detail: 'Querying live ground monitoring stations within 15 km.',
      tone: 'neutral',
    };
  }
  if (!stations) {
    return {
      code: 'upstream_error',
      title: 'OpenAQ station feed unreachable',
      detail: 'Could not reach the server station endpoint. Falling back to Open-Meteo CAMS (~45 km modelled data).',
      tone: 'warning',
    };
  }
  if (stations.status === 'available' || stations.statusCode === 'available') {
    return {
      code: 'available',
      title: `${stations.stations.length} active OpenAQ v3 station${stations.stations.length === 1 ? '' : 's'} within 15 km`,
      detail: 'Live ground-station observations are eligible for local residual calibration where timestamps are fresh.',
      tone: 'success',
    };
  }
  switch (stations.statusCode) {
    case 'unconfigured':
      return {
        code: 'unconfigured',
        title: 'Live OpenAQ v3 key not configured',
        detail:
          stations.reason ??
          'Set server-side OPENAQ_API_KEY to enable live measured stations. Showing Open-Meteo CAMS modelled data instead.',
        tone: 'neutral',
      };
    case 'auth_error':
      return {
        code: 'auth_error',
        title: 'OpenAQ v3 authentication failed',
        detail:
          stations.reason ??
          'The configured API key was rejected (HTTP 401/403). Falling back to CAMS modelled data.',
        tone: 'warning',
      };
    case 'rate_limited':
      return {
        code: 'rate_limited',
        title: 'OpenAQ v3 rate limit reached',
        detail:
          stations.reason ??
          'Upstream rate limit (HTTP 429) temporarily paused station queries. Showing CAMS modelled fallback.',
        tone: 'warning',
      };
    case 'ok_empty':
      return {
        code: 'ok_empty',
        title: '0 active OpenAQ stations within 15 km',
        detail:
          stations.reason ??
          'Authenticated query succeeded, but no active reporting stations fall within the 15 km search radius.',
        tone: 'neutral',
      };
    case 'upstream_error':
    default:
      return {
        code: 'upstream_error',
        title: 'OpenAQ v3 upstream error',
        detail:
          stations.reason ??
          'Station service timed out or returned a server error. Showing CAMS modelled fallback.',
        tone: 'warning',
      };
  }
}

export function EnvironmentWorkspace() {
  const [city, setCity] = React.useState<CityId>('delhi');
  const [customCenter, setCustomCenter] = React.useState<[number, number] | null>(null);
  const [latInput, setLatInput] = React.useState('28.6129');
  const [lonInput, setLonInput] = React.useState('77.2195');
  const [coordError, setCoordError] = React.useState<string | null>(null);
  const [primaryTab, setPrimaryTab] = React.useState<EnvPrimaryTab>('air');
  const [pollutant, setPollutant] = React.useState<EnvMetricLayer>('pm25');
  const [isLightMode, setIsLightMode] = React.useState(true);

  const [fixture, setFixture] = React.useState<CityGraphFixture | null>(null);
  const [hourly, setHourly] = React.useState<EnvHourlyPoint[]>([]);
  const [current, setCurrent] = React.useState<EnvCacheSnapshot['current'] | null>(null);
  const [envProv, setEnvProv] = React.useState<DataProvenance>('unknown');
  const [fetchedAt, setFetchedAt] = React.useState<string | null>(null);
  const [stations, setStations] = React.useState<StationLookupResult | null>(null);
  const [loading, setLoading] = React.useState(false);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  React.useEffect(() => {
    const sync = () => setIsLightMode(!document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const activeCenter: [number, number] = customCenter ?? [
    CITIES[city].center[0],
    CITIES[city].center[1],
  ];

  React.useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    const [lon, lat] = activeCenter;

    void (async () => {
      try {
        const graphPromise = customCenter
          ? Promise.resolve(null)
          : fetch(`/data/cities/${city}.json`, { cache: 'force-cache' }).then((r) =>
              r.ok ? (r.json() as Promise<CityGraphFixture>) : null,
            );
        const envPromise = fetch(
          `/api/environment?lat=${lat}&lon=${lon}&hours=24&pastDays=1`,
          { cache: 'no-store' },
        );
        const stPromise = fetch(`/api/stations?lat=${lat}&lon=${lon}&radiusKm=15`, {
          cache: 'no-store',
        });

        const [graphOut, envRes, stRes] = await Promise.allSettled([
          graphPromise,
          envPromise,
          stPromise,
        ]);

        if (!active) return;

        if (graphOut.status === 'fulfilled') setFixture(graphOut.value);
        else setFixture(null);

        if (envRes.status === 'fulfilled' && envRes.value.ok) {
          const json = (await envRes.value.json()) as {
            hourly?: EnvHourlyPoint[];
            current?: EnvCacheSnapshot['current'] | null;
            provenance?: DataProvenance;
            fetchedAt?: string;
          };
          setHourly(json.hourly ?? []);
          setCurrent(json.current ?? null);
          setEnvProv(json.provenance ?? 'modelled');
          setFetchedAt(json.fetchedAt ?? null);
        } else {
          setHourly([]);
          setCurrent(null);
          setEnvProv('unknown');
          setFetchedAt(null);
          setErrorMsg('Live Open-Meteo environment feed unavailable.');
        }

        if (stRes.status === 'fulfilled' && stRes.value.ok) {
          setStations((await stRes.value.json()) as StationLookupResult);
        } else {
          setStations(null);
        }
      } catch (err) {
        if (active) setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    })();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city, customCenter?.[0], customCenter?.[1]]);

  const handleCityClick = (c: CityId) => {
    setCustomCenter(null);
    setCity(c);
    setLatInput(CITIES[c].center[1].toFixed(4));
    setLonInput(CITIES[c].center[0].toFixed(4));
    setCoordError(null);
  };

  const handleCustomLookup = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = coordFormSchema.safeParse({ lat: latInput, lon: lonInput });
    if (!parsed.success) {
      setCoordError('Enter valid lat (-90..90) and lon (-180..180).');
      return;
    }
    setCoordError(null);
    setCustomCenter([parsed.data.lon, parsed.data.lat]);
  };

  const effectiveMetric: EnvMetricLayer = primaryTab === 'weather' ? 'temp' : pollutant;
  const activeMetric = ALL_METRICS[effectiveMetric];
  const isIndia = !customCenter && (city === 'delhi' || city === 'bengaluru');
  const indiaNaqi = isIndia ? computeIndiaNaqiPm25(current?.pm25UgM3 ?? null, envProv) : null;
  const heatStress = classifyHeatStress(
    current?.apparentTemperatureC ?? current?.temperatureC ?? null,
  );
  const wetRiskLevel = classifyWetRoadRisk({
    precipitationMm: current?.precipitationMm,
    precipitationProbabilityPct: current?.precipitationProbabilityPct,
  });
  const wetRisk = getWetRiskBadge(wetRiskLevel);

  const openAqBanner = React.useMemo(
    () => describeOpenAqStatus(stations, loading),
    [stations, loading],
  );

  // Synced Current Snapshot hero — CPCB Output A/B split scoped strictly to pm25 & aqi
  const activeSnapshot = React.useMemo(() => {
    switch (pollutant) {
      case 'pm25':
        return {
          title: 'CAMS PM₂.₅',
          value: fmtNum(current?.pm25UgM3, 1),
          unit:
            current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined ? 'µg/m³' : '',
          provenance: (current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS regional forecast (~45 km grid)',
          showCpcbSplit: true,
        };
      case 'pm10':
        return {
          title: 'CAMS PM₁₀',
          value: fmtNum(current?.pm10, 1),
          unit: current?.pm10 !== null && current?.pm10 !== undefined ? 'µg/m³' : '',
          provenance: (current?.pm10 !== null && current?.pm10 !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS coarse particulates (~45 km grid)',
          showCpcbSplit: false,
        };
      case 'no2':
        return {
          title: 'CAMS NO₂',
          value: fmtNum(current?.no2, 1),
          unit: current?.no2 !== null && current?.no2 !== undefined ? 'µg/m³' : '',
          provenance: (current?.no2 !== null && current?.no2 !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS nitrogen dioxide (~45 km grid)',
          showCpcbSplit: false,
        };
      case 'o3':
        return {
          title: 'CAMS O₃',
          value: fmtNum(current?.o3, 1),
          unit: current?.o3 !== null && current?.o3 !== undefined ? 'µg/m³' : '',
          provenance: (current?.o3 !== null && current?.o3 !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS surface ozone (~45 km grid)',
          showCpcbSplit: false,
        };
      case 'co':
        return {
          title: 'CAMS CO',
          value: fmtNum(current?.co, 0),
          unit: current?.co !== null && current?.co !== undefined ? 'µg/m³' : '',
          provenance: (current?.co !== null && current?.co !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS carbon monoxide (~45 km grid)',
          showCpcbSplit: false,
        };
      case 'aqi':
        if (isIndia) {
          return {
            title: 'Forecast Indicator (Proxy)',
            value: indiaNaqi && indiaNaqi.aqi !== null ? `${indiaNaqi.aqi}` : 'Unknown',
            unit: indiaNaqi?.category ?? '',
            provenance: (indiaNaqi && indiaNaqi.aqi !== null
              ? envProv
              : 'unknown') as DataProvenance,
            note: 'Proxy — not official CPCB AQI (Observed 24 h CPCB: null)',
            showCpcbSplit: true,
          };
        }
        return {
          title: 'US / EU AQI',
          value:
            current?.usAqi !== null && current?.usAqi !== undefined
              ? `${current.usAqi}`
              : 'Unknown',
          unit:
            current?.europeanAqi !== null && current?.europeanAqi !== undefined
              ? `EU ${current.europeanAqi}`
              : '',
          provenance: (current?.usAqi !== null && current?.usAqi !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo modelled AQI forecast',
          showCpcbSplit: false,
        };
      default:
        return {
          title: 'CAMS PM₂.₅',
          value: fmtNum(current?.pm25UgM3, 1),
          unit:
            current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined ? 'µg/m³' : '',
          provenance: (current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined
            ? envProv
            : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS regional forecast (~45 km grid)',
          showCpcbSplit: true,
        };
    }
  }, [pollutant, current, envProv, isIndia, indiaNaqi]);

  const chartData = React.useMemo(() => {
    const nowMs = Date.now();
    let closestIdx = 0;
    let closestDiff = Infinity;
    const rows = hourly.map((pt, idx) => {
      const iso = pt.time.endsWith('Z') ? pt.time : `${pt.time}:00Z`;
      const ms = Date.parse(iso);
      const diff = Math.abs(ms - nowMs);
      if (Number.isFinite(diff) && diff < closestDiff) {
        closestDiff = diff;
        closestIdx = idx;
      }
      const d = new Date(iso);
      const label = Number.isNaN(d.getTime())
        ? pt.time.slice(-5)
        : d
            .toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit' })
            .replace(', ', ' ');
      return {
        label,
        primary: activeMetric.extract(pt),
        feelsLike: pt.apparentTemperatureC ?? pt.temperatureC,
        windKmh: pt.windSpeedKmh,
        rainPct: pt.precipitationProbabilityPct,
        uv: pt.uvIndex,
      };
    });
    return { rows, nowLabel: rows[closestIdx]?.label ?? null };
  }, [hourly, activeMetric]);

  const nearestStation =
    stations?.status === 'available'
      ? (stations.stations.find((s) => s.pm25UgM3 !== null) ?? stations.stations[0] ?? null)
      : null;

  const hotspotCorridors = React.useMemo(() => {
    if (!fixture) return [];
    return fixture.edges
      .filter((e) => e.name && !e.parkAdjacent && e.buildingDensityProxy >= 0.35)
      .sort((a, b) => b.buildingDensityProxy - a.buildingDensityProxy || b.distanceM - a.distanceM)
      .reduce<Array<{ name: string; highway: string; density: number; lengthM: number }>>(
        (acc, e) => {
          if (!e.name || acc.some((x) => x.name === e.name)) return acc;
          acc.push({
            name: e.name,
            highway: e.highway,
            density: e.buildingDensityProxy,
            lengthM: e.distanceM,
          });
          return acc;
        },
        [],
      )
      .slice(0, 5);
  }, [fixture]);

  const primaryStroke = isLightMode ? '#0284C7' : '#2DD4BF';
  const gridStroke = isLightMode ? '#DFE5E1' : '#263430';
  const axisStroke = isLightMode ? '#52635C' : '#9AA9A3';
  const tooltipStyle: React.CSSProperties = {
    backgroundColor: 'var(--bg-surface)',
    border: '1px solid var(--border-default)',
    borderRadius: 8,
    color: 'var(--text-primary)',
    fontSize: 12,
    boxShadow: 'var(--shadow-float)',
  };

  const hasCurrentTemp =
    current?.temperatureC !== null && current?.temperatureC !== undefined && Number.isFinite(current.temperatureC);
  const hasCurrentFeels =
    current?.apparentTemperatureC !== null &&
    current?.apparentTemperatureC !== undefined &&
    Number.isFinite(current.apparentTemperatureC);
  const hasCurrentWind =
    current?.windSpeedKmh !== null &&
    current?.windSpeedKmh !== undefined &&
    Number.isFinite(current.windSpeedKmh);
  const hasCurrentRainPct =
    current?.precipitationProbabilityPct !== null &&
    current?.precipitationProbabilityPct !== undefined &&
    Number.isFinite(current.precipitationProbabilityPct);
  const hasCurrentRainMm =
    current?.precipitationMm !== null &&
    current?.precipitationMm !== undefined &&
    Number.isFinite(current.precipitationMm);
  const hasCurrentUv =
    current?.uvIndex !== null && current?.uvIndex !== undefined && Number.isFinite(current.uvIndex);
  const hasCurrentVis =
    current?.visibilityM !== null &&
    current?.visibilityM !== undefined &&
    Number.isFinite(current.visibilityM);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Environmental Explorer</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Air quality, weather, and stations
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Open-Meteo CAMS 48-hour atmospheric trends paired with OpenAQ v3 ground stations and
            corridor OSM exposure proxies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance={envProv} />
          <ProvenanceBadge
            provenance={nearestStation ? 'measured' : 'unknown'}
            source="OpenAQ"
          />
        </div>
      </div>

      {/* City switcher + custom lookup */}
      <Surface
        variant="flat"
        padding="sm"
        className="flex flex-wrap items-center justify-between gap-3"
      >
        <div className="flex flex-wrap gap-1.5">
          {CITY_LIST.map((c) => {
            const active = !customCenter && city === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCityClick(c.id)}
                className={`min-h-[36px] rounded-md border px-3 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  active
                    ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-primary)]'
                    : 'border-border bg-subtle text-muted-foreground hover:text-foreground'
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCustomLookup} className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] text-muted-foreground">Custom coordinates:</span>
          <input
            type="text"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            placeholder="Lat"
            aria-label="Custom latitude"
            className="h-9 w-24 rounded-md border border-border bg-subtle px-2.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <input
            type="text"
            value={lonInput}
            onChange={(e) => setLonInput(e.target.value)}
            placeholder="Lon"
            aria-label="Custom longitude"
            className="h-9 w-24 rounded-md border border-border bg-subtle px-2.5 font-mono text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
          <Button type="submit" size="sm" variant="secondary">
            <Search className="h-3.5 w-3.5" />
            <span>Lookup</span>
          </Button>
          {coordError ? (
            <span className="text-[11px] text-red-700 dark:text-red-300">{coordError}</span>
          ) : null}
        </form>
      </Surface>

      {errorMsg ? (
        <div
          role="alert"
          className="rounded-lg border border-amber-500/35 bg-[var(--status-warning-bg)] px-4 py-2.5 text-xs text-[var(--status-warning-fg)]"
        >
          {errorMsg}
        </div>
      ) : null}

      {/* 3 Primary Tabs */}
      <div
        role="tablist"
        aria-label="Environment views"
        className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-subtle p-1"
      >
        {(
          [
            { id: 'air', label: 'Air Quality' },
            { id: 'weather', label: 'Weather & Heat' },
            { id: 'stations', label: 'Monitoring Stations' },
          ] as const
        ).map((t) => {
          const active = primaryTab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setPrimaryTab(t.id)}
              className={`min-h-[40px] flex-1 whitespace-nowrap rounded-md px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? 'border border-border bg-surface text-foreground'
                  : 'border border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* TAB 1: AIR QUALITY */}
      {primaryTab === 'air' ? (
        <div className="space-y-5">
          {/* Scrollable 44px-tall pollutant pills */}
          <div className="flex gap-2 overflow-x-auto pb-1">
            {POLLUTANT_PILLS.map((pill) => {
              const active = pollutant === pill.id;
              return (
                <button
                  key={pill.id}
                  type="button"
                  onClick={() => setPollutant(pill.id)}
                  className={`min-h-[44px] shrink-0 rounded-full border px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                    active
                      ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-primary)]'
                      : 'border-border bg-surface text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {pill.label}
                </button>
              );
            })}
          </div>

          {/* 60/40 Map + Synced Snapshot */}
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <EnvironmentMap
                fixture={fixture}
                center={activeCenter}
                envCurrent={current}
                metric={pollutant}
                stations={stations}
                isLightMode={isLightMode}
              />
            </div>

            <div className="space-y-3 lg:col-span-5">
              <Surface variant="flat" padding="md" className="space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Current Snapshot · {activeMetric.label}
                    </h2>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">
                      {loading
                        ? 'Fetching live Open-Meteo & OpenAQ feeds…'
                        : fetchedAt
                          ? `Updated ${new Date(fetchedAt).toLocaleTimeString()}`
                          : 'Awaiting feed'}
                    </p>
                  </div>
                  <ProvenanceBadge provenance={activeSnapshot.provenance} />
                </div>

                {loading && !current ? (
                  <Skeleton className="h-20 w-full rounded-md" />
                ) : (
                  <div className="flex items-start justify-between gap-3 rounded-2xl border border-border bg-subtle p-4">
                    <div className="min-w-0">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {activeSnapshot.title}
                      </div>
                      <div className="mt-1 font-display text-3xl font-bold text-foreground tabular-nums">
                        {activeSnapshot.value}{' '}
                        {activeSnapshot.unit ? (
                          <span className="font-sans text-xs font-normal text-muted-foreground">
                            {activeSnapshot.unit}
                          </span>
                        ) : null}
                      </div>
                      <div className="mt-1 text-[11px] text-muted-foreground">
                        {activeSnapshot.note}
                      </div>
                    </div>
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sky-50 text-sky-700 dark:bg-teal-950/60 dark:text-teal-300">
                      {pollutant === 'pm25' || pollutant === 'pm10' ? (
                        <CloudFog className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                      ) : pollutant === 'aqi' ? (
                        <CloudSun className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                      ) : (
                        <Wind className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                      )}
                    </div>
                  </div>
                )}

                {activeSnapshot.showCpcbSplit ? (
                  <div className="grid gap-2 sm:grid-cols-2">
                    <div className="rounded-lg border border-border bg-subtle p-3">
                      <div className="text-[11px] font-medium text-muted-foreground">
                        {isIndia ? 'Official 24 h CPCB AQI' : 'US EPA AQI'}
                      </div>
                      <div className="mt-1 font-sans text-base font-semibold text-foreground tabular-nums">
                        {isIndia
                          ? 'Unknown'
                          : current?.usAqi !== null && current?.usAqi !== undefined
                            ? `${current.usAqi}`
                            : 'Unknown'}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        {isIndia
                          ? 'Not available from hourly forecast'
                          : `EU AQI: ${current?.europeanAqi ?? 'Unknown'}`}
                      </div>
                    </div>
                    {isIndia ? (
                      <div className="rounded-lg border border-border bg-subtle p-3">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Forecast Indicator (Proxy)
                        </div>
                        <div className="mt-1 font-sans text-base font-semibold text-foreground tabular-nums">
                          {indiaNaqi && indiaNaqi.aqi !== null ? `${indiaNaqi.aqi}` : 'Unknown'}{' '}
                          {indiaNaqi?.category ? (
                            <span className="font-sans text-[11px] font-normal text-muted-foreground">
                              {indiaNaqi.category}
                            </span>
                          ) : null}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          Derived from hourly CAMS PM₂.₅
                        </div>
                      </div>
                    ) : (
                      <div className="rounded-lg border border-border bg-subtle p-3">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          Nearest OpenAQ PM₂.₅
                        </div>
                        <div className="mt-1 font-sans text-base font-semibold text-foreground tabular-nums">
                          {nearestStation?.pm25UgM3 !== null &&
                          nearestStation?.pm25UgM3 !== undefined
                            ? `${nearestStation.pm25UgM3} µg/m³`
                            : 'Unknown'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {nearestStation
                            ? `${nearestStation.distanceKm} km away`
                            : openAqBanner.code === 'ok_empty'
                              ? '0 stations within 15 km'
                              : openAqBanner.code}
                        </div>
                      </div>
                    )}
                  </div>
                ) : null}

                {/* Quick status note linking to Stations tab */}
                <div className="flex items-center justify-between gap-2 rounded-lg border border-border bg-subtle px-3 py-2 text-[11px]">
                  <span className="text-muted-foreground">{openAqBanner.title}</span>
                  <button
                    type="button"
                    onClick={() => setPrimaryTab('stations')}
                    className="shrink-0 font-medium text-[var(--brand-primary)] hover:underline"
                  >
                    Inspect →
                  </button>
                </div>
              </Surface>

              <Surface variant="flat" padding="sm" className="text-[11px] text-muted-foreground">
                CAMS global forecast grid resolution is ~45 km. Street-level deviations shown on
                the map are estimated OSM road and park proxies, not direct street sensors.
              </Surface>
            </div>
          </div>

          {/* 48-hour Timeline */}
          <Surface variant="flat" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  48-Hour {activeMetric.label} Timeline
                </h2>
                <p className="text-xs text-muted-foreground">
                  Trailing 24 h + next 24 h hourly Open-Meteo series (CAMS ~45 km modelled forecast).
                </p>
              </div>
              <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <CloudRain className="h-3.5 w-3.5 text-[#3979B8]" />
                <span>Dashed line marks Now</span>
              </div>
            </div>

            <div className="h-[280px]">
              {loading && chartData.rows.length === 0 ? (
                <Skeleton className="h-full w-full rounded-md" />
              ) : chartData.rows.length === 0 ? (
                <EmptyState
                  title="Hourly timeline unavailable"
                  description="Open-Meteo returned no hourly data for this location."
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData.rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="label" stroke={axisStroke} fontSize={11} interval={5} />
                    <YAxis
                      yAxisId="primary"
                      stroke={primaryStroke}
                      fontSize={11}
                      unit={activeMetric.unit ? ` ${activeMetric.unit}` : ''}
                      width={60}
                    />
                    <YAxis
                      yAxisId="wx"
                      orientation="right"
                      stroke="#D18A38"
                      fontSize={11}
                      unit="°C"
                      width={40}
                    />
                    <Tooltip
                      cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
                      contentStyle={tooltipStyle}
                    />
                    {pollutant === 'pm25' ? (
                      <>
                        <ReferenceArea
                          yAxisId="primary"
                          y1={0}
                          y2={30}
                          fill="#128760"
                          fillOpacity={isLightMode ? 0.1 : 0.08}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={30}
                          y2={60}
                          fill="#E8A317"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={60}
                          y2={120}
                          fill="#6B55CC"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                      </>
                    ) : pollutant === 'pm10' ? (
                      <>
                        <ReferenceArea
                          yAxisId="primary"
                          y1={0}
                          y2={50}
                          fill="#128760"
                          fillOpacity={isLightMode ? 0.1 : 0.08}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={50}
                          y2={100}
                          fill="#E8A317"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={100}
                          y2={200}
                          fill="#6B55CC"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                      </>
                    ) : null}
                    {chartData.nowLabel ? (
                      <ReferenceLine
                        x={chartData.nowLabel}
                        yAxisId="primary"
                        stroke={primaryStroke}
                        strokeDasharray="4 4"
                        label={{
                          value: 'Now',
                          fill: primaryStroke,
                          fontSize: 11,
                          position: 'top',
                        }}
                      />
                    ) : null}
                    <Area
                      yAxisId="primary"
                      type="monotone"
                      dataKey="primary"
                      name={`${activeMetric.label}${activeMetric.unit ? ` (${activeMetric.unit})` : ''}`}
                      stroke={primaryStroke}
                      fill={primaryStroke}
                      fillOpacity={0.14}
                      strokeWidth={2}
                      connectNulls
                    />
                    <Line
                      yAxisId="wx"
                      type="monotone"
                      dataKey="feelsLike"
                      name="Feels like (°C)"
                      stroke="#D18A38"
                      strokeWidth={1.6}
                      dot={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </Surface>

          {/* Corridor Heat & Canyon Exposure Proxies */}
          {hotspotCorridors.length > 0 ? (
            <div className="space-y-3">
              <h2 className="text-sm font-semibold text-foreground">
                Corridor canyon exposure proxies ({CITIES[city].name})
              </h2>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {hotspotCorridors.map((h) => (
                  <Surface key={h.name} variant="flat" padding="sm" className="space-y-1">
                    <div className="flex items-start gap-1.5 text-xs">
                      <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[#D18A38]" />
                      <span className="truncate font-semibold text-foreground">{h.name}</span>
                    </div>
                    <div className="text-[11px] capitalize text-muted-foreground">
                      {h.highway.replaceAll('_', ' ')} · {Math.round(h.lengthM)} m seg
                    </div>
                    <div className="font-sans text-[11px] font-medium text-amber-800 dark:text-amber-300 tabular-nums">
                      Building proxy: {Math.round(h.density * 100)}%
                    </div>
                  </Surface>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {/* TAB 2: WEATHER & HEAT */}
      {primaryTab === 'weather' ? (
        <div className="space-y-5">
          {/* 6-metric weather grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {[
              {
                label: 'Air temperature',
                icon: Thermometer,
                value: hasCurrentTemp ? `${current.temperatureC!.toFixed(1)}°C` : 'Unknown',
                provenance: hasCurrentTemp ? envProv : ('unknown' as DataProvenance),
              },
              {
                label: 'Feels-like temperature',
                icon: Thermometer,
                value: hasCurrentFeels ? `${current.apparentTemperatureC!.toFixed(1)}°C` : 'Unknown',
                provenance: hasCurrentFeels ? envProv : ('unknown' as DataProvenance),
              },
              {
                label: 'Wind speed',
                icon: Wind,
                value: hasCurrentWind
                  ? `${current.windSpeedKmh!.toFixed(1)} km/h`
                  : 'Unknown',
                sub:
                  current?.windDirectionDeg !== null && current?.windDirectionDeg !== undefined
                    ? `Direction ${current.windDirectionDeg}°`
                    : 'Direction unknown',
                provenance: hasCurrentWind ? envProv : ('unknown' as DataProvenance),
              },
              {
                label: 'Rain probability & amount',
                icon: Droplets,
                value: hasCurrentRainPct
                  ? `${current.precipitationProbabilityPct}%`
                  : 'Unknown',
                sub: hasCurrentRainMm
                  ? `${current.precipitationMm!.toFixed(1)} mm/h`
                  : 'Precipitation mm unknown',
                provenance: hasCurrentRainPct || hasCurrentRainMm ? envProv : ('unknown' as DataProvenance),
              },
              {
                label: 'UV index',
                icon: Sun,
                value: hasCurrentUv ? current.uvIndex!.toFixed(1) : 'Unknown',
                provenance: hasCurrentUv ? envProv : ('unknown' as DataProvenance),
              },
              {
                label: 'Visibility',
                icon: Eye,
                value: hasCurrentVis
                  ? `${(current.visibilityM! / 1000).toFixed(1)} km`
                  : 'Unknown',
                provenance: hasCurrentVis ? envProv : ('unknown' as DataProvenance),
              },
            ].map((item) => {
              const Icon = item.icon;
              return (
                <Surface key={item.label} variant="flat" padding="md" className="space-y-1.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                      <Icon className="h-3.5 w-3.5" />
                      {item.label}
                    </span>
                    <ProvenanceBadge provenance={item.provenance} />
                  </div>
                  <div className="font-sans text-2xl font-semibold text-foreground tabular-nums">
                    {item.value}
                  </div>
                  {item.sub ? (
                    <div className="text-[11px] text-muted-foreground">{item.sub}</div>
                  ) : null}
                </Surface>
              );
            })}
          </div>

          {/* Heat Stress & Wet-Road Risk */}
          <div className="grid gap-4 md:grid-cols-2">
            <Surface variant="flat" padding="md" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <AlertTriangle className="h-4 w-4 text-[#D18A38]" />
                  Heat Stress
                </span>
                <Badge
                  variant={
                    heatStress.level === 'Unknown'
                      ? 'unknown'
                      : heatStress.level === 'Low'
                        ? 'measured'
                        : 'estimated'
                  }
                >
                  {heatStress.level}
                </Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{heatStress.guidance}</p>
            </Surface>

            <Surface variant="flat" padding="md" className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-sm font-semibold text-foreground">
                  <CloudRain className="h-4 w-4 text-[#3979B8]" />
                  Wet-Road Risk
                </span>
                <Badge variant={wetRisk.variant}>{wetRisk.label}</Badge>
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{wetRisk.guidance}</p>
            </Surface>
          </div>

          {/* Hourly Weather Preview + Link to Departure-Time Planner */}
          <Surface variant="flat" padding="md" className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  Hourly feels-like temperature &amp; wind preview
                </h2>
                <p className="text-xs text-muted-foreground">
                  Next 24 h and trailing 24 h Open-Meteo hourly forecast.
                </p>
              </div>
              <Button asChild size="sm" variant="secondary">
                <Link href="/compare">
                  <span>Departure-Time Planner</span>
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </Button>
            </div>
            <div className="h-[260px]">
              {chartData.rows.length === 0 ? (
                <EmptyState
                  title="Weather forecast unavailable"
                  description="No hourly weather observations were returned for this coordinate."
                />
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart data={chartData.rows}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="label" stroke={axisStroke} fontSize={11} interval={5} />
                    <YAxis yAxisId="t" stroke="#D18A38" fontSize={11} unit="°C" width={46} />
                    <YAxis
                      yAxisId="w"
                      orientation="right"
                      stroke="#3979B8"
                      fontSize={11}
                      unit=" km/h"
                      width={56}
                    />
                    <Tooltip
                      cursor={{ stroke: 'var(--border-strong)', strokeWidth: 1 }}
                      contentStyle={tooltipStyle}
                    />
                    {pollutant === 'pm25' ? (
                      <>
                        <ReferenceArea
                          yAxisId="primary"
                          y1={0}
                          y2={30}
                          fill="#128760"
                          fillOpacity={isLightMode ? 0.1 : 0.08}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={30}
                          y2={60}
                          fill="#E8A317"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={60}
                          y2={120}
                          fill="#6B55CC"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                      </>
                    ) : pollutant === 'pm10' ? (
                      <>
                        <ReferenceArea
                          yAxisId="primary"
                          y1={0}
                          y2={50}
                          fill="#128760"
                          fillOpacity={isLightMode ? 0.1 : 0.08}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={50}
                          y2={100}
                          fill="#E8A317"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                        <ReferenceArea
                          yAxisId="primary"
                          y1={100}
                          y2={200}
                          fill="#6B55CC"
                          fillOpacity={isLightMode ? 0.12 : 0.09}
                          ifOverflow="hidden"
                        />
                      </>
                    ) : null}
                    {chartData.nowLabel ? (
                      <ReferenceLine
                        x={chartData.nowLabel}
                        yAxisId="t"
                        stroke={primaryStroke}
                        strokeDasharray="4 4"
                      />
                    ) : null}
                    <Area
                      yAxisId="t"
                      type="monotone"
                      dataKey="feelsLike"
                      name="Feels like (°C)"
                      stroke="#D18A38"
                      fill="#D18A38"
                      fillOpacity={0.14}
                      strokeWidth={2}
                      connectNulls
                    />
                    <Line
                      yAxisId="w"
                      type="monotone"
                      dataKey="windKmh"
                      name="Wind (km/h)"
                      stroke="#3979B8"
                      strokeWidth={1.6}
                      dot={false}
                      connectNulls
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              )}
            </div>
          </Surface>
        </div>
      ) : null}

      {/* TAB 3: MONITORING STATIONS */}
      {primaryTab === 'stations' ? (
        <div className="space-y-4">
          {/* Prominent honest 6-state OpenAQ v3 status banner */}
          <Surface
            variant="flat"
            padding="md"
            className={
              openAqBanner.tone === 'success'
                ? 'border-[#18866B]/30 bg-[var(--status-success-bg)]'
                : openAqBanner.tone === 'warning'
                  ? 'border-[#C38A35]/30 bg-[var(--status-warning-bg)]'
                  : 'border-border bg-subtle'
            }
          >
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <Radio
                  className={`mt-0.5 h-4 w-4 shrink-0 ${
                    openAqBanner.tone === 'success'
                      ? 'text-[var(--status-success-fg)]'
                      : openAqBanner.tone === 'warning'
                        ? 'text-[var(--status-warning-fg)]'
                        : 'text-muted-foreground'
                  }`}
                />
                <div>
                  <h2 className="text-sm font-semibold text-foreground">{openAqBanner.title}</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">{openAqBanner.detail}</p>
                </div>
              </div>
              <Badge
                variant={
                  openAqBanner.tone === 'success'
                    ? 'measured'
                    : openAqBanner.tone === 'warning'
                      ? 'estimated'
                      : 'unknown'
                }
              >
                {openAqBanner.code}
              </Badge>
            </div>
          </Surface>

          {stations?.status === 'available' && stations.stations.length > 0 ? (
            <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
              {stations.stations.map((st) => {
                const ageMin = st.lastUpdated
                  ? Math.max(0, Math.round((Date.now() - Date.parse(st.lastUpdated)) / 60000))
                  : null;
                const eligibleForCalibration =
                  st.pm25UgM3 !== null && ageMin !== null && ageMin <= 180;
                return (
                  <Surface key={st.id} variant="flat" padding="md" className="space-y-2.5">
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <h3 className="text-sm font-semibold text-foreground">{st.name}</h3>
                        <div className="text-[11px] text-muted-foreground tabular-nums">
                          {st.distanceKm} km from center
                        </div>
                      </div>
                      <ProvenanceBadge provenance="measured" />
                    </div>

                    <div className="grid grid-cols-2 gap-2 rounded-lg border border-border bg-subtle p-2.5 text-xs">
                      <div>
                        <div className="text-[11px] text-muted-foreground">PM₂.₅ reading</div>
                        <div className="mt-0.5 font-sans text-base font-semibold text-foreground tabular-nums">
                          {st.pm25UgM3 !== null ? `${st.pm25UgM3} µg/m³` : 'Unknown'}
                        </div>
                      </div>
                      <div>
                        <div className="text-[11px] text-muted-foreground">Sensor type</div>
                        <div className="mt-0.5 text-xs font-medium text-foreground">
                          {st.sensorType ?? (st.isReferenceGrade ? 'reference_grade' : 'Unknown')}
                        </div>
                      </div>
                    </div>

                    <div className="space-y-1 text-[11px] text-muted-foreground">
                      <div>
                        Last updated:{' '}
                        {st.lastUpdated
                          ? `${new Date(st.lastUpdated).toLocaleString()} (${ageMin} min ago)`
                          : 'Unknown'}
                      </div>
                      <div>
                        Parameters:{' '}
                        {st.parameters && st.parameters.length > 0
                          ? st.parameters.join(', ')
                          : 'Unknown'}
                      </div>
                    </div>

                    <div className="flex items-center justify-between border-t border-border pt-2">
                      <span className="text-[11px] text-muted-foreground">
                        Calibration eligibility
                      </span>
                      <Badge variant={eligibleForCalibration ? 'measured' : 'unknown'}>
                        {eligibleForCalibration ? 'Eligible' : 'Not eligible'}
                      </Badge>
                    </div>
                  </Surface>
                );
              })}
            </div>
          ) : (
            <EmptyState
              icon={<Radio className="h-5 w-5" />}
              title={
                openAqBanner.code === 'ok_empty'
                  ? 'No active stations within 15 km'
                  : 'Station list unavailable'
              }
              description={openAqBanner.detail}
            />
          )}
        </div>
      ) : null}
    </div>
  );
}
