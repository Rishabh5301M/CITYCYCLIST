'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Compass,
  Droplets,
  Shield,
  Sun,
  Wind,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CITIES, CITY_LIST } from '@/lib/constants';
import {
  SAFETY_CAVEAT,
  classifyHeatStress,
  classifyWetRoadRisk,
  computeSolarPosition,
  computeWindComponents,
  estimateEdgeShade,
  evaluateEdgeSafety,
  generateWeatherAlerts,
} from '@/lib/engines';
import { buildHazardReportPayload, getClientRepository } from '@/lib/persistence';
import type {
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  HazardReport,
} from '@/types/citycyclist';

type RoadPreset = 'cycleway_track' | 'residential' | 'primary_arterial';
type LitOption = 'yes' | 'no' | 'unknown';
type SurfaceOption = 'asphalt' | 'cobblestone' | 'gravel' | 'unknown';

const TZ_OFFSETS: Record<CityId, { offsetHours: number; label: string }> = {
  delhi: { offsetHours: 5.5, label: 'IST' },
  'san-francisco': { offsetHours: -8, label: 'PST' },
  bengaluru: { offsetHours: 5.5, label: 'IST' },
};

const ROAD_PRESETS: Record<
  RoadPreset,
  {
    label: string;
    highway: string;
    cycleway: string | null;
    maxspeedKph: number | null;
    parkAdjacent: boolean;
    buildingDensityProxy: number;
  }
> = {
  cycleway_track: {
    label: 'Separated Cycleway',
    highway: 'cycleway',
    cycleway: 'track',
    maxspeedKph: 25,
    parkAdjacent: true,
    buildingDensityProxy: 0.25,
  },
  residential: {
    label: 'Residential Street',
    highway: 'residential',
    cycleway: null,
    maxspeedKph: 30,
    parkAdjacent: false,
    buildingDensityProxy: 0.45,
  },
  primary_arterial: {
    label: 'Primary Arterial',
    highway: 'primary',
    cycleway: null,
    maxspeedKph: 60,
    parkAdjacent: false,
    buildingDensityProxy: 0.78,
  },
};

interface SandboxEnvState {
  provenance: DataProvenance;
  current: EnvCacheSnapshot['current'] | null;
}

