'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
  Area,
} from 'recharts';
import { AlertTriangle, CloudRain, MapPin, Radio, Search, Thermometer, Wind } from 'lucide-react';
import { z } from 'zod';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CITIES, CITY_LIST } from '@/lib/constants';
import { computeIndiaNaqiPm25, classifyHeatStress } from '@/lib/engines';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  EnvHourlyPoint,
  StationLookupResult,
} from '@/types/citycyclist';
import type { EnvMetricLayer } from './environment-map';

const EnvironmentMap = dynamic(
  () => import('./environment-map').then((m) => m.EnvironmentMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[420px] items-center justify-center rounded-2xl border border-border bg-surface text-xs text-muted-foreground">
        Loading MapLibre GL Environmental Explorer...
      </div>
    ),
  },
);

const coordFormSchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lon: z.coerce.number().min(-180).max(180),
});

const METRIC_TABS: Array<{
  id: EnvMetricLayer;
  label: string;
  unit: string;
  color: string;
  extract: (pt: EnvHourlyPoint) => number | null;
}> = [
  { id: 'pm25', label: 'PM2.5', unit: 'µg/m³', color: '#22C55E', extract: (p) => p.pm25UgM3 },
  { id: 'pm10', label: 'PM10', unit: 'µg/m³', color: '#84CC16', extract: (p) => p.pm10 },
  { id: 'no2', label: 'NO₂', unit: 'µg/m³', color: '#F97316', extract: (p) => p.no2 },
  { id: 'o3', label: 'O₃', unit: 'µg/m³', color: '#A855F7', extract: (p) => p.o3 },
  { id: 'co', label: 'CO', unit: 'µg/m³', color: '#64748B', extract: (p) => p.co },
  { id: 'aqi', label: 'AQI', unit: '', color: '#00E5FF', extract: (p) => p.usAqi },
  { id: 'temp', label: 'Temp & Heat Proxy', unit: '°C', color: '#F59E0B', extract: (p) => p.apparentTemperatureC ?? p.temperatureC },
  { id: 'wind', label: 'Wind', unit: 'km/h', color: '#38BDF8', extract: (p) => p.windSpeedKmh },
];

