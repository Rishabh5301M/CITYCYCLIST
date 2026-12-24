'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  Flame,
  Leaf,
  Map as MapIcon,
  Mountain,
  Plus,
  Route,
  ShieldCheck,
  Trash2,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import {
  clearSampleDemoTrips,
  computeCityInfrastructureStats,
  computePersonalAnalytics,
  loadSampleDemoTripsIdempotent,
  type CityInfrastructureStats,
} from '@/lib/analytics/city-insights';
import { CITIES, CITY_LIST } from '@/lib/constants';
import {
  DEFAULT_CAR_CO2_G_PER_KM,
  DEFAULT_TWO_WHEELER_CO2_G_PER_KM,
} from '@/lib/export/report';
import { getClientRepository, listRouteHistory, type RouteHistoryEntry } from '@/lib/persistence';
import { summarizeGraphAccess } from '@/lib/routing/access';
import type { CityGraphFixture, CityId, SavedJourney, StationLookupResult } from '@/types/citycyclist';
import type { HexLayerMode } from './insights-hex-map';

const InsightsHexMap = dynamic(
  () => import('./insights-hex-map').then((m) => m.InsightsHexMap),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[280px] w-full rounded-lg md:h-[460px]" />,
  },
);

type InsightsTab = 'personal' | 'impact' | 'urban';