export function SafetyThermalSandbox() {
  const [cityId, setCityId] = React.useState<CityId>('delhi');
  const [localHour, setLocalHour] = React.useState<number>(12);
  const [roadBearingDeg, setRoadBearingDeg] = React.useState<number>(90);
  const [roadPreset, setRoadPreset] = React.useState<RoadPreset>('primary_arterial');
  const [litOption, setLitOption] = React.useState<LitOption>('unknown');
  const [surface, setSurface] = React.useState<SurfaceOption>('asphalt');

  const [envState, setEnvState] = React.useState<SandboxEnvState | null>(null);
  const [demoHazardId, setDemoHazardId] = React.useState<string | null>(null);
  const [activeHazards, setActiveHazards] = React.useState<HazardReport[]>([]);

  // Load persisted C4 demo hazards for the active city
  React.useEffect(() => {
    let mounted = true;
    async function syncHazards() {
      const repo = getClientRepository();
      const list = await repo.listHazardReports({ cityId });
      if (!mounted) return;
      setActiveHazards(list);
      const demo = list.find((h) => h.title.startsWith('[Demo]'));
      setDemoHazardId(demo?.id ?? null);
    }
    void syncHazards();
    return () => {
      mounted = false;
    };
  }, [cityId]);

  // Fetch live Open-Meteo environment for city
  React.useEffect(() => {
    let active = true;
    async function loadEnv() {
      const [lon, lat] = CITIES[cityId].center;
      try {
        const res = await fetch(`/api/environment?lat=${lat}&lon=${lon}&hours=24&pastDays=0`, {
          cache: 'no-store',
        });
        const json = (await res.json()) as SandboxEnvState;
        if (active && res.ok) setEnvState(json);
      } catch {
        if (active) setEnvState({ provenance: 'unknown', current: null });
      }
    }
    void loadEnv();
    return () => {
      active = false;
    };
  }, [cityId]);

  async function toggleDemoWaterlogging() {
    const repo = getClientRepository();
    if (demoHazardId) {
      await repo.deleteHazardReport(demoHazardId);
      setDemoHazardId(null);
      setActiveHazards(await repo.listHazardReports({ cityId }));
      return;
    }

    const [lon, lat] = CITIES[cityId].center;
    const payload = buildHazardReportPayload(
      {
        cityId,
        type: 'waterlogging',
        severity: 'high',
        title: '[Demo] Waterlogging report',
        description: 'Local browser simulation persisted via CityCyclistRepository.',
        lat,
        lng: lon,
        ttlPreset: '24h',
        affectsRouting: true,
      },
      { source: 'local_demo_simulation' },
    );
    const created = await repo.createHazardReport(payload);
    setDemoHazardId(created.id);
    setActiveHazards(await repo.listHazardReports({ cityId }));
  }

  const city = CITIES[cityId];
  const tz = TZ_OFFSETS[cityId];
  const [centerLon, centerLat] = city.center;

  // Construct UTC epoch matching today's selected local hour
  const solar = React.useMemo(() => {
    const now = new Date();
    const utcYear = now.getUTCFullYear();
    const utcMonth = now.getUTCMonth();
    const utcDate = now.getUTCDate();
    const tsMs = Date.UTC(utcYear, utcMonth, utcDate, 0, 0, 0) + (localHour - tz.offsetHours) * 3_600_000;
    return computeSolarPosition(centerLat, centerLon, tsMs);
  }, [centerLat, centerLon, localHour, tz.offsetHours]);

  const preset = ROAD_PRESETS[roadPreset];
  const litValue = litOption === 'yes' ? true : litOption === 'no' ? false : null;

  const safetyResult = React.useMemo(
    () =>
      evaluateEdgeSafety(
        {
          id: 'sandbox_edge',
          highway: preset.highway,
          cycleway: preset.cycleway,
          lit: litValue,
          surface: surface === 'unknown' ? null : surface,
          maxspeedKph: preset.maxspeedKph,
          distanceM: 500,
          fromLat: centerLat,
          fromLon: centerLon - 0.002,
          toLat: centerLat,
          toLon: centerLon + 0.002,
        },
        {
          isNightOrDusk: solar.isNightOrDusk,
          activeHazards,
          hazardMatchRadiusM: 40,
        },
      ),
    [preset, litValue, surface, centerLat, centerLon, solar.isNightOrDusk, activeHazards],
  );

  const cur = envState?.current ?? null;
  const shadeEstimate = React.useMemo(
    () =>
      estimateEdgeShade({
        solar,
        roadBearingDeg,
        parkAdjacent: preset.parkAdjacent,
        buildingDensityProxy: preset.buildingDensityProxy,
        precipitationMm: cur?.precipitationMm ?? null,
      }),
    [solar, roadBearingDeg, preset, cur?.precipitationMm],
  );

  const windSpeedMps =
    cur?.windSpeedKmh !== null && cur?.windSpeedKmh !== undefined ? cur.windSpeedKmh / 3.6 : null;
  const wind = React.useMemo(() => {
    if (windSpeedMps === null || cur?.windDirectionDeg === null || cur?.windDirectionDeg === undefined) {
      return null;
    }
    return computeWindComponents(roadBearingDeg, windSpeedMps, cur.windDirectionDeg);
  }, [roadBearingDeg, windSpeedMps, cur?.windDirectionDeg]);

  const heatStress = classifyHeatStress(cur?.apparentTemperatureC ?? cur?.temperatureC ?? null);
  const wetRoadRisk = classifyWetRoadRisk({
    precipitationMm: cur?.precipitationMm ?? null,
    precipitationProbabilityPct: cur?.precipitationProbabilityPct ?? null,
    surface: surface === 'unknown' ? null : surface,
  });
  const alerts = generateWeatherAlerts({
    apparentTemperatureC: cur?.apparentTemperatureC ?? cur?.temperatureC ?? null,
    precipitationMm: cur?.precipitationMm ?? null,
    precipitationProbabilityPct: cur?.precipitationProbabilityPct ?? null,
    uvIndex: cur?.uvIndex ?? null,
    windSpeedMps,
    visibilityM: cur?.visibilityM ?? null,
    provenance: envState?.provenance ?? 'unknown',
  });

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Safety, Solar &amp; Thermal Verification Sandbox (Modules C &amp; E)
          </h2>
          <p className="text-xs text-muted-foreground">
            Interactive C1 suitability score, C4 local hazard persistence, NOAA solar vector, shade
            heuristic, and live wind projection.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance="estimated" source="Module C & Shade" />
          <ProvenanceBadge provenance={envState?.provenance ?? 'unknown'} source="Live Wind/Temp" />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Shield className="h-4 w-4 text-cyan-accent" />
                Live Suitability, Shade &amp; Hazard Inspector
              </CardTitle>
              <CardDescription className="mt-1 text-xs">{SAFETY_CAVEAT}</CardDescription>
            </div>
            <div className="flex flex-wrap items-center gap-2">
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
              <Button
                variant={demoHazardId ? 'destructive' : 'secondary'}
                size="sm"
                onClick={() => void toggleDemoWaterlogging()}
              >
                <Droplets className="h-3.5 w-3.5" />
                <span>
                  {demoHazardId
                    ? 'Clear Demo Waterlogging Report'
                    : 'Toggle Demo Waterlogging Report'}
                </span>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-5">
          {/* Controls */}
          <div className="grid gap-4 rounded-xl border border-border bg-elevated p-4 md:grid-cols-2 lg:grid-cols-5">
            <div className="space-y-1.5">
              <label className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Local Hour</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {String(localHour).padStart(2, '0')}:00 {tz.label}
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={23}
                step={1}
                value={localHour}
                onChange={(e) => setLocalHour(Number(e.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Local hour"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>00:00</span>
                <span>{solar.isNightOrDusk ? 'Dusk/Night' : 'Daylight'}</span>
                <span>23:00</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Road Bearing</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
                  {roadBearingDeg}°
                </span>
              </label>
              <input
                type="range"
                min={0}
                max={359}
                step={1}
                value={roadBearingDeg}
                onChange={(e) => setRoadBearingDeg(Number(e.target.value))}
                className="w-full accent-cyan-400"
                aria-label="Road bearing degrees"
              />
              <div className="flex justify-between text-[10px] text-muted-foreground">
                <span>0° N</span>
                <span>180° S</span>
                <span>359°</span>
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="st-road">
                Road Type / Cycleway
              </label>
              <select
                id="st-road"
                value={roadPreset}
                onChange={(e) => setRoadPreset(e.target.value as RoadPreset)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="cycleway_track">Separated Cycleway</option>
                <option value="residential">Residential Street</option>
                <option value="primary_arterial">Primary Arterial</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="st-lit">
                Lighting (lit tag)
              </label>
              <select
                id="st-lit"
                value={litOption}
                onChange={(e) => setLitOption(e.target.value as LitOption)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="yes">lit=yes</option>
                <option value="no">lit=no</option>
                <option value="unknown">unknown</option>
              </select>
            </div>

            <div className="space-y-1.5">
              <label className="text-xs text-muted-foreground" htmlFor="st-surface">
                Surface
              </label>
              <select
                id="st-surface"
                value={surface}
                onChange={(e) => setSurface(e.target.value as SurfaceOption)}
                className="w-full rounded-lg border border-border bg-surface px-2.5 py-1.5 text-xs text-foreground"
              >
                <option value="asphalt">asphalt</option>
                <option value="cobblestone">cobblestone</option>
                <option value="gravel">gravel</option>
                <option value="unknown">unknown</option>
              </select>
            </div>
          </div>

          {/* Readouts */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Shield className="h-3.5 w-3.5 text-cyan-accent" />
                C1 Suitability Score
              </div>
              <div className="mt-1.5 font-mono text-2xl font-semibold tabular-nums">
                {safetyResult.score.toFixed(1)}
                <span className="ml-1 text-xs font-normal text-muted-foreground">/ 100</span>
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                I:{safetyResult.infraScore} · L:{safetyResult.lightingScore} · R:{safetyResult.roadScore} · -H:{safetyResult.hazardPenalty}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Compass className="h-3.5 w-3.5 text-amber-400" />
                NOAA Solar Position
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                Alt {solar.altitudeDeg.toFixed(1)}°
              </div>
              <div className="mt-1 font-mono text-[11px] text-muted-foreground tabular-nums">
                Azimuth {solar.azimuthDeg.toFixed(1)}° ·{' '}
                {solar.isNight ? 'Night' : solar.isNightOrDusk ? 'Dusk' : 'Daylight'}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Sun className="h-3.5 w-3.5 text-teal-400" />
                Est. Shade Fraction
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {Math.round(shadeEstimate.shadeFraction * 100)}%
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground capitalize">
                Confidence: {shadeEstimate.shadeConfidence}
              </div>
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <Wind className="h-3.5 w-3.5 text-sky-400" />
                Headwind / Tailwind
              </div>
              <div className="mt-1.5 font-mono text-lg font-semibold tabular-nums">
                {wind ? `${wind.headwindMps > 0 ? '+' : ''}${wind.headwindMps.toFixed(2)} m/s` : '—'}
              </div>
              <div className="mt-1 text-[11px] text-muted-foreground">
                {wind
                  ? `${wind.label} · Cross ${wind.crosswindMps.toFixed(1)} m/s`
                  : 'Wind telemetry unavailable'}
              </div>
            </div>
          </div>

          {/* Completeness, Risk Pills & Alerts */}
          <div className="grid gap-3 md:grid-cols-2">
            <div className="rounded-xl border border-border bg-elevated p-3.5 text-xs space-y-2">
              <div className="flex items-center justify-between">
                <span className="font-medium">OSM Tag Completeness &amp; Active Hazards</span>
                <span className="font-mono text-cyan-accent tabular-nums">
                  {Math.round(safetyResult.completenessRatio * 100)}% mapped
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {safetyResult.unknownFields.length > 0 ? (
                  safetyResult.unknownFields.map((field) => (
                    <Badge key={field} variant="outline" className="text-[10px]">
                      unknown: {field}
                    </Badge>
                  ))
                ) : (
                  <Badge variant="measured" className="text-[10px]">
                    All 4 core tags mapped
                  </Badge>
                )}
                {demoHazardId ? (
                  <Badge variant="estimated" className="text-[10px]">
                    Active local simulation: waterlogging (-H applied)
                  </Badge>
                ) : null}
              </div>
              {safetyResult.warnings.length > 0 ? (
                <ul className="space-y-0.5 text-[11px] text-amber-200/90">
                  {safetyResult.warnings.map((w, i) => (
                    <li key={i}>• {w}</li>
                  ))}
                </ul>
              ) : null}
            </div>

            <div className="rounded-xl border border-border bg-elevated p-3.5 text-xs space-y-2">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-medium">Thermal &amp; Weather Risks</span>
                <Badge
                  variant={
                    heatStress.level === 'Unknown'
                      ? 'unknown'
                      : heatStress.level === 'Low'
                        ? 'measured'
                        : 'estimated'
                  }
                  className="text-[10px]"
                >
                  Heat Stress: {heatStress.level}
                </Badge>
                <Badge
                  variant={
                    wetRoadRisk === 'unknown'
                      ? 'unknown'
                      : wetRoadRisk === 'low'
                        ? 'measured'
                        : 'estimated'
                  }
                  className="text-[10px]"
                >
                  Wet Road: {wetRoadRisk === 'unknown' ? 'Unknown' : wetRoadRisk}
                </Badge>
              </div>
              {alerts.length > 0 ? (
                <div className="space-y-1">
                  {alerts.map((a) => (
                    <div
                      key={a.id}
                      className="flex items-start gap-1.5 rounded bg-surface px-2.5 py-1.5 text-[11px]"
                    >
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400" />
                      <span>
                        <strong>{a.title}:</strong> {a.detail}
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-muted-foreground">
                  No active weather alerts for current {city.name} conditions.
                </p>
              )}
              <p className="text-[10px] text-muted-foreground">{shadeEstimate.note}</p>
            </div>
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