export function EnvironmentWorkspace() {
  const [city, setCity] = React.useState<CityId>('delhi');
  const [customCenter, setCustomCenter] = React.useState<[number, number] | null>(null);
  const [latInput, setLatInput] = React.useState('28.6129');
  const [lonInput, setLonInput] = React.useState('77.2195');
  const [coordError, setCoordError] = React.useState<string | null>(null);
  const [metric, setMetric] = React.useState<EnvMetricLayer>('pm25');
  const [isLightMode, setIsLightMode] = React.useState(false);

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

  const activeMetric = METRIC_TABS.find((t) => t.id === metric) ?? METRIC_TABS[0]!;
  const isIndia = !customCenter && (city === 'delhi' || city === 'bengaluru');
  const indiaNaqi = isIndia ? computeIndiaNaqiPm25(current?.pm25UgM3 ?? null, envProv) : null;
  const heatStress = classifyHeatStress(current?.apparentTemperatureC ?? current?.temperatureC ?? null);

  const activeSnapshot = React.useMemo(() => {
    const fmtVal = (v: number | null | undefined, digits = 1): string =>
      v !== null && v !== undefined && Number.isFinite(v) ? v.toFixed(digits) : 'Unknown';

    switch (metric) {
      case 'pm25':
        return {
          title: 'CAMS PM2.5',
          value: fmtVal(current?.pm25UgM3, 1),
          unit: current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined ? 'µg/m³' : '',
          provenance: (current?.pm25UgM3 !== null && current?.pm25UgM3 !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS (~45 km grid)',
          showProxySubCard: true,
        };
      case 'pm10':
        return {
          title: 'CAMS PM10',
          value: fmtVal(current?.pm10, 1),
          unit: current?.pm10 !== null && current?.pm10 !== undefined ? 'µg/m³' : '',
          provenance: (current?.pm10 !== null && current?.pm10 !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS coarse particulates (~45 km grid)',
          showProxySubCard: false,
        };
      case 'no2':
        return {
          title: 'CAMS NO₂',
          value: fmtVal(current?.no2, 1),
          unit: current?.no2 !== null && current?.no2 !== undefined ? 'µg/m³' : '',
          provenance: (current?.no2 !== null && current?.no2 !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS nitrogen dioxide (~45 km grid)',
          showProxySubCard: false,
        };
      case 'o3':
        return {
          title: 'CAMS O₃',
          value: fmtVal(current?.o3, 1),
          unit: current?.o3 !== null && current?.o3 !== undefined ? 'µg/m³' : '',
          provenance: (current?.o3 !== null && current?.o3 !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS surface ozone (~45 km grid)',
          showProxySubCard: false,
        };
      case 'co':
        return {
          title: 'CAMS CO',
          value: fmtVal(current?.co, 0),
          unit: current?.co !== null && current?.co !== undefined ? 'µg/m³' : '',
          provenance: (current?.co !== null && current?.co !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo CAMS carbon monoxide (~45 km grid)',
          showProxySubCard: false,
        };
      case 'aqi':
        if (isIndia) {
          return {
            title: 'Forecast Indicator (Proxy)',
            value: indiaNaqi && indiaNaqi.aqi !== null ? `${indiaNaqi.aqi}` : 'Unknown',
            unit: indiaNaqi?.category ?? '',
            provenance: (indiaNaqi && indiaNaqi.aqi !== null ? envProv : 'unknown') as DataProvenance,
            note: 'Proxy — not official CPCB AQI (Obs 24h CPCB: null)',
            showProxySubCard: true,
          };
        }
        return {
          title: 'US / EU AQI',
          value:
            current?.usAqi !== null && current?.usAqi !== undefined ? `${current.usAqi}` : 'Unknown',
          unit: current?.europeanAqi !== null && current?.europeanAqi !== undefined ? `EU ${current.europeanAqi}` : '',
          provenance: (current?.usAqi !== null && current?.usAqi !== undefined ? envProv : 'unknown') as DataProvenance,
          note: 'Open-Meteo modelled AQI forecast',
          showProxySubCard: false,
        };
      case 'temp':
        return {
          title: 'Temp & Heat Proxy',
          value: fmtVal(current?.apparentTemperatureC ?? current?.temperatureC, 1),
          unit:
            current?.apparentTemperatureC !== null && current?.apparentTemperatureC !== undefined
              ? '°C feels-like'
              : current?.temperatureC !== null && current?.temperatureC !== undefined
                ? '°C'
                : '',
          provenance: (current?.temperatureC !== null && current?.temperatureC !== undefined ? envProv : 'unknown') as DataProvenance,
          note: `Air ${fmtVal(current?.temperatureC, 1)}°C · Heat stress: ${heatStress.level}`,
          showProxySubCard: false,
        };
      case 'wind':
        return {
          title: 'Wind & Precip',
          value: fmtVal(current?.windSpeedKmh, 1),
          unit: current?.windSpeedKmh !== null && current?.windSpeedKmh !== undefined ? 'km/h' : '',
          provenance: (current?.windSpeedKmh !== null && current?.windSpeedKmh !== undefined ? envProv : 'unknown') as DataProvenance,
          note: `Dir ${current?.windDirectionDeg !== null && current?.windDirectionDeg !== undefined ? `${current.windDirectionDeg}°` : 'Unknown'} · Rain prob ${current?.precipitationProbabilityPct !== null && current?.precipitationProbabilityPct !== undefined ? `${current.precipitationProbabilityPct}%` : 'Unknown'}`,
          showProxySubCard: false,
        };
    }
  }, [metric, current, envProv, isIndia, indiaNaqi, heatStress]);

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
        : d.toLocaleTimeString([], { month: 'short', day: 'numeric', hour: '2-digit' }).replace(', ', ' ');
      return {
        label,
        primary: activeMetric.extract(pt),
        feelsLike: pt.apparentTemperatureC ?? pt.temperatureC,
        windKmh: pt.windSpeedKmh,
        rainPct: pt.precipitationProbabilityPct ?? 0,
        uv: pt.uvIndex ?? 0,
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
      .reduce<Array<{ name: string; highway: string; density: number; lengthM: number }>>((acc, e) => {
        if (!e.name || acc.some((x) => x.name === e.name)) return acc;
        acc.push({
          name: e.name,
          highway: e.highway,
          density: e.buildingDensityProxy,
          lengthM: e.distanceM,
        });
        return acc;
      }, [])
      .slice(0, 5);
  }, [fixture]);

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold text-cc-accent">
            Environmental Explorer
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Air quality, weather, and stations
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Combine Open-Meteo CAMS 48-hour atmospheric trends with live OpenAQ v3 ground sensors
            and corridor-level OSM exposure proxies.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance={envProv} />
          <ProvenanceBadge provenance={nearestStation ? 'measured' : 'unknown'} />
        </div>
      </div>

      {/* City Switcher + Custom Coordinate Lookup */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-surface p-3">
        <div className="flex flex-wrap gap-1.5">
          {CITY_LIST.map((c) => {
            const active = !customCenter && city === c.id;
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCityClick(c.id)}
                className={`rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ${
                  active
                    ? 'border-primary/70 bg-primary/15 text-cc-accent'
                    : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
                }`}
              >
                {c.name}
              </button>
            );
          })}
        </div>

        <form onSubmit={handleCustomLookup} className="flex flex-wrap items-center gap-2 text-xs">
          <span className="text-[11px] text-muted-foreground">Custom lookup:</span>
          <input
            type="text"
            value={latInput}
            onChange={(e) => setLatInput(e.target.value)}
            placeholder="Lat"
            aria-label="Custom latitude"
            className="w-24 rounded-lg border border-border bg-elevated px-2 py-1 font-mono text-xs"
          />
          <input
            type="text"
            value={lonInput}
            onChange={(e) => setLonInput(e.target.value)}
            placeholder="Lon"
            aria-label="Custom longitude"
            className="w-24 rounded-lg border border-border bg-elevated px-2 py-1 font-mono text-xs"
          />
          <Button type="submit" size="sm" variant="secondary" className="h-7 px-2.5 text-[11px]">
            <Search className="h-3 w-3" />
            <span>Lookup</span>
          </Button>
          {coordError ? <span className="text-[11px] text-red-400">{coordError}</span> : null}
        </form>
      </div>

      {errorMsg ? (
        <div className="rounded-xl border border-amber-500/35 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-200">
          {errorMsg}
        </div>
      ) : null}

      {/* Metric Layer Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {METRIC_TABS.map((t) => {
          const active = metric === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setMetric(t.id)}
              className={`rounded-full border px-3 py-1 text-xs font-medium transition-colors ${
                active
                  ? 'border-primary/70 bg-primary/15 text-foreground'
                  : 'border-border bg-surface text-muted-foreground hover:text-foreground'
              }`}
            >
              {t.label}
            </button>
          );
        })}
      </div>

      {/* Main Map + Data Coverage Sidebar */}
      <div className="grid gap-4 lg:grid-cols-12">
        <div className="lg:col-span-8">
          <EnvironmentMap
            fixture={fixture}
            center={activeCenter}
            envCurrent={current}
            metric={metric}
            stations={stations}
            isLightMode={isLightMode}
          />
        </div>

        <div className="space-y-3 lg:col-span-4">
          {/* Current Snapshot */}
          <Card>
            <CardHeader className="pb-2">
              <div className="flex items-center justify-between gap-2">
                <CardTitle className="text-sm">Current Snapshot · {activeMetric.label}</CardTitle>
                <ProvenanceBadge provenance={activeSnapshot.provenance} />
              </div>
              <CardDescription className="text-[11px]">
                {loading
                  ? 'Fetching live Open-Meteo & OpenAQ feeds...'
                  : fetchedAt
                    ? `Updated ${new Date(fetchedAt).toLocaleTimeString()}`
                    : 'Awaiting feed'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              {/* Primary Hero Metric synced to active tab */}
              <div className="rounded-lg border border-border bg-elevated p-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-medium text-muted-foreground">
                    {activeSnapshot.title}
                  </span>
                </div>
                <div className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                  {activeSnapshot.value}{' '}
                  {activeSnapshot.unit ? (
                    <span className="text-xs font-normal text-muted-foreground">
                      {activeSnapshot.unit}
                    </span>
                  ) : null}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">{activeSnapshot.note}</div>
              </div>

              {/* Supporting Contextual Tiles */}
              <div className="grid grid-cols-2 gap-2">
                {activeSnapshot.showProxySubCard && metric !== 'aqi' ? (
                  <div className="col-span-2 rounded-lg border border-border bg-elevated p-2.5">
                    <div className="text-[10px] text-muted-foreground">
                      {isIndia ? 'Forecast Indicator (Proxy)' : 'US / EU AQI'}
                    </div>
                    <div className="mt-0.5 font-mono text-base font-semibold text-cc-accent tabular-nums">
                      {indiaNaqi && indiaNaqi.aqi !== null
                        ? `${indiaNaqi.aqi}`
                        : current?.usAqi !== null && current?.usAqi !== undefined
                          ? `${current.usAqi}`
                          : 'Unknown'}{' '}
                      <span className="font-sans text-[10px] font-normal text-muted-foreground">
                        {indiaNaqi?.category ?? `EU ${current?.europeanAqi ?? '—'}`}
                      </span>
                    </div>
                    {isIndia ? (
                      <div className="mt-0.5 text-[10px] text-muted-foreground">
                        Proxy — not official CPCB AQI (Obs CPCB: null)
                      </div>
                    ) : null}
                  </div>
                ) : null}
                <div className="rounded-lg border border-border bg-elevated p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Thermometer className="h-3 w-3 text-amber-400" />
                    Temp / Feels
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {current?.temperatureC !== null && current?.temperatureC !== undefined
                      ? `${current.temperatureC.toFixed(1)}°C`
                      : 'Unknown'}{' '}
                    <span className="font-normal text-muted-foreground">
                      ({current?.apparentTemperatureC?.toFixed(0) ?? '—'}°)
                    </span>
                  </div>
                </div>
                <div className="rounded-lg border border-border bg-elevated p-2.5">
                  <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
                    <Wind className="h-3 w-3 text-sky-400" />
                    Wind / Rain
                  </div>
                  <div className="mt-0.5 font-mono text-sm font-semibold tabular-nums">
                    {current?.windSpeedKmh !== null && current?.windSpeedKmh !== undefined
                      ? `${current.windSpeedKmh.toFixed(1)} km/h`
                      : 'Unknown'}{' '}
                    <span className="font-normal text-muted-foreground">
                      ·{' '}
                      {current?.precipitationProbabilityPct !== null &&
                      current?.precipitationProbabilityPct !== undefined
                        ? `${current.precipitationProbabilityPct}%`
                        : '—'}
                    </span>
                  </div>
                </div>
              </div>
            </CardContent>
          </Card>

          {/* Data Coverage & Gap Panel */}
          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="flex items-center gap-1.5 text-sm">
                <Radio className="h-4 w-4 text-emerald-400" />
                Data Coverage &amp; Gap Audit
              </CardTitle>
            </CardHeader>
            <CardContent className="space-y-2 text-xs">
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">OpenAQ status</span>
                <span className="font-mono font-semibold text-foreground">
                  {stations?.status === 'available'
                    ? `${stations.stations.length} active within 15 km`
                    : stations?.statusCode === 'ok_empty'
                      ? '0 within 15 km (ok_empty)'
                      : stations?.statusCode ?? (loading ? 'Checking...' : 'unavailable')}
                </span>
              </div>
              <div className="flex items-center justify-between">
                <span className="text-muted-foreground">Nearest station distance</span>
                <span className="font-mono font-semibold text-emerald-400">
                  {nearestStation ? `${nearestStation.distanceKm} km` : 'Unavailable'}
                </span>
              </div>
              {nearestStation ? (
                <div className="space-y-1 rounded-lg border border-emerald-500/25 bg-emerald-500/10 p-2 text-[11px] text-emerald-200">
                  <div>
                    <strong>{nearestStation.name}</strong>: PM2.5{' '}
                    {nearestStation.pm25UgM3 !== null ? `${nearestStation.pm25UgM3} µg/m³` : 'n/a'} ·{' '}
                    Measured
                  </div>
                  <div className="text-[10px] text-emerald-200/80">
                    Type: {nearestStation.sensorType ?? (nearestStation.isReferenceGrade ? 'reference_grade' : 'unknown')} ·{' '}
                    Updated:{' '}
                    {nearestStation.lastUpdated
                      ? `${new Date(nearestStation.lastUpdated).toLocaleTimeString()} (${Math.max(0, Math.round((Date.now() - Date.parse(nearestStation.lastUpdated)) / 60000))} min ago)`
                      : 'Timestamp unknown'}
                  </div>
                  {nearestStation.parameters && nearestStation.parameters.length > 0 ? (
                    <div className="text-[10px] text-emerald-200/80">
                      Parameters: {nearestStation.parameters.join(', ')}
                    </div>
                  ) : null}
                </div>
              ) : (
                <div className="rounded-lg border border-border bg-elevated p-2 text-[11px] text-muted-foreground">
                  {stations?.reason ?? 'No live ground stations reachable — CAMS modelled fallback active.'}
                </div>
              )}
              <p className="text-[10px] text-muted-foreground">
                CAMS global forecast grid resolution is ~45 km. Street-level deviations shown on
                the map are estimated OSM road/park proxies, never direct sensor telemetry.
              </p>
            </CardContent>
          </Card>

          {/* Heat & Weather Status */}
          <Card>
            <CardContent className="flex items-start gap-2.5 p-3 text-xs">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <div className="font-semibold text-foreground">
                  Heat Stress: {heatStress.level}
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">{heatStress.guidance}</p>
              </div>
            </CardContent>
          </Card>
        </div>
      </div>

      {/* 48-Hour Pollution & Weather Timeline Chart */}
      <Card>
        <CardHeader className="pb-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <CardTitle className="text-base">
                48-Hour {activeMetric.label} &amp; Weather Timeline
              </CardTitle>
              <CardDescription className="text-xs">
                Trailing 24 h + next 24 h hourly Open-Meteo series (CAMS ~45 km modelled forecast).
              </CardDescription>
            </div>
            <div className="flex items-center gap-2 text-[11px] text-muted-foreground">
              <CloudRain className="h-3.5 w-3.5 text-sky-400" />
              <span>Vertical cyan line marks Now</span>
            </div>
          </div>
        </CardHeader>
        <CardContent className="h-[290px]">
          {chartData.rows.length === 0 ? (
            <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
              Hourly timeline unavailable.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chartData.rows}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                <XAxis dataKey="label" stroke="#64748B" fontSize={10} interval={5} />
                <YAxis
                  yAxisId="primary"
                  stroke={activeMetric.color}
                  fontSize={10}
                  unit={activeMetric.unit ? ` ${activeMetric.unit}` : ''}
                  width={56}
                />
                <YAxis
                  yAxisId="wx"
                  orientation="right"
                  stroke="#F59E0B"
                  fontSize={10}
                  unit="°C"
                  width={36}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(34,211,238,0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0E1626',
                    border: '1px solid #1F2E4A',
                    borderRadius: 8,
                    fontSize: 11,
                  }}
                />
                {chartData.nowLabel ? (
                  <ReferenceLine
                    x={chartData.nowLabel}
                    yAxisId="primary"
                    stroke="#00E5FF"
                    strokeDasharray="4 4"
                    label={{ value: 'Now', fill: '#00E5FF', fontSize: 10, position: 'top' }}
                  />
                ) : null}
                <Area
                  yAxisId="primary"
                  type="monotone"
                  dataKey="primary"
                  name={`${activeMetric.label}${activeMetric.unit ? ` (${activeMetric.unit})` : ''}`}
                  stroke={activeMetric.color}
                  fill={activeMetric.color}
                  fillOpacity={0.18}
                  strokeWidth={2}
                />
                {metric !== 'temp' ? (
                  <Line
                    yAxisId="wx"
                    type="monotone"
                    dataKey="feelsLike"
                    name="Feels Like (°C)"
                    stroke="#F59E0B"
                    strokeWidth={1.8}
                    dot={false}
                  />
                ) : null}
                <Line
                  yAxisId="wx"
                  type="monotone"
                  dataKey="rainPct"
                  name="Rain Prob (%)"
                  stroke="#38BDF8"
                  strokeWidth={1.2}
                  strokeDasharray="3 3"
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          )}
        </CardContent>
      </Card>

      {/* Corridor Heat & Hotspot Cards */}
      {hotspotCorridors.length > 0 ? (
        <div className="space-y-2.5">
          <h2 className="text-sm font-semibold text-foreground">
            Corridor Heat &amp; Canyon Exposure Proxies ({CITIES[city].name})
          </h2>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {hotspotCorridors.map((h) => (
              <Card key={h.name}>
                <CardContent className="space-y-1 p-3 text-xs">
                  <div className="flex items-start justify-between gap-1">
                    <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                    <span className="flex-1 truncate font-semibold text-foreground">{h.name}</span>
                  </div>
                  <div className="text-[11px] capitalize text-muted-foreground">
                    {h.highway.replaceAll('_', ' ')} · {Math.round(h.lengthM)} m seg
                  </div>
                  <div className="font-mono text-[10px] text-amber-800 dark:text-amber-300">
                    Building proxy: {Math.round(h.density * 100)}%
                  </div>
                </CardContent>
              </Card>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}
