'use client';

import * as React from 'react';
import dynamic from 'next/dynamic';
import Link from 'next/link';
import { AlertTriangle, ArrowRight, Clock, Mountain, Shield, Wind } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { RouteSwatch } from '@/components/ui/route-swatch';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { DEFAULT_RIDER_CONFIG, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvHourlyPoint,
  RouteProfileId,
  RoutedAlternative,
  RoutingSuiteResult,
  StationLookupResult,
} from '@/types/citycyclist';

const HeroPreviewMap = dynamic(
  () => import('./hero-preview-map').then((m) => m.HeroPreviewMap),
  {
    ssr: false,
    loading: () => <Skeleton className="h-[260px] w-full rounded-none lg:h-[420px]" />,
  },
);

interface CorridorPreset {
  id: CityId;
  shortName: string;
  title: string;
  origin: { lat: number; lon: number; label: string };
  destination: { lat: number; lon: number; label: string };
}

const CORRIDORS: Record<CityId, CorridorPreset> = {
  'san-francisco': {
    id: 'san-francisco',
    shortName: 'San Francisco',
    title: 'Embarcadero → Alamo Square',
    origin: { lat: 37.7955, lon: -122.3937, label: 'Embarcadero' },
    destination: { lat: 37.7763, lon: -122.4328, label: 'Alamo Square' },
  },
  delhi: {
    id: 'delhi',
    shortName: 'New Delhi',
    title: 'Connaught Place → India Gate',
    origin: { lat: 28.6315, lon: 77.2167, label: 'Connaught Place' },
    destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
  },
  bengaluru: {
    id: 'bengaluru',
    shortName: 'Bengaluru',
    title: 'Cubbon Park → Indiranagar',
    origin: { lat: 12.9763, lon: 77.5929, label: 'Cubbon Park' },
    destination: { lat: 12.9784, lon: 77.6408, label: 'Indiranagar' },
  },
};

const CORRIDOR_ORDER: CityId[] = ['san-francisco', 'delhi', 'bengaluru'];

const PROFILE_CARD_SLOTS: Array<{
  key: RouteProfileId;
  label: string;
  badge: string;
}> = [
  { key: 'fastest', label: 'Fastest', badge: 'Fastest' },
  { key: 'cleanest', label: 'Lowest Exposure', badge: 'Lowest Exposure' },
  { key: 'flattest', label: 'Flattest', badge: 'Flattest' },
  { key: 'safest', label: 'Safest', badge: 'Safest' },
];

function pickRepresentativeForSlot(
  alternatives: RoutedAlternative[],
  badge: string,
  profileKey: RouteProfileId,
): RoutedAlternative | null {
  return (
    alternatives.find((a) => a.winnerBadges.includes(badge)) ??
    alternatives.find((a) => a.matchedProfiles.includes(profileKey)) ??
    alternatives[0] ??
    null
  );
}

