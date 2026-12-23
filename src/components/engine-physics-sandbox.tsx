'use client';

import * as React from 'react';
import { Activity, Clock, Gauge, ShieldCheck, Wind, Zap } from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BIKE_PHYSICS, CITIES, CITY_LIST, CYCLIST_PROFILE_DEFAULTS } from '@/lib/constants';
import {
  computeDataConfidence,
  computeSegmentEffort,
  evaluateRoutePollution,
  scoreDepartureWindows,
} from '@/lib/engines';
import type {
  BikeType,
  CityId,
  CyclistProfile,
  DataProvenance,
  EnvCacheSnapshot,
  EnvHourlyPoint,
  RiderConfig,
  StationLookupResult,
} from '@/types/citycyclist';

type RoadContextId = 'primary' | 'residential' | 'park_cycleway';

const ROAD_CONTEXTS: Record<
  RoadContextId,
  {
    label: string;
    highway: string;
    cycleway: string | null;
    surface: string;
    parkAdjacent: boolean;
    buildingDensityProxy: number;
  }
> = {
  primary: {
    label: 'Primary Arterial',
    highway: 'primary',
    cycleway: null,
    surface: 'asphalt',
    parkAdjacent: false,
    buildingDensityProxy: 0.78,
  },
  residential: {
    label: 'Residential Street',
    highway: 'residential',
    cycleway: null,
    surface: 'asphalt',
    parkAdjacent: false,
    buildingDensityProxy: 0.35,
  },
  park_cycleway: {
    label: 'Park-Adjacent Cycleway',
    highway: 'cycleway',
    cycleway: 'track',
    surface: 'asphalt',
    parkAdjacent: true,
    buildingDensityProxy: 0.1,
  },
};

const TZ_OFFSETS: Record<CityId, { offsetHours: number; label: string }> = {
  delhi: { offsetHours: 5.5, label: 'IST' },
  'san-francisco': { offsetHours: -8, label: 'PST' },
  bengaluru: { offsetHours: 5.5, label: 'IST' },
};

interface SandboxEnvResponse {
  status: 'ok' | 'degraded' | 'unavailable';
  provenance: DataProvenance;
  current: EnvCacheSnapshot['current'] | null;
  hourly: EnvHourlyPoint[];
  notices: string[];
}

