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
import { ProvenanceBadge } from '@/components/provenance-badge';
import { ThemeToggle } from '@/components/theme-toggle';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { BIKE_PHYSICS, CITIES, CYCLIST_PROFILE_DEFAULTS, ROUTE_PROFILES } from '@/lib/constants';
import {
  exportSavedJourneyGeoJson,
  exportSavedJourneyGpx,
  exportSavedJourneyReport,
} from '@/lib/export/from-route';
import {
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
  SavedJourney,
  StationLookupResult,
} from '@/types/citycyclist';

type SavedTab = 'routes' | 'history' | 'destinations' | 'profile';

function RouteSparkline({
  coordinates,
  color = '#00E5FF',
}: {
  coordinates: GeoCoordinate[];
  color?: string;
}) {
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
    const pad = 6;
    const w = 140 - pad * 2;
    const h = 52 - pad * 2;
    const step = Math.max(1, Math.floor(coordinates.length / 80));
    const sampled: string[] = [];
    for (let i = 0; i < coordinates.length; i += step) {
      const c = coordinates[i]!;
      const x = pad + ((c[0] - minLon) / spanLon) * w;
      const y = pad + (1 - (c[1] - minLat) / spanLat) * h;
      sampled.push(`${sampled.length === 0 ? 'M' : 'L'}${x.toFixed(1)},${y.toFixed(1)}`);
    }
    const last = coordinates[coordinates.length - 1]!;
    const lx = pad + ((last[0] - minLon) / spanLon) * w;
    const ly = pad + (1 - (last[1] - minLat) / spanLat) * h;
    sampled.push(`L${lx.toFixed(1)},${ly.toFixed(1)}`);
    return sampled.join(' ');
  }, [coordinates]);

  if (!pathD) {
    return (
      <div className="flex h-[52px] w-[140px] shrink-0 items-center justify-center rounded-lg border border-border bg-elevated text-[10px] text-muted-foreground">
        No geometry
      </div>
    );
  }

  return (
    <svg
      viewBox="0 0 140 52"
      className="h-[52px] w-[140px] shrink-0 rounded-lg border border-border bg-canvas"
      aria-label="Saved route geometry preview"
    >
      <path d={pathD} fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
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

export function SavedWorkspace() {
  const [tab, setTab] = React.useState<SavedTab>('routes');
  const [journeys, setJourneys] = React.useState<SavedJourney[]>([]);
  const [history, setHistory] = React.useState<RouteHistoryEntry[]>([]);
  const [destinations, setDestinations] = React.useState<SavedDestination[]>([]);
  const [prefs, setPrefs] = React.useState<RiderPreferences>(() => loadRiderPreferences());
  const [loading, setLoading] = React.useState(true);
  const [copiedId, setCopiedId] = React.useState<string | null>(null);
  const [toast, setToast] = React.useState<string | null>(null);

  // Inline journey edit state
  const [editingId, setEditingId] = React.useState<string | null>(null);
  const [editName, setEditName] = React.useState('');
  const [editTags, setEditTags] = React.useState('');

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

  const handleLoadDemoJourneys = React.useCallback(async () => {
    setLoadingDemo(true);
    setDemoStatus('Initializing Web Worker routing engine...');
    const worker = new RoutingWorkerClient();
    const repo = getClientRepository();
    const demoTargets: Array<{ city: CityId; title: string; profileHint: 'cleanest' | 'flattest' | 'safest' }> = [
      { city: 'delhi', title: 'New Delhi — Clean Air Corridor', profileHint: 'cleanest' },
      { city: 'san-francisco', title: 'San Francisco — Low-Climb Corridor', profileHint: 'flattest' },
      { city: 'bengaluru', title: 'Bengaluru — Safe Infra Corridor', profileHint: 'safest' },
    ];

    try {
      let savedCount = 0;
      for (const item of demoTargets) {
        setDemoStatus(`Computing real ${CITIES[item.city].name} route via Web Worker...`);
        const gRes = await fetch(`/data/cities/${item.city}.json`, { cache: 'force-cache' });
        if (!gRes.ok) throw new Error(`Failed loading ${item.city} graph (HTTP ${gRes.status})`);
        const fixture = (await gRes.json()) as CityGraphFixture;
        await worker.initCity(item.city, fixture);

        const [envRes, stRes] = await Promise.allSettled([
          fetch(`/api/environment?lat=${CITIES[item.city].center[1]}&lon=${CITIES[item.city].center[0]}&hours=24&pastDays=0`, { cache: 'no-store' }),
          fetch(`/api/stations?lat=${CITIES[item.city].center[1]}&lon=${CITIES[item.city].center[0]}&radiusKm=15`, { cache: 'no-store' }),
        ]);

        let hourly: EnvHourlyPoint[] = [];
        let envProv: 'modelled' | 'cached' | 'unknown' = 'unknown';
        if (envRes.status === 'fulfilled' && envRes.value.ok) {
          const ej = (await envRes.value.json()) as { hourly?: EnvHourlyPoint[]; provenance?: string };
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
          targetCruiseSpeedKmh: Number((bike.defaultCruiseSpeedKmh * prefs.paceMultiplier).toFixed(1)),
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
      flashToast(`Loaded ${savedCount} real demo journeys computed via Web Worker.`);
    } catch (err) {
      flashToast(`Demo load failed: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      worker.dispose();
      setLoadingDemo(false);
      setDemoStatus(null);
    }
  }, [prefs, refreshAll, flashToast]);

  const handleSaveInlineEdit = async (id: string) => {
    const tags = editTags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)
      .slice(0, 8);
    await getClientRepository().updateSavedJourney(id, {
      name: editName.trim() || 'Untitled Journey',
      tags,
    });
    setEditingId(null);
    await refreshAll();
    flashToast('Journey details updated.');
  };

  const handleToggleFavorite = async (j: SavedJourney) => {
    await getClientRepository().updateSavedJourney(j.id, { isFavorite: !j.isFavorite });
    await refreshAll();
  };

  const handleDeleteJourney = async (id: string) => {
    await getClientRepository().deleteSavedJourney(id);
    await refreshAll();
    flashToast('Saved journey deleted.');
  };

  const handleCopyLink = async (id: string, relativeHref: string) => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}${relativeHref}`);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 2000);
    } catch {
      flashToast('Clipboard unavailable in this browser context.');
    }
  };

  const handleStarHistoryEntry = async (entry: RouteHistoryEntry) => {
    const cityId: CityId = entry.cityId === 'global' ? 'delhi' : entry.cityId;
    const prof = CYCLIST_PROFILE_DEFAULTS[prefs.cyclistProfile];
    const bike = BIKE_PHYSICS[prefs.bikeType];
    await getClientRepository().saveJourney({
      name: `${entry.originLabel} → ${entry.mode === 'loop' ? `${entry.loopKm ?? 5}km Loop` : entry.destinationLabel}`,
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
        targetCruiseSpeedKmh: Number((bike.defaultCruiseSpeedKmh * prefs.paceMultiplier).toFixed(1)),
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
    flashToast('History entry starred into Saved Routes.');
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
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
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
    flashToast('Rider & accessibility preferences saved locally.');
  };

  return (
    <div className="mx-auto w-full max-w-[1360px] space-y-5 px-4 py-6 sm:px-6">
      {/* Header */}
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-wider text-cc-accent">
            Module G · Smart Trip Planning &amp; Personalization
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
            Saved Journeys &amp; Preferences
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Manage starred routes, recent history, quick-fill destinations, GPX/GeoJSON/Report
            exports, and rider defaults — zero login required.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <ProvenanceBadge provenance="cached" />
          <Badge variant="outline" className="text-[11px]">
            localStorage default · Supabase optional
          </Badge>
        </div>
      </div>

      {toast ? (
        <div className="rounded-xl border border-emerald-500/35 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-300">
          {toast}
        </div>
      ) : null}

      {/* 4 Tabs */}
      <div className="flex flex-wrap gap-1.5 rounded-xl border border-border bg-surface p-1">
        {(
          [
            { id: 'routes', label: `Saved Routes (${journeys.length})`, icon: Bookmark },
            { id: 'history', label: `Recent History (${history.length})`, icon: History },
            { id: 'destinations', label: `Saved Destinations (${destinations.length})`, icon: MapPin },
            { id: 'profile', label: 'Rider Profile & Accessibility', icon: Settings },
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

      {/* TAB 1: SAVED ROUTES */}
      {tab === 'routes' ? (
        loading ? (
          <Card>
            <CardContent className="py-12 text-center text-xs text-muted-foreground">
              Loading saved journeys...
            </CardContent>
          </Card>
        ) : journeys.length === 0 ? (
          <Card>
            <CardHeader>
              <CardTitle className="text-base">No saved journeys yet</CardTitle>
              <CardDescription className="text-xs">
                Save any route inside <Link href="/planner" className="text-cc-accent hover:underline">/planner</Link>, or compute 3 genuine representative routes right now across our cached city graphs.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap items-center gap-3">
              <Button onClick={() => void handleLoadDemoJourneys()} disabled={loadingDemo}>
                {loadingDemo ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" />
                    <span>Computing Demo Routes...</span>
                  </>
                ) : (
                  <>
                    <Plus className="h-4 w-4" />
                    <span>Load Demo Journeys (Delhi / SF / Bengaluru)</span>
                  </>
                )}
              </Button>
              <Button asChild variant="outline">
                <Link href="/planner?city=delhi&preset=true">Open Route Planner</Link>
              </Button>
              {demoStatus ? (
                <span className="text-xs text-muted-foreground">{demoStatus}</span>
              ) : null}
            </CardContent>
          </Card>
        ) : (
          <div className="grid gap-4 md:grid-cols-2">
            {journeys.map((j) => {
              const plannerHref = buildPlannerHrefFromJourney(j);
              const compareHref = buildCompareHrefFromJourney(j);
              const prof = ROUTE_PROFILES[j.profileId];
              const isEditing = editingId === j.id;
              return (
                <Card key={j.id} className="overflow-hidden">
                  <CardContent className="space-y-3 p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0 flex-1 space-y-1">
                        {isEditing ? (
                          <div className="space-y-1.5">
                            <input
                              type="text"
                              value={editName}
                              onChange={(e) => setEditName(e.target.value)}
                              className="w-full rounded-md border border-border bg-elevated px-2 py-1 text-xs text-foreground"
                              aria-label="Edit journey title"
                            />
                            <input
                              type="text"
                              value={editTags}
                              onChange={(e) => setEditTags(e.target.value)}
                              placeholder="Tags (comma-separated)"
                              className="w-full rounded-md border border-border bg-elevated px-2 py-1 text-[11px] text-foreground"
                              aria-label="Edit journey tags"
                            />
                            <div className="flex gap-1.5">
                              <Button size="sm" className="h-6 px-2 text-[11px]" onClick={() => void handleSaveInlineEdit(j.id)}>
                                Save
                              </Button>
                              <Button size="sm" variant="ghost" className="h-6 px-2 text-[11px]" onClick={() => setEditingId(null)}>
                                Cancel
                              </Button>
                            </div>
                          </div>
                        ) : (
                          <>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleToggleFavorite(j)}
                                className="text-muted-foreground hover:text-amber-400"
                                aria-label="Toggle favorite"
                              >
                                <Star
                                  className={`h-3.5 w-3.5 ${j.isFavorite ? 'fill-amber-400 text-amber-400' : ''}`}
                                />
                              </button>
                              <h3 className="truncate text-sm font-semibold text-foreground">{j.name}</h3>
                            </div>
                            <p className="truncate text-xs text-muted-foreground">
                              {j.origin.label} → {j.destination.label}
                            </p>
                          </>
                        )}
                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          <Badge variant="outline" className="text-[10px]">
                            {CITIES[j.cityId].name}
                          </Badge>
                          <Badge
                            variant="outline"
                            className="text-[10px]"
                            style={{ borderColor: prof.color, color: prof.color }}
                          >
                            {prof.shortLabel}
                          </Badge>
                          {j.tags.map((tag) => (
                            <span
                              key={tag}
                              className="rounded bg-elevated px-1.5 py-0.5 text-[10px] text-muted-foreground"
                            >
                              #{tag}
                            </span>
                          ))}
                        </div>
                      </div>
                      <RouteSparkline coordinates={j.snapshot.coordinates} color={prof.color} />
                    </div>

                    <div className="grid grid-cols-4 gap-2 rounded-lg border border-border bg-elevated p-2 text-[11px] font-mono tabular-nums">
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">Distance</div>
                        <div className="font-semibold text-foreground">
                          {formatDistance(j.snapshot.distanceM, prefs.units)}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">Time / Climb</div>
                        <div className="font-semibold text-foreground">
                          {(j.snapshot.durationS / 60).toFixed(0)}m · {formatElevation(j.snapshot.elevationGainM, prefs.units)}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">Inhaled</div>
                        <div className="font-semibold text-foreground">
                          {j.snapshot.totalInhaledDoseUg !== null
                            ? `${j.snapshot.totalInhaledDoseUg.toFixed(1)} µg`
                            : '—'}
                        </div>
                      </div>
                      <div>
                        <div className="font-sans text-[10px] text-muted-foreground">Safety</div>
                        <div className="font-semibold text-foreground">
                          {j.snapshot.safetyScore !== null ? `${j.snapshot.safetyScore.toFixed(0)}/100` : '—'}
                        </div>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <Button asChild size="sm" className="h-7 px-2.5 text-[11px]">
                          <Link href={plannerHref}>
                            <ExternalLink className="h-3 w-3" />
                            <span>Open in Planner</span>
                          </Link>
                        </Button>
                        <Button asChild size="sm" variant="secondary" className="h-7 px-2 text-[11px]">
                          <Link href={compareHref}>
                            <GitCompare className="h-3 w-3" />
                            <span>Compare</span>
                          </Link>
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => exportSavedJourneyGpx(j)}>
                          <Download className="h-3 w-3" />
                          <span>GPX</span>
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => exportSavedJourneyGeoJson(j)}>
                          <FileJson className="h-3 w-3" />
                          <span>GeoJSON</span>
                        </Button>
                        <Button size="sm" variant="outline" className="h-7 px-2 text-[11px]" onClick={() => exportSavedJourneyReport(j)}>
                          <FileText className="h-3 w-3" />
                          <span>Report</span>
                        </Button>
                      </div>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => void handleCopyLink(j.id, plannerHref)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-elevated hover:text-foreground"
                          title="Copy planner link"
                          aria-label="Copy planner link"
                        >
                          {copiedId === j.id ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setEditingId(j.id);
                            setEditName(j.name);
                            setEditTags(j.tags.join(', '));
                          }}
                          className="rounded p-1.5 text-muted-foreground hover:bg-elevated hover:text-foreground"
                          title="Rename or edit tags"
                          aria-label="Edit journey"
                        >
                          <Edit3 className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleDeleteJourney(j.id)}
                          className="rounded p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                          title="Delete saved journey"
                          aria-label="Delete journey"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <p className="text-[10px] text-muted-foreground">
                      Saved {new Date(j.snapshot.savedFromTimestamp).toLocaleString()} · Snapshot metrics
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        )
      ) : null}

      {/* TAB 2: RECENT HISTORY */}
      {tab === 'history' ? (
        <Card>
          <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2 pb-3">
            <div>
              <CardTitle className="text-base">Recent Route History</CardTitle>
              <CardDescription className="text-xs">
                Auto-recorded from /planner (capped at latest 25 entries, deduplicated within 5 min).
              </CardDescription>
            </div>
            {history.length > 0 ? (
              confirmClearHistory ? (
                <div className="flex items-center gap-2">
                  <Button
                    size="sm"
                    variant="destructive"
                    onClick={() => {
                      clearRouteHistory();
                      setHistory([]);
                      setConfirmClearHistory(false);
                      flashToast('Recent route history cleared.');
                    }}
                  >
                    Confirm Clear
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConfirmClearHistory(false)}>
                    Cancel
                  </Button>
                </div>
              ) : (
                <Button size="sm" variant="outline" onClick={() => setConfirmClearHistory(true)}>
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear History</span>
                </Button>
              )
            ) : null}
          </CardHeader>
          <CardContent className="p-0">
            {history.length === 0 ? (
              <p className="px-6 py-8 text-center text-xs text-muted-foreground">
                No recent route history yet. Plan a route in <Link href="/planner" className="text-cc-accent hover:underline">/planner</Link> to populate automatically.
              </p>
            ) : (
              <div className="divide-y divide-border/70">
                {history.map((h) => (
                  <div
                    key={h.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs hover:bg-elevated/40"
                  >
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="truncate font-medium text-foreground">
                        {h.originLabel} → {h.mode === 'loop' ? `${h.loopKm ?? 5}km Loop` : h.destinationLabel}
                      </div>
                      <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                        <span>{h.cityId === 'global' ? 'Global' : CITIES[h.cityId].name}</span>
                        <span>· {formatDistance(h.distanceM, prefs.units)}</span>
                        <span>· {(h.durationS / 60).toFixed(1)} min</span>
                        <span>· ↑{formatElevation(h.ascentM, prefs.units)}</span>
                        <span>· {ROUTE_PROFILES[h.profileId].shortLabel}</span>
                        <span>· {new Date(h.computedAt).toLocaleString()}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <Button size="sm" variant="secondary" className="h-7 px-2 text-[11px]" onClick={() => void handleStarHistoryEntry(h)}>
                        <Star className="h-3 w-3" />
                        <span>Save</span>
                      </Button>
                      <Button asChild size="sm" variant="outline" className="h-7 px-2 text-[11px]">
                        <Link href={`/planner?${h.queryString}`}>Re-open</Link>
                      </Button>
                      <button
                        type="button"
                        onClick={() => setHistory(deleteRouteHistoryItem(h.id))}
                        className="rounded p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                        aria-label="Delete history entry"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* TAB 3: SAVED DESTINATIONS */}
      {tab === 'destinations' ? (
        <div className="grid gap-4 lg:grid-cols-12">
          <Card className="lg:col-span-5">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">
                {destId ? 'Edit Saved Destination' : 'Add Saved Destination'}
              </CardTitle>
              <CardDescription className="text-xs">
                Saved destinations appear as quick-fill chips inside /planner&apos;s Start/End panel.
              </CardDescription>
            </CardHeader>
            <CardContent>
              <form onSubmit={handleSaveDestination} className="space-y-3 text-xs">
                <div className="space-y-1">
                  <label className="text-muted-foreground" htmlFor="dst-geo">
                    Search address (optional /api/geocode)
                  </label>
                  <div className="flex gap-1.5">
                    <input
                      id="dst-geo"
                      type="text"
                      value={geoQuery}
                      onChange={(e) => setGeoQuery(e.target.value)}
                      placeholder="e.g. Lodhi Gardens Delhi"
                      className="flex-1 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-foreground"
                    />
                    <Button type="button" size="sm" variant="secondary" onClick={() => void handleGeocodeSearch()} disabled={geoLoading}>
                      <Search className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                  {geoResults.length > 0 ? (
                    <div className="max-h-36 overflow-y-auto rounded-lg border border-border bg-elevated p-1">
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
                          className="block w-full truncate rounded px-2 py-1 text-left text-[11px] hover:bg-surface"
                        >
                          {g.label}
                        </button>
                      ))}
                    </div>
                  ) : null}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-muted-foreground">Label</span>
                    <input
                      type="text"
                      required
                      value={destLabel}
                      onChange={(e) => setDestLabel(e.target.value)}
                      placeholder="Home, Office, Campus"
                      className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-foreground"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted-foreground">Tag</span>
                    <select
                      value={destTag}
                      onChange={(e) => setDestTag(e.target.value as DestinationTag)}
                      className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-foreground"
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
                    className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-foreground"
                  >
                    <option value="delhi">New Delhi</option>
                    <option value="san-francisco">San Francisco</option>
                    <option value="bengaluru">Bengaluru</option>
                    <option value="global">Global</option>
                  </select>
                </label>

                <div className="grid grid-cols-2 gap-2">
                  <label className="space-y-1">
                    <span className="text-muted-foreground">Latitude</span>
                    <input
                      type="text"
                      required
                      value={destLat}
                      onChange={(e) => setDestLat(e.target.value)}
                      className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 font-mono text-foreground"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="text-muted-foreground">Longitude</span>
                    <input
                      type="text"
                      required
                      value={destLon}
                      onChange={(e) => setDestLon(e.target.value)}
                      className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 font-mono text-foreground"
                    />
                  </label>
                </div>

                <div className="flex gap-2">
                  <Button type="submit" size="sm" className="flex-1">
                    {destId ? 'Update Destination' : 'Save Destination'}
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
                    >
                      <X className="h-3.5 w-3.5" />
                    </Button>
                  ) : null}
                </div>
              </form>
            </CardContent>
          </Card>

          <Card className="lg:col-span-7">
            <CardHeader className="pb-3">
              <CardTitle className="text-base">Your Saved Places</CardTitle>
              <CardDescription className="text-xs">
                Stored locally in browser (`citycyclist:v1:saved_destinations`).
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-2">
              {destinations.length === 0 ? (
                <p className="py-6 text-center text-xs text-muted-foreground">
                  No destinations added yet. Add Home, Work, or Campus on the left.
                </p>
              ) : (
                destinations.map((d) => (
                  <div
                    key={d.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-elevated px-3 py-2.5 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="flex items-center gap-2 font-medium text-foreground">
                        <span>{d.label}</span>
                        <Badge variant="outline" className="px-1.5 py-0 text-[10px] capitalize">
                          {d.tag}
                        </Badge>
                        <Badge variant="unknown" className="px-1.5 py-0 text-[10px]">
                          {d.cityId === 'global' ? 'Global' : CITIES[d.cityId].name}
                        </Badge>
                      </div>
                      <div className="mt-0.5 font-mono text-[10px] text-muted-foreground">
                        {d.lat.toFixed(5)}, {d.lon.toFixed(5)}
                      </div>
                    </div>
                    <div className="flex items-center gap-1">
                      <Button
                        size="sm"
                        variant="ghost"
                        className="h-7 px-2 text-[11px]"
                        onClick={() => {
                          setDestId(d.id);
                          setDestLabel(d.label);
                          setDestCity(d.cityId);
                          setDestTag(d.tag);
                          setDestLat(String(d.lat));
                          setDestLon(String(d.lon));
                        }}
                      >
                        Edit
                      </Button>
                      <button
                        type="button"
                        onClick={() => {
                          removeSavedDestination(d.id);
                          setDestinations(listSavedDestinations());
                          flashToast('Destination removed.');
                        }}
                        className="rounded p-1.5 text-muted-foreground hover:bg-red-500/15 hover:text-red-400"
                        aria-label={`Remove ${d.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}

      {/* TAB 4: RIDER PROFILE & ACCESSIBILITY */}
      {tab === 'profile' ? (
        <Card className="max-w-2xl">
          <CardHeader className="pb-3">
            <CardTitle className="text-base">Rider Profile &amp; Accessibility Defaults</CardTitle>
            <CardDescription className="text-xs">
              Hydrated automatically on direct visits to /planner when URL query parameters do not
              override bike, rider, pace, or avoid flags.
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="space-y-1">
                <span className="text-muted-foreground">Default Cyclist Profile</span>
                <select
                  value={prefs.cyclistProfile}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, cyclistProfile: e.target.value as CyclistProfile }))
                  }
                  className="w-full rounded-lg border border-border bg-elevated px-2.5 py-2 text-foreground"
                >
                  <option value="beginner">Beginner</option>
                  <option value="commuter">Daily Commuter</option>
                  <option value="recreational">Recreational</option>
                  <option value="road">Road / Fitness</option>
                </select>
              </label>

              <label className="space-y-1">
                <span className="text-muted-foreground">Default Bike Type</span>
                <select
                  value={prefs.bikeType}
                  onChange={(e) =>
                    setPrefs((p) => ({ ...p, bikeType: e.target.value as BikeType }))
                  }
                  className="w-full rounded-lg border border-border bg-elevated px-2.5 py-2 text-foreground"
                >
                  <option value="road">Road Bike</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="mtb">MTB</option>
                  <option value="ebike">E-Bike</option>
                </select>
              </label>
            </div>

            <div className="space-y-1">
              <label className="flex justify-between text-muted-foreground">
                <span>Preferred Cruising Pace Multiplier</span>
                <span className="font-mono font-semibold text-foreground tabular-nums">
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
                className="w-full accent-cyan-400"
              />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-elevated p-3">
              <div>
                <div className="font-medium text-foreground">Display Units</div>
                <div className="text-[11px] text-muted-foreground">
                  Metric default (km, m); toggle imperial (mi, ft) for saved summaries.
                </div>
              </div>
              <div className="flex gap-1">
                {(['metric', 'imperial'] as UnitSystem[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => setPrefs((p) => ({ ...p, units: u }))}
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-medium capitalize ${
                      prefs.units === u
                        ? 'border-primary/60 bg-primary/15 text-cc-accent'
                        : 'border-border bg-surface text-muted-foreground'
                    }`}
                  >
                    {u}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2 rounded-lg border border-border bg-elevated p-3">
              <div className="font-medium text-foreground">Accessibility Defaults</div>
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={prefs.avoidStairs}
                  onChange={(e) => setPrefs((p) => ({ ...p, avoidStairs: e.target.checked }))}
                  className="accent-cyan-400"
                />
                <span>Avoid stairs by default</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={prefs.avoidUnpaved}
                  onChange={(e) => setPrefs((p) => ({ ...p, avoidUnpaved: e.target.checked }))}
                  className="accent-cyan-400"
                />
                <span>Avoid unpaved / rough surfaces by default</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={prefs.avoidRestricted}
                  onChange={(e) => setPrefs((p) => ({ ...p, avoidRestricted: e.target.checked }))}
                  className="accent-cyan-400"
                />
                <span>Avoid restricted access segments</span>
              </label>
              <div className="space-y-1 pt-1">
                <label className="flex justify-between text-muted-foreground">
                  <span>Max comfortable grade</span>
                  <span className="font-mono text-foreground">{prefs.maxGradePct}%</span>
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
                  className="w-full accent-cyan-400"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-elevated p-3">
              <div>
                <div className="font-medium text-foreground">Appearance Theme</div>
                <div className="text-[11px] text-muted-foreground">
                  Synced with the global Dark / Light theme preference.
                </div>
              </div>
              <ThemeToggle />
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <Button onClick={handleSavePreferences}>Save Preferences</Button>
              <p className="text-[11px] text-muted-foreground">
                Stored in browser localStorage; optional Supabase PostgreSQL/PostGIS adapter
                activates automatically when server env vars are configured.
              </p>
            </div>
          </CardContent>
        </Card>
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
            j.snapshot.avgShadeFraction !== null ? Math.round(j.snapshot.avgShadeFraction * 100) : 0,
          isParetoOptimal: true,
          whySelected: [],
        }))}
        onExecuteAction={(action) => {
          if (action.tool === 'generate_trip_report') {
            const target =
              journeys.find((j) => j.id === action.routeId) ?? journeys[0] ?? null;
            if (target) exportSavedJourneyReport(target);
          }
        }}
      />
    </div>
  );
}
