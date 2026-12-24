'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import { useRouter, useSearchParams } from 'next/navigation';
import { BIKE_PHYSICS, CITIES, CYCLIST_PROFILE_DEFAULTS, ROUTE_PROFILES } from '@/lib/constants';
import {
  exportLiveRouteGeoJson,
  exportLiveRouteGpx,
  exportLiveRouteReport,
} from '@/lib/export/from-route';
import {
  appendRouteHistory,
  getClientRepository,
  listSavedDestinations,
  loadRiderPreferences,
  type SavedDestination,
} from '@/lib/persistence';
import {
  DEFAULT_MAP_LAYERS,
  type MapLayerId,
  type MapLayerState,
} from '@/lib/planner/layer-config';
import {
  filterPois,
  getSpatialFilterRadiusM,
  type PoiGroupId,
  type PoiSpatialFilter,
  type RouteReplayState,
} from '@/lib/planner/poi-filter';
import {
  HEADING_BIAS_DEG,
  PLANNER_DEMO_PRESETS,
  getDefaultPlannerState,
  parsePlannerSearchParams,
  savePlannerSessionSnapshot,
  serializePlannerStateToQuery,
  type PlannerCitySelection,
  type PlannerUrlState,
} from '@/lib/planner/url-state';
import { findCoveringCityId } from '@/lib/routing/external-fallback';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  AvoidZone,
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  EnvHourlyPoint,
  ExternalRouteResult,
  HazardReport,
  ObjectiveWeights,
  RiderConfig,
  RouteProfileId,
  RoutedAlternative,
  RoutingSuiteResult,
  SmartDetourResult,
  StationLookupResult,
} from '@/types/citycyclist';
import { AnalyticsDrawer, type AnalyticsTab } from './analytics-drawer';
import { AssistantDrawer } from '@/components/ai/assistant-drawer';
import type { AssistantToolAction } from '@/lib/ai/assistant';
import { ContextPanel } from './context-panel';
import type { MapClickMode } from './planner-map';
import { PlannerSidebar, type SidebarTab } from './planner-sidebar';

const PlannerMap = dynamic(
  () => import('./planner-map').then((m) => m.PlannerMap),
  {
    ssr: false,
    loading: () => (
      <div className="flex h-full min-h-[58svh] w-full items-center justify-center rounded-2xl border border-border bg-surface text-xs text-muted-foreground">
        Initializing MapLibre GL vector canvas...
      </div>
    ),
  },
);

