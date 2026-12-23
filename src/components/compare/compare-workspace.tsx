'use client';

import * as React from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { AlertTriangle, ArrowLeft, Cpu } from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Button } from '@/components/ui/button';
import { CITIES, CITY_LIST, DEFAULT_RIDER_CONFIG } from '@/lib/constants';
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
import { AssistantDrawer } from '@/components/ai/assistant-drawer';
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

        // Fetch live 24h forecast + OpenAQ stations in parallel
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

        // Hydrate from Planner sessionStorage snapshot if matching city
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

        // Direct load fallback: compute real routes via Web Worker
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

  const selectedAlt =
    suite?.alternatives.find((a) => a.route.id === selectedRouteId) ??
    suite?.alternatives[0] ??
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
    <div className="mx-auto flex max-w-7xl flex-col gap-6 px-4 py-8 sm:px-6">
      {/* Top Summary Bar */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">Route Comparison &amp; Pareto</h1>
            {suite ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-border bg-elevated px-2.5 py-0.5 text-xs text-muted-foreground">
                <Cpu className="h-3 w-3 text-cc-accent" />
                {suite.paretoFrontierIds.length} Pareto-optimal · {suite.dominatedIds.length}{' '}
                dominated
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {CITIES[cityId].name} · {activeCorridorLabel}
            {hydratedFromSession ? ' (hydrated from Planner session)' : ''}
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
          <div className="flex rounded-lg border border-border bg-elevated p-1">
            {CITY_LIST.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => handleCitySwitch(c.id)}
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
          <Button asChild variant="secondary" size="sm">
            <Link href={buildPlannerHref()}>
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Back to Planner Map</span>
            </Link>
          </Button>
        </div>
      </div>

      {errorMsg ? (
        <div className="flex items-center gap-2 rounded-xl border border-destructive/40 bg-destructive/10 p-4 text-sm text-red-200">
          <AlertTriangle className="h-4 w-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      ) : null}

      {loading ? (
        <div className="space-y-4">
          <div className="h-64 animate-pulse rounded-2xl border border-border bg-surface" />
          <div className="h-72 animate-pulse rounded-2xl border border-border bg-surface" />
        </div>
      ) : suite && suite.alternatives.length > 0 ? (
        <>
          {/* Section A: Side-by-Side Matrix & Bar Charts */}
          <ComparisonMatrix
            routes={suite.alternatives}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
          />

          {/* Section B: Interactive Pareto Route Explorer */}
          <ParetoExplorer
            routes={suite.alternatives}
            selectedRouteId={selectedRouteId}
            onSelectRoute={setSelectedRouteId}
            plannerHrefForRoute={(rid) => buildPlannerHref({ selectedRouteId: rid })}
          />

          {/* Section C: Module B5 Departure-Time Planner */}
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
        <div className="rounded-2xl border border-border bg-surface p-8 text-center text-sm text-muted-foreground">
          No computed routes available for comparison.
        </div>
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
        routes={(suite?.alternatives ?? []).map((a) => ({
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
