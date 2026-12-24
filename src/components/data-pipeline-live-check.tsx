'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Database,
  Droplets,
  MapPin,
  Radio,
  RefreshCw,
  Route,
  Thermometer,
  Wind,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Skeleton } from '@/components/ui/skeleton';
import { CITY_LIST } from '@/lib/constants';
import type {
  CityGraphFixtureMeta,
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  GraphAccessDiagnostics,
  StationLookupResult,
} from '@/types/citycyclist';

interface EnvApiPayload {
  status: 'ok' | 'degraded' | 'unavailable';
  provenance: DataProvenance;
  fetchedAt: string;
  current: EnvCacheSnapshot['current'] | null;
  notices: string[];
}

interface CityStatusState {
  cityId: CityId;
  loading: boolean;
  graphMeta: CityGraphFixtureMeta | null;
  accessDiagnostics: GraphAccessDiagnostics | null;
  graphError: string | null;
  env: EnvApiPayload | null;
  envError: string | null;
  stations: StationLookupResult | null;
  stationsError: string | null;
}

function CompletenessBar({ label, pct }: { label: string; pct: number }) {
  const clamped = Math.max(0, Math.min(100, pct));
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="text-muted-foreground">{label}</span>
        <span className="font-sans tabular-nums text-foreground">{clamped.toFixed(1)}%</span>
      </div>
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface">
        <div
          className="h-full rounded-full bg-[var(--brand-primary)] transition-all duration-300"
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

function MetricBox({
  icon,
  label,
  value,
  unit,
}: {
  icon: React.ReactNode;
  label: string;
  value: string;
  unit?: string;
}) {
  return (
    <div className="rounded-lg border border-border bg-surface px-3 py-2">
      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
        {icon}
        <span>{label}</span>
      </div>
      <div className="mt-1 font-sans text-sm font-semibold tabular-nums text-foreground">
        {value}
        {unit ? <span className="ml-1 text-[11px] font-normal text-muted-foreground">{unit}</span> : null}
      </div>
    </div>
  );
}

export function DataPipelineLiveCheck() {
  const [citiesState, setCitiesState] = React.useState<Record<CityId, CityStatusState>>(() => ({
    delhi: {
      cityId: 'delhi',
      loading: true,
      graphMeta: null,
      accessDiagnostics: null,
      graphError: null,
      env: null,
      envError: null,
      stations: null,
      stationsError: null,
    },
    'san-francisco': {
      cityId: 'san-francisco',
      loading: true,
      graphMeta: null,
      accessDiagnostics: null,
      graphError: null,
      env: null,
      envError: null,
      stations: null,
      stationsError: null,
    },
    bengaluru: {
      cityId: 'bengaluru',
      loading: true,
      graphMeta: null,
      accessDiagnostics: null,
      graphError: null,
      env: null,
      envError: null,
      stations: null,
      stationsError: null,
    },
  }));

  const [refreshing, setRefreshing] = React.useState(false);

  const loadAll = React.useCallback(async () => {
    setRefreshing(true);
    await Promise.all(
      CITY_LIST.map(async (city) => {
        const [lon, lat] = city.center;
        setCitiesState((prev) => ({
          ...prev,
          [city.id]: { ...prev[city.id], loading: true },
        }));

        const [graphOutcome, envOutcome, stationOutcome] = await Promise.allSettled([
          fetch(`/api/graph?city=${city.id}&summary=1`, { cache: 'no-store' }),
          fetch(`/api/environment?lat=${lat}&lon=${lon}&hours=24`, { cache: 'no-store' }),
          fetch(`/api/stations?lat=${lat}&lon=${lon}&radiusKm=15`, { cache: 'no-store' }),
        ]);

        let graphMeta: CityGraphFixtureMeta | null = null;
        let accessDiagnostics: GraphAccessDiagnostics | null = null;
        let graphError: string | null = null;
        if (graphOutcome.status === 'fulfilled') {
          const data = (await graphOutcome.value.json().catch(() => null)) as {
            meta?: CityGraphFixtureMeta;
            accessDiagnostics?: GraphAccessDiagnostics;
            error?: string;
            hint?: string;
          } | null;
          if (graphOutcome.value.ok && data?.meta) {
            graphMeta = data.meta;
            accessDiagnostics = data.accessDiagnostics ?? null;
          } else {
            graphError = [data?.error ?? `HTTP ${graphOutcome.value.status}`, data?.hint]
              .filter(Boolean)
              .join(' ');
          }
        } else {
          graphError = String(graphOutcome.reason);
        }

        let env: EnvApiPayload | null = null;
        let envError: string | null = null;
        if (envOutcome.status === 'fulfilled') {
          const data = (await envOutcome.value.json().catch(() => null)) as EnvApiPayload & {
            error?: string;
          };
          if (envOutcome.value.ok && data) {
            env = data;
          } else {
            envError = data?.error ?? `HTTP ${envOutcome.value.status}`;
          }
        } else {
          envError = String(envOutcome.reason);
        }

        let stations: StationLookupResult | null = null;
        let stationsError: string | null = null;
        if (stationOutcome.status === 'fulfilled') {
          const data = (await stationOutcome.value.json().catch(() => null)) as
            | (StationLookupResult & { error?: string })
            | null;
          if (stationOutcome.value.ok && data && 'status' in data) {
            stations = data;
          } else {
            stationsError = data?.error ?? `HTTP ${stationOutcome.value.status}`;
          }
        } else {
          stationsError = String(stationOutcome.reason);
        }

        setCitiesState((prev) => ({
          ...prev,
          [city.id]: {
            cityId: city.id,
            loading: false,
            graphMeta,
            accessDiagnostics,
            graphError,
            env,
            envError,
            stations,
            stationsError,
          },
        }));
      }),
    );
    setRefreshing(false);
  }, []);

  React.useEffect(() => {
    void loadAll();
  }, [loadAll]);

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Data Pipeline Live Check
          </h2>
          <p className="text-xs text-muted-foreground">
            Live verification of cached OSM corridor graphs, Open-Meteo CAMS/Weather telemetry, and
            OpenAQ v3 station lookup across all 3 demo cities. Zero synthetic values.
          </p>
        </div>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => void loadAll()}
          disabled={refreshing}
        >
          <RefreshCw className={`h-3.5 w-3.5 ${refreshing ? 'animate-spin' : ''}`} />
          <span>{refreshing ? 'Refreshing...' : 'Re-check APIs'}</span>
        </Button>
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        {CITY_LIST.map((city) => {
          const state = citiesState[city.id];
          const gm = state.graphMeta;
          const envCur = state.env?.current ?? null;

          return (
            <Card key={city.id} className="flex flex-col">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="flex items-center gap-1.5 text-base">
                      <MapPin className="h-4 w-4 text-[var(--brand-primary)]" />
                      {city.name}
                    </CardTitle>
                    <CardDescription className="mt-1 text-xs">{city.corridorLabel}</CardDescription>
                  </div>
                  <code className="rounded bg-subtle px-2 py-0.5 text-[11px] text-foreground">
                    {city.aqiScale}
                  </code>
                </div>
              </CardHeader>

              <CardContent className="flex flex-1 flex-col gap-4">
                {/* 1. Cached OSM Graph Section */}
                <div className="space-y-2.5 rounded-lg border border-border bg-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <Database className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                      OSM Corridor Graph
                    </span>
                    {gm ? (
                      <ProvenanceBadge provenance="cached" source="Overpass" />
                    ) : state.loading ? (
                      <span className="text-[11px] text-muted-foreground">Loading...</span>
                    ) : (
                      <ProvenanceBadge provenance="unknown" />
                    )}
                  </div>

                  {state.graphError ? (
                    <div className="flex items-start gap-2 rounded-md border border-[#C38A35]/30 bg-[var(--status-warning-bg)] p-2 text-[11px] text-[var(--status-warning-fg)]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{state.graphError}</span>
                    </div>
                  ) : gm ? (
                    <>
                      <div className="grid grid-cols-3 gap-2 text-center">
                        <div className="rounded bg-surface px-2 py-1.5">
                          <div className="font-sans text-sm font-semibold tabular-nums">
                            {gm.nodeCount.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-muted-foreground">Nodes</div>
                        </div>
                        <div className="rounded bg-surface px-2 py-1.5">
                          <div className="font-sans text-sm font-semibold tabular-nums">
                            {gm.edgeCount.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-muted-foreground">Dir. Edges</div>
                        </div>
                        <div className="rounded bg-surface px-2 py-1.5">
                          <div className="font-sans text-sm font-semibold tabular-nums">
                            {gm.poiCount.toLocaleString()}
                          </div>
                          <div className="text-[11px] text-muted-foreground">POIs</div>
                        </div>
                      </div>

                      <div className="space-y-1.5 pt-1">
                        <CompletenessBar label="cycleway tag" pct={gm.tagCompleteness.cyclewayPct} />
                        <CompletenessBar label="surface tag" pct={gm.tagCompleteness.surfacePct} />
                        <CompletenessBar label="lit tag" pct={gm.tagCompleteness.litPct} />
                        <CompletenessBar label="maxspeed tag" pct={gm.tagCompleteness.maxspeedPct} />
                        <CompletenessBar label="building height" pct={gm.tagCompleteness.heightPct} />
                      </div>

                      <div className="space-y-0.5 border-t border-border/70 pt-2 text-[11px] text-muted-foreground">
                        <div>
                          Elevation:{' '}
                          <code className="text-foreground">{gm.eleSource}</code> (
                          {(gm.elevatedNodeRatio * 100).toFixed(0)}% nodes)
                        </div>
                        <div>
                          Largest CC:{' '}
                          <span className="font-sans tabular-nums text-foreground">
                            {(gm.connectedComponents.largestComponentRatio * 100).toFixed(1)}%
                          </span>{' '}
                          ({gm.connectedComponents.count} components)
                        </div>
                        <div>Fetched: {new Date(gm.fetchedAt).toLocaleString()}</div>
                        {state.accessDiagnostics?.legacyFixtureWarning ? (
                          <div className="mt-1.5 rounded border border-[#C38A35]/30 bg-[var(--status-warning-bg)] p-1.5 text-[11px] text-[var(--status-warning-fg)]">
                            {state.accessDiagnostics.legacyFixtureWarning}
                          </div>
                        ) : null}
                      </div>
                    </>
                  ) : (
                    <Skeleton className="h-24 w-full" />
                  )}
                </div>

                {/* 2. Live Environment Section */}
                <div className="space-y-2.5 rounded-lg border border-border bg-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <Route className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                      Environment &amp; Weather
                    </span>
                    {state.env ? (
                      <ProvenanceBadge
                        provenance={state.env.provenance}
                        source={state.env.status === 'degraded' ? 'disk cache' : 'CAMS'}
                      />
                    ) : state.loading ? (
                      <span className="text-[11px] text-muted-foreground">Loading...</span>
                    ) : (
                      <ProvenanceBadge provenance="unknown" />
                    )}
                  </div>

                  {state.envError ? (
                    <div className="flex items-start gap-2 rounded-md border border-[var(--status-error-fg)]/30 bg-[var(--status-error-bg)] p-2 text-[11px] text-[var(--status-error-fg)]">
                      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                      <span>{state.envError}</span>
                    </div>
                  ) : envCur ? (
                    <>
                      <div className="grid grid-cols-2 gap-2">
                        <MetricBox
                          icon={<Wind className="h-3 w-3 text-[#18866B]" />}
                          label="PM2.5"
                          value={envCur.pm25UgM3 !== null ? envCur.pm25UgM3.toFixed(1) : '—'}
                          unit="µg/m³"
                        />
                        <MetricBox
                          icon={<Wind className="h-3 w-3 text-[#3979B8]" />}
                          label="US AQI"
                          value={envCur.usAqi !== null ? String(Math.round(envCur.usAqi)) : '—'}
                        />
                        <MetricBox
                          icon={<Thermometer className="h-3 w-3 text-[#D18A38]" />}
                          label="Temp"
                          value={envCur.temperatureC !== null ? envCur.temperatureC.toFixed(1) : '—'}
                          unit="°C"
                        />
                        <MetricBox
                          icon={<Droplets className="h-3 w-3 text-[var(--brand-primary)]" />}
                          label="Wind / Rain"
                          value={`${envCur.windSpeedKmh !== null ? Math.round(envCur.windSpeedKmh) : '—'} km/h`}
                          unit={
                            envCur.precipitationProbabilityPct !== null
                              ? `· ${Math.round(envCur.precipitationProbabilityPct)}%`
                              : ''
                          }
                        />
                      </div>
                      {state.env?.notices[0] ? (
                        <p className="text-[11px] leading-relaxed text-muted-foreground">
                          {state.env.notices[0]}
                        </p>
                      ) : null}
                    </>
                  ) : (
                    <Skeleton className="h-20 w-full" />
                  )}
                </div>

                {/* 3. OpenAQ Ground Stations Section */}
                <div className="mt-auto space-y-2 rounded-lg border border-border bg-elevated p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-medium">
                      <Radio className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
                      OpenAQ Ground Stations
                    </span>
                    {state.stations ? (
                      <ProvenanceBadge provenance={state.stations.provenance} />
                    ) : state.loading ? (
                      <span className="text-[11px] text-muted-foreground">Loading...</span>
                    ) : (
                      <ProvenanceBadge provenance="unknown" />
                    )}
                  </div>

                  {state.stationsError ? (
                    <p className="text-[11px] text-[var(--status-error-fg)]">{state.stationsError}</p>
                  ) : state.stations ? (
                    state.stations.status === 'available' ? (
                      <div className="space-y-1 text-[11px]">
                        <div className="font-medium text-[var(--status-success-fg)]">
                          {state.stations.stations.length} measured station(s) within 15 km
                        </div>
                        {state.stations.stations.slice(0, 2).map((s) => (
                          <div key={s.id} className="space-y-0.5 text-muted-foreground">
                            <div className="flex items-center justify-between">
                              <span className="truncate pr-2">
                                {s.name} ({s.distanceKm} km · {s.sensorType ?? 'unknown'})
                              </span>
                              <span className="font-sans tabular-nums text-foreground">
                                {s.pm25UgM3 !== null ? `${s.pm25UgM3} µg/m³` : 'n/a'}
                              </span>
                            </div>
                            <div className="text-[11px] text-muted-foreground">
                              {s.lastUpdated
                                ? `Updated ${new Date(s.lastUpdated).toLocaleTimeString()}`
                                : 'Timestamp unknown'}
                              {s.parameters && s.parameters.length > 0
                                ? ` · Params: ${s.parameters.join(', ')}`
                                : ''}
                            </div>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] leading-relaxed text-[var(--status-warning-fg)]">
                        [{state.stations.statusCode ?? 'unavailable'}]{' '}
                        {state.stations.reason ?? 'Unavailable — CAMS modelled fallback active.'}
                      </p>
                    )
                  ) : (
                    <Skeleton className="h-8 w-full" />
                  )}
                </div>
              </CardContent>
            </Card>
          );
        })}
      </div>
    </section>
  );
}