export function PlannerWorkspace() {
  const router = useRouter();
  const searchParams = useSearchParams();

  const [state, setState] = React.useState<PlannerUrlState>(() =>
    parsePlannerSearchParams(searchParams),
  );
  const [sidebarTab, setSidebarTab] = React.useState<SidebarTab>('routes');
  const [mobileSheet, setMobileSheet] = React.useState<'controls' | 'routes' | 'context'>('routes');
  const [clickMode, setClickMode] = React.useState<MapClickMode>('none');
  const [showSharedSegments, setShowSharedSegments] = React.useState(false);
  const [avoidZones, setAvoidZones] = React.useState<AvoidZone[]>([]);
  const [fitSignal, setFitSignal] = React.useState(0);
  const [highlightWorstSignal, setHighlightWorstSignal] = React.useState(0);
  const [isLightMode, setIsLightMode] = React.useState(false);

  // Prompt 7: Layers, Hazards, POIs, Analytics & Replay state
  const [layers, setLayers] = React.useState<MapLayerState>(DEFAULT_MAP_LAYERS);
  const [hazards, setHazards] = React.useState<HazardReport[]>([]);
  const [savedDestinations, setSavedDestinations] = React.useState<SavedDestination[]>([]);
  const [hazardToast, setHazardToast] = React.useState<string | null>(null);
  const [poiActiveGroups, setPoiActiveGroups] = React.useState<Set<PoiGroupId>>(() => new Set());
  const [poiSpatialFilter, setPoiSpatialFilter] = React.useState<PoiSpatialFilter>('along_route');
  const [drawerExpanded, setDrawerExpanded] = React.useState(false);
  const [analyticsTab, setAnalyticsTab] = React.useState<AnalyticsTab>('elevation');
  const [hoverCursorPoint, setHoverCursorPoint] = React.useState<{
    lat: number;
    lon: number;
    label: string;
  } | null>(null);
  const [replayState, setReplayState] = React.useState<RouteReplayState | null>(null);

  // Engine & telemetry state
  const workerRef = React.useRef<RoutingWorkerClient | null>(null);
  const fixturesRef = React.useRef<Map<CityId, CityGraphFixture>>(new Map());
  const [activeFixture, setActiveFixture] = React.useState<CityGraphFixture | null>(null);
  const envCacheRef = React.useRef<
    Map<
      string,
      {
        hourly: EnvHourlyPoint[];
        current: EnvCacheSnapshot['current'] | null;
        provenance: DataProvenance;
        fetchedAt: string | null;
        stations: StationLookupResult | null;
      }
    >
  >(new Map());

  const [loadingGraph, setLoadingGraph] = React.useState(false);
  const [computing, setComputing] = React.useState(false);
  const [suite, setSuite] = React.useState<RoutingSuiteResult | null>(null);
  const [externalRoute, setExternalRoute] = React.useState<ExternalRouteResult | null>(null);
  const [detour, setDetour] = React.useState<SmartDetourResult | null>(null);
  const [envInfo, setEnvInfo] = React.useState<{
    hourly: EnvHourlyPoint[];
    current: EnvCacheSnapshot['current'] | null;
    provenance: DataProvenance;
    fetchedAt: string | null;
    stations: StationLookupResult | null;
  }>({
    hourly: [],
    current: null,
    provenance: 'unknown',
    fetchedAt: null,
    stations: null,
  });

  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);
  const [shiftDeltaNotice, setShiftDeltaNotice] = React.useState<string | null>(null);
  const [savedNotice, setSavedNotice] = React.useState<string | null>(null);
  const [copiedNotice, setCopiedNotice] = React.useState(false);

  const prevSelectedGeomRef = React.useRef<{
    distanceM: number;
    doseUg: number | null;
    cwPct: number;
    edgeHash: string;
  } | null>(null);

  // Sync light mode class
  React.useEffect(() => {
    const sync = () => setIsLightMode(!document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  React.useEffect(() => {
    workerRef.current = new RoutingWorkerClient();
    return () => {
      workerRef.current?.dispose();
      workerRef.current = null;
    };
  }, []);

  // Hydrate Module G Rider Profile & Accessibility preferences when URL lacks explicit overrides
  const [prefsHydrated, setPrefsHydrated] = React.useState(false);
  const prefsHydratedRef = React.useRef(false);
  React.useEffect(() => {
    if (prefsHydratedRef.current) return;
    prefsHydratedRef.current = true;
    const prefs = loadRiderPreferences();
    setState((prev) => ({
      ...prev,
      bike: searchParams.has('bike') ? prev.bike : prefs.bikeType,
      rider: searchParams.has('rider') ? prev.rider : prefs.cyclistProfile,
      pace: searchParams.has('pace') ? prev.pace : prefs.paceMultiplier,
      avoidStairs: searchParams.has('avoid') ? prev.avoidStairs : prefs.avoidStairs,
      avoidUnpaved: searchParams.has('avoid') ? prev.avoidUnpaved : prefs.avoidUnpaved,
      maxGrade: searchParams.has('maxGrade') ? prev.maxGrade : prefs.maxGradePct,
    }));
    setPrefsHydrated(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Load saved destinations for active city quick-fill chips
  React.useEffect(() => {
    setSavedDestinations(listSavedDestinations(state.city));
  }, [state.city]);

  // Load persisted active C4 hazards whenever city changes
  React.useEffect(() => {
    let active = true;
    if (state.city === 'global') {
      setHazards([]);
      return;
    }
    void getClientRepository()
      .listHazardReports({ cityId: state.city })
      .then((list) => {
        if (active) setHazards(list);
      });
    return () => {
      active = false;
    };
  }, [state.city]);

  // URL sync (deferred until initial preferences hydration completes to avoid double replace)
  React.useEffect(() => {
    if (!prefsHydrated) return;
    const qs = serializePlannerStateToQuery(state);
    router.replace(`/planner?${qs}`, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state, prefsHydrated]);

  const riderConfig: RiderConfig = React.useMemo(() => {
    const bike = BIKE_PHYSICS[state.bike];
    const prof = CYCLIST_PROFILE_DEFAULTS[state.rider];
    return {
      bikeType: state.bike,
      cyclistProfile: state.rider,
      riderMassKg: 70,
      bikeMassKg: bike.defaultMassKg,
      targetCruiseSpeedKmh: Number((bike.defaultCruiseSpeedKmh * state.pace).toFixed(1)),
      ftpWatts: prof.defaultFtpWatts,
      maxComfortGradePct: prof.maxComfortGradePct,
      preferLitAtNight: true,
      avoidRoughSurfaces: state.avoidUnpaved,
      ...(state.bike === 'ebike'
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
  }, [state.bike, state.rider, state.pace, state.avoidUnpaved]);

  const fetchTelemetryFor = React.useCallback(async (lat: number, lon: number, cacheKey: string) => {
    const cached = envCacheRef.current.get(cacheKey);
    if (cached) return cached;

    const [envOut, stOut] = await Promise.allSettled([
      fetch(`/api/environment?lat=${lat}&lon=${lon}&hours=24&pastDays=0`, { cache: 'no-store' }),
      fetch(`/api/stations?lat=${lat}&lon=${lon}&radiusKm=15`, { cache: 'no-store' }),
    ]);

    let hourly: EnvHourlyPoint[] = [];
    let current: EnvCacheSnapshot['current'] | null = null;
    let provenance: DataProvenance = 'unknown';
    let fetchedAt: string | null = null;

    if (envOut.status === 'fulfilled' && envOut.value.ok) {
      const json = (await envOut.value.json()) as {
        hourly?: EnvHourlyPoint[];
        current?: EnvCacheSnapshot['current'] | null;
        provenance?: DataProvenance;
        fetchedAt?: string;
      };
      hourly = json.hourly ?? [];
      current = json.current ?? null;
      provenance = json.provenance ?? 'modelled';
      fetchedAt = json.fetchedAt ?? null;
    }

    let stations: StationLookupResult | null = null;
    if (stOut.status === 'fulfilled' && stOut.value.ok) {
      stations = (await stOut.value.json()) as StationLookupResult;
    }

    const bundle = { hourly, current, provenance, fetchedAt, stations };
    envCacheRef.current.set(cacheKey, bundle);
    return bundle;
  }, []);

  const shouldFitOnNextRef = React.useRef(true);

  React.useEffect(() => {
    let active = true;
    const timer = window.setTimeout(async () => {
      const client = workerRef.current;
      if (!client) return;

      setComputing(true);
      setErrorMsg(null);
      setDetour(null);

      try {
        const coveringCity =
          state.city === 'global'
            ? null
            : (state.mode === 'loop'
                ? state.city
                : findCoveringCityId(state.from.lat, state.from.lon, state.to.lat, state.to.lon)) ??
              state.city;

        if (state.city === 'global' || !coveringCity) {
          setActiveFixture(null);
          setExternalRoute(null);
          setSuite(null);
          const envBundle = await fetchTelemetryFor(
            state.from.lat,
            state.from.lon,
            `ext:${state.from.lat.toFixed(1)}:${state.from.lon.toFixed(1)}`,
          );
          if (!active) return;
          setEnvInfo(envBundle);

          const res = await fetch(
            `/api/external-route?fromLat=${state.from.lat}&fromLon=${state.from.lon}&toLat=${state.to.lat}&toLon=${state.to.lon}`,
            { cache: 'no-store' },
          );
          if (!res.ok) {
            const ej = (await res.json().catch(() => null)) as { error?: string } | null;
            setErrorMsg(ej?.error ?? `External OSRM fallback failed (HTTP ${res.status})`);
            return;
          }
          const ext = (await res.json()) as ExternalRouteResult;
          if (!active) return;
          setExternalRoute(ext);
          if (shouldFitOnNextRef.current) {
            setFitSignal((n) => n + 1);
            shouldFitOnNextRef.current = false;
          }
          return;
        }

        setExternalRoute(null);

        let fixture = fixturesRef.current.get(coveringCity) ?? null;
        if (!fixture) {
          setLoadingGraph(true);
          const gRes = await fetch(`/data/cities/${coveringCity}.json`, { cache: 'force-cache' });
          if (!gRes.ok) throw new Error(`City graph HTTP ${gRes.status}`);
          fixture = (await gRes.json()) as CityGraphFixture;
          fixturesRef.current.set(coveringCity, fixture);
          if (!active) return;
          setLoadingGraph(false);
        }
        setActiveFixture(fixture);

        if (!client.hasCity(coveringCity)) {
          await client.initCity(coveringCity, fixture);
        }

        const envBundle = await fetchTelemetryFor(
          CITIES[coveringCity].center[1],
          CITIES[coveringCity].center[0],
          coveringCity,
        );
        if (!active) return;
        setEnvInfo(envBundle);

        const departureMs = Date.now() + state.depHourOffset * 3_600_000;
        const envProvMapped =
          envBundle.provenance === 'modelled' || envBundle.provenance === 'cached'
            ? envBundle.provenance
            : 'unknown';

        if (state.mode === 'loop') {
          const rt = await client.computeRoundTrip(coveringCity, {
            origin: state.from,
            targetDistanceM: state.loopKm * 1000,
            weights: state.weights,
            headingBiasDeg: HEADING_BIAS_DEG[state.heading],
            hourly: envBundle.hourly,
            stationsResult: envBundle.stations,
            riderConfig,
            departureMs,
            activeHazards: hazards,
            envProvenance: envProvMapped,
          });
          if (!active) return;
          setSuite({
            requestId: `loop_${Date.now()}`,
            cityId: coveringCity,
            engineMode: 'local-graph',
            originSnap: null,
            destinationSnap: null,
            alternatives: rt.alternative ? [rt.alternative] : [],
            paretoFrontierIds: rt.alternative ? [rt.alternative.route.id] : [],
            dominatedIds: [],
            sharedEdgeIds: [],
            fastestRouteId: rt.alternative?.route.id ?? null,
            constraintRelaxedWarning: null,
            precomputeTimeMs: 0,
            computeTimeMs: rt.computeTimeMs,
            notices: [rt.note],
          });
          if (rt.alternative) {
            setState((prev) => ({ ...prev, selectedRouteId: rt.alternative!.route.id }));
          }
          if (shouldFitOnNextRef.current) {
            setFitSignal((n) => n + 1);
            shouldFitOnNextRef.current = false;
          }
          return;
        }

        const result = await client.computeRoutes(coveringCity, {
          origin: state.from,
          destination: state.to,
          viaWaypoints: state.wp,
          hourly: envBundle.hourly,
          stationsResult: envBundle.stations,
          riderConfig,
          departureMs,
          activeHazards: hazards,
          customWeights: state.weights,
          constraints: {
            avoidZones,
            avoidUnpaved: state.avoidUnpaved,
            avoidStairs: state.avoidStairs,
            avoidSteepPct: state.avoidSteep ? state.maxGrade : null,
            avoidNoCycleway: state.avoidNoCycleway,
          },
          envProvenance: envProvMapped,
        });

        if (!active || !result) return;
        setSuite(result);

        const nextSelected =
          (state.selectedRouteId &&
            result.alternatives.find((a) => a.route.id === state.selectedRouteId)) ??
          result.alternatives.find((a) => a.matchedProfiles.includes(state.profile)) ??
          result.alternatives[0] ??
          null;

        if (nextSelected) {
          const hash = nextSelected.edgeIds.join(',');
          const prev = prevSelectedGeomRef.current;
          if (prev && prev.edgeHash !== hash) {
            const dDist = Math.round(nextSelected.effortSummary.totalDistanceM - prev.distanceM);
            const parts = [`Path shifted: ${dDist >= 0 ? '+' : ''}${dDist} m`];
            if (prev.doseUg && nextSelected.pollutionSummary.inhaledDoseUg !== null) {
              const dPct =
                ((nextSelected.pollutionSummary.inhaledDoseUg - prev.doseUg) / prev.doseUg) * 100;
              if (Math.abs(dPct) >= 1) {
                parts.push(`${dPct > 0 ? '+' : ''}${dPct.toFixed(0)}% est. inhaled PM2.5`);
              }
            }
            const dCw =
              nextSelected.safetySummary.wayTypeBreakdownPct.dedicatedCycleway - prev.cwPct;
            if (Math.abs(dCw) >= 1) {
              parts.push(`${dCw > 0 ? '+' : ''}${dCw.toFixed(0)}% cycleway`);
            }
            setShiftDeltaNotice(`${parts.join(', ')} · ${result.computeTimeMs.toFixed(0)} ms`);
            window.setTimeout(() => setShiftDeltaNotice(null), 5000);
          }
          prevSelectedGeomRef.current = {
            distanceM: nextSelected.effortSummary.totalDistanceM,
            doseUg: nextSelected.pollutionSummary.inhaledDoseUg,
            cwPct: nextSelected.safetySummary.wayTypeBreakdownPct.dedicatedCycleway,
            edgeHash: hash,
          };

          if (state.selectedRouteId !== nextSelected.route.id) {
            setState((prevState) => ({
              ...prevState,
              selectedRouteId: nextSelected.route.id,
            }));
          }

          // Auto-record corridor into Module G Recent Route History (capped 25, 5-min dedup)
          appendRouteHistory({
            cityId: coveringCity,
            originLabel: state.from.label,
            originLat: state.from.lat,
            originLon: state.from.lon,
            destinationLabel: state.to.label,
            destinationLat: state.to.lat,
            destinationLon: state.to.lon,
            mode: state.mode,
            profileId: nextSelected.route.profileId,
            distanceM: nextSelected.effortSummary.totalDistanceM,
            durationS: nextSelected.effortSummary.totalDurationS,
            ascentM: nextSelected.effortSummary.totalAscentM,
            inhaledDoseUg: nextSelected.pollutionSummary.inhaledDoseUg,
            safetyScore: nextSelected.safetySummary.avgScore,
            queryString: serializePlannerStateToQuery({
              ...state,
              city: coveringCity,
              selectedRouteId: nextSelected.route.id,
            }),
          });
        }

        if (shouldFitOnNextRef.current) {
          setFitSignal((n) => n + 1);
          shouldFitOnNextRef.current = false;
        }
      } catch (err) {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) {
          setLoadingGraph(false);
          setComputing(false);
        }
      }
    }, 150);

    return () => {
      active = false;
      window.clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    state.city,
    state.from.lat,
    state.from.lon,
    state.to.lat,
    state.to.lon,
    state.wp,
    state.mode,
    state.loopKm,
    state.heading,
    state.weights,
    state.depHourOffset,
    state.avoidUnpaved,
    state.avoidSteep,
    state.avoidNoCycleway,
    state.avoidStairs,
    state.maxGrade,
    avoidZones,
    hazards,
    riderConfig,
  ]);

  const selectedAlt =
    suite?.alternatives.find((a) => a.route.id === state.selectedRouteId) ??
    suite?.alternatives[0] ??
    null;

  // Module F POI Spatial Filtering
  const poiResult = React.useMemo(
    () =>
      filterPois({
        pois: activeFixture?.pois ?? [],
        activeGroups: poiActiveGroups,
        spatialFilter: poiSpatialFilter,
        routeCoordinates: selectedAlt?.route.coordinates ?? null,
        referenceCenter: [state.from.lon, state.from.lat],
        cruiseSpeedKmh: riderConfig.targetCruiseSpeedKmh,
      }),
    [
      activeFixture?.pois,
      poiActiveGroups,
      poiSpatialFilter,
      selectedAlt?.route.coordinates,
      state.from.lon,
      state.from.lat,
      riderConfig.targetCruiseSpeedKmh,
    ],
  );

  const fiveMinRadiusM = React.useMemo(
    () => getSpatialFilterRadiusM('5min', riderConfig.targetCruiseSpeedKmh) ?? 1500,
    [riderConfig.targetCruiseSpeedKmh],
  );

  // Handlers
  const handleCityChange = React.useCallback((nextCity: PlannerCitySelection) => {
    shouldFitOnNextRef.current = true;
    prevSelectedGeomRef.current = null;
    setAvoidZones([]);
    setDetour(null);
    if (nextCity === 'global') {
      setState((prev) => ({ ...prev, city: 'global', mode: 'point', wp: [], selectedRouteId: null }));
      return;
    }
    const pair = PLANNER_DEMO_PRESETS[nextCity];
    setState((prev) => ({
      ...getDefaultPlannerState(nextCity),
      bike: prev.bike,
      rider: prev.rider,
      from: { ...pair.origin },
      to: { ...pair.destination },
    }));
  }, []);

  const handleSelectProfile = React.useCallback((profileId: RouteProfileId) => {
    setState((prev) => ({
      ...prev,
      profile: profileId,
      weights: { ...ROUTE_PROFILES[profileId].weights },
    }));
  }, []);

  const handleChangeWeight = React.useCallback(
    (key: keyof ObjectiveWeights, value: number) => {
      setState((prev) => ({ ...prev, weights: { ...prev.weights, [key]: value } }));
    },
    [],
  );

  const showHazardToast = React.useCallback((msg: string) => {
    setHazardToast(msg);
    window.setTimeout(() => setHazardToast(null), 4500);
  }, []);

  const handleCreateHazard = React.useCallback(
    async (payload: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>) => {
      await getClientRepository().createHazardReport(payload);
      if (state.city !== 'global') {
        const refreshed = await getClientRepository().listHazardReports({ cityId: state.city });
        setHazards(refreshed);
      }
      showHazardToast('Hazard saved — routes & safety scores updated');
    },
    [state.city, showHazardToast],
  );

  const handleConfirmHazard = React.useCallback(
    async (reportId: string) => {
      await getClientRepository().voteHazardReport(reportId, 'up');
      if (state.city !== 'global') {
        const refreshed = await getClientRepository().listHazardReports({ cityId: state.city });
        setHazards(refreshed);
      }
      showHazardToast('Hazard confirmed — routes & safety scores updated');
    },
    [state.city, showHazardToast],
  );

  const handleDeleteHazard = React.useCallback(
    async (reportId: string) => {
      await getClientRepository().deleteHazardReport(reportId);
      if (state.city !== 'global') {
        const refreshed = await getClientRepository().listHazardReports({ cityId: state.city });
        setHazards(refreshed);
      }
      showHazardToast('Hazard removed — routes & safety scores updated');
    },
    [state.city, showHazardToast],
  );

  const handleSimulateDetour = React.useCallback(
    async (alt: RoutedAlternative, edgeId: string) => {
      const client = workerRef.current;
      if (!client || state.city === 'global') return;
      setComputing(true);
      try {
        const res = await client.computeSmartDetour(state.city, {
          referenceAlternative: alt,
          blockedEdgeId: edgeId,
          hourly: envInfo.hourly,
          stationsResult: envInfo.stations,
          riderConfig,
          departureMs: Date.now() + state.depHourOffset * 3_600_000,
          activeHazards: hazards,
          envProvenance:
            envInfo.provenance === 'modelled' || envInfo.provenance === 'cached'
              ? envInfo.provenance
              : 'unknown',
        });
        setDetour(res);
      } catch (err) {
        setErrorMsg(err instanceof Error ? err.message : String(err));
      } finally {
        setComputing(false);
      }
    },
    [state.city, state.depHourOffset, envInfo, riderConfig, hazards],
  );

  const handleApplyAvoidAroundEdge = React.useCallback(
    (edgeId: string, label: string) => {
      const seg = suite?.alternatives
        .flatMap((a) => a.route.segments)
        .find((s) => s.edgeId === edgeId);
      if (!seg || seg.coordinates.length === 0) return;
      const mid = seg.coordinates[Math.floor(seg.coordinates.length / 2)]!;
      setAvoidZones((prev) => [
        ...prev,
        {
          id: `az_edge_${Date.now()}`,
          label: `Avoid ${label}`,
          shape: { type: 'circle', center: mid, radiusM: 55 },
          reason: 'personal_preference',
          mode: 'hard',
          penaltyFactor: 20,
          active: true,
          createdAt: new Date().toISOString(),
          source: 'user',
        },
      ]);
      setDetour(null);
    },
    [suite],
  );

  const saveAlternative = React.useCallback(
    async (alt: RoutedAlternative) => {
      if (state.city === 'global') return;
      try {
        await getClientRepository().saveJourney({
          name: `${state.from.label} → ${state.mode === 'loop' ? `${state.loopKm}km Loop` : state.to.label}`,
          cityId: state.city,
          origin: {
            id: 'orig',
            label: state.from.label,
            lat: state.from.lat,
            lng: state.from.lon,
            role: 'origin',
            source: 'search',
          },
          destination: {
            id: 'dest',
            label: state.to.label,
            lat: state.to.lat,
            lng: state.to.lon,
            role: 'destination',
            source: 'search',
          },
          viaWaypoints: state.wp.map((w, i) => ({
            id: `wp_${i}`,
            label: w.label,
            lat: w.lat,
            lng: w.lon,
            role: 'via',
            source: 'map_click',
          })),
          profileId: alt.route.profileId,
          riderConfig,
          avoidZones,
          snapshot: {
            distanceM: alt.effortSummary.totalDistanceM,
            durationS: alt.effortSummary.totalDurationS,
            elevationGainM: alt.effortSummary.totalAscentM,
            avgPm25UgM3: alt.pollutionSummary.avgPm25UgM3,
            totalInhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
            safetyScore: alt.safetySummary.avgScore,
            avgShadeFraction: alt.thermalSummary.avgShadeFraction,
            coordinates: alt.route.coordinates,
            confidenceOverall: alt.route.confidence.overall,
            savedFromTimestamp: new Date().toISOString(),
          },
          tags: [alt.route.profileId, state.city],
          isFavorite: false,
        });
        setSavedNotice(`Saved "${alt.route.label}" to /saved`);
        window.setTimeout(() => setSavedNotice(null), 4000);
      } catch {
        setSavedNotice('Failed to save journey locally.');
      }
    },
    [state, riderConfig, avoidZones],
  );

  const handleSaveJourney = React.useCallback(async () => {
    if (!selectedAlt) return;
    await saveAlternative(selectedAlt);
  }, [selectedAlt, saveAlternative]);

  const handleQuickSaveRoute = React.useCallback(
    (routeId: string) => {
      const target = suite?.alternatives.find((a) => a.route.id === routeId);
      if (target) void saveAlternative(target);
    },
    [suite, saveAlternative],
  );

  const getExportMeta = React.useCallback(
    () => ({
      cityName: state.city === 'global' ? 'Global Corridor' : CITIES[state.city].name,
      origin: state.from,
      destination:
        state.mode === 'loop'
          ? { lat: state.from.lat, lon: state.from.lon, label: `${state.loopKm}km Loop` }
          : state.to,
      waypoints: state.wp,
      departureIso: new Date(Date.now() + state.depHourOffset * 3_600_000).toISOString(),
      envProv: envInfo.provenance,
      stations: envInfo.stations,
    }),
    [state, envInfo],
  );

  const handleExportGpx = React.useCallback(() => {
    if (!selectedAlt) return;
    exportLiveRouteGpx(selectedAlt, getExportMeta());
  }, [selectedAlt, getExportMeta]);

  const handleExportGeoJson = React.useCallback(() => {
    if (!selectedAlt) return;
    exportLiveRouteGeoJson(selectedAlt, getExportMeta());
  }, [selectedAlt, getExportMeta]);

  const handleExportReport = React.useCallback(() => {
    if (!selectedAlt) return;
    exportLiveRouteReport(selectedAlt, getExportMeta(), 'html');
  }, [selectedAlt, getExportMeta]);

  const handleCopyShareLink = React.useCallback(async () => {
    const qs = serializePlannerStateToQuery(state);
    const fullUrl = `${window.location.origin}/planner?${qs}`;
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopiedNotice(true);
      window.setTimeout(() => setCopiedNotice(false), 2500);
    } catch {
      setCopiedNotice(false);
    }
  }, [state]);

  const handleCompareClick = React.useCallback(() => {
    if (!suite) return;
    savePlannerSessionSnapshot({
      city: state.city,
      queryString: serializePlannerStateToQuery(state),
      suite,
      envCurrent: envInfo.current,
      stations: envInfo.stations,
    });
  }, [suite, state, envInfo]);

  const [departureLabels, setDepartureLabels] = React.useState<
    Array<{ offset: number; label: string }>
  >(() => [
    { offset: 0, label: 'Now (Live)' },
    ...Array.from({ length: 23 }, (_, i) => ({ offset: i + 1, label: `+${i + 1}h` })),
  ]);

  React.useEffect(() => {
    const items: Array<{ offset: number; label: string }> = [{ offset: 0, label: 'Now (Live)' }];
    const now = Date.now();
    for (let h = 1; h <= 23; h++) {
      const target = new Date(now + h * 3_600_000);
      items.push({
        offset: h,
        label: `+${h}h (${target.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
      });
    }
    setDepartureLabels(items);
  }, []);

  const mapBanners = React.useMemo(() => {
    const list: Array<{ tone: 'info' | 'warn' | 'error'; text: string }> = [];
    if (hazardToast) list.push({ tone: 'info', text: hazardToast });
    if (loadingGraph) list.push({ tone: 'info', text: 'Loading cached OSM corridor graph...' });
    if (errorMsg) list.push({ tone: 'error', text: errorMsg });
    if (externalRoute) {
      list.push({
        tone: 'warn',
        text: `External OSRM fallback: ${(externalRoute.distanceM / 1000).toFixed(1)} km · ${Math.round(
          externalRoute.durationS / 60,
        )} min (outside cached OSM demo bbox).`,
      });
    }
    if (envInfo.provenance === 'cached') {
      list.push({ tone: 'warn', text: 'Cached fallback env snapshot active.' });
    }
    if (suite?.constraintRelaxedWarning) {
      list.push({ tone: 'warn', text: suite.constraintRelaxedWarning });
    }
    return list;
  }, [hazardToast, loadingGraph, errorMsg, externalRoute, envInfo.provenance, suite?.constraintRelaxedWarning]);

  const compareHref = `/compare?${serializePlannerStateToQuery(state)}`;

  const renderSidebar = (hideInnerTabs: boolean) => (
    <PlannerSidebar
      activeTab={sidebarTab}
      onChangeTab={setSidebarTab}
      state={state}
      onChangeCity={handleCityChange}
      onUpdateState={(patch) => setState((prev) => ({ ...prev, ...patch }))}
      onSelectProfile={handleSelectProfile}
      onChangeWeight={handleChangeWeight}
      clickMode={clickMode}
      onChangeClickMode={setClickMode}
      avoidZones={avoidZones}
      onRemoveAvoidZone={(id) => setAvoidZones((prev) => prev.filter((z) => z.id !== id))}
      alternatives={suite?.alternatives ?? []}
      selectedRouteId={state.selectedRouteId}
      onSelectRoute={(rid) => setState((prev) => ({ ...prev, selectedRouteId: rid }))}
      showSharedSegments={showSharedSegments}
      onToggleSharedSegments={() => setShowSharedSegments((p) => !p)}
      onShowWorstSegment={() => setHighlightWorstSignal((n) => n + 1)}
      shiftDeltaNotice={shiftDeltaNotice}
      departureLabels={departureLabels}
      savedDestinations={savedDestinations}
      onQuickSaveRoute={handleQuickSaveRoute}
      hideInnerTabs={hideInnerTabs}
    />
  );

  const contextNode = (
    <ContextPanel
      city={state.city}
      selectedAlt={selectedAlt}
      envCurrent={envInfo.current}
      envProv={envInfo.provenance}
      envFetchedAt={envInfo.fetchedAt}
      stations={envInfo.stations}
      compareHref={compareHref}
      onCompareClick={handleCompareClick}
      onSaveJourney={() => void handleSaveJourney()}
      onCopyShareLink={() => void handleCopyShareLink()}
      onExportGpx={handleExportGpx}
      onExportGeoJson={handleExportGeoJson}
      onExportReport={handleExportReport}
      savedNotice={savedNotice}
      copiedNotice={copiedNotice}
    />
  );

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-col gap-3 p-3 sm:p-4">
      <div
        className={`grid gap-3 lg:grid-cols-[360px_minmax(0,1fr)_292px] ${
          drawerExpanded ? 'lg:h-[calc(100vh-25rem)] lg:min-h-[430px]' : 'lg:h-[calc(100vh-9.5rem)] lg:min-h-[540px]'
        }`}
      >
        <div className="hidden min-h-0 lg:block">{renderSidebar(false)}</div>

        <div className="min-h-[58svh] min-w-0 lg:h-full">
          <PlannerMap
            city={state.city}
            fixture={activeFixture}
            isLightMode={isLightMode}
            origin={state.from}
            destination={state.to}
            waypoints={state.wp}
            alternatives={suite?.alternatives ?? []}
            selectedRouteId={state.selectedRouteId}
            sharedEdgeIds={suite?.sharedEdgeIds ?? []}
            showSharedSegments={showSharedSegments}
            onToggleSharedSegments={() => setShowSharedSegments((p) => !p)}
            avoidZones={avoidZones}
            clickMode={clickMode}
            onChangeClickMode={setClickMode}
            onUpdateOrigin={(pt) => setState((prev) => ({ ...prev, from: pt, preset: false }))}
            onUpdateDestination={(pt) => setState((prev) => ({ ...prev, to: pt, preset: false }))}
            onUpdateWaypoint={(idx, pt) =>
              setState((prev) => {
                const copy = [...prev.wp];
                copy[idx] = pt;
                return { ...prev, wp: copy, preset: false };
              })
            }
            onAddWaypoint={(pt) =>
              setState((prev) => ({ ...prev, wp: [...prev.wp, pt].slice(0, 6), preset: false }))
            }
            onAddAvoidZone={(z) => setAvoidZones((prev) => [...prev, z])}
            onSelectRoute={(rid) => setState((prev) => ({ ...prev, selectedRouteId: rid }))}
            detour={detour}
            onSimulateDetour={(alt, edgeId) => void handleSimulateDetour(alt, edgeId)}
            onClearDetour={() => setDetour(null)}
            onApplyAvoidAroundEdge={handleApplyAvoidAroundEdge}
            externalRoute={externalRoute}
            fitSignal={fitSignal}
            loading={computing || loadingGraph}
            computeMs={suite?.computeTimeMs ?? null}
            banners={mapBanners}
            highlightWorstSignal={highlightWorstSignal}
            layers={layers}
            onToggleLayer={(id) => setLayers((prev) => ({ ...prev, [id]: !prev[id] }))}
            onClearLayers={() => setLayers(DEFAULT_MAP_LAYERS)}
            stations={envInfo.stations}
            hazards={hazards}
            onCreateHazard={(p) => void handleCreateHazard(p)}
            onConfirmHazard={(id) => void handleConfirmHazard(id)}
            onDeleteHazard={(id) => void handleDeleteHazard(id)}
            filteredPois={poiResult.items}
            poiActiveGroups={poiActiveGroups}
            onTogglePoiGroup={(g) =>
              setPoiActiveGroups((prev) => {
                const next = new Set(prev);
                if (next.has(g)) next.delete(g);
                else next.add(g);
                return next;
              })
            }
            onClearPoiGroups={() => setPoiActiveGroups(new Set())}
            poiSpatialFilter={poiSpatialFilter}
            onChangePoiSpatialFilter={setPoiSpatialFilter}
            poiCountsByGroup={poiResult.countsByGroup}
            fiveMinRadiusM={fiveMinRadiusM}
            hoverCursorPoint={hoverCursorPoint}
            replayState={replayState}
          />
        </div>

        <div className="hidden min-h-0 lg:block">{contextNode}</div>
      </div>

      {/* Expandable Bottom Analytics & Environmental Route Replay Drawer */}
      <AnalyticsDrawer
        selectedAlt={selectedAlt}
        expanded={drawerExpanded}
        onToggleExpanded={() => setDrawerExpanded((e) => !e)}
        activeTab={analyticsTab}
        onChangeTab={setAnalyticsTab}
        onHoverPoint={setHoverCursorPoint}
        onReplayStateChange={setReplayState}
      />

      {/* Mobile / Tablet Single-Row Sheet Switcher (no duplicate inner tab strip) */}
      <div className="space-y-3 lg:hidden">
        <div className="grid grid-cols-3 gap-1 rounded-xl border border-border bg-surface p-1">
          {(
            [
              { id: 'controls', label: 'Controls' },
              { id: 'routes', label: `Routes (${suite?.alternatives.length ?? 0})` },
              { id: 'context', label: 'Weather & Data' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setMobileSheet(tab.id);
                if (tab.id === 'controls') setSidebarTab('route');
                if (tab.id === 'routes') setSidebarTab('routes');
              }}
              className={`rounded-lg py-2 text-xs font-medium transition-colors ${
                mobileSheet === tab.id
                  ? 'bg-primary text-primary-foreground'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
        <div className="max-h-[70vh] overflow-y-auto">
          {mobileSheet === 'context' ? contextNode : renderSidebar(true)}
        </div>
      </div>

      {/* Grounded AI Assistant Slide-Over Drawer */}
      <AssistantDrawer
        page="planner"
        city={state.city}
        selectedRouteId={state.selectedRouteId}
        envProvenance={envInfo.provenance}
        openAqStatus={
          envInfo.stations?.status === 'available'
            ? `${envInfo.stations.stations.length} active measured station(s)`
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
        onExecuteAction={(action: AssistantToolAction) => {
          if (action.tool === 'apply_route_preferences') {
            setState((prev) => ({
              ...prev,
              ...(action.profileId ? { profile: action.profileId } : {}),
              ...(action.cyclistProfile ? { rider: action.cyclistProfile } : {}),
              ...(action.weights ? { weights: action.weights } : {}),
              ...(action.avoidUnpaved !== undefined ? { avoidUnpaved: action.avoidUnpaved } : {}),
              ...(action.avoidSteep !== undefined ? { avoidSteep: action.avoidSteep } : {}),
              ...(action.avoidNoCycleway !== undefined
                ? { avoidNoCycleway: action.avoidNoCycleway }
                : {}),
              ...(action.avoidStairs !== undefined ? { avoidStairs: action.avoidStairs } : {}),
            }));
            setSidebarTab('tune');
          } else if (action.tool === 'explain_route_comparison' && action.focusRouteId) {
            setState((prev) => ({ ...prev, selectedRouteId: action.focusRouteId }));
          } else if (action.tool === 'recommend_departure_window' && action.recommendedHourOffset !== null) {
            setState((prev) => ({ ...prev, depHourOffset: action.recommendedHourOffset! }));
          } else if (action.tool === 'generate_trip_report') {
            handleExportReport();
          } else if (action.tool === 'modify_alternative_route') {
            if (action.operation === 'select_route' && action.routeId) {
              setState((prev) => ({ ...prev, selectedRouteId: action.routeId }));
            } else if (action.operation === 'detour_worst_segment' && action.edgeId && selectedAlt) {
              void handleSimulateDetour(selectedAlt, action.edgeId);
            }
          }
        }}
      />
    </div>
  );
}
