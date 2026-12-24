'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, ArrowRight } from 'lucide-react';
import { AssistantDrawer } from '@/components/ai/assistant-drawer';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { RouteSwatch } from '@/components/ui/route-swatch';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { CITIES, CITY_LIST, DEFAULT_RIDER_CONFIG, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import { getClientRepository } from '@/lib/persistence';
import {
  PLANNER_DEMO_PRESETS,
  getDefaultPlannerState,
  loadPlannerSessionSnapshot,
  parsePlannerSearchParams,
  serializePlannerStateToQuery,
  type PlannerUrlState,
} from '@/lib/planner/url-state';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvHourlyPoint,
  RoutingSuiteResult,
  SmartDetourResult,
  StationLookupResult,
} from '@/types/citycyclist';
import { ComparisonMatrix } from './comparison-matrix';
import { DeparturePlanner } from './departure-planner';
import { ParetoExplorer } from './pareto-explorer';
import { SmartDetourPanel } from './smart-detour-panel';

export function CompareWorkspace() {
  const searchParams = useSearchParams();
  const initialState = React.useMemo(
    () => parsePlannerSearchParams(searchParams),
    [searchParams],
  );

  const [cityId, setCityId] = React.useState<CityId>(
    initialState.city === 'global' ? 'delhi' : initialState.city,
  );
  const [plannerState, setPlannerState] = React.useState<PlannerUrlState>(initialState);
  const [suite, setSuite] = React.useState<RoutingSuiteResult | null>(null);
  const [selectedRouteId, setSelectedRouteId] = React.useState<string | null>(
    initialState.selectedRouteId,
  );
  const [hourly, setHourly] = React.useState<EnvHourlyPoint[]>([]);
  const [stations, setStations] = React.useState<StationLookupResult | null>(null);
  const [envProv, setEnvProv] = React.useState<DataProvenance>('unknown');
  const [loading, setLoading] = React.useState(true);
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [hydratedFromSession, setHydratedFromSession] = React.useState(false);

  const workerRef = React.useRef<RoutingWorkerClient | null>(null);
  const fixtureCacheRef = React.useRef<Map<CityId, CityGraphFixture>>(new Map());

  React.useEffect(() => {
    workerRef.current = new RoutingWorkerClient();
    return () => {
      workerRef.current?.dispose();
      workerRef.current = null;
    };
  }, []);

  const ensureWorkerCity = React.useCallback(async (id: CityId) => {
    const client = workerRef.current;
    if (!client) return null;
    let fixture = fixtureCacheRef.current.get(id) ?? null;
    if (!fixture) {
      const res = await fetch(`/data/cities/${id}.json`, { cache: 'force-cache' });
      if (!res.ok) throw new Error(`City graph HTTP ${res.status}`);
      fixture = (await res.json()) as CityGraphFixture;
      fixtureCacheRef.current.set(id, fixture);
    }
    if (!client.hasCity(id)) {
      await client.initCity(id, fixture);
    }
    return client;
  }, []);

  const loadCityComparison = React.useCallback(
    async (id: CityId, allowSession: boolean) => {
      setLoading(true);
      setErrorMsg(null);
      setHydratedFromSession(false);

      try {
        const pair = PLANNER_DEMO_PRESETS[id];
        const cityCenter = CITIES[id].center;

        const [envOut, stOut] = await Promise.allSettled([
          fetch(`/api/environment?lat=${cityCenter[1]}&lon=${cityCenter[0]}&hours=24&pastDays=0`, {
            cache: 'no-store',
          }),
          fetch(`/api/stations?lat=${cityCenter[1]}&lon=${cityCenter[0]}&radiusKm=15`, {
            cache: 'no-store',
          }),
        ]);

        let nextHourly: EnvHourlyPoint[] = [];
        let nextProv: DataProvenance = 'unknown';
        if (envOut.status === 'fulfilled' && envOut.value.ok) {
          const ej = (await envOut.value.json()) as {
            hourly?: EnvHourlyPoint[];
            provenance?: DataProvenance;
          };
          nextHourly = ej.hourly ?? [];
          nextProv = ej.provenance ?? 'modelled';
        }
        let nextStations: StationLookupResult | null = null;
        if (stOut.status === 'fulfilled' && stOut.value.ok) {
          nextStations = (await stOut.value.json()) as StationLookupResult;
        }
        setHourly(nextHourly);
        setStations(nextStations);
        setEnvProv(nextProv);

        if (allowSession) {
          const snap = loadPlannerSessionSnapshot();
          if (snap && snap.city === id && snap.suite.alternatives.length > 0) {
            setSuite(snap.suite);
            setSelectedRouteId((prev) =>
              prev && snap.suite.alternatives.some((a) => a.route.id === prev)
                ? prev
                : (snap.suite.alternatives[0]?.route.id ?? null),
            );
            setHydratedFromSession(true);
            setLoading(false);
            return;
          }
        }

        const client = await ensureWorkerCity(id);
        if (!client) return;
        const activeHazards = await getClientRepository().listHazardReports({ cityId: id });
        const envProvMapped =
          nextProv === 'modelled' || nextProv === 'cached' ? nextProv : 'unknown';

        const result = await client.computeRoutes(id, {
          origin: allowSession && initialState.city === id ? initialState.from : pair.origin,
          destination: allowSession && initialState.city === id ? initialState.to : pair.destination,
          hourly: nextHourly,
          stationsResult: nextStations,
          riderConfig: DEFAULT_RIDER_CONFIG,
          departureMs: Date.now() + initialState.depHourOffset * 3_600_000,
          activeHazards,
          envProvenance: envProvMapped,
        });

        if (result) {
          setSuite(result);
          setSelectedRouteId(result.alternatives[0]?.route.id ?? null);
        }
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setLoading(false);
      }
    },
    [ensureWorkerCity, initialState],
  );

  React.useEffect(() => {
    void loadCityComparison(cityId, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleCitySwitch = (nextCity: CityId) => {
    setCityId(nextCity);
    setPlannerState(getDefaultPlannerState(nextCity));
    void loadCityComparison(nextCity, false);
  };

  const alternatives = suite?.alternatives ?? [];
  const selectedAlt =
    alternatives.find((a) => a.route.id === selectedRouteId) ?? alternatives[0] ?? null;

  const fastestAlt = React.useMemo(
    () =>
      alternatives.reduce<typeof selectedAlt>(
        (best, cur) =>
          !best || cur.effortSummary.totalDurationS < best.effortSummary.totalDurationS
            ? cur
            : best,
        null,
      ),
    [alternatives],
  );
  const lowestExpAlt = React.useMemo(
    () =>
      alternatives
        .filter((a) => a.pollutionSummary.inhaledDoseUg !== null)
        .reduce<typeof selectedAlt>(
          (best, cur) =>
            !best ||
            (cur.pollutionSummary.inhaledDoseUg ?? Infinity) <
              (best.pollutionSummary.inhaledDoseUg ?? Infinity)
              ? cur
              : best,
          null,
        ),
    [alternatives],
  );
  const flattestAlt = React.useMemo(
    () =>
      alternatives.reduce<typeof selectedAlt>(
        (best, cur) =>
          !best || cur.effortSummary.totalAscentM < best.effortSummary.totalAscentM ? cur : best,
        null,
      ),
    [alternatives],
  );
  const recommendedAlt =
    alternatives.find((a) => a.winnerBadges.includes('Balanced')) ??
    alternatives.find((a) => a.route.isParetoOptimal) ??
    alternatives[0] ??
    null;

  const handleSimulateDetour = React.useCallback(
    async (edgeId: string): Promise<SmartDetourResult | null> => {
      if (!selectedAlt) return null;
      const client = await ensureWorkerCity(cityId);
      if (!client) return null;
      const envProvMapped = envProv === 'modelled' || envProv === 'cached' ? envProv : 'unknown';
      return client.computeSmartDetour(cityId, {
        referenceAlternative: selectedAlt,
        blockedEdgeId: edgeId,
        hourly,
        stationsResult: stations,
        riderConfig: DEFAULT_RIDER_CONFIG,
        departureMs: Date.now() + plannerState.depHourOffset * 3_600_000,
        envProvenance: envProvMapped,
      });
    },
    [selectedAlt, ensureWorkerCity, cityId, envProv, hourly, stations, plannerState.depHourOffset],
  );

  const buildPlannerHref = (overrides?: Partial<PlannerUrlState>) => {
    const merged: PlannerUrlState = {
      ...plannerState,
      city: cityId,
      selectedRouteId,
      ...overrides,
    };
    return `/planner?${serializePlannerStateToQuery(merged)}`;
  };

  const activeCorridorLabel = selectedAlt?.route.waypoints
    ? `${selectedAlt.route.waypoints[0]?.label ?? 'Start'} → ${
        selectedAlt.route.waypoints[selectedAlt.route.waypoints.length - 1]?.label ?? 'End'
      }`
    : `${PLANNER_DEMO_PRESETS[cityId].origin.label} → ${PLANNER_DEMO_PRESETS[cityId].destination.label}`;

  return (
    <div className="mx-auto flex max-w-[1440px] flex-col gap-6 px-4 py-8 sm:px-6 lg:px-8">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Compare Routes
          </h1>
          <p className="text-sm text-muted-foreground">
            {CITIES[cityId].name} · {activeCorridorLabel}
            {hydratedFromSession ? ' (from Planner session)' : ''}
          </p>
          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
            <ProvenanceBadge provenance="cached" source="OSM Graph" />
            <ProvenanceBadge provenance={envProv} source="CAMS" />
            {stations?.status === 'available' && stations.stations.length > 0 ? (
              <ProvenanceBadge provenance="measured" source="OpenAQ v3" />
            ) : null}
            <ProvenanceBadge provenance="estimated" source="Dose & Safety" />
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-md border border-border bg-subtle p-0.5">
            {CITY_LIST.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCitySwitch(c.id)}
                className={`min-h-[36px] rounded-sm px-3 text-xs font-medium transition-colors ${
                  cityId === c.id
                    ? 'bg-surface text-brand'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {c.name}
              </button>
            ))}
          </div>
          <Button asChild variant="secondary" size="sm" className="min-h-[38px]">
            <Link href={buildPlannerHref()}>
              <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Back to Planner Map</span>
            </Link>
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div className="flex items-center gap-2 rounded-lg border border-[var(--status-error-stroke)]/40 bg-[var(--status-error-bg)] p-4 text-sm text-[var(--status-error-fg)]">
          <AlertTriangle className="h-4 w-4 shrink-0" aria-hidden="true" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <Skeleton className="h-20 w-full rounded-lg" />
          <div className="grid gap-4 md:grid-cols-3">
            <Skeleton className="h-44 w-full rounded-lg" />
            <Skeleton className="h-44 w-full rounded-lg" />
            <Skeleton className="h-44 w-full rounded-lg" />
          </div>
          <Skeleton className="h-72 w-full rounded-lg" />
        </div>
      ) : suite && alternatives.length > 0 ? (
        <>
          {/* Summary KPI Strip */}
          <Surface variant="flat" padding="none" className="grid grid-cols-2 divide-y divide-border sm:grid-cols-5 sm:divide-x sm:divide-y-0">
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Routes found</div>
              <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                {alternatives.length}
                <span className="ml-1.5 font-sans text-[11px] font-normal text-muted-foreground">
                  ({suite.paretoFrontierIds.length} Pareto)
                </span>
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="text-[11px] text-muted-foreground">Recommended</div>
              <div className="mt-1 truncate text-sm font-semibold text-foreground">
                {recommendedAlt?.route.label ?? '—'}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-[#D18A38]" aria-hidden="true" />
                <span>Fastest</span>
              </div>
              <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                {fastestAlt ? `${(fastestAlt.effortSummary.totalDurationS / 60).toFixed(1)} min` : '—'}
              </div>
            </div>
            <div className="px-4 py-3">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-[#18866B]" aria-hidden="true" />
                <span>Lowest Exposure</span>
              </div>
              <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                {lowestExpAlt?.pollutionSummary.inhaledDoseUg !== null &&
                lowestExpAlt?.pollutionSummary.inhaledDoseUg !== undefined
                  ? `${lowestExpAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                  : 'Unknown'}
              </div>
            </div>
            <div className="col-span-2 px-4 py-3 sm:col-span-1">
              <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                <span className="h-2 w-2 rounded-full bg-[#7967B8]" aria-hidden="true" />
                <span>Lowest Climbing</span>
              </div>
              <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                {flattestAlt ? `${flattestAlt.effortSummary.totalAscentM.toFixed(0)} m` : '—'}
              </div>
            </div>
          </Surface>

          {/* 6-Metric Route Comparison Cards */}
          <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
            {alternatives.map((alt) => {
              const isSel = alt.route.id === selectedAlt?.route.id;
              const style = ROUTE_VISUAL_STYLES[alt.route.profileId];
              const infraPct = Math.round(
                alt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway +
                  alt.safetySummary.wayTypeBreakdownPct.sharedPath,
              );
              const u = alt.pollutionSummary.uncertainty;

              return (
                <Surface
                  key={alt.route.id}
                  variant="flat"
                  padding="md"
                  className={`flex flex-col justify-between gap-3 transition-colors ${
                    isSel ? 'border-brand bg-[var(--brand-soft)]/40' : 'hover:border-cc-border-strong'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() => setSelectedRouteId(alt.route.id)}
                    className="w-full space-y-3 text-left"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <RouteSwatch
                        profileId={alt.route.profileId}
                        labelOverride={alt.route.label}
                      />
                      {alt.route.isParetoOptimal ? (
                        <Badge variant="measured">Pareto</Badge>
                      ) : (
                        <Badge variant="unknown">Rank {alt.paretoRank}</Badge>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs font-sans tabular-nums">
                      <div>
                        <div className="font-sans text-[11px] text-muted-foreground">Distance</div>
                        <div className="font-semibold text-foreground">
                          {(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-muted-foreground">Travel time</div>
                        <div className="font-semibold text-foreground">
                          {(alt.effortSummary.totalDurationS / 60).toFixed(1)} min
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-muted-foreground">Total ascent</div>
                        <div className="font-semibold text-foreground">
                          {alt.effortSummary.totalAscentM.toFixed(0)} m
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[11px] text-muted-foreground">
                          Mapped cycling infra
                        </div>
                        <div className="font-semibold text-foreground">{infraPct}%</div>
                      </div>
                      <div className="col-span-2 rounded-md border border-border bg-subtle px-2.5 py-1.5">
                        <div className="font-sans text-[11px] text-muted-foreground">
                          Est. inhaled PM₂.₅ (sensitivity range)
                        </div>
                        <div className="font-semibold text-foreground">
                          {u.mid !== null
                            ? `${u.mid.toFixed(1)} µg (${u.low?.toFixed(0) ?? '?'}–${u.high?.toFixed(0) ?? '?'} µg)`
                            : 'Unknown'}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                      <span>Data confidence</span>
                      <span
                        className="font-sans font-semibold tabular-nums"
                        style={{ color: isSel ? style.lightBadgeFg : undefined }}
                      >
                        <span className="dark:text-foreground">
                          {Math.round(alt.route.confidence.overall * 100)}/100
                        </span>
                      </span>
                    </div>
                  </button>

                  <Button asChild variant={isSel ? 'primary' : 'outline'} size="sm" className="w-full">
                    <Link href={buildPlannerHref({ selectedRouteId: alt.route.id })}>
                      <span>Open on Planner Map</span>
                      <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                    </Link>
                  </Button>
                </Surface>
              );
            })}
          </div>

          {/* Section A (Elevated): Interactive Pareto Route Explorer */}
          <ParetoExplorer
            routes={alternatives}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
            plannerHrefForRoute={(rid) => buildPlannerHref({ selectedRouteId: rid })}
          />

          {/* Section B: Supporting Charts + Radar + Collapsed Advanced Technical Matrix */}
          <ComparisonMatrix
            routes={alternatives}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
          />

          {/* Section C: Departure-Time Planner */}
          <DeparturePlanner
            city={cityId}
            selectedAlt={selectedAlt}
            hourly={hourly}
            applyDepartureHref={(depHourOffset) => buildPlannerHref({ depHourOffset })}
          />

          {/* Section D: Smart Detour Calculator */}
          <SmartDetourPanel
            selectedAlt={selectedAlt}
            onSimulateDetour={handleSimulateDetour}
            plannerHref={buildPlannerHref()}
          />
        </>
      ) : (
        <EmptyState
          title="No computed routes available"
          description="Try switching demo cities or opening the route planner to compute alternatives."
          actionLabel="Open Planner"
          onAction={() => {
            window.location.href = '/planner';
          }}
        />
      )}

      <AssistantDrawer
        page="compare"
        city={cityId}
        selectedRouteId={selectedRouteId}
        envProvenance={envProv}
        openAqStatus={
          stations?.status === 'available'
            ? `${stations.stations.length} active measured station(s)`
            : 'unavailable'
        }
        routes={alternatives.map((a) => ({
          id: a.route.id,
          label: a.route.label,
          profileId: a.route.profileId,
          distanceKm: Number((a.effortSummary.totalDistanceM / 1000).toFixed(2)),
          durationMin: Number((a.effortSummary.totalDurationS / 60).toFixed(1)),
          ascentM: Number(a.effortSummary.totalAscentM.toFixed(0)),
          inhaledDoseUg: a.pollutionSummary.inhaledDoseUg,
          avgPm25UgM3: a.pollutionSummary.avgPm25UgM3,
          safetyScore: Number(a.safetySummary.avgScore.toFixed(1)),
          shadePct: Math.round(a.thermalSummary.avgShadeFraction * 100),
          isParetoOptimal: a.route.isParetoOptimal,
          whySelected: a.whySelected,
          worstEdgeId: a.problematicSegment?.edgeId ?? null,
          worstEdgeLabel: a.problematicSegment?.roadName ?? null,
        }))}
        onExecuteAction={(action) => {
          if (action.tool === 'explain_route_comparison' && action.focusRouteId) {
            setSelectedRouteId(action.focusRouteId);
          } else if (action.tool === 'modify_alternative_route' && action.routeId) {
            setSelectedRouteId(action.routeId);
          }
        }}
      />
    </div>
  );
}
