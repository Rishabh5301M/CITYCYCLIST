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
import { BarChart3, Leaf, Map, Plus, Trash2 } from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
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
import type { CityGraphFixture, CityId, SavedJourney, StationLookupResult } from '@/types/citycyclist';
import type { HexLayerMode } from './insights-hex-map';

const InsightsHexMap = dynamic(
  () => import('./insights-hex-map').then((m) => m.InsightsHexMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-[400px] items-center justify-center rounded-2xl border border-border bg-surface text-xs text-muted-foreground">
        Loading Turf.js Hex-Grid Intelligence Map...
      </div>
    ),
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
    <div className="space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="font-medium text-foreground">{label}</span>
        <span className="font-mono text-[10px] text-muted-foreground">
          {segments.map((s) => `${s.name} ${s.pct}%`).join(' · ')}
        </span>
      </div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-elevated">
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
  const [isLightMode, setIsLightMode] = React.useState(false);

  const [cityStatsMap, setCityStatsMap] = React.useState<Partial<Record<CityId, CityInfrastructureStats>>>({});
  const [stationsMap, setStationsMap] = React.useState<Partial<Record<CityId, StationLookupResult>>>({});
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

  // Load real stats for all 3 demo cities for H3 comparison & hex grid
  React.useEffect(() => {
    let active = true;
    setLoadingUrban(true);
    void (async () => {
      try {
        const nextStats: Partial<Record<CityId, CityInfrastructureStats>> = {};
        const nextStations: Partial<Record<CityId, StationLookupResult>> = {};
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
            }
          }),
        );
        if (!active) return;
        setCityStatsMap(nextStats);
        setStationsMap(nextStations);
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
        ? `Loaded ${addedCount} deterministic sample demo trips (explicitly tagged "sample-demo").`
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
  const comparisonRows = CITY_LIST.map((c) => cityStatsMap[c.id]).filter(
    (s): s is CityInfrastructureStats => Boolean(s),
  );

  const co2ChartData = [
    { name: 'Petrol Car (~170 g/km)', grams: personal.co2AvoidedVsCarGrams },
    { name: 'Two-Wheeler (~65 g/km)', grams: personal.co2AvoidedVsTwoWheelerGrams },
  ];

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold text-cc-accent">
            City Insights
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Riding stats and city infrastructure gaps
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Analyze your saved riding footprint alongside real OSM cycling infrastructure gaps,
            junction complexity, and OpenAQ monitoring coverage across 3 demo cities.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance="estimated" />
          <ProvenanceBadge provenance="cached" />
        </div>
      </div>

      {toast ? (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {toast}
        </div>
      ) : null}

      {/* 3 Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1">
        {(
          [
            { id: 'personal', label: 'Personal Stats', icon: BarChart3 },
            { id: 'impact', label: 'Environmental Impact', icon: Leaf },
            { id: 'urban', label: 'City Gaps', icon: Map },
          ] as const
        ).map((t) => {
          const Icon = t.icon;
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={`inline-flex items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium transition-colors ${
                active
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:bg-elevated hover:text-foreground'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              <span>{t.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: PERSONAL ANALYTICS (H1) */}
      {tab === 'personal' ? (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {personal.containsSampleData ? (
                <Badge variant="estimated" className="text-[11px]">
                  Contains sample local demo data
                </Badge>
              ) : (
                <Badge variant="outline" className="text-[11px]">
                  Saved in this browser
                </Badge>
              )}
            </div>
            <div className="flex gap-2">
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
                <Button size="sm" variant="outline" onClick={() => void handleClearSample()}>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear Sample</span>
                </Button>
              ) : null}
            </div>
          </div>

          {personal.tripCount === 0 ? (
            <Card>
              <CardHeader>
                <CardTitle className="text-base">No trips recorded yet</CardTitle>
                <CardDescription className="text-xs">
                  Save journeys in /planner or load the deterministic 12-trip sample dataset above
                  to explore personal analytics immediately.
                </CardDescription>
              </CardHeader>
            </Card>
          ) : (
            <>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
                <Card>
                  <CardContent className="p-4">
                    <div className="text-[11px] text-muted-foreground">Planned Trips</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                      {personal.tripCount}
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <div className="text-[11px] text-muted-foreground">Total Distance</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-cc-accent tabular-nums">
                      {personal.totalDistanceKm} km
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <div className="text-[11px] text-muted-foreground">Cumulative Ascent</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-purple-400 tabular-nums">
                      {personal.totalAscentM} m
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <div className="text-[11px] text-muted-foreground">Est. Energy / Work</div>
                    <div className="mt-1 font-mono text-xl font-semibold text-amber-400 tabular-nums">
                      {personal.estimatedKcal} kcal
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      {personal.estimatedWorkKj} kJ
                    </div>
                  </CardContent>
                </Card>
                <Card>
                  <CardContent className="p-4">
                    <div className="text-[11px] text-muted-foreground">Avg Safety Score</div>
                    <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                      {personal.avgSafetyScore !== null ? `${personal.avgSafetyScore}/100` : '—'}
                    </div>
                  </CardContent>
                </Card>
              </div>

              <div className="grid gap-4 lg:grid-cols-12">
                <Card className="lg:col-span-6">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Preferred Profile Distribution</CardTitle>
                  </CardHeader>
                  <CardContent className="h-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={personal.profileDistribution}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                        <XAxis dataKey="profile" stroke="#64748B" fontSize={10} />
                        <YAxis stroke="#64748B" fontSize={10} allowDecimals={false} />
                        <Tooltip
                          cursor={{ fill: 'rgba(34,211,238,0.08)' }}
                          contentStyle={{
                            backgroundColor: '#0E1626',
                            border: '1px solid #1F2E4A',
                            borderRadius: 8,
                            fontSize: 11,
                          }}
                        />
                        <Bar dataKey="count" name="Trips" fill="#00E5FF" radius={[4, 4, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </CardContent>
                </Card>

                <Card className="lg:col-span-6">
                  <CardHeader className="pb-2">
                    <CardTitle className="text-sm">Most-Used Destinations</CardTitle>
                  </CardHeader>
                  <CardContent className="p-0">
                    <table className="w-full text-left text-xs">
                      <thead className="border-y border-border bg-elevated text-[11px] text-muted-foreground">
                        <tr>
                          <th className="px-4 py-2 font-medium">Destination</th>
                          <th className="px-4 py-2 text-right font-medium">Trips</th>
                          <th className="px-4 py-2 text-right font-medium">Total km</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-border/70">
                        {personal.topDestinations.map((d) => (
                          <tr key={d.label}>
                            <td className="px-4 py-2 font-medium text-foreground">{d.label}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums">{d.count}</td>
                            <td className="px-4 py-2 text-right font-mono tabular-nums">{d.totalKm} km</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </CardContent>
                </Card>
              </div>
            </>
          )}
        </div>
      ) : null}

      {/* TAB 2: ENVIRONMENTAL IMPACT (H2) */}
      {tab === 'impact' ? (
        <div className="space-y-4">
          <div className="grid gap-4 md:grid-cols-3">
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Cumulative Est. Inhaled PM2.5</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-foreground tabular-nums">
                  {personal.totalInhaledDoseUg !== null
                    ? `${personal.totalInhaledDoseUg} µg`
                    : 'Unknown'}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Across {personal.pm25TripCount} trip(s) with PM2.5 telemetry
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Est. Dose Avoided vs Arterial</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-emerald-400 tabular-nums">
                  {personal.estimatedDoseAvoidedVsBaselineUg !== null
                    ? `~${personal.estimatedDoseAvoidedVsBaselineUg} µg`
                    : 'Unknown'}
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Illustrative 12% lower-exposure proxy vs fastest baseline
                </div>
              </CardContent>
            </Card>
            <Card>
              <CardContent className="p-4">
                <div className="text-xs text-muted-foreground">Assumed CO₂ Displaced (Car)</div>
                <div className="mt-1 font-mono text-2xl font-semibold text-cc-accent tabular-nums">
                  {(personal.co2AvoidedVsCarGrams / 1000).toFixed(2)} kg
                </div>
                <div className="mt-1 text-[11px] text-muted-foreground">
                  Assuming ~{DEFAULT_CAR_CO2_G_PER_KM} g CO₂/km petrol car factor
                </div>
              </CardContent>
            </Card>
          </div>

          <Card>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">
                Illustrative Motorized CO₂ Displacement (g CO₂)
              </CardTitle>
              <CardDescription className="text-xs">
                Assumed factors: petrol car ~{DEFAULT_CAR_CO2_G_PER_KM} g/km · two-wheeler ~
                {DEFAULT_TWO_WHEELER_CO2_G_PER_KM} g/km. Illustrative assumption only — NOT a
                verified carbon offset.
              </CardDescription>
            </CardHeader>
            <CardContent className="h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={co2ChartData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                  <XAxis dataKey="name" stroke="#64748B" fontSize={11} />
                  <YAxis stroke="#64748B" fontSize={10} unit=" g" />
                  <Tooltip
                    cursor={{ fill: 'rgba(34,211,238,0.08)' }}
                    contentStyle={{
                      backgroundColor: '#0E1626',
                      border: '1px solid #1F2E4A',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="grams" name="Est. CO₂ avoided (g)" fill="#22C55E" radius={[6, 6, 0, 0]} />
                </BarChart>
              </ResponsiveContainer>
            </CardContent>
          </Card>

          <div className="rounded-xl border border-border bg-elevated px-4 py-3 text-xs text-muted-foreground">
            <strong className="text-foreground">Health Disclaimer:</strong> {personal.disclaimer}
          </div>
        </div>
      ) : null}

      {/* TAB 3: URBAN MOBILITY INTELLIGENCE (H3) */}
      {tab === 'urban' ? (
        <div className="space-y-4">
          {/* 3-City Readiness Comparison */}
          <div className="grid gap-4 lg:grid-cols-12">
            <Card className="lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">3-City Cycling Readiness Score (0–100)</CardTitle>
                <CardDescription className="text-xs">
                  Weighted: 30% cycleway infra · 20% calm streets · 20% surface tags · 15% lighting
                  tags · 15% junction safety proxy.
                </CardDescription>
              </CardHeader>
              <CardContent className="h-[220px]">
                {loadingUrban && comparisonRows.length === 0 ? (
                  <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                    Analyzing real OSM corridor fixtures...
                  </div>
                ) : (
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={comparisonRows.map((s) => ({
                        city: s.cityName,
                        readiness: s.readiness.overall,
                        cycleway: s.readiness.cyclewayCoverage,
                        surface: s.readiness.surfaceCompleteness,
                      }))}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                      <XAxis dataKey="city" stroke="#64748B" fontSize={11} />
                      <YAxis stroke="#64748B" fontSize={10} domain={[0, 100]} />
                      <Tooltip
                        cursor={{ fill: 'rgba(34,211,238,0.08)' }}
                        contentStyle={{
                          backgroundColor: '#0E1626',
                          border: '1px solid #1F2E4A',
                          borderRadius: 8,
                          fontSize: 11,
                        }}
                      />
                      <Bar dataKey="readiness" name="Readiness" fill="#00E5FF" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="cycleway" name="Cycleway Score" fill="#22C55E" radius={[4, 4, 0, 0]} />
                      <Bar dataKey="surface" name="Surface Tag %" fill="#A855F7" radius={[4, 4, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                )}
              </CardContent>
            </Card>

            <Card className="lg:col-span-6">
              <CardHeader className="pb-2">
                <CardTitle className="text-sm">Corridor Tag Completeness &amp; Gaps</CardTitle>
              </CardHeader>
              <CardContent className="overflow-x-auto p-0">
                <table className="w-full min-w-[460px] text-left text-xs">
                  <thead className="border-y border-border bg-elevated text-[11px] text-muted-foreground">
                    <tr>
                      <th className="px-3 py-2 font-medium">City</th>
                      <th className="px-3 py-2 text-right font-medium">Readiness</th>
                      <th className="px-3 py-2 text-right font-medium">Major no-CW</th>
                      <th className="px-3 py-2 text-right font-medium">Junctions</th>
                      <th className="px-3 py-2 text-right font-medium">Nearest AQ</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border/70">
                    {comparisonRows.map((s) => (
                      <tr key={s.cityId} className={s.cityId === urbanCity ? 'bg-primary/10' : ''}>
                        <td className="px-3 py-2 font-medium text-foreground">{s.cityName}</td>
                        <td className="px-3 py-2 text-right font-mono font-semibold text-cc-accent">
                          {s.readiness.overall}
                        </td>
                        <td className="px-3 py-2 text-right font-mono text-amber-400">
                          {s.majorRoadNoCyclewayKm} km
                        </td>
                        <td className="px-3 py-2 text-right font-mono">{s.complexJunctionCount}</td>
                        <td className="px-3 py-2 text-right font-mono text-emerald-400">
                          {s.nearestStationToCenterKm !== null
                            ? `${s.nearestStationToCenterKm} km`
                            : stationsMap[s.cityId]?.statusCode === 'ok_empty'
                              ? '0 in 15 km'
                              : stationsMap[s.cityId]?.statusCode ?? 'Unavailable'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </CardContent>
            </Card>
          </div>

          {/* City Selector + Hex Layer Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-surface p-3">
            <div className="flex flex-wrap gap-1.5">
              {CITY_LIST.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  onClick={() => setUrbanCity(c.id)}
                  className={`rounded-lg border px-3 py-1.5 text-xs font-medium ${
                    urbanCity === c.id
                      ? 'border-primary/70 bg-primary/15 text-cc-accent'
                      : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {c.name}
                </button>
              ))}
            </div>
            <div className="flex flex-wrap gap-1.5">
              {(
                [
                  { id: 'infra_gap', label: 'Infrastructure Gap' },
                  { id: 'junction_density', label: 'Complex Junction Density' },
                  { id: 'monitoring_gap', label: 'Monitoring Data Gap' },
                ] as const
              ).map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setHexMode(m.id)}
                  className={`rounded-full border px-2.5 py-1 text-[11px] font-medium ${
                    hexMode === m.id
                      ? 'border-primary/70 bg-primary/15 text-foreground'
                      : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>
          </div>

          {activeStats ? (
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="lg:col-span-8">
                <InsightsHexMap
                  center={[CITIES[urbanCity].center[0], CITIES[urbanCity].center[1]]}
                  hexGrid={activeStats.hexGrid}
                  stations={activeStations}
                  mode={hexMode}
                  isLightMode={isLightMode}
                />
              </div>
              <Card className="lg:col-span-4">
                <CardHeader className="pb-2">
                  <CardTitle className="text-sm">
                    {activeStats.cityName} Tag Breakdown
                  </CardTitle>
                  <CardDescription className="text-[11px]">
                    {activeStats.totalDirectedKm} km directed OSM corridor ({activeStats.hexGrid.features.length} hex cells)
                  </CardDescription>
                </CardHeader>
                <CardContent className="space-y-4">
                  <StackedBar
                    label="Cycling Infrastructure"
                    segments={[
                      { name: 'Track', pct: activeStats.coveragePct.dedicatedCycleway, color: '#00E5FF' },
                      { name: 'Lane', pct: activeStats.coveragePct.paintedLane, color: '#22C55E' },
                      { name: 'Shared', pct: activeStats.coveragePct.sharedPath, color: '#3B82F6' },
                      { name: 'None', pct: activeStats.coveragePct.noMappedCycleway, color: '#334155' },
                    ]}
                  />
                  <StackedBar
                    label="Road Surface Tags"
                    segments={[
                      { name: 'Paved', pct: activeStats.surfacePct.paved, color: '#10B981' },
                      { name: 'Unpaved', pct: activeStats.surfacePct.unpaved, color: '#F59E0B' },
                      { name: 'Unknown', pct: activeStats.surfacePct.unknown, color: '#475569' },
                    ]}
                  />
                  <StackedBar
                    label="Street Lighting Tags"
                    segments={[
                      { name: 'Lit', pct: activeStats.lightingPct.litYes, color: '#FACC15' },
                      { name: 'Unlit', pct: activeStats.lightingPct.litNo, color: '#A855F7' },
                      { name: 'Unknown', pct: activeStats.lightingPct.unknown, color: '#475569' },
                    ]}
                  />
                  <p className="text-[10px] text-muted-foreground">{activeStats.caveat}</p>
                </CardContent>
              </Card>
            </div>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
