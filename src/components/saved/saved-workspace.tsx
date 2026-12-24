'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Bookmark,
  Check,
  Copy,
  Download,
  Edit3,
  ExternalLink,
  FileJson,
  FileText,
  GitCompare,
  History,
  LayoutGrid,
  List,
  Loader2,
  MapPin,
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
  X,
} from 'lucide-react';
import { AssistantDrawer } from '@/components/ai/assistant-drawer';
import { ThemeToggle } from '@/components/theme-toggle';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { EmptyState } from '@/components/ui/empty-state';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { RouteSwatch } from '@/components/ui/route-swatch';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import {
  BIKE_PHYSICS,
  CITIES,
  CITY_LIST,
  CYCLIST_PROFILE_DEFAULTS,
  ROUTE_PROFILES,
  ROUTE_VISUAL_STYLES,
} from '@/lib/constants';
import {
  exportSavedJourneyGeoJson,
  exportSavedJourneyGpx,
  exportSavedJourneyReport,
} from '@/lib/export/from-route';
import {
  DEFAULT_RIDER_PREFERENCES,
  clearRouteHistory,
  deleteRouteHistoryItem,
  formatDistance,
  formatElevation,
  getClientRepository,
  listRouteHistory,
  listSavedDestinations,
  loadRiderPreferences,
  removeSavedDestination,
  saveRiderPreferences,
  upsertSavedDestination,
  type DestinationTag,
  type RiderPreferences,
  type RouteHistoryEntry,
  type SavedDestination,
  type UnitSystem,
} from '@/lib/persistence';
import {
  PLANNER_DEMO_PRESETS,
  getDefaultPlannerState,
  serializePlannerStateToQuery,
  type PlannerCitySelection,
} from '@/lib/planner/url-state';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  BikeType,
  CityGraphFixture,
  CityId,
  CyclistProfile,
  EnvHourlyPoint,
  GeoCoordinate,
  RouteProfileId,
  SavedJourney,
  StationLookupResult,
} from '@/types/citycyclist';

type SavedTab = 'routes' | 'history' | 'destinations' | 'profile';
type SortKey = 'recent' | 'distance' | 'duration';
type ViewMode = 'grid' | 'list';

function honestProfileLabel(id: RouteProfileId): string {
  switch (id) {
    case 'cleanest':
      return 'Lowest Exposure';
    case 'quietest':
      return 'Low-Arterial';
    default:
      return ROUTE_PROFILES[id].label;
  }
}

