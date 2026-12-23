'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowRight,
  Clock,
  Cpu,
  Mountain,
  Shield,
  Wind,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvHourlyPoint,
  RoutedAlternative,
  RoutingSuiteResult,
  StationLookupResult,
} from '@/types/citycyclist';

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

const PROFILE_CARD_SLOTS = [
  { key: 'fastest', label: 'Fastest', color: '#F97316', badge: 'Fastest' },
  { key: 'cleanest', label: 'Lowest Exposure', color: '#22C55E', badge: 'Lowest Exposure' },
  { key: 'flattest', label: 'Flattest', color: '#A855F7', badge: 'Flattest' },
  { key: 'safest', label: 'Safest', color: '#3B82F6', badge: 'Safest' },
] as const;

function pickRepresentativeForSlot(
  alternatives: RoutedAlternative[],
  badge: string,
  profileKey: string,
): RoutedAlternative | null {
  return (
    alternatives.find((a) => a.winnerBadges.includes(badge)) ??
    alternatives.find((a) => a.matchedProfiles.includes(profileKey as never)) ??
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
  const [selectedSlot, setSelectedSlot] = React.useState<string>('fastest');
  const [envProv, setEnvProv] = React.useState<DataProvenance>('modelled');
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
        setOpenAqActive(telemetry.stations?.status === 'available' && telemetry.stations.stations.length > 0);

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

  const width = 640;
  const height = 340;
  const pad = 20;

  const streetLines = React.useMemo(() => {
    if (!fixture) return [];
    const nodeMap = new Map(fixture.nodes.map((n) => [n.id, n]));
    const step = Math.max(1, Math.floor(fixture.edges.length / 1100));
    const [west, south, east, north] = fixture.meta.bbox;
    const spanX = Math.max(1e-5, east - west);
    const spanY = Math.max(1e-5, north - south);
    const proj = (lon: number, lat: number) => ({
      x: pad + ((lon - west) / spanX) * (width - pad * 2),
      y: height - pad - ((lat - south) / spanY) * (height - pad * 2),
    });
    const out: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    for (let i = 0; i < fixture.edges.length; i += step) {
      const e = fixture.edges[i]!;
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) continue;
      const p1 = proj(a.lon, a.lat);
      const p2 = proj(b.lon, b.lat);
      out.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
    return out;
  }, [fixture]);

  const projectCoord = React.useCallback(
    (lon: number, lat: number) => {
      if (!fixture) return { x: 0, y: 0 };
      const [west, south, east, north] = fixture.meta.bbox;
      const spanX = Math.max(1e-5, east - west);
      const spanY = Math.max(1e-5, north - south);
      return {
        x: pad + ((lon - west) / spanX) * (width - pad * 2),
        y: height - pad - ((lat - south) / spanY) * (height - pad * 2),
      };
    },
    [fixture],
  );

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
    <div className="overflow-hidden rounded-2xl border border-border bg-surface shadow-panel">
      {/* Top Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border bg-elevated/60 px-4 py-3 sm:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex rounded-lg border border-border bg-surface p-0.5">
            {CORRIDOR_ORDER.map((id) => (
              <button
                key={id}
                type="button"
                onClick={() => setCityId(id)}
                className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                  cityId === id
                    ? 'bg-primary text-primary-foreground'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {CORRIDORS[id].shortName}
              </button>
            ))}
          </div>
          <span className="text-xs text-muted-foreground">{corridor.title}</span>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <ProvenanceBadge provenance="cached" source="OSM Graph" />
          <ProvenanceBadge provenance={envProv} source="CAMS" />
          {openAqActive ? (
            <ProvenanceBadge provenance="measured" source="OpenAQ" />
          ) : null}
          <ProvenanceBadge provenance="estimated" source="Dose & Safety" />
        </div>
      </div>

      {/* Main Split: Vector Corridor Canvas + Trade-Off Selector */}
      <div className="grid gap-0 lg:grid-cols-12">
        {/* Vector Canvas */}
        <div className="relative bg-[#060A12] lg:col-span-7">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="h-[270px] w-full sm:h-[340px]"
            role="img"
            aria-label={`${corridor.shortName} multi-objective cycling routes`}
          >
            {/* Subtle real OSM street network */}
            <g stroke="#1C2B45" strokeWidth="0.7" strokeOpacity="0.68">
              {streetLines.map((l, idx) => (
                <line key={idx} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
              ))}
            </g>

            {/* Unselected Pareto alternatives */}
            {(suite?.alternatives ?? []).map((alt) => {
              const isSelected = activeAlt?.route.id === alt.route.id;
              if (isSelected) return null;
              const pts = alt.route.coordinates
                .map(([lon, lat]) => {
                  const p = projectCoord(lon, lat);
                  return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                })
                .join(' ');
              return (
                <polyline
                  key={alt.route.id}
                  points={pts}
                  fill="none"
                  stroke={alt.route.color}
                  strokeWidth={2.2}
                  strokeOpacity={0.48}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              );
            })}

            {/* Highlighted active route */}
            {activeAlt ? (
              <polyline
                points={activeAlt.route.coordinates
                  .map(([lon, lat]) => {
                    const p = projectCoord(lon, lat);
                    return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
                  })
                  .join(' ')}
                fill="none"
                stroke={activeSlotObj?.color ?? activeAlt.route.color}
                strokeWidth={4.5}
                strokeOpacity={0.98}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : null}

            {/* Origin & Destination pins */}
            {activeAlt?.route.waypoints.map((wp) => {
              const p = projectCoord(wp.lng, wp.lat);
              const color = wp.role === 'origin' ? '#22C55E' : '#F97316';
              return (
                <g key={wp.id}>
                  <circle cx={p.x} cy={p.y} r={8} fill={color} fillOpacity={0.22} />
                  <circle
                    cx={p.x}
                    cy={p.y}
                    r={4.8}
                    fill={color}
                    stroke="#070B14"
                    strokeWidth={1.8}
                  />
                </g>
              );
            })}
          </svg>

          {loading ? (
            <div className="absolute inset-0 flex items-center justify-center bg-[#060A12]/75 text-xs text-slate-300 backdrop-blur-[1px]">
              <Cpu className="mr-2 h-4 w-4 text-cyan-400" strokeWidth={1.5} />
              Computing Pareto routes in Web Worker
            </div>
          ) : error ? (
            <div className="absolute inset-0 flex items-center justify-center bg-[#060A12]/85 p-4 text-center text-xs text-amber-200">
              <AlertTriangle className="mr-2 h-4 w-4 shrink-0" strokeWidth={1.5} />
              <span>Preview unavailable ({error})</span>
            </div>
          ) : null}

          <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-2 rounded-lg border border-[#1F2E4A] bg-[#070B14]/90 px-3 py-1 text-[11px] text-slate-300">
            <span className="inline-flex items-center gap-1 font-mono tabular-nums">
              <Cpu className="h-3.5 w-3.5 text-cyan-400" strokeWidth={1.5} />
              {suite ? `${suite.computeTimeMs} ms` : '—'}
            </span>
            <span>·</span>
            <span className="tabular-nums">
              {suite
                ? `${suite.paretoFrontierIds.length} Pareto-optimal`
                : fixture
                  ? `${fixture.meta.nodeCount.toLocaleString()} nodes`
                  : 'Loading graph'}
            </span>
          </div>
        </div>

        {/* Route Cards & Live Readout */}
        <div className="flex flex-col justify-between gap-4 border-t border-border p-4 sm:p-5 lg:col-span-5 lg:border-l lg:border-t-0">
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2">
              {slotRoutes.map((slot) => {
                const isSelected = slot.key === selectedSlot;
                const alt = slot.alt;
                return (
                  <button
                    key={slot.key}
                    type="button"
                    onClick={() => setSelectedSlot(slot.key)}
                    disabled={!alt}
                    className={`flex flex-col items-start gap-1 rounded-xl border p-3 text-left transition-colors ${
                      isSelected
                        ? 'border-primary/60 bg-elevated'
                        : 'border-border bg-surface hover:border-cc-border-strong hover:bg-elevated/50'
                    }`}
                  >
                    <div className="flex w-full items-center justify-between gap-1.5">
                      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-foreground">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: slot.color }}
                        />
                        {slot.label}
                      </span>
                      {alt?.route.isParetoOptimal ? (
                        <span className="text-[11px] font-medium text-emerald-500">Pareto</span>
                      ) : null}
                    </div>
                    <div className="font-mono text-xs tabular-nums text-muted-foreground">
                      {alt
                        ? `${(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km · ${(
                            alt.effortSummary.totalDurationS / 60
                          ).toFixed(1)}m`
                        : '—'}
                    </div>
                  </button>
                );
              })}
            </div>

            {activeAlt ? (
              <div className="space-y-3 rounded-xl border border-border bg-elevated p-4">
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

                <div className="grid grid-cols-2 gap-2 text-xs sm:grid-cols-4 lg:grid-cols-2">
                  <div className="rounded-lg bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Clock className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Time / Dist
                    </div>
                    <div className="mt-1 font-mono font-semibold tabular-nums">
                      {(activeAlt.effortSummary.totalDurationS / 60).toFixed(1)} min ·{' '}
                      {(activeAlt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Mountain className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Ascent
                    </div>
                    <div className="mt-1 font-mono font-semibold tabular-nums">
                      {activeAlt.effortSummary.totalAscentM.toFixed(0)} m ·{' '}
                      {activeAlt.effortSummary.climbDifficultyLabel}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Wind className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Inhaled PM2.5
                    </div>
                    <div className="mt-1 font-mono font-semibold tabular-nums">
                      {activeAlt.pollutionSummary.inhaledDoseUg !== null
                        ? `${activeAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                        : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg bg-surface px-3 py-2">
                    <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                      <Shield className="h-3.5 w-3.5" strokeWidth={1.5} />
                      Safety Score
                    </div>
                    <div className="mt-1 font-mono font-semibold tabular-nums">
                      {activeAlt.safetySummary.avgScore.toFixed(1)} / 100
                    </div>
                  </div>
                </div>

                {activeAlt.whySelected[0] ? (
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    • {activeAlt.whySelected[0]}
                  </p>
                ) : null}
              </div>
            ) : null}
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              Computed client-side in Web Worker
            </span>
            <Button asChild size="sm" variant="secondary">
              <Link href={`/planner?city=${cityId}&preset=true`}>
                <span>Open in Planner</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