export function HeroRoutePreview() {
  const [cityId, setCityId] = React.useState<CityId>('san-francisco');
  const [loading, setLoading] = React.useState(true);
  const [error, setError] = React.useState<string | null>(null);
  const [fixture, setFixture] = React.useState<CityGraphFixture | null>(null);
  const [suite, setSuite] = React.useState<RoutingSuiteResult | null>(null);
  const [selectedSlot, setSelectedSlot] = React.useState<RouteProfileId>('fastest');
  const [envProv, setEnvProv] = React.useState<DataProvenance>('unknown');
  const [openAqActive, setOpenAqActive] = React.useState(false);

  const workerRef = React.useRef<RoutingWorkerClient | null>(null);
  const fixtureCacheRef = React.useRef<Map<CityId, CityGraphFixture>>(new Map());
  const telemetryCacheRef = React.useRef<
    Map<
      CityId,
      {
        hourly: EnvHourlyPoint[];
        provenance: DataProvenance;
        stations: StationLookupResult | null;
      }
    >
  >(new Map());

  React.useEffect(() => {
    workerRef.current = new RoutingWorkerClient();
    return () => {
      workerRef.current?.dispose();
      workerRef.current = null;
    };
  }, []);

  React.useEffect(() => {
    let active = true;
    async function run() {
      const client = workerRef.current;
      if (!client) return;
      setLoading(true);
      setError(null);
      const corridor = CORRIDORS[cityId];

      try {
        let cityFixture = fixtureCacheRef.current.get(cityId) ?? null;
        if (!cityFixture) {
          const gRes = await fetch(`/data/cities/${cityId}.json`, { cache: 'force-cache' });
          if (!gRes.ok) throw new Error(`City graph HTTP ${gRes.status}`);
          cityFixture = (await gRes.json()) as CityGraphFixture;
          fixtureCacheRef.current.set(cityId, cityFixture);
        }
        if (!active) return;
        setFixture(cityFixture);

        if (!client.hasCity(cityId)) {
          await client.initCity(cityId, cityFixture);
        }

        let telemetry = telemetryCacheRef.current.get(cityId) ?? null;
        if (!telemetry) {
          const [envOut, stOut] = await Promise.allSettled([
            fetch(
              `/api/environment?lat=${corridor.origin.lat}&lon=${corridor.origin.lon}&hours=24&pastDays=0`,
              { cache: 'no-store' },
            ),
            fetch(
              `/api/stations?lat=${corridor.origin.lat}&lon=${corridor.origin.lon}&radiusKm=15`,
              { cache: 'no-store' },
            ),
          ]);
          let hourly: EnvHourlyPoint[] = [];
          let provenance: DataProvenance = 'unknown';
          if (envOut.status === 'fulfilled' && envOut.value.ok) {
            const envJson = (await envOut.value.json()) as {
              hourly?: EnvHourlyPoint[];
              provenance?: DataProvenance;
            };
            hourly = envJson.hourly ?? [];
            provenance = envJson.provenance ?? 'modelled';
          }
          let stations: StationLookupResult | null = null;
          if (stOut.status === 'fulfilled' && stOut.value.ok) {
            stations = (await stOut.value.json()) as StationLookupResult;
          }
          telemetry = { hourly, provenance, stations };
          telemetryCacheRef.current.set(cityId, telemetry);
        }

        if (!active) return;
        setEnvProv(telemetry.provenance);
        setOpenAqActive(
          telemetry.stations?.status === 'available' && telemetry.stations.stations.length > 0,
        );

        const mappedProv =
          telemetry.provenance === 'modelled' || telemetry.provenance === 'cached'
            ? telemetry.provenance
            : 'unknown';

        const result = await client.computeRoutes(cityId, {
          origin: corridor.origin,
          destination: corridor.destination,
          hourly: telemetry.hourly,
          stationsResult: telemetry.stations,
          riderConfig: DEFAULT_RIDER_CONFIG,
          departureMs: Date.now(),
          envProvenance: mappedProv,
        });

        if (!active || !result) return;
        setSuite(result);
        setSelectedSlot('fastest');
      } catch (err) {
        if (!active) return;
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (active) setLoading(false);
      }
    }
    void run();
    return () => {
      active = false;
    };
  }, [cityId]);

  const slotRoutes = React.useMemo(() => {
    const alts = suite?.alternatives ?? [];
    return PROFILE_CARD_SLOTS.map((slot) => ({
      ...slot,
      alt: alts.length > 0 ? pickRepresentativeForSlot(alts, slot.badge, slot.key) : null,
    }));
  }, [suite]);

  const activeSlotObj =
    slotRoutes.find((s) => s.key === selectedSlot) ?? slotRoutes[0] ?? null;
  const activeAlt = activeSlotObj?.alt ?? null;
  const corridor = CORRIDORS[cityId];

  return (
    <div className="overflow-hidden rounded-3xl border border-[#D7E3F0] bg-surface-solid shadow-float dark:border-border">
      {/* Elevated Browser-Frame Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-subtle px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="hidden items-center gap-1.5 sm:flex" aria-hidden="true">
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/20" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/20" />
            <span className="h-2.5 w-2.5 rounded-full bg-slate-300 dark:bg-white/20" />
          </div>
          <div className="flex rounded-lg border border-border bg-surface-solid p-0.5">
            {CORRIDOR_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setCityId(id)}
                className={`min-h-[34px] rounded-sm px-3 py-1 text-xs font-medium transition-colors ${
                  cityId === id
                    ? 'bg-brand text-brand-fg'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {CORRIDORS[id].shortName}
              </button>
            ))}
          </div>
          <span className="text-xs font-medium text-muted-foreground">{corridor.title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <ProvenanceBadge provenance="cached" source="OSM Graph" />
          <ProvenanceBadge provenance={envProv} source="CAMS" />
          {openAqActive ? <ProvenanceBadge provenance="measured" source="OpenAQ" /> : null}
          <ProvenanceBadge provenance={activeAlt ? 'estimated' : 'unknown'} source="Dose & Safety" />
        </div>
      </div>

      {/* Main Split (~62/38 on desktop, stacked on mobile) */}
      <div className="grid gap-0 lg:grid-cols-12">
        <div className="relative lg:col-span-7">
          <HeroPreviewMap
            cityId={cityId}
            fixture={fixture}
            alternatives={suite?.alternatives ?? []}
            selectedAlt={activeAlt}
            center={[corridor.origin.lon, corridor.origin.lat]}
          />

          {loading ? (
            <div className="pointer-events-none absolute inset-0 flex items-end bg-surface/50 p-4">
              <div className="rounded-md border border-border bg-surface px-3 py-1.5 text-xs text-muted-foreground shadow-float">
                Computing corridor routes...
              </div>
            </div>
          ) : error ? (
            <div className="absolute inset-0 flex items-center justify-center bg-surface/90 p-4 text-center text-xs text-[var(--status-warning-fg)]">
              <AlertTriangle className="mr-2 h-4 w-4 shrink-0" aria-hidden="true" />
              <span>Preview unavailable ({error})</span>
            </div>
          ) : null}

          {suite ? (
            <div className="pointer-events-none absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-md border border-border bg-surface px-3 py-1 text-[11px] text-muted-foreground shadow-float">
              <span className="font-sans tabular-nums text-foreground">
                {suite.computeTimeMs} ms
              </span>
              <span>·</span>
              <span className="tabular-nums">{suite.paretoFrontierIds.length} Pareto-optimal</span>
            </div>
          ) : null}
        </div>

        {/* Route Cards & Live Readout */}
        <div className="flex flex-col justify-between gap-4 border-t border-border p-4 sm:p-5 lg:col-span-5 lg:border-l lg:border-t-0">
          <div className="space-y-3">
            {loading && !suite ? (
              <div className="grid grid-cols-2 gap-2">
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
                <Skeleton className="h-16 w-full" />
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {slotRoutes.map((slot) => {
                  const isSelected = slot.key === selectedSlot;
                  const alt = slot.alt;
                  const stroke = ROUTE_VISUAL_STYLES[slot.key].stroke;
                  return (
                    <button
                      key={slot.key}
                      type="button"
                      onClick={() => setSelectedSlot(slot.key)}
                      disabled={!alt}
                      style={isSelected ? { borderColor: stroke } : undefined}
                      className={`flex min-h-[58px] flex-col items-start justify-center gap-1 rounded-md border p-2.5 text-left transition-colors ${
                        isSelected
                          ? 'bg-subtle'
                          : 'border-border bg-surface hover:border-cc-border-strong hover:bg-subtle/60'
                      }`}
                    >
                      <div className="flex w-full items-center justify-between gap-1.5">
                        <RouteSwatch profileId={slot.key} labelOverride={slot.label} />
                      </div>
                      <div className="font-sans text-xs tabular-nums text-muted-foreground">
                        {alt
                          ? `${(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km · ${(
                              alt.effortSummary.totalDurationS / 60
                            ).toFixed(1)} min`
                          : 'Unavailable'}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            {activeAlt ? (
              <div className="space-y-3 rounded-md border border-border bg-subtle p-3.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-foreground">
                    {activeSlotObj?.label ?? activeAlt.route.label} Trade-Offs
                  </span>
                  {activeAlt.route.isParetoOptimal ? (
                    <Badge variant="measured" className="px-2 py-0 text-[11px]">
                      Pareto Frontier
                    </Badge>
                  ) : (
                    <Badge variant="unknown" className="px-2 py-0 text-[11px]">
                      Rank {activeAlt.paretoRank}
                    </Badge>
                  )}
                </div>

                <div className="grid grid-cols-2 gap-2 text-xs">
                  <div className="rounded-sm border border-border bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      Time / Dist
                    </div>
                    <div className="mt-1 font-sans font-semibold tabular-nums text-foreground">
                      {(activeAlt.effortSummary.totalDurationS / 60).toFixed(1)} min ·{' '}
                      {(activeAlt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Mountain className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      Ascent
                    </div>
                    <div className="mt-1 font-sans font-semibold tabular-nums text-foreground">
                      {activeAlt.effortSummary.totalAscentM.toFixed(0)} m ·{' '}
                      {activeAlt.effortSummary.climbDifficultyLabel}
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Wind className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      Est. Inhaled PM₂.₅
                    </div>
                    <div className="mt-1 font-sans font-semibold tabular-nums text-foreground">
                      {activeAlt.pollutionSummary.inhaledDoseUg !== null
                        ? `${activeAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                        : 'Unknown'}
                    </div>
                  </div>
                  <div className="rounded-sm border border-border bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Shield className="h-3.5 w-3.5" strokeWidth={1.5} aria-hidden="true" />
                      Safety Score
                    </div>
                    <div className="mt-1 font-sans font-semibold tabular-nums text-foreground">
                      {activeAlt.safetySummary.avgScore.toFixed(1)} / 100
                    </div>
                  </div>
                </div>

                {activeAlt.whySelected[0] ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    {activeAlt.whySelected[0]}
                  </p>
                ) : null}
              </div>
            ) : loading ? (
              <Skeleton className="h-44 w-full" />
            ) : null}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              Computed in-browser via Web Worker
            </span>
            <Button asChild size="sm" variant="secondary">
              <Link href={`/planner?city=${cityId}&profile=${selectedSlot}&preset=true`}>
                <span>Open in Planner</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