function StackedBar({
  label,
  segments,
}: {
  label: string;
  segments: Array<{ name: string; pct: number; color: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <div className="flex flex-wrap items-center justify-between gap-1 text-[11px]">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-sans text-[11px] text-muted-foreground tabular-nums">
          {segments.map((s) => `${s.name} ${s.pct}%`).join(' · ')}
        </span>
      </div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-subtle">
        {segments.map((s) =>
          s.pct > 0 ? (
            <div
              key={s.name}
              style={{ width: `${s.pct}%`, backgroundColor: s.color }}
              title={`${s.name}: ${s.pct}%`}
            />
          ) : null,
        )}
      </div>
    </div>
  );
}

export function InsightsWorkspace() {
  const [tab, setTab] = React.useState<InsightsTab>('personal');
  const [journeys, setJourneys] = React.useState<SavedJourney[]>([]);
  const [history, setHistory] = React.useState<RouteHistoryEntry[]>([]);
  const [urbanCity, setUrbanCity] = React.useState<CityId>('delhi');
  const [hexMode, setHexMode] = React.useState<HexLayerMode>('infra_gap');
  const [isLightMode, setIsLightMode] = React.useState(true);

  const [cityStatsMap, setCityStatsMap] = React.useState<
    Partial<Record<CityId, CityInfrastructureStats>>
  >({});
  const [legacyWarnings, setLegacyWarnings] = React.useState<Partial<Record<CityId, string | null>>>(
    {},
  );
  const [stationsMap, setStationsMap] = React.useState<
    Partial<Record<CityId, StationLookupResult>>
  >({});
  const [loadingUrban, setLoadingUrban] = React.useState(false);
  const [toast, setToast] = React.useState<string | null>(null);

  React.useEffect(() => {
    const sync = () => setIsLightMode(!document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const refreshPersonal = React.useCallback(async () => {
    const list = await getClientRepository().listSavedJourneys();
    setJourneys(list);
    setHistory(listRouteHistory());
  }, []);

  React.useEffect(() => {
    void refreshPersonal();
  }, [refreshPersonal]);

  React.useEffect(() => {
    let active = true;
    setLoadingUrban(true);
    void (async () => {
      try {
        const nextStats: Partial<Record<CityId, CityInfrastructureStats>> = {};
        const nextStations: Partial<Record<CityId, StationLookupResult>> = {};
        const nextWarnings: Partial<Record<CityId, string | null>> = {};
        await Promise.all(
          CITY_LIST.map(async (c) => {
            const [gRes, sRes] = await Promise.allSettled([
              fetch(`/data/cities/${c.id}.json`, { cache: 'force-cache' }),
              fetch(`/api/stations?lat=${c.center[1]}&lon=${c.center[0]}&radiusKm=15`, {
                cache: 'no-store',
              }),
            ]);
            let st: StationLookupResult | null = null;
            if (sRes.status === 'fulfilled' && sRes.value.ok) {
              st = (await sRes.value.json()) as StationLookupResult;
              nextStations[c.id] = st;
            }
            if (gRes.status === 'fulfilled' && gRes.value.ok) {
              const fixture = (await gRes.value.json()) as CityGraphFixture;
              nextStats[c.id] = computeCityInfrastructureStats(fixture, st, 0.4);
              const accessDiag = summarizeGraphAccess(fixture.edges);
              nextWarnings[c.id] = accessDiag.legacyFixtureWarning;
            }
          }),
        );
        if (!active) return;
        setCityStatsMap(nextStats);
        setStationsMap(nextStations);
        setLegacyWarnings(nextWarnings);
      } finally {
        if (active) setLoadingUrban(false);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const personal = React.useMemo(
    () => computePersonalAnalytics(journeys, history),
    [journeys, history],
  );

  const handleLoadSample = async () => {
    const repo = getClientRepository();
    const { addedCount } = await loadSampleDemoTripsIdempotent(repo);
    await refreshPersonal();
    setToast(
      addedCount > 0
        ? `Loaded ${addedCount} deterministic sample demo trips (tagged "sample-demo").`
        : 'Sample 12-trip demo dataset is already loaded.',
    );
    window.setTimeout(() => setToast(null), 4000);
  };

  const handleClearSample = async () => {
    const repo = getClientRepository();
    await clearSampleDemoTrips(repo);
    await refreshPersonal();
    setToast('Removed sample demo trips.');
    window.setTimeout(() => setToast(null), 3500);
  };

  const activeStats = cityStatsMap[urbanCity] ?? null;
  const activeStations = stationsMap[urbanCity] ?? null;
  const activeLegacyWarning = legacyWarnings[urbanCity] ?? null;
  const comparisonRows = CITY_LIST.map((c) => cityStatsMap[c.id]).filter(
    (s): s is CityInfrastructureStats => Boolean(s),
  );

  const co2ChartData = [
    { name: 'Petrol car (~170 g/km)', grams: personal.co2AvoidedVsCarGrams },
    { name: 'Two-wheeler (~65 g/km)', grams: personal.co2AvoidedVsTwoWheelerGrams },
  ];

  const primaryBar = isLightMode ? '#0284C7' : '#0D9488';
  const secondaryBar = isLightMode ? '#64748B' : '#93A8A1';
  const tertiaryBar = isLightMode ? '#128760' : '#495E58';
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

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">City Insights</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Riding stats and city infrastructure gaps
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Saved riding metrics alongside OSM cycling infrastructure gaps, junction complexity,
            and OpenAQ station coverage across 3 demo cities.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance="estimated" />
          <ProvenanceBadge provenance="cached" />
        </div>
      </div>

      {toast ? (
        <div className="rounded-lg border border-[#18866B]/30 bg-[var(--status-success-bg)] px-4 py-2.5 text-xs text-[var(--status-success-fg)]">
          {toast}
        </div>
      ) : null}

      {/* 3 Primary Tabs */}
      <div
        role="tablist"
        aria-label="Insights views"
        className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-subtle p-1"
      >
        {(
          [
            { id: 'personal', label: 'My Trips', icon: BarChart3 },
            { id: 'impact', label: 'Environmental Impact', icon: Leaf },
            { id: 'urban', label: 'City Infrastructure', icon: MapIcon },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setTab(t.id)}
              className={`inline-flex min-h-[40px] flex-1 items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                active
                  ? 'border border-border bg-surface text-foreground'
                  : 'border border-transparent text-muted-foreground hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MY TRIPS */}
      {tab === 'personal' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            {personal.containsSampleData ? (
              <Badge variant="estimated">Contains sample local demo data</Badge>
            ) : (
              <Badge variant="outline">Saved in this browser</Badge>
            )}
            <div className="flex flex-wrap gap-2">
              <Button
                size="sm"
                variant="secondary"
                disabled={personal.containsSampleData}
                onClick={() => void handleLoadSample()}
              >
                <Plus className="h-3.5 w-3.5" />
                <span>
                  {personal.containsSampleData
                    ? 'Sample Data Loaded'
                    : 'Load Sample 12-Trip Demo History'}
                </span>
              </Button>
              {personal.containsSampleData ? (
                <Button size="sm" variant="ghost" onClick={() => void handleClearSample()}>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Sample</span>
                </Button>
              ) : null}
            </div>
          </div>

          {personal.tripCount === 0 ? (
            <EmptyState
              icon={<BarChart3 className="h-5 w-5" />}
              title="No trips recorded yet"
              description="Save routes from /planner or load the deterministic 12-trip sample dataset to explore personal riding stats."
              actionLabel="Load Sample 12-Trip Demo History"
              onAction={() => void handleLoadSample()}
            />
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                {[
                  {
                    label: 'Planned trips',
                    value: `${personal.tripCount}`,
                    icon: Activity,
                    well: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
                  },
                  {
                    label: 'Total distance',
                    value: `${personal.totalDistanceKm} km`,
                    icon: Route,
                    well: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
                  },
                  {
                    label: 'Cumulative ascent',
                    value: `${personal.totalAscentM} m`,
                    icon: Mountain,
                    well: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
                  },
                  {
                    label: 'Est. energy / work',
                    value: `${personal.estimatedKcal} kcal`,
                    sub: `${personal.estimatedWorkKj} kJ`,
                    icon: Flame,
                    well: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
                  },
                  {
                    label: 'Avg safety score',
                    value:
                      personal.avgSafetyScore !== null
                        ? `${personal.avgSafetyScore}/100`
                        : 'Unknown',
                    icon: ShieldCheck,
                    well: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
                  },
                ].map((kpi) => {
                  const Icon = kpi.icon;
                  return (
                    <div key={kpi.label} className="glass-card rounded-2xl p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[11px] font-medium text-muted-foreground">
                          {kpi.label}
                        </span>
                        <span
                          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-xl ${kpi.well}`}
                        >
                          <Icon className="h-4 w-4" strokeWidth={1.7} aria-hidden="true" />
                        </span>
                      </div>
                      <div className="mt-2 font-display text-2xl font-bold text-foreground tabular-nums">
                        {kpi.value}
                      </div>
                      {kpi.sub ? (
                        <div className="mt-0.5 text-[11px] text-muted-foreground tabular-nums">
                          {kpi.sub}
                        </div>
                      ) : null}
                    </div>
                  );
                })}
              </div>

              <div className="grid gap-4 lg:grid-cols-12">
                <Surface variant="flat" padding="md" className="space-y-3 lg:col-span-6">
                  <h2 className="text-sm font-semibold text-foreground">
                    Preferred profile distribution
                  </h2>
                  <div className="h-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={personal.profileDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis dataKey="profile" stroke={axisStroke} fontSize={11} />
                        <YAxis stroke={axisStroke} fontSize={11} allowDecimals={false} />
                        <Tooltip
                          cursor={{
                            fill: isLightMode
                              ? 'rgba(15,118,110,0.08)'
                              : 'rgba(45,212,191,0.08)',
                          }}
                          contentStyle={tooltipStyle}
                        />
                        <Bar dataKey="count" name="Trips" fill={primaryBar} radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>

                <Surface variant="flat" padding="none" className="overflow-hidden lg:col-span-6">
                  <div className="border-b border-border px-4 py-3">
                    <h2 className="text-sm font-semibold text-foreground">
                      Most-used destinations
                    </h2>
                  </div>

                  {/* Desktop table */}
                  <div className="hidden md:block">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b border-border bg-subtle text-[11px] text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2.5 font-medium">Destination</th>
                          <th className="px-4 py-2.5 text-right font-medium">Trips</th>
                          <th className="px-4 py-2.5 text-right font-medium">Total km</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border">
                        {personal.topDestinations.map((d) => (
                          <tr key={d.label}>
                            <td className="px-4 py-2.5 font-medium text-foreground">{d.label}</td>
                            <td className="px-4 py-2.5 text-right font-sans tabular-nums text-foreground">
                              {d.count}
                            </td>
                            <td className="px-4 py-2.5 text-right font-sans tabular-nums text-foreground">
                              {d.totalKm} km
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile stacked rows */}
                  <div className="divide-y divide-border md:hidden">
                    {personal.topDestinations.map((d) => (
                      <div
                        key={d.label}
                        className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                      >
                        <span className="font-medium text-foreground">{d.label}</span>
                        <span className="shrink-0 font-sans text-[11px] text-muted-foreground tabular-nums">
                          {d.count} trips · {d.totalKm} km
                        </span>
                      </div>
                    ))}
                  </div>
                </Surface>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* TAB 2: ENVIRONMENTAL IMPACT */}
      {tab === 'impact' ? (
        personal.tripCount === 0 ? (
          <EmptyState
            icon={<Leaf className="h-5 w-5" />}
            title="No trips recorded for impact summary"
            description="Save journeys in /planner or load the deterministic 12-trip sample dataset to see illustrative CO₂ and exposure deltas."
            actionLabel="Load Sample 12-Trip Demo History"
            onAction={() => void handleLoadSample()}
          />
        ) : (
          <div className="space-y-4">
            <div className="grid gap-4 md:grid-cols-3">
              <Surface variant="flat" padding="md">
                <div className="text-xs text-muted-foreground">
                  Cumulative est. inhaled PM₂.₅
                </div>
                <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
                  {personal.totalInhaledDoseUg !== null
                    ? `${personal.totalInhaledDoseUg} µg`
                    : 'Unknown'}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Across {personal.pm25TripCount} trip(s) with PM₂.₅ estimates
                </div>
              </Surface>

              <Surface variant="flat" padding="md">
                <div className="text-xs text-muted-foreground">
                  Est. dose avoided vs arterial
                </div>
                <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
                  {personal.estimatedDoseAvoidedVsBaselineUg !== null
                    ? `~${personal.estimatedDoseAvoidedVsBaselineUg} µg`
                    : 'Unknown'}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Illustrative 12% lower-exposure proxy vs fastest baseline
                </div>
              </Surface>

              <Surface variant="flat" padding="md">
                <div className="text-xs text-muted-foreground">Assumed CO₂ displaced (car)</div>
                <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
                  {(personal.co2AvoidedVsCarGrams / 1000).toFixed(2)} kg
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Assuming ~{DEFAULT_CAR_CO2_G_PER_KM} g CO₂/km petrol car factor
                </div>
              </Surface>
            </div>

            <Surface variant="flat" padding="md" className="space-y-3">
              <div>
                <h2 className="text-sm font-semibold text-foreground">
                  Illustrative motorized CO₂ displacement (g CO₂)
                </h2>
                <p className="text-xs text-muted-foreground">
                  Assumed factors: petrol car ~{DEFAULT_CAR_CO2_G_PER_KM} g/km · two-wheeler ~
                  {DEFAULT_TWO_WHEELER_CO2_G_PER_KM} g/km. Illustrative only — not a verified
                  carbon offset.
                </p>
              </div>
              <div className="h-[230px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={co2ChartData}>
                    <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                    <XAxis dataKey="name" stroke={axisStroke} fontSize={11} />
                    <YAxis stroke={axisStroke} fontSize={11} unit=" g" />
                    <Tooltip
                      cursor={{
                        fill: isLightMode ? 'rgba(15,118,110,0.08)' : 'rgba(45,212,191,0.08)',
                      }}
                      contentStyle={tooltipStyle}
                    />
                    <Bar
                      dataKey="grams"
                      name="Est. CO₂ displaced (g)"
                      fill={primaryBar}
                      radius={[6, 6, 0, 0]}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </Surface>

            <Surface variant="inset" padding="sm" className="text-xs text-muted-foreground">
              <strong className="text-foreground">Health disclaimer:</strong> {personal.disclaimer}
            </Surface>
          </div>
        )
      ) : null}

      {/* TAB 3: CITY INFRASTRUCTURE */}
      {tab === 'urban' ? (
        <div className="space-y-4">
          {/* City switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap gap-1.5">
              {CITY_LIST.map((c) => {
                const active = urbanCity === c.id;
                return (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setUrbanCity(c.id)}
                    className={`min-h-[38px] rounded-md border px-3.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-primary)]'
                        : 'border-border bg-surface text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {c.name}
                  </button>
                );
              })}
            </div>
            <span className="text-[11px] text-muted-foreground">
              Use the map Layers button to switch gap overlays.
            </span>
          </div>

          {activeLegacyWarning ? (
            <div className="flex items-start gap-2 rounded-lg border border-[#C38A35]/30 bg-[var(--status-warning-bg)] px-4 py-2.5 text-xs text-[var(--status-warning-fg)]">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{activeLegacyWarning}</span>
            </div>
          ) : null}

          {/* 2-col desktop split: left readiness/gaps/completeness, right hex-grid map */}
          <div className="grid gap-4 lg:grid-cols-12">
            <div className="space-y-4 lg:col-span-4">
              {/* Readiness KPI & Ranked Comparison */}
              <Surface variant="flat" padding="md" className="space-y-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    Cycling readiness comparison (0–100)
                  </h2>
                  <p className="text-[11px] text-muted-foreground">
                    30% cycleway · 20% calm streets · 20% surface tags · 15% lighting · 15% junction
                    safety proxy.
                  </p>
                </div>

                {loadingUrban && comparisonRows.length === 0 ? (
                  <Skeleton className="h-32 w-full rounded-md" />
                ) : (
                  <div className="space-y-2.5">
                    {comparisonRows
                      .slice()
                      .sort((a, b) => b.readiness.overall - a.readiness.overall)
                      .map((s) => {
                        const selected = s.cityId === urbanCity;
                        return (
                          <button
                            key={s.cityId}
                            type="button"
                            onClick={() => setUrbanCity(s.cityId)}
                            className={`w-full rounded-md border p-2.5 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                              selected
                                ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]/50'
                                : 'border-border bg-subtle hover:border-cc-border-strong'
                            }`}
                          >
                            <div className="flex items-center justify-between text-xs">
                              <span className="font-medium text-foreground">{s.cityName}</span>
                              <span className="font-sans font-semibold text-foreground tabular-nums">
                                {s.readiness.overall}/100
                              </span>
                            </div>
                            <div className="mt-1.5 h-2 w-full overflow-hidden rounded-full bg-surface">
                              <div
                                className="h-full rounded-full"
                                style={{
                                  width: `${s.readiness.overall}%`,
                                  backgroundColor: selected ? primaryBar : secondaryBar,
                                }}
                              />
                            </div>
                            <div className="mt-1.5 flex flex-wrap justify-between gap-1 text-[11px] text-muted-foreground tabular-nums">
                              <span>No-CW major: {s.majorRoadNoCyclewayKm} km</span>
                              <span>Junctions: {s.complexJunctionCount}</span>
                              <span>
                                AQ:{' '}
                                {s.nearestStationToCenterKm !== null
                                  ? `${s.nearestStationToCenterKm} km`
                                  : stationsMap[s.cityId]?.statusCode === 'ok_empty'
                                    ? '0 in 15 km'
                                    : stationsMap[s.cityId]?.statusCode ?? 'Unknown'}
                              </span>
                            </div>
                          </button>
                        );
                      })}
                  </div>
                )}
              </Surface>

              {/* Tag completeness stacked bars */}
              {activeStats ? (
                <Surface variant="flat" padding="md" className="space-y-4">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      {activeStats.cityName} tag completeness
                    </h2>
                    <p className="text-[11px] text-muted-foreground tabular-nums">
                      {activeStats.totalDirectedKm} km directed OSM corridor ·{' '}
                      {activeStats.hexGrid.features.length} hex cells
                    </p>
                  </div>

                  <StackedBar
                    label="Cycling infrastructure"
                    segments={[
                      {
                        name: 'Track',
                        pct: activeStats.coveragePct.dedicatedCycleway,
                        color: primaryBar,
                      },
                      {
                        name: 'Lane',
                        pct: activeStats.coveragePct.paintedLane,
                        color: '#18866B',
                      },
                      {
                        name: 'Shared',
                        pct: activeStats.coveragePct.sharedPath,
                        color: '#3979B8',
                      },
                      {
                        name: 'None',
                        pct: activeStats.coveragePct.noMappedCycleway,
                        color: isLightMode ? '#CBD5D1' : '#334140',
                      },
                    ]}
                  />
                  <StackedBar
                    label="Road surface tags"
                    segments={[
                      {
                        name: 'Paved',
                        pct: activeStats.surfacePct.paved,
                        color: '#18866B',
                      },
                      {
                        name: 'Unpaved',
                        pct: activeStats.surfacePct.unpaved,
                        color: '#D18A38',
                      },
                      {
                        name: 'Unknown',
                        pct: activeStats.surfacePct.unknown,
                        color: isLightMode ? '#CBD5D1' : '#334140',
                      },
                    ]}
                  />
                  <StackedBar
                    label="Street lighting tags"
                    segments={[
                      {
                        name: 'Lit',
                        pct: activeStats.lightingPct.litYes,
                        color: tertiaryBar,
                      },
                      {
                        name: 'Unlit',
                        pct: activeStats.lightingPct.litNo,
                        color: '#7967B8',
                      },
                      {
                        name: 'Unknown',
                        pct: activeStats.lightingPct.unknown,
                        color: isLightMode ? '#CBD5D1' : '#334140',
                      },
                    ]}
                  />
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {activeStats.caveat}
                  </p>
                </Surface>
              ) : null}
            </div>

            <div className="space-y-4 lg:col-span-8">
              {activeStats ? (
                <InsightsHexMap
                  center={[CITIES[urbanCity].center[0], CITIES[urbanCity].center[1]]}
                  hexGrid={activeStats.hexGrid}
                  stations={activeStations}
                  mode={hexMode}
                  onModeChange={setHexMode}
                  isLightMode={isLightMode}
                />
              ) : (
                <Skeleton className="h-[280px] w-full rounded-lg md:h-[460px]" />
              )}

              {/* Grouped city comparison bar chart */}
              {comparisonRows.length > 0 ? (
                <Surface variant="flat" padding="md" className="space-y-3">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">
                      Readiness sub-components by city
                    </h2>
                    <p className="text-[11px] text-muted-foreground">
                      Comparing overall readiness, mapped cycleway score, and surface tag
                      completeness.
                    </p>
                  </div>
                  <div className="h-[220px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart
                        data={comparisonRows.map((s) => ({
                          city: s.cityName,
                          readiness: s.readiness.overall,
                          cycleway: s.readiness.cyclewayCoverage,
                          surface: s.readiness.surfaceCompleteness,
                        }))}
                      >
                        <CartesianGrid strokeDasharray="3 3" stroke={gridStroke} />
                        <XAxis dataKey="city" stroke={axisStroke} fontSize={11} />
                        <YAxis stroke={axisStroke} fontSize={11} domain={[0, 100]} />
                        <Tooltip
                          cursor={{
                            fill: isLightMode
                              ? 'rgba(15,118,110,0.08)'
                              : 'rgba(45,212,191,0.08)',
                          }}
                          contentStyle={tooltipStyle}
                        />
                        <Bar
                          dataKey="readiness"
                          name="Readiness"
                          fill={primaryBar}
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="cycleway"
                          name="Cycleway score"
                          fill="#18866B"
                          radius={[4, 4, 0, 0]}
                        />
                        <Bar
                          dataKey="surface"
                          name="Surface tag %"
                          fill={secondaryBar}
                          radius={[4, 4, 0, 0]}
                        />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