export function EnginePhysicsSandbox() {
  const [cityId, setCityId] = React.useState<CityId>('delhi');
  const [gradePct, setGradePct] = React.useState<number>(3);
  const [headwindMps, setHeadwindMps] = React.useState<number>(2);
  const [bikeType, setBikeType] = React.useState<BikeType>('hybrid');
  const [profile, setProfile] = React.useState<CyclistProfile>('commuter');
  const [roadContext, setRoadContext] = React.useState<RoadContextId>('primary');

  const [envData, setEnvData] = React.useState<SandboxEnvResponse | null>(null);
  const [stationsData, setStationsData] = React.useState<StationLookupResult | null>(null);
  const [loadingEnv, setLoadingEnv] = React.useState(false);
  const [envError, setEnvError] = React.useState<string | null>(null);

  React.useEffect(() => {
    let active = true;
    async function fetchEnv() {
      setLoadingEnv(true);
      setEnvError(null);
      const city = CITIES[cityId];
      const [lon, lat] = city.center;
      try {
        const [envOutcome, stationOutcome] = await Promise.allSettled([
          fetch(`/api/environment?lat=${lat}&lon=${lon}&hours=24&pastDays=0`, {
            cache: 'no-store',
          }),
          fetch(`/api/stations?lat=${lat}&lon=${lon}&radiusKm=15`, {
            cache: 'no-store',
          }),
        ]);
        if (!active) return;

        if (envOutcome.status === 'fulfilled') {
          const json = (await envOutcome.value.json()) as SandboxEnvResponse & { error?: string };
          if (envOutcome.value.ok && json) {
            setEnvData(json);
          } else {
            setEnvError(json?.error ?? `HTTP ${envOutcome.value.status}`);
            setEnvData(null);
          }
        } else {
          setEnvError(String(envOutcome.reason));
          setEnvData(null);
        }

        if (stationOutcome.status === 'fulfilled' && stationOutcome.value.ok) {
          const sJson = (await stationOutcome.value.json()) as StationLookupResult;
          setStationsData(sJson);
        } else {
          setStationsData(null);
        }
      } catch (err) {
        if (!active) return;
        setEnvError(err instanceof Error ? err.message : String(err));
        setEnvData(null);
      } finally {
        if (active) setLoadingEnv(false);
      }
    }
    void fetchEnv();
    return () => {
      active = false;
    };
  }, [cityId]);

  const riderConfig: RiderConfig = React.useMemo(() => {
    const bike = BIKE_PHYSICS[bikeType];
    const prof = CYCLIST_PROFILE_DEFAULTS[profile];
    return {
      bikeType,
      cyclistProfile: profile,
      riderMassKg: 70,
      bikeMassKg: bike.defaultMassKg,
      targetCruiseSpeedKmh: bike.defaultCruiseSpeedKmh,
      ftpWatts: prof.defaultFtpWatts,
      maxComfortGradePct: prof.maxComfortGradePct,
      preferLitAtNight: true,
      avoidRoughSurfaces: true,
      ...(bikeType === 'ebike'
        ? {
            ebikeAssist: {
              enabled: true,
              maxAssistWatts: 250,
              maxAssistSpeedKmh: 25,
              batteryCapacityWh: 500,
              assistLevel: 'tour' as const,
            },
          }
        : {}),
    };
  }, [bikeType, profile]);

  const ctx = ROAD_CONTEXTS[roadContext];
  const segmentEffort = React.useMemo(
    () =>
      computeSegmentEffort(
        {
          segmentId: 'sandbox_1km',
          distanceM: 1000,
          gradePct,
          surface: ctx.surface,
          highway: ctx.highway,
          headwindMps,
        },
        riderConfig,
      ),
    [gradePct, ctx.surface, ctx.highway, headwindMps, riderConfig],
  );

  const pollutionSummary = React.useMemo(
    () =>
      evaluateRoutePollution({
        segments: [
          {
            segmentId: 'sandbox_1km',
            roadName: ctx.label,
            distanceM: 1000,
            durationS: segmentEffort.durationS,
            riderPowerWatts: segmentEffort.riderPowerWatts,
            highway: ctx.highway,
            cycleway: ctx.cycleway,
            surface: ctx.surface,
            parkAdjacent: ctx.parkAdjacent,
            buildingDensityProxy: ctx.buildingDensityProxy,
            baselinePm25UgM3: envData?.current?.pm25UgM3 ?? null,
            windSpeedKmh: envData?.current?.windSpeedKmh ?? null,
            precipitationMm: envData?.current?.precipitationMm ?? null,
          },
        ],
        stationsResult: stationsData,
        sourceProvenance: envData?.provenance ?? 'unknown',
      }),
    [ctx, segmentEffort, envData, stationsData],
  );

  const confidence = React.useMemo(
    () =>
      computeDataConfidence({
        pm25Available: (envData?.current?.pm25UgM3 ?? null) !== null,
        envStatus:
          envData?.status === 'ok'
            ? 'live'
            : envData?.status === 'degraded'
              ? 'cached'
              : 'unavailable',
        openAqAvailable: pollutionSummary.calibration.calibrationApplied,
        openAqStationsUsed: pollutionSummary.calibration.stationsUsed,
        eleSource: 'open-meteo-glo90',
      }),
    [envData, pollutionSummary.calibration.calibrationApplied, pollutionSummary.calibration.stationsUsed],
  );

  const departureWindows = React.useMemo(() => {
    if (!envData?.hourly || envData.hourly.length === 0) return [];
    const tz = TZ_OFFSETS[cityId];
    return scoreDepartureWindows({
      hourly: envData.hourly,
      routeDurationS: segmentEffort.durationS * 5, // Represent a 5 km commute
      avgRiderPowerWatts: segmentEffort.riderPowerWatts,
      microMultiplier: pollutionSummary.segments[0]?.microenvironment.multiplier ?? 1,
      calibrationBiasRatio: pollutionSummary.calibration.biasRatio,
      timezoneOffsetHours: tz.offsetHours,
      tzLabel: tz.label,
      provenance: envData.provenance,
    });
  }, [envData, cityId, segmentEffort, pollutionSummary]);

  const segPoll = pollutionSummary.segments[0];
  const top5Windows = departureWindows.slice(0, 5);
  const worstWindow =
    departureWindows.length > 5 ? departureWindows[departureWindows.length - 1] : null;
  const activeCity = CITIES[cityId];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Engine Verification Sandbox (Modules D & B)
          </h2>
          <p className="text-xs text-muted-foreground">
            Interactive 1 km segment physics &amp; inhaled-dose calculator driven by real live
            24-hour Open-Meteo telemetry.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance={envData?.provenance ?? 'unknown'} source="Layer 1 CAMS" />
          <ProvenanceBadge provenance="estimated" source="Layer 2 OSM" />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Activity className="h-4 w-4 text-cyan-accent" />
                Live Physics &amp; Departure-Window Simulator
              </CardTitle>
              <CardDescription className="mt-1 text-xs">
                Adjust grade, bike type, road context, and headwind to inspect deterministic power,
                ventilation, dose sensitivity range, and 24-hour ranking.
              </CardDescription>
            </div>
            <div className="flex rounded-lg border border-border bg-elevated p-1">
              {CITY_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setCityId(c.id)}
                  className={`rounded-md px-3 py-1 text-xs font-medium transition-colors ${
                    cityId === c.id
                      ? 'bg-primary text-primary-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Controls */}
          <div className="grid gap-4 rounded-xl border border-border bg-elevated p-4 md:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <label className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Grade</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {gradePct > 0 ? `+${gradePct.toFixed(1)}%` : `${gradePct.toFixed(1)}%`}
                </span>
              </label>
              <input
                type="range"
                min={-6}
                max={10}
                step={0.5}
                value={gradePct}
                onChange={(e) => setGradePct(Number(e.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Grade percent"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>-6% downhill</span>
                <span>+10% climb</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Headwind</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {headwindMps > 0 ? `+${headwindMps}` : headwindMps} m/s
                </span>
              </label>
              <input
                type="range"
                min={-10}
                max={12}
                step={1}
                value={headwindMps}
                onChange={(e) => setHeadwindMps(Number(e.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Headwind meters per second"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>-10 tail</span>
                <span>+12 head</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="sandbox-bike">
                Bike Type
              </label>
              <select
                id="sandbox-bike"
                value={bikeType}
                onChange={(e) => setBikeType(e.target.value as BikeType)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="road">Road Bike</option>
                <option value="hybrid">Hybrid / Commuter</option>
                <option value="mtb">Mountain Bike</option>
                <option value="ebike">E-Bike (Tour assist)</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="sandbox-profile">
                Cyclist Profile
              </label>
              <select
                id="sandbox-profile"
                value={profile}
                onChange={(e) => setProfile(e.target.value as CyclistProfile)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="beginner">Beginner</option>
                <option value="commuter">Daily Commuter</option>
                <option value="recreational">Recreational</option>
                <option value="road">Road / Fitness</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="sandbox-road">
                Road Context (Layer 2)
              </label>
              <select
                id="sandbox-road"
                value={roadContext}
                onChange={(e) => setRoadContext(e.target.value as RoadContextId)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="primary">Primary Arterial</option>
                <option value="residential">Residential Street</option>
                <option value="park_cycleway">Park-Adjacent Cycleway</option>
              </select>
            </div>
          </div>

          {envError ? (
            <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-red-200">
              Live environment fetch failed ({envError}). Dose metrics unavailable.
            </p>
          ) : null}

          {/* KPI Strip */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                Rider vs Motor Power
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {segmentEffort.riderPowerWatts.toFixed(0)} W
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Motor: {segmentEffort.motorAssistWatts.toFixed(0)} W ·{' '}
                {(segmentEffort.speedMps * 3.6).toFixed(1)} km/h
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Gauge className="h-3.5 w-3.5 text-cyan-accent" />
                Minute Ventilation
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {segPoll ? `${segPoll.veLMin.toFixed(1)} L/min` : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Gravity {segmentEffort.gravityWatts.toFixed(0)}W · Aero{' '}
                {segmentEffort.aeroWatts.toFixed(0)}W
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Wind className="h-3.5 w-3.5 text-emerald-400" />
                Est. Segment PM2.5
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {loadingEnv
                  ? '...'
                  : segPoll?.estimatedPm25UgM3 !== null && segPoll?.estimatedPm25UgM3 !== undefined
                    ? `${segPoll.estimatedPm25UgM3.toFixed(1)} µg/m³`
                    : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                Layer 2: ×{segPoll?.microenvironment.multiplier.toFixed(3) ?? '1.000'} · L3:{' '}
                {pollutionSummary.calibration.calibrationApplied
                  ? `×${pollutionSummary.calibration.biasRatio.toFixed(2)}`
                  : 'off'}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Wind className="h-3.5 w-3.5 text-orange-400" />
                Inhaled Dose / km
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {pollutionSummary.dosePerKmUg !== null
                  ? `${pollutionSummary.dosePerKmUg.toFixed(2)} µg`
                  : '—'}
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                {pollutionSummary.uncertainty.low !== null &&
                pollutionSummary.uncertainty.high !== null
                  ? `Range: ${pollutionSummary.uncertainty.low.toFixed(1)}–${pollutionSummary.uncertainty.high.toFixed(1)} µg`
                  : 'No dose range'}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <ShieldCheck className="h-3.5 w-3.5 text-sky-400" />
                Data Confidence
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {confidence.score} / 100
              </div>
              <div className="mt-0.5 text-[11px] text-muted-foreground capitalize">
                {confidence.breakdown.label} ·{' '}
                {pollutionSummary.calibration.calibrationApplied
                  ? `L3 OpenAQ (${pollutionSummary.calibration.stationsUsed})`
                  : activeCity.aqiScale === 'INDIA_NAQI'
                    ? `NAQI: ${pollutionSummary.indiaNaqi.category}`
                    : `US AQI: ${envData?.current?.usAqi ?? '—'}`}
              </div>
            </div>
          </div>

          {/* Layer 2 Factor Breakdown + NAQI Note */}
          <div className="grid gap-4 lg:grid-cols-2">
            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="text-xs font-medium">Layer 2 Microenvironment Factors</span>
                <span className="font-mono text-[11px] text-cyan-accent tabular-nums">
                  multiplier ×{segPoll?.microenvironment.multiplier.toFixed(3) ?? '1.000'}
                </span>
              </div>
              <div className="space-y-1.5">
                {segPoll?.microenvironment.factors.map((f) => (
                  <div
                    key={f.factor}
                    className="flex items-center justify-between gap-2 rounded bg-surface px-2.5 py-1.5 text-[11px]"
                  >
                    <span className="text-muted-foreground">{f.reason}</span>
                    <span
                      className={`font-mono font-semibold tabular-nums ${
                        f.effect > 0 ? 'text-amber-300' : 'text-emerald-300'
                      }`}
                    >
                      {f.effect > 0 ? `+${(f.effect * 100).toFixed(0)}%` : `${(f.effect * 100).toFixed(0)}%`}
                    </span>
                  </div>
                ))}
              </div>
              {activeCity.aqiScale === 'INDIA_NAQI' && pollutionSummary.indiaNaqi.aqi !== null ? (
                <p className="mt-2.5 text-[10px] text-muted-foreground">
                  Forecast-derived PM2.5 indicator:{' '}
                  <strong className="text-foreground">
                    {pollutionSummary.indiaNaqi.aqi} ({pollutionSummary.indiaNaqi.category})
                  </strong>{' '}
                  — {pollutionSummary.indiaNaqi.note} Observed 24 h CPCB sub-index: null (requires &gt;= 16/24 observed sensor hours).
                </p>
              ) : null}
            </div>

            {/* Departure Windows Strip */}
            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                  <Clock className="h-3.5 w-3.5 text-cyan-accent" />
                  Top 5 Departure Windows vs Worst (5 km est.)
                </span>
                <span className="text-[10px] text-muted-foreground">Next 24 h</span>
              </div>

              {top5Windows.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  {loadingEnv ? 'Loading 24-hour forecast...' : 'Forecast unavailable.'}
                </p>
              ) : (
                <div className="space-y-1.5">
                  {top5Windows.map((w) => (
                    <div
                      key={w.departureIso}
                      className="flex items-center gap-2 rounded bg-surface px-2.5 py-1.5 text-[11px]"
                    >
                      <span className="w-16 shrink-0 font-mono text-foreground tabular-nums">
                        {w.localLabel}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-elevated">
                        <div
                          className={`h-full rounded-full ${
                            w.isRecommended ? 'bg-emerald-400' : 'bg-cyan-accent'
                          }`}
                          style={{ width: `${w.recommendationScore}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-mono tabular-nums text-foreground">
                        {Math.round(w.recommendationScore)}
                      </span>
                      <span className="w-20 text-right font-mono text-muted-foreground tabular-nums">
                        {w.predictedPm25UgM3 !== null ? `${w.predictedPm25UgM3} µg` : '—'}
                      </span>
                    </div>
                  ))}
                  {worstWindow ? (
                    <div className="mt-2 flex items-center gap-2 rounded border border-amber-500/25 bg-amber-500/10 px-2.5 py-1.5 text-[11px]">
                      <span className="w-16 shrink-0 font-mono text-amber-200 tabular-nums">
                        {worstWindow.localLabel}
                      </span>
                      <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-surface">
                        <div
                          className="h-full rounded-full bg-amber-400"
                          style={{ width: `${worstWindow.recommendationScore}%` }}
                        />
                      </div>
                      <span className="w-10 text-right font-mono tabular-nums text-amber-200">
                        {Math.round(worstWindow.recommendationScore)}
                      </span>
                      <span className="w-20 text-right font-mono text-amber-200/80 tabular-nums">
                        {worstWindow.predictedPm25UgM3 !== null
                          ? `${worstWindow.predictedPm25UgM3} µg`
                          : '—'}
                      </span>
                    </div>
                  ) : null}
                </div>
              )}
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