function RouteSparkline({
  coordinates,
  color,
  compact = false,
}: {
  coordinates: GeoCoordinate[];
  color: string;
  compact?: boolean;
}) {
  const wTotal = compact ? 96 : 132;
  const hTotal = compact ? 40 : 48;

  const pathD = React.useMemo(() => {
    if (coordinates.length < 2) return null;
    let minLon = Infinity;
    let maxLon = -Infinity;
    let minLat = Infinity;
    let maxLat = -Infinity;
    for (const [lon, lat] of coordinates) {
      if (lon < minLon) minLon = lon;
      if (lon > maxLon) maxLon = lon;
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
    }
    const spanLon = Math.max(1e-5, maxLon - minLon);
    const spanLat = Math.max(1e-5, maxLat - minLat);
    const pad = 5;
    const w = wTotal - pad * 2;
    const h = hTotal - pad * 2;
    const step = Math.max(1, Math.floor(coordinates.length / 80));
    const sampled: string[] = [];
    for (let i = 0; i < coordinates.length; i += step) {
      const c = coordinates[i];
      if (!c) continue;
      const x = pad + ((c[0] - minLon) / spanLon) * w;
      const y = pad + (1 - (c[1] - minLat) / spanLat) * h;
      sampled.push(`${sampled.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const last = coordinates[coordinates.length - 1];
    if (last) {
      const lx = pad + ((last[0] - minLon) / spanLon) * w;
      const ly = pad + (1 - (last[1] - minLat) / spanLat) * h;
      sampled.push(`L${lx.toFixed(1)},${ly.toFixed(1)}`);
    }
    return sampled.join(' ');
  }, [coordinates, wTotal, hTotal]);

  if (!pathD) {
    return (
      <div
        className="flex shrink-0 items-center justify-center rounded-md border border-border bg-subtle text-[11px] text-muted-foreground"
        style={{ width: wTotal, height: hTotal }}
      >
        No path
      </div>
    );
  }

  return (
    <svg
      viewBox={`0 0 ${wTotal} ${hTotal}`}
      className="shrink-0 rounded-md border border-border bg-subtle"
      style={{ width: wTotal, height: hTotal }}
      aria-label="Saved route geometry preview"
    >
      <path
        d={pathD}
        fill="none"
        stroke={color}
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function buildPlannerHrefFromJourney(journey: SavedJourney): string {
  const base = getDefaultPlannerState(journey.cityId);
  const qs = serializePlannerStateToQuery({
    ...base,
    city: journey.cityId,
    preset: false,
    from: { lat: journey.origin.lat, lon: journey.origin.lng, label: journey.origin.label },
    to: {
      lat: journey.destination.lat,
      lon: journey.destination.lng,
      label: journey.destination.label,
    },
    wp: journey.viaWaypoints.map((w) => ({ lat: w.lat, lon: w.lng, label: w.label })),
    profile: journey.profileId,
    weights: { ...ROUTE_PROFILES[journey.profileId].weights },
    bike: journey.riderConfig.bikeType,
    rider: journey.riderConfig.cyclistProfile,
  });
  return `/planner?${qs}`;
}

function buildCompareHrefFromJourney(journey: SavedJourney): string {
  return buildPlannerHrefFromJourney(journey).replace('/planner?', '/compare?');
}

function isSampleJourney(j: SavedJourney): boolean {
  return j.tags.some((t) => t === 'demo' || t === 'sample-demo');
}

function coordClose(aLat: number, aLon: number, bLat: number, bLon: number): boolean {
  return Math.abs(aLat - bLat) < 0.004 && Math.abs(aLon - bLon) < 0.004;
}

export function SavedWorkspace() {
  const [tab, setTab] = React.useState<SavedTab>('routes');
  const [journeys, setJourneys] = React.useState<SavedJourney[]>([]);
  const [history, setHistory] = React.useState<RouteHistoryEntry[]>([]);
  const [destinations, setDestinations] = React.useState<SavedDestination[]>([]);
  const [prefs, setPrefs] = React.useState<RiderPreferences>(DEFAULT_RIDER_PREFERENCES);
  const [loading, setLoading] = React.useState(true);
  const [toast, setToast] = React.useState<string | null>(null);
  const [prefsSavedNotice, setPrefsSavedNotice] = React.useState(false);
  const [bikeBannerFailed, setBikeBannerFailed] = React.useState(false);

  // Filter / search / sort / view / selection state
  const [searchQuery, setSearchQuery] = React.useState('');
  const [cityFilter, setCityFilter] = React.useState<'all' | CityId>('all');
  const [profileFilter, setProfileFilter] = React.useState<'all' | RouteProfileId>('all');
  const [sortBy, setSortBy] = React.useState<SortKey>('recent');
  const [viewMode, setViewMode] = React.useState<ViewMode>('grid');
  const [selectedIds, setSelectedIds] = React.useState<string[]>([]);
  const [compareNotice, setCompareNotice] = React.useState<string | null>(null);

  // Inline journey edit state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');

  // History clear confirm toggle
  const [confirmClearHistory, setConfirmClearHistory] = React.useState(false);

  // Demo loader state
  const [loadingDemo, setLoadingDemo] = React.useState(false);
  const [demoStatus, setDemoStatus] = React.useState<string | null>(null);

  // Destination form state
  const [destId, setDestId] = React.useState<string | null>(null);
  const [destLabel, setDestLabel] = React.useState('');
  const [destCity, setDestCity] = React.useState<PlannerCitySelection>('delhi');
  const [destTag, setDestTag] = React.useState<DestinationTag>('home');
  const [destLat, setDestLat] = React.useState('28.6315');
  const [destLon, setDestLon] = React.useState('77.2167');
  const [geoQuery, setGeoQuery] = React.useState('');
  const [geoResults, setGeoResults] = React.useState<
    Array<{ id: string; label: string; lat: number; lon: number }>
  >([]);
  const [geoLoading, setGeoLoading] = React.useState(false);

  const flashToast = React.useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast(null), 3500);
  }, []);

  const refreshAll = React.useCallback(async () => {
    const repo = getClientRepository();
    const list = await repo.listSavedJourneys();
    setJourneys(list);
    setHistory(listRouteHistory());
    setDestinations(listSavedDestinations());
    setPrefs(loadRiderPreferences());
    setLoading(false);
  }, []);

  React.useEffect(() => {
    void refreshAll();
  }, [refreshAll]);

  const filteredJourneys = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const filtered = journeys.filter((j) => {
      if (cityFilter !== 'all' && j.cityId !== cityFilter) return false;
      if (profileFilter !== 'all' && j.profileId !== profileFilter) return false;
      if (q) {
        const hay = `${j.name} ${j.origin.label} ${j.destination.label} ${CITIES[j.cityId].name}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    const sorted = filtered.slice();
    if (sortBy === 'distance') {
      sorted.sort((a, b) => a.snapshot.distanceM - b.snapshot.distanceM);
    } else if (sortBy === 'duration') {
      sorted.sort((a, b) => a.snapshot.durationS - b.snapshot.durationS);
    } else {
      sorted.sort(
        (a, b) =>
          Date.parse(b.snapshot.savedFromTimestamp) - Date.parse(a.snapshot.savedFromTimestamp),
      );
    }
    return sorted;
  }, [journeys, searchQuery, cityFilter, profileFilter, sortBy]);

  const availableProfiles = React.useMemo(() => {
    const set = new Set<RouteProfileId>();
    for (const j of journeys) set.add(j.profileId);
    return Array.from(set);
  }, [journeys]);

  const selectedJourneys = React.useMemo(
    () => journeys.filter((j) => selectedIds.includes(j.id)),
    [journeys, selectedIds],
  );

  const canCompareSelected = React.useMemo(() => {
    if (selectedJourneys.length < 2) return false;
    const first = selectedJourneys[0];
    if (!first) return false;
    return selectedJourneys.every(
      (j) =>
        j.cityId === first.cityId &&
        coordClose(j.origin.lat, j.origin.lng, first.origin.lat, first.origin.lng) &&
        coordClose(
          j.destination.lat,
          j.destination.lng,
          first.destination.lat,
          first.destination.lng,
        ),
    );
  }, [selectedJourneys]);

  const toggleSelected = (id: string) => {
    setCompareNotice(null);
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const resetFilters = () => {
    setSearchQuery('');
    setCityFilter('all');
    setProfileFilter('all');
    setSortBy('recent');
  };

  const handleLoadDemoJourneys = React.useCallback(async () => {
    setLoadingDemo(true);
    setDemoStatus('Initializing routing worker…');
    const worker = new RoutingWorkerClient();
    const repo = getClientRepository();
    const demoTargets: Array<{
      city: CityId;
      title: string;
      profileHint: 'cleanest' | 'flattest' | 'safest';
    }> = [
      { city: 'delhi', title: 'New Delhi — Lowest Exposure Corridor', profileHint: 'cleanest' },
      { city: 'san-francisco', title: 'San Francisco — Low-Climb Corridor', profileHint: 'flattest' },
      { city: 'bengaluru', title: 'Bengaluru — Safe Infra Corridor', profileHint: 'safest' },
    ];

    try {
      let savedCount = 0;
      for (const item of demoTargets) {
        setDemoStatus(`Computing ${CITIES[item.city].name} route…`);
        const gRes = await fetch(`/data/cities/${item.city}.json`, { cache: 'force-cache' });
        if (!gRes.ok) throw new Error(`Failed loading ${item.city} graph (HTTP ${gRes.status})`);
        const fixture = (await gRes.json()) as CityGraphFixture;
        await worker.initCity(item.city, fixture);

        const [envRes, stRes] = await Promise.allSettled([
          fetch(
            `/api/environment?lat=${CITIES[item.city].center[1]}&lon=${CITIES[item.city].center[0]}&hours=24&pastDays=0`,
            { cache: 'no-store' },
          ),
          fetch(
            `/api/stations?lat=${CITIES[item.city].center[1]}&lon=${CITIES[item.city].center[0]}&radiusKm=15`,
            { cache: 'no-store' },
          ),
        ]);

        let hourly: EnvHourlyPoint[] = [];
        let envProv: 'modelled' | 'cached' | 'unknown' = 'unknown';
        if (envRes.status === 'fulfilled' && envRes.value.ok) {
          const ej = (await envRes.value.json()) as {
            hourly?: EnvHourlyPoint[];
            provenance?: string;
          };
          hourly = ej.hourly ?? [];
          envProv = ej.provenance === 'cached' ? 'cached' : 'modelled';
        }
        let stations: StationLookupResult | null = null;
        if (stRes.status === 'fulfilled' && stRes.value.ok) {
          stations = (await stRes.value.json()) as StationLookupResult;
        }

        const pair = PLANNER_DEMO_PRESETS[item.city];
        const prof = CYCLIST_PROFILE_DEFAULTS[prefs.cyclistProfile];
        const bike = BIKE_PHYSICS[prefs.bikeType];
        const riderConfig = {
          bikeType: prefs.bikeType,
          cyclistProfile: prefs.cyclistProfile,
          riderMassKg: 70,
          bikeMassKg: bike.defaultMassKg,
          targetCruiseSpeedKmh: Number(
            (bike.defaultCruiseSpeedKmh * prefs.paceMultiplier).toFixed(1),
          ),
          ftpWatts: prof.defaultFtpWatts,
          maxComfortGradePct: prof.maxComfortGradePct,
          preferLitAtNight: true,
          avoidRoughSurfaces: prefs.avoidUnpaved,
        };

        const suite = await worker.computeRoutes(item.city, {
          origin: pair.origin,
          destination: pair.destination,
          viaWaypoints: [],
          hourly,
          stationsResult: stations,
          riderConfig,
          departureMs: Date.now(),
          activeHazards: [],
          customWeights: ROUTE_PROFILES[item.profileHint].weights,
          constraints: { avoidStairs: true },
          envProvenance: envProv,
        });

        if (!suite) continue;
        const chosen =
          suite.alternatives.find((a) => a.matchedProfiles.includes(item.profileHint)) ??
          suite.alternatives[0];
        if (!chosen) continue;

        await repo.saveJourney({
          name: item.title,
          cityId: item.city,
          origin: {
            id: 'orig',
            label: pair.origin.label,
            lat: pair.origin.lat,
            lng: pair.origin.lon,
            role: 'origin',
            source: 'preset',
          },
          destination: {
            id: 'dest',
            label: pair.destination.label,
            lat: pair.destination.lat,
            lng: pair.destination.lon,
            role: 'destination',
            source: 'preset',
          },
          viaWaypoints: [],
          profileId: chosen.route.profileId,
          riderConfig,
          avoidZones: [],
          snapshot: {
            distanceM: chosen.effortSummary.totalDistanceM,
            durationS: chosen.effortSummary.totalDurationS,
            elevationGainM: chosen.effortSummary.totalAscentM,
            avgPm25UgM3: chosen.pollutionSummary.avgPm25UgM3,
            totalInhaledDoseUg: chosen.pollutionSummary.inhaledDoseUg,
            safetyScore: chosen.safetySummary.avgScore,
            avgShadeFraction: chosen.thermalSummary.avgShadeFraction,
            coordinates: chosen.route.coordinates,
            confidenceOverall: chosen.route.confidence.overall,
            savedFromTimestamp: new Date().toISOString(),
          },
          tags: ['demo', item.city, chosen.route.profileId],
          isFavorite: item.city === 'delhi',
        });
        savedCount++;
      }
      await refreshAll();
      flashToast(`Loaded ${savedCount} demo journeys computed via Web Worker.`);
    } catch (err) {
      flashToast(`Demo load failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      worker.dispose();
      setLoadingDemo(false);
      setDemoStatus(null);
    }
  }, [prefs, refreshAll, flashToast]);

  const handleSaveInlineEdit = async (id: string) => {
    await getClientRepository().updateSavedJourney(id, {
      name: editName.trim() || 'Untitled Journey',
    });
    setEditingId(null);
    await refreshAll();
    flashToast('Journey renamed.');
  };

  const handleToggleFavorite = async (j: SavedJourney) => {
    await getClientRepository().updateSavedJourney(j.id, { isFavorite: !j.isFavorite });
    await refreshAll();
  };

  const handleDeleteJourney = async (id: string) => {
    await getClientRepository().deleteSavedJourney(id);
    setSelectedIds((prev) => prev.filter((x) => x !== id));
    await refreshAll();
    flashToast('Saved journey deleted.');
  };

  const handleCopyLink = async (relativeHref: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${relativeHref}`);
      flashToast('Shareable planner link copied.');
    } catch {
      flashToast('Clipboard unavailable in this browser context.');
    }
  };

  const handleStarHistoryEntry = async (entry: RouteHistoryEntry) => {
    const cityId: CityId = entry.cityId === 'global' ? 'delhi' : entry.cityId;
    const prof = CYCLIST_PROFILE_DEFAULTS[prefs.cyclistProfile];
    const bike = BIKE_PHYSICS[prefs.bikeType];
    await getClientRepository().saveJourney({
      name: `${entry.originLabel} → ${entry.mode === 'loop' ? `${entry.loopKm ?? 5} km Loop` : entry.destinationLabel}`,
      cityId,
      origin: {
        id: 'orig',
        label: entry.originLabel,
        lat: entry.originLat,
        lng: entry.originLon,
        role: 'origin',
        source: 'saved',
      },
      destination: {
        id: 'dest',
        label: entry.destinationLabel,
        lat: entry.destinationLat,
        lng: entry.destinationLon,
        role: 'destination',
        source: 'saved',
      },
      viaWaypoints: [],
      profileId: entry.profileId,
      riderConfig: {
        bikeType: prefs.bikeType,
        cyclistProfile: prefs.cyclistProfile,
        riderMassKg: 70,
        bikeMassKg: bike.defaultMassKg,
        targetCruiseSpeedKmh: Number(
          (bike.defaultCruiseSpeedKmh * prefs.paceMultiplier).toFixed(1),
        ),
        ftpWatts: prof.defaultFtpWatts,
        maxComfortGradePct: prof.maxComfortGradePct,
        preferLitAtNight: true,
        avoidRoughSurfaces: prefs.avoidUnpaved,
      },
      avoidZones: [],
      snapshot: {
        distanceM: entry.distanceM,
        durationS: entry.durationS,
        elevationGainM: entry.ascentM,
        avgPm25UgM3: null,
        totalInhaledDoseUg: entry.inhaledDoseUg,
        safetyScore: entry.safetyScore,
        avgShadeFraction: null,
        coordinates: [
          [entry.originLon, entry.originLat],
          [entry.destinationLon, entry.destinationLat],
        ],
        confidenceOverall: 0.7,
        savedFromTimestamp: entry.computedAt,
      },
      tags: ['from-history', cityId, entry.profileId],
      isFavorite: true,
    });
    await refreshAll();
    flashToast('History entry saved to Saved Routes.');
  };

  const handleGeocodeSearch = async () => {
    const q = geoQuery.trim();
    if (q.length < 3) return;
    setGeoLoading(true);
    try {
      const res = await fetch(`/api/geocode?q=${encodeURIComponent(q)}&limit=5`);
      if (res.ok) {
        const json = (await res.json()) as {
          results?: Array<{ id: string; label: string; lat: number; lon: number }>;
        };
        setGeoResults(json.results ?? []);
      }
    } finally {
      setGeoLoading(false);
    }
  };

  const handleSaveDestination = (e: React.FormEvent) => {
    e.preventDefault();
    const lat = Number.parseFloat(destLat);
    const lon = Number.parseFloat(destLon);
    if (
      !Number.isFinite(lat) ||
      !Number.isFinite(lon) ||
      lat < -90 ||
      lat > 90 ||
      lon < -180 ||
      lon > 180
    ) {
      flashToast('Enter valid latitude (-90..90) and longitude (-180..180).');
      return;
    }
    upsertSavedDestination({
      ...(destId ? { id: destId } : {}),
      label: destLabel.trim() || 'Saved Place',
      cityId: destCity,
      lat,
      lon,
      tag: destTag,
    });
    setDestId(null);
    setDestLabel('');
    setDestinations(listSavedDestinations());
    flashToast('Destination saved for quick-fill in /planner.');
  };

  const handleSavePreferences = () => {
    const saved = saveRiderPreferences({
      cyclistProfile: prefs.cyclistProfile,
      bikeType: prefs.bikeType,
      paceMultiplier: prefs.paceMultiplier,
      units: prefs.units,
      avoidStairs: prefs.avoidStairs,
      avoidUnpaved: prefs.avoidUnpaved,
      avoidRestricted: prefs.avoidRestricted,
      maxGradePct: prefs.maxGradePct,
    });
    setPrefs(saved);
    setPrefsSavedNotice(true);
    flashToast('Rider & accessibility preferences saved.');
    window.setTimeout(() => setPrefsSavedNotice(false), 3000);
  };

  const buildMenuItems = (j: SavedJourney, plannerHref: string, compareHref: string): ActionMenuItem[] => [
    {
      id: 'compare',
      label: 'Compare corridor',
      icon: <GitCompare className="h-3.5 w-3.5" />,
      onSelect: () => {
        window.location.href = compareHref;
      },
    },
    {
      id: 'gpx',
      label: 'Export GPX',
      icon: <Download className="h-3.5 w-3.5" />,
      onSelect: () => exportSavedJourneyGpx(j),
    },
    {
      id: 'geojson',
      label: 'Export GeoJSON',
      icon: <FileJson className="h-3.5 w-3.5" />,
      onSelect: () => exportSavedJourneyGeoJson(j),
    },
    {
      id: 'report',
      label: 'Printable report',
      icon: <FileText className="h-3.5 w-3.5" />,
      onSelect: () => exportSavedJourneyReport(j),
    },
    {
      id: 'copy',
      label: 'Copy / share link',
      icon: <Copy className="h-3.5 w-3.5" />,
      onSelect: () => void handleCopyLink(plannerHref),
    },
    {
      id: 'rename',
      label: 'Rename',
      icon: <Edit3 className="h-3.5 w-3.5" />,
      onSelect: () => {
        setEditingId(j.id);
        setEditName(j.name);
      },
    },
    {
      id: 'delete',
      label: 'Delete',
      icon: <Trash2 className="h-3.5 w-3.5" />,
      tone: 'danger',
      onSelect: () => void handleDeleteJourney(j.id),
    },
  ];

  const handleCompareSelected = () => {
    if (selectedJourneys.length < 2) return;
    if (!canCompareSelected) {
      setCompareNotice(
        'Selected routes span different cities or corridors. Comparison is scoped to one corridor at a time.',
      );
      return;
    }
    const first = selectedJourneys[0];
    if (!first) return;
    window.location.href = buildCompareHrefFromJourney(first);
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-medium text-muted-foreground">Personal Library</p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Saved Journeys &amp; Preferences
          </h1>
          <p className="mt-1 max-w-2xl text-sm text-muted-foreground">
            Saved routes, recent journeys, places, and cycling defaults — zero login required.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance="cached" />
          <Badge variant="outline">localStorage default · Supabase optional</Badge>
        </div>
      </div>

      {toast ? (
        <div className="rounded-lg border border-[#18866B]/30 bg-[var(--status-success-bg)] px-4 py-2.5 text-xs text-[var(--status-success-fg)]">
          {toast}
        </div>
      ) : null}

      {/* 4 Clean Tabs */}
      <div
        role="tablist"
        aria-label="Saved sections"
        className="flex gap-1 overflow-x-auto rounded-lg border border-border bg-subtle p-1"
      >
        {(
          [
            { id: 'routes', label: `Saved Routes (${journeys.length})`, icon: Bookmark },
            { id: 'history', label: `Recent Activity (${history.length})`, icon: History },
            { id: 'destinations', label: `Places (${destinations.length})`, icon: MapPin },
            { id: 'profile', label: 'Rider Profile', icon: Settings },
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
              className={`inline-flex min-h-[44px] shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-md px-4 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[40px] md:flex-1 ${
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

      {/* TAB 1: SAVED ROUTES */}
      {tab === 'routes' ? (
        loading ? (
          <div className="grid gap-4 lg:grid-cols-2">
            <Skeleton className="h-52 w-full rounded-lg" />
            <Skeleton className="h-52 w-full rounded-lg" />
          </div>
        ) : journeys.length === 0 ? (
          <Surface variant="inset" padding="lg" className="space-y-4">
            <EmptyState
              icon={<Bookmark className="h-5 w-5" />}
              title="No saved routes yet"
              description="Save any route inside /planner, or compute 3 representative routes right now across cached city graphs."
              className="border-0 bg-transparent p-0"
            />
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="touch" className="md:min-h-[38px] md:px-4">
                <Link href="/planner?city=delhi&preset=true">Start Planning →</Link>
              </Button>
              <Button
                variant="secondary"
                size="touch"
                className="md:min-h-[38px] md:px-4"
                onClick={() => void handleLoadDemoJourneys()}
                disabled={loadingDemo}
              >
                {loadingDemo ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Computing Demo Routes…</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>Load Demo Journeys</span>
                  </>
                )}
              </Button>
            </div>
            {demoStatus ? (
              <p className="text-center text-xs text-muted-foreground">{demoStatus}</p>
            ) : null}
          </Surface>
        ) : (
          <div className="space-y-4">
            {/* Toolbar: Search, Filters, Sort, Grid/List */}
            <Surface variant="flat" padding="sm" className="flex flex-wrap items-center gap-2.5">
              <div className="relative min-w-[200px] flex-1">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search routes, origins, destinations, or city…"
                  aria-label="Search saved routes"
                  className="h-11 w-full rounded-md border border-border bg-subtle pl-9 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                />
              </div>

              <select
                value={cityFilter}
                onChange={(e) => setCityFilter(e.target.value as 'all' | CityId)}
                aria-label="Filter by city"
                className="h-11 rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
              >
                <option value="all">All cities</option>
                {CITY_LIST.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>

              <select
                value={profileFilter}
                onChange={(e) => setProfileFilter(e.target.value as 'all' | RouteProfileId)}
                aria-label="Filter by route profile"
                className="h-11 rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
              >
                <option value="all">All profiles</option>
                {availableProfiles.map((pid) => (
                  <option key={pid} value={pid}>
                    {honestProfileLabel(pid)}
                  </option>
                ))}
              </select>

              <select
                value={sortBy}
                onChange={(e) => setSortBy(e.target.value as SortKey)}
                aria-label="Sort saved routes"
                className="h-11 rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
              >
                <option value="recent">Recently saved</option>
                <option value="distance">Distance</option>
                <option value="duration">Duration</option>
              </select>

              <div className="inline-flex rounded-md border border-border bg-subtle p-0.5">
                <button
                  type="button"
                  onClick={() => setViewMode('grid')}
                  aria-label="Grid view"
                  aria-pressed={viewMode === 'grid'}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8 ${
                    viewMode === 'grid'
                      ? 'bg-surface text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <LayoutGrid className="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode('list')}
                  aria-label="List view"
                  aria-pressed={viewMode === 'list'}
                  className={`inline-flex h-10 w-10 items-center justify-center rounded-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-8 md:w-8 ${
                    viewMode === 'list'
                      ? 'bg-surface text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  <List className="h-3.5 w-3.5" />
                </button>
              </div>
            </Surface>

            {/* Multi-select compare bar */}
            {selectedIds.length > 0 ? (
              <Surface
                variant="flat"
                padding="sm"
                className="flex flex-wrap items-center justify-between gap-2 border-[var(--brand-primary)] bg-[var(--brand-soft)]/50"
              >
                <div className="text-xs font-medium text-foreground">
                  {selectedIds.length} selected
                  {compareNotice ? (
                    <span className="ml-2 font-normal text-[var(--status-warning-fg)]">
                      — {compareNotice}
                    </span>
                  ) : null}
                </div>
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="primary"
                    disabled={selectedIds.length < 2}
                    onClick={handleCompareSelected}
                  >
                    <GitCompare className="h-3.5 w-3.5" />
                    <span>Compare selected</span>
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setSelectedIds([]);
                      setCompareNotice(null);
                    }}
                  >
                    Clear
                  </Button>
                </div>
              </Surface>
            ) : null}

            {filteredJourneys.length === 0 ? (
              <EmptyState
                icon={<Search className="h-5 w-5" />}
                title="No routes match your filters"
                description="Adjust your search term, city, or profile filter to see saved journeys."
                actionLabel="Reset Filters"
                onAction={resetFilters}
              />
            ) : viewMode === 'grid' ? (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {filteredJourneys.map((j) => {
                  const plannerHref = buildPlannerHrefFromJourney(j);
                  const compareHref = buildCompareHrefFromJourney(j);
                  const visual = ROUTE_VISUAL_STYLES[j.profileId];
                  const isEditing = editingId === j.id;
                  const checked = selectedIds.includes(j.id);
                  const sample = isSampleJourney(j);

                  return (
                    <Surface
                      key={j.id}
                      variant="flat"
                      padding="md"
                      className={`flex flex-col gap-3 ${checked ? 'border-[var(--brand-primary)]' : ''}`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="min-w-0 flex-1 space-y-1">
                          {isEditing ? (
                            <div className="space-y-2">
                              <input
                                type="text"
                                value={editName}
                                onChange={(e) => setEditName(e.target.value)}
                                aria-label="Edit journey title"
                                className="h-9 w-full rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                              />
                              <div className="flex gap-1.5">
                                <Button size="sm" onClick={() => void handleSaveInlineEdit(j.id)}>
                                  Save
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => setEditingId(null)}>
                                  Cancel
                                </Button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-2">
                                <input
                                  type="checkbox"
                                  checked={checked}
                                  onChange={() => toggleSelected(j.id)}
                                  aria-label={`Select ${j.name}`}
                                  className="h-4 w-4 rounded border-border accent-[#0F766E] dark:accent-[#2DD4BF]"
                                />
                                <button
                                  type="button"
                                  onClick={() => void handleToggleFavorite(j)}
                                  className="text-muted-foreground hover:text-[#D18A38] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                                  aria-label="Toggle favorite"
                                >
                                  <Star
                                    className={`h-4 w-4 ${j.isFavorite ? 'fill-[#D18A38] text-[#D18A38]' : ''}`}
                                  />
                                </button>
                                <h3 className="truncate text-sm font-semibold text-foreground">
                                  {j.name}
                                </h3>
                              </div>
                              <p className="truncate text-xs text-muted-foreground">
                                {j.origin.label} → {j.destination.label}
                              </p>
                            </>
                          )}
                          <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                            <Badge variant="outline">{CITIES[j.cityId].name}</Badge>
                            {sample ? <Badge variant="estimated">Sample demo</Badge> : null}
                          </div>
                        </div>
                        <RouteSparkline coordinates={j.snapshot.coordinates} color={visual.stroke} />
                      </div>

                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <RouteSwatch
                          profileId={j.profileId}
                          labelOverride={honestProfileLabel(j.profileId)}
                        />
                        <span className="text-[11px] text-muted-foreground tabular-nums">
                          {j.snapshot.safetyScore !== null
                            ? `Safety ${j.snapshot.safetyScore.toFixed(0)}/100`
                            : 'Safety Unknown'}
                          {j.snapshot.totalInhaledDoseUg !== null
                            ? ` · ${j.snapshot.totalInhaledDoseUg.toFixed(1)} µg est.`
                            : ''}
                        </span>
                      </div>

                      <div className="grid grid-cols-2 gap-2 rounded-md border border-border bg-subtle p-2.5 text-xs tabular-nums sm:grid-cols-4">
                        <div>
                          <div className="text-[11px] text-muted-foreground">Distance</div>
                          <div className="font-sans font-semibold text-foreground">
                            {formatDistance(j.snapshot.distanceM, prefs.units)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted-foreground">Time</div>
                          <div className="font-sans font-semibold text-foreground">
                            {(j.snapshot.durationS / 60).toFixed(0)} min
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted-foreground">Ascent</div>
                          <div className="font-sans font-semibold text-foreground">
                            {formatElevation(j.snapshot.elevationGainM, prefs.units)}
                          </div>
                        </div>
                        <div>
                          <div className="text-[11px] text-muted-foreground">Saved</div>
                          <div className="font-sans font-semibold text-foreground">
                            {new Date(j.snapshot.savedFromTimestamp).toLocaleDateString()}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2">
                        <Button asChild size="touch" className="flex-1 md:min-h-[38px]">
                          <Link href={plannerHref}>
                            <ExternalLink className="h-3.5 w-3.5" />
                            <span>Open Planner</span>
                          </Link>
                        </Button>
                        <ActionMenu
                          label={`Actions for ${j.name}`}
                          items={buildMenuItems(j, plannerHref, compareHref)}
                        />
                      </div>
                    </Surface>
                  );
                })}
              </div>
            ) : (
              <Surface variant="flat" padding="none" className="divide-y divide-border overflow-hidden">
                {filteredJourneys.map((j) => {
                  const plannerHref = buildPlannerHrefFromJourney(j);
                  const compareHref = buildCompareHrefFromJourney(j);
                  const visual = ROUTE_VISUAL_STYLES[j.profileId];
                  const checked = selectedIds.includes(j.id);
                  const sample = isSampleJourney(j);
                  return (
                    <div
                      key={j.id}
                      className={`flex flex-wrap items-center gap-3 p-3.5 ${
                        checked ? 'bg-[var(--brand-soft)]/30' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleSelected(j.id)}
                        aria-label={`Select ${j.name}`}
                        className="h-4 w-4 rounded border-border accent-[#0F766E] dark:accent-[#2DD4BF]"
                      />
                      <RouteSparkline
                        coordinates={j.snapshot.coordinates}
                        color={visual.stroke}
                        compact
                      />
                      <div className="min-w-[180px] flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-sm font-semibold text-foreground">{j.name}</span>
                          <Badge variant="outline">{CITIES[j.cityId].name}</Badge>
                          {sample ? <Badge variant="estimated">Sample demo</Badge> : null}
                        </div>
                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground tabular-nums">
                          <span>
                            {j.origin.label} → {j.destination.label}
                          </span>
                          <span>· {formatDistance(j.snapshot.distanceM, prefs.units)}</span>
                          <span>· {(j.snapshot.durationS / 60).toFixed(0)} min</span>
                          <span>· ↑{formatElevation(j.snapshot.elevationGainM, prefs.units)}</span>
                          <span>· {new Date(j.snapshot.savedFromTimestamp).toLocaleDateString()}</span>
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button asChild size="sm">
                          <Link href={plannerHref}>Open Planner</Link>
                        </Button>
                        <ActionMenu
                          label={`Actions for ${j.name}`}
                          items={buildMenuItems(j, plannerHref, compareHref)}
                        />
                      </div>
                    </div>
                  );
                })}
              </Surface>
            )}
          </div>
        )
      ) : null}

      {/* TAB 2: RECENT ACTIVITY */}
      {tab === 'history' ? (
        <Surface variant="flat" padding="none" className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3.5">
            <div>
              <h2 className="text-base font-semibold text-foreground">Recent Activity</h2>
              <p className="text-xs text-muted-foreground">
                Auto-recorded from /planner (latest 25 entries, deduplicated within 5 min).
              </p>
            </div>
            {history.length > 0 ? (
              confirmClearHistory ? (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="danger"
                    onClick={() => {
                      clearRouteHistory();
                      setHistory([]);
                      setConfirmClearHistory(false);
                      flashToast('Recent activity cleared.');
                    }}
                  >
                    Confirm Clear
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmClearHistory(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="secondary" onClick={() => setConfirmClearHistory(true)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear History</span>
                </Button>
              )
            ) : null}
          </div>

          {history.length === 0 ? (
            <div className="p-6">
              <EmptyState
                icon={<History className="h-5 w-5" />}
                title="No recent activity yet"
                description="Plan a route in /planner to populate your recent journey log automatically."
                actionLabel="Open Planner"
                onAction={() => {
                  window.location.href = '/planner?city=delhi&preset=true';
                }}
              />
            </div>
          ) : (
            <div className="space-y-2.5 p-3.5">
              {history.map((h) => (
                <div
                  key={h.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-[#181A1F] px-4 py-3 text-xs text-white shadow-sm dark:border dark:border-[#293833] dark:bg-[#1D2926]"
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex items-center gap-2 truncate text-sm font-semibold text-white">
                      <span className="truncate">{h.originLabel}</span>
                      <span
                        className="h-2 w-2 shrink-0 rounded-full bg-[#E8A317]"
                        aria-hidden="true"
                      />
                      <span className="truncate">
                        {h.mode === 'loop' ? `${h.loopKm ?? 5} km Loop` : h.destinationLabel}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2 font-sans text-[11px] text-slate-300 tabular-nums">
                      <span>{h.cityId === 'global' ? 'Global' : CITIES[h.cityId].name}</span>
                      <span>· {formatDistance(h.distanceM, prefs.units)}</span>
                      <span>· {(h.durationS / 60).toFixed(1)} min</span>
                      <span>· ↑{formatElevation(h.ascentM, prefs.units)}</span>
                      <span>· {honestProfileLabel(h.profileId)}</span>
                      <span>· {new Date(h.computedAt).toLocaleString()}</span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => void handleStarHistoryEntry(h)}
                      className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-white/15 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/25"
                    >
                      <Star className="h-3.5 w-3.5 text-[#E8A317]" />
                      <span>Save</span>
                    </button>
                    <Link
                      href={`/planner?${h.queryString}`}
                      className="inline-flex h-8 items-center rounded-lg border border-white/25 px-2.5 text-xs font-medium text-white transition-colors hover:bg-white/15"
                    >
                      Re-open
                    </Link>
                    <ActionMenu
                      label={`Actions for ${h.originLabel} to ${h.destinationLabel}`}
                      items={[
                        {
                          id: 'del',
                          label: 'Delete entry',
                          icon: <Trash2 className="h-3.5 w-3.5" />,
                          tone: 'danger',
                          onSelect: () => setHistory(deleteRouteHistoryItem(h.id)),
                        },
                      ]}
                    />
                  </div>
                </div>
              ))}
            </div>
          )}
        </Surface>
      ) : null}

      {/* TAB 3: PLACES */}
      {tab === 'destinations' ? (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
          <Surface variant="flat" padding="md" className="space-y-4 lg:col-span-5">
            <div>
              <h2 className="text-base font-semibold text-foreground">
                {destId ? 'Edit Place' : 'Add Place'}
              </h2>
              <p className="text-xs text-muted-foreground">
                Saved places appear as quick-fill chips inside /planner.
              </p>
            </div>
            <form onSubmit={handleSaveDestination} className="space-y-3 text-xs">
              <div className="space-y-1">
                <label className="text-muted-foreground" htmlFor="dst-geo">
                  Search address (optional)
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="dst-geo"
                    type="text"
                    value={geoQuery}
                    onChange={(e) => setGeoQuery(e.target.value)}
                    placeholder="e.g. Lodhi Gardens Delhi"
                    className="h-11 flex-1 rounded-md border border-border bg-subtle px-2.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                  />
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    className="h-11 md:h-9"
                    onClick={() => void handleGeocodeSearch()}
                    disabled={geoLoading}
                    aria-label="Search address"
                  >
                    <Search className="h-3.5 w-3.5" />
                  </Button>
                </div>
                {geoResults.length > 0 ? (
                  <div className="max-h-36 overflow-y-auto rounded-md border border-border bg-surface p-1 shadow-float">
                    {geoResults.map((g) => (
                      <button
                        key={g.id}
                        type="button"
                        onClick={() => {
                          setDestLabel(g.label.split(',')[0]?.trim() || g.label.slice(0, 40));
                          setDestLat(g.lat.toFixed(5));
                          setDestLon(g.lon.toFixed(5));
                          setGeoResults([]);
                        }}
                        className="block w-full truncate rounded px-2 py-1.5 text-left text-[11px] text-foreground hover:bg-subtle"
                      >
                        {g.label}
                      </button>
                    ))}
                  </div>
                ) : null}
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Label</span>
                  <input
                    type="text"
                    required
                    value={destLabel}
                    onChange={(e) => setDestLabel(e.target.value)}
                    placeholder="Home, Work, Campus"
                    className="h-11 w-full rounded-md border border-border bg-subtle px-2.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Tag</span>
                  <select
                    value={destTag}
                    onChange={(e) => setDestTag(e.target.value as DestinationTag)}
                    className="h-11 w-full rounded-md border border-border bg-subtle px-2.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                  >
                    <option value="home">Home</option>
                    <option value="work">Work</option>
                    <option value="campus">Campus</option>
                    <option value="custom">Custom</option>
                  </select>
                </label>
              </div>

              <label className="block space-y-1">
                <span className="text-muted-foreground">City</span>
                <select
                  value={destCity}
                  onChange={(e) => setDestCity(e.target.value as PlannerCitySelection)}
                  className="h-11 w-full rounded-md border border-border bg-subtle px-2.5 text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                >
                  <option value="delhi">New Delhi</option>
                  <option value="san-francisco">San Francisco</option>
                  <option value="bengaluru">Bengaluru</option>
                  <option value="global">Global</option>
                </select>
              </label>

              <div className="grid grid-cols-2 gap-2.5">
                <label className="space-y-1">
                  <span className="text-muted-foreground">Latitude</span>
                  <input
                    type="text"
                    required
                    value={destLat}
                    onChange={(e) => setDestLat(e.target.value)}
                    className="h-11 w-full rounded-md border border-border bg-subtle px-2.5 font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-muted-foreground">Longitude</span>
                  <input
                    type="text"
                    required
                    value={destLon}
                    onChange={(e) => setDestLon(e.target.value)}
                    className="h-11 w-full rounded-md border border-border bg-subtle px-2.5 font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-9"
                  />
                </label>
              </div>

              <div className="flex gap-2 pt-1">
                <Button type="submit" size="touch" className="flex-1 md:min-h-[38px]">
                  {destId ? 'Update Place' : 'Save Place'}
                </Button>
                {destId ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    onClick={() => {
                      setDestId(null);
                      setDestLabel('');
                    }}
                    aria-label="Cancel edit"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            </form>
          </Surface>

          <Surface variant="flat" padding="md" className="space-y-3 lg:col-span-7">
            <div>
              <h2 className="text-base font-semibold text-foreground">Your Saved Places</h2>
              <p className="text-xs text-muted-foreground">
                Stored locally in this browser. Jump straight into /planner from any saved stop.
              </p>
            </div>

            {destinations.length === 0 ? (
              <EmptyState
                icon={<MapPin className="h-5 w-5" />}
                title="No saved places yet"
                description="Add Home, Work, Campus, or a favourite park on the left for one-click planning."
              />
            ) : (
              <div className="space-y-2">
                {destinations.map((d) => {
                  const base = getDefaultPlannerState(d.cityId);
                  const quickHref = `/planner?${serializePlannerStateToQuery({
                    ...base,
                    city: d.cityId,
                    preset: false,
                    to: { lat: d.lat, lon: d.lon, label: d.label },
                  })}`;
                  return (
                    <div
                      key={d.id}
                      className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-border bg-subtle px-3 py-2.5 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2 font-medium text-foreground">
                          <span>{d.label}</span>
                          <Badge variant="outline" className="capitalize">
                            {d.tag}
                          </Badge>
                          <Badge variant="secondary">
                            {d.cityId === 'global' ? 'Global' : CITIES[d.cityId].name}
                          </Badge>
                        </div>
                        <div className="mt-0.5 font-mono text-[11px] text-muted-foreground tabular-nums">
                          {d.lat.toFixed(5)}, {d.lon.toFixed(5)}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Button asChild size="sm" variant="secondary">
                          <Link href={quickHref}>Plan here</Link>
                        </Button>
                        <ActionMenu
                          label={`Actions for ${d.label}`}
                          items={[
                            {
                              id: 'edit',
                              label: 'Edit',
                              icon: <Edit3 className="h-3.5 w-3.5" />,
                              onSelect: () => {
                                setDestId(d.id);
                                setDestLabel(d.label);
                                setDestCity(d.cityId);
                                setDestTag(d.tag);
                                setDestLat(String(d.lat));
                                setDestLon(String(d.lon));
                              },
                            },
                            {
                              id: 'remove',
                              label: 'Delete',
                              icon: <Trash2 className="h-3.5 w-3.5" />,
                              tone: 'danger',
                              onSelect: () => {
                                removeSavedDestination(d.id);
                                setDestinations(listSavedDestinations());
                                flashToast('Place removed.');
                              },
                            },
                          ]}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Surface>
        </div>
      ) : null}

      {/* TAB 4: RIDER PROFILE (Balanced 2-column desktop with warm stone accent) */}
      {tab === 'profile' ? (
        <div className="space-y-6">
          <div className="relative flex flex-wrap items-center justify-between gap-4 overflow-hidden rounded-2xl border border-border bg-[#F2F1EC] px-6 py-4 dark:bg-[#1D2926]">
            <div className="space-y-1.5">
              <span className="inline-flex rounded-full bg-[#FEF4DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4E05] dark:bg-[#332413] dark:text-[#F3B76B]">
                Rider Setup · {prefs.bikeType.toUpperCase()}
              </span>
              <h2 className="font-display text-lg font-bold text-[#141921] dark:text-[#ECF2EF]">
                Personal Cycling Profile &amp; Comfort Defaults
              </h2>
              <p className="text-xs text-[#5C4332] dark:text-[#D6C3B3]">
                Saved automatically in this browser for one-tap routing in /planner.
              </p>
            </div>
            {!bikeBannerFailed ? (
              <img
                src="/images/urban-bike-top.png"
                alt=""
                onError={() => setBikeBannerFailed(true)}
                className="hidden h-24 w-44 object-contain object-right sm:block"
              />
            ) : null}
          </div>

          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Left Surface: Riding Defaults */}
            <Surface variant="flat" padding="lg" className="space-y-5 text-xs">
              <div>
                <h2 className="text-base font-semibold text-foreground">Riding Defaults</h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Applied automatically on direct visits to /planner when URL parameters do not
                  override them.
                </p>
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <label className="space-y-1.5">
                  <span className="font-medium text-foreground">Default cyclist profile</span>
                  <select
                    value={prefs.cyclistProfile}
                    onChange={(e) =>
                      setPrefs((p) => ({
                        ...p,
                        cyclistProfile: e.target.value as CyclistProfile,
                      }))
                    }
                    className="h-11 w-full rounded-md border border-border bg-subtle px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10"
                  >
                    <option value="beginner">Beginner</option>
                    <option value="commuter">Daily Commuter</option>
                    <option value="recreational">Recreational</option>
                    <option value="road">Road / Fitness</option>
                  </select>
                </label>

                <label className="space-y-1.5">
                  <span className="font-medium text-foreground">Default bike type</span>
                  <select
                    value={prefs.bikeType}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, bikeType: e.target.value as BikeType }))
                    }
                    className="h-11 w-full rounded-md border border-border bg-subtle px-3 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:h-10"
                  >
                    <option value="road">Road Bike</option>
                    <option value="hybrid">Hybrid</option>
                    <option value="mtb">MTB</option>
                    <option value="ebike">E-Bike</option>
                  </select>
                </label>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between text-foreground">
                  <span className="font-medium">Preferred cruising pace multiplier</span>
                  <span className="font-sans font-semibold tabular-nums">
                    {prefs.paceMultiplier.toFixed(2)}×
                  </span>
                </label>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={prefs.paceMultiplier}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, paceMultiplier: Number(e.target.value) }))
                  }
                  className="h-6 w-full accent-[#0F766E] dark:accent-[#2DD4BF]"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>0.75× relaxed</span>
                  <span>1.00× standard</span>
                  <span>1.35× brisk</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-subtle p-3.5">
                <div>
                  <div className="font-medium text-foreground">Display units</div>
                  <div className="text-[11px] text-muted-foreground">
                    Metric default (km, m) or imperial (mi, ft).
                  </div>
                </div>
                <div className="flex gap-1.5">
                  {(['metric', 'imperial'] as UnitSystem[]).map((u) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => setPrefs((p) => ({ ...p, units: u }))}
                      className={`min-h-[44px] rounded-md border px-3.5 text-xs font-medium capitalize transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:min-h-[36px] ${
                        prefs.units === u
                          ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)] text-[var(--brand-primary)]'
                          : 'border-border bg-surface text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      {u}
                    </button>
                  ))}
                </div>
              </div>
            </Surface>

            {/* Right Surface: Accessibility & Appearance */}
            <Surface variant="flat" padding="lg" className="space-y-5 text-xs">
              <div>
                <h2 className="text-base font-semibold text-foreground">
                  Accessibility &amp; Appearance
                </h2>
                <p className="mt-0.5 text-xs text-muted-foreground">
                  Default comfort exclusions and global light or dark display mode.
                </p>
              </div>

              <div className="space-y-2.5 rounded-md border border-border bg-subtle p-3.5">
                <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={prefs.avoidStairs}
                    onChange={(e) => setPrefs((p) => ({ ...p, avoidStairs: e.target.checked }))}
                    className="h-4 w-4 rounded border-border accent-[#0F766E] dark:accent-[#2DD4BF]"
                  />
                  <span>Avoid stairs by default</span>
                </label>
                <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={prefs.avoidUnpaved}
                    onChange={(e) => setPrefs((p) => ({ ...p, avoidUnpaved: e.target.checked }))}
                    className="h-4 w-4 rounded border-border accent-[#0F766E] dark:accent-[#2DD4BF]"
                  />
                  <span>Avoid unpaved / rough surfaces by default</span>
                </label>
                <label className="flex min-h-[36px] cursor-pointer items-center gap-2.5 text-foreground">
                  <input
                    type="checkbox"
                    checked={prefs.avoidRestricted}
                    onChange={(e) =>
                      setPrefs((p) => ({ ...p, avoidRestricted: e.target.checked }))
                    }
                    className="h-4 w-4 rounded border-border accent-[#0F766E] dark:accent-[#2DD4BF]"
                  />
                  <span>Avoid restricted access segments</span>
                </label>
              </div>

              <div className="space-y-2">
                <label className="flex items-center justify-between text-foreground">
                  <span className="font-medium">Max comfortable grade</span>
                  <span className="font-sans font-semibold tabular-nums">
                    {prefs.maxGradePct}%
                  </span>
                </label>
                <input
                  type="range"
                  min={2}
                  max={15}
                  step={1}
                  value={prefs.maxGradePct}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, maxGradePct: Number(e.target.value) }))
                  }
                  className="h-6 w-full accent-[#0F766E] dark:accent-[#2DD4BF]"
                />
                <div className="flex justify-between text-[11px] text-muted-foreground">
                  <span>2% flat</span>
                  <span>8% rolling</span>
                  <span>15% steep</span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 rounded-md border border-border bg-subtle p-3.5">
                <div>
                  <div className="font-medium text-foreground">Appearance theme</div>
                  <div className="text-[11px] text-muted-foreground">
                    Synced with the global light and dark display setting.
                  </div>
                </div>
                <ThemeToggle />
              </div>
            </Surface>
          </div>

          <Surface
            variant="flat"
            padding="md"
            className="flex flex-wrap items-center justify-between gap-3"
          >
            <div className="flex flex-wrap items-center gap-3">
              <Button size="touch" className="md:min-h-[40px]" onClick={handleSavePreferences}>
                Save Preferences
              </Button>
              {prefsSavedNotice ? (
                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--status-success-fg)]">
                  <Check className="h-3.5 w-3.5" />
                  Saved
                </span>
              ) : null}
            </div>
            <p className="max-w-lg text-[11px] text-muted-foreground">
              Stored in browser localStorage; optional Supabase PostgreSQL/PostGIS adapter
              activates when server env vars are configured.
            </p>
          </Surface>
        </div>
      ) : null}

      <AssistantDrawer
        page="saved"
        routes={journeys.slice(0, 6).map((j) => ({
          id: j.id,
          label: j.name,
          profileId: j.profileId,
          distanceKm: Number((j.snapshot.distanceM / 1000).toFixed(2)),
          durationMin: Number((j.snapshot.durationS / 60).toFixed(1)),
          ascentM: Number(j.snapshot.elevationGainM.toFixed(0)),
          inhaledDoseUg: j.snapshot.totalInhaledDoseUg,
          avgPm25UgM3: j.snapshot.avgPm25UgM3,
          safetyScore: j.snapshot.safetyScore ?? 0,
          shadePct:
            j.snapshot.avgShadeFraction !== null
              ? Math.round(j.snapshot.avgShadeFraction * 100)
              : 0,
          isParetoOptimal: true,
          whySelected: [],
        }))}
        onExecuteAction={(action) => {
          if (action.tool === 'generate_trip_report') {
            const target = journeys.find((j) => j.id === action.routeId) ?? journeys[0] ?? null;
            if (target) exportSavedJourneyReport(target);
          }
        }}
      />
    </div>
  );
}
