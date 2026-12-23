'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Cpu,
  GitBranch,
  RefreshCw,
  RotateCcw,
  Route,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { CITY_LIST, DEFAULT_RIDER_CONFIG, ROUTE_PROFILES } from '@/lib/constants';
import { RoutingWorkerClient } from '@/lib/routing/worker-client';
import type {
  CityGraphFixture,
  CityId,
  DataProvenance,
  EnvHourlyPoint,
  ObjectiveWeights,
  RoundTripResult,
  RoutedAlternative,
  RoutingSuiteResult,
  SmartDetourResult,
} from '@/types/citycyclist';

interface DemoPair {
  origin: { lat: number; lon: number; label: string };
  destination: { lat: number; lon: number; label: string };
}

const DEMO_PAIRS: Record<CityId, DemoPair> = {
  delhi: {
    origin: { lat: 28.6315, lon: 77.2167, label: 'Connaught Place' },
    destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
  },
  'san-francisco': {
    origin: { lat: 37.7955, lon: -122.3937, label: 'Embarcadero' },
    destination: { lat: 37.7763, lon: -122.4328, label: 'Alamo Square' },
  },
  bengaluru: {
    origin: { lat: 12.9763, lon: 77.5929, label: 'Cubbon Park' },
    destination: { lat: 12.9784, lon: 77.6408, label: 'Indiranagar' },
  },
};

function CorridorSvgMap({
  fixture,
  alternatives,
  roundTripAlt,
  detourAlt,
  selectedId,
}: {
  fixture: CityGraphFixture | null;
  alternatives: RoutedAlternative[];
  roundTripAlt: RoutedAlternative | null;
  detourAlt: RoutedAlternative | null;
  selectedId: string | null;
}) {
  const width = 560;
  const height = 270;
  const pad = 16;

  const sampleEdges = React.useMemo(() => {
    if (!fixture) return [];
    const nodeMap = new Map(fixture.nodes.map((n) => [n.id, n]));
    // Render a faint subset (~900 edges) for crisp, fast SVG context
    const step = Math.max(1, Math.floor(fixture.edges.length / 900));
    const lines: Array<{ x1: number; y1: number; x2: number; y2: number }> = [];
    const [west, south, east, north] = fixture.meta.bbox;
    const spanX = Math.max(1e-5, east - west);
    const spanY = Math.max(1e-5, north - south);
    const proj = (lon: number, lat: number) => ({
      x: pad + ((lon - west) / spanX) * (width - pad * 2),
      y: height - pad - ((lat - south) / spanY) * (height - pad * 2),
    });
    for (let i = 0; i < fixture.edges.length; i += step) {
      const e = fixture.edges[i]!;
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) continue;
      const p1 = proj(a.lon, a.lat);
      const p2 = proj(b.lon, b.lat);
      lines.push({ x1: p1.x, y1: p1.y, x2: p2.x, y2: p2.y });
    }
    return lines;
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

  const toPolyline = (alt: RoutedAlternative) =>
    alt.route.coordinates
      .map(([lon, lat]) => {
        const p = projectCoord(lon, lat);
        return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
      })
      .join(' ');

  const displayAlts = roundTripAlt
    ? [roundTripAlt]
    : alternatives.slice(0, 6);

  return (
    <div className="relative overflow-hidden rounded-xl border border-border bg-[#060A12]">
      <svg
        viewBox={`0 0 ${width} ${height}`}
        className="h-[240px] w-full"
        role="img"
        aria-label="Computed multi-objective corridor routes"
      >
        {/* Faint real OSM street network context */}
        <g stroke="#1C2B45" strokeWidth="0.7" strokeOpacity="0.65">
          {sampleEdges.map((l, idx) => (
            <line key={idx} x1={l.x1} y1={l.y1} x2={l.x2} y2={l.y2} />
          ))}
        </g>

        {/* Computed Pareto route paths */}
        {displayAlts.map((alt) => {
          const isSelected = alt.route.id === selectedId || displayAlts.length === 1;
          return (
            <polyline
              key={alt.route.id}
              points={toPolyline(alt)}
              fill="none"
              stroke={alt.route.color}
              strokeWidth={isSelected ? 4 : 2.3}
              strokeOpacity={isSelected ? 0.96 : 0.65}
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          );
        })}

        {/* Detour overlay */}
        {detourAlt ? (
          <polyline
            points={toPolyline(detourAlt)}
            fill="none"
            stroke="#F43F5E"
            strokeWidth={3.2}
            strokeDasharray="6 4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        ) : null}

        {/* Origin / destination markers */}
        {displayAlts[0]?.route.waypoints.map((wp) => {
          const p = projectCoord(wp.lng, wp.lat);
          const color = wp.role === 'origin' ? '#22C55E' : '#F97316';
          return (
            <g key={wp.id}>
              <circle cx={p.x} cy={p.y} r={5.5} fill={color} stroke="#070B14" strokeWidth={2} />
            </g>
          );
        })}
      </svg>

      {!fixture ? (
        <div className="absolute inset-0 flex items-center justify-center bg-[#060A12]/80 text-xs text-muted-foreground">
          Loading real OSM street graph into Web Worker...
        </div>
      ) : (
        <div className="absolute bottom-2 left-2 rounded bg-[#070B14]/85 px-2 py-0.5 text-[10px] text-muted-foreground">
          OSM {fixture.meta.nodeCount.toLocaleString()} nodes · {fixture.meta.edgeCount.toLocaleString()} edges
        </div>
      )}
    </div>
  );
}

export function RoutingParetoSandbox() {
  const [cityId, setCityId] = React.useState<CityId>('delhi');
  const [mode, setMode] = React.useState<'p2p' | 'roundtrip'>('p2p');
  const [weights, setWeights] = React.useState<ObjectiveWeights>(ROUTE_PROFILES.balanced.weights);

  const workerRef = React.useRef<RoutingWorkerClient | null>(null);
  const fixturesRef = React.useRef<Map<CityId, CityGraphFixture>>(new Map());
  const hourlyRef = React.useRef<Map<CityId, { hourly: EnvHourlyPoint[]; provenance: DataProvenance }>>(
    new Map(),
  );

  const [activeFixture, setActiveFixture] = React.useState<CityGraphFixture | null>(null);
  const [loadingCity, setLoadingCity] = React.useState(false);
  const [computing, setComputing] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  const [suite, setSuite] = React.useState<RoutingSuiteResult | null>(null);
  const [roundTrip, setRoundTrip] = React.useState<RoundTripResult | null>(null);
  const [detour, setDetour] = React.useState<SmartDetourResult | null>(null);
  const [selectedRouteId, setSelectedRouteId] = React.useState<string | null>(null);
  const [envProv, setEnvProv] = React.useState<DataProvenance>('cached');

  React.useEffect(() => {
    workerRef.current = new RoutingWorkerClient();
    return () => {
      workerRef.current?.dispose();
      workerRef.current = null;
    };
  }, []);

  const ensureCityLoaded = React.useCallback(async (id: CityId) => {
    const client = workerRef.current;
    if (!client) return null;

    let fixture = fixturesRef.current.get(id) ?? null;
    if (!fixture) {
      const res = await fetch(`/data/cities/${id}.json`, { cache: 'force-cache' });
      if (!res.ok) throw new Error(`Failed to fetch ${id}.json (HTTP ${res.status})`);
      fixture = (await res.json()) as CityGraphFixture;
      fixturesRef.current.set(id, fixture);
    }

    if (!client.hasCity(id)) {
      await client.initCity(id, fixture);
    }

    if (!hourlyRef.current.has(id)) {
      const pair = DEMO_PAIRS[id];
      const envRes = await fetch(
        `/api/environment?lat=${pair.origin.lat}&lon=${pair.origin.lon}&hours=24&pastDays=0`,
        { cache: 'no-store' },
      );
      if (envRes.ok) {
        const envJson = (await envRes.json()) as {
          hourly?: EnvHourlyPoint[];
          provenance?: DataProvenance;
        };
        hourlyRef.current.set(id, {
          hourly: envJson.hourly ?? [],
          provenance: envJson.provenance ?? 'modelled',
        });
      } else {
        hourlyRef.current.set(id, { hourly: [], provenance: 'unknown' });
      }
    }

    return fixture;
  }, []);

  const runComputation = React.useCallback(
    async (id: CityId, currentMode: 'p2p' | 'roundtrip', currentWeights: ObjectiveWeights) => {
      const client = workerRef.current;
      if (!client) return;
      setComputing(true);
      setError(null);
      setDetour(null);

      try {
        const fixture = await ensureCityLoaded(id);
        if (!fixture) return;
        setActiveFixture(fixture);
        const envEntry = hourlyRef.current.get(id) ?? { hourly: [], provenance: 'unknown' as const };
        setEnvProv(envEntry.provenance);
        const pair = DEMO_PAIRS[id];
        const departureMs = Date.now();
        const mappedProv =
          envEntry.provenance === 'modelled' || envEntry.provenance === 'cached'
            ? envEntry.provenance
            : 'unknown';

        if (currentMode === 'roundtrip') {
          const rt = await client.computeRoundTrip(id, {
            origin: pair.origin,
            targetDistanceM: 5000,
            weights: currentWeights,
            hourly: envEntry.hourly,
            riderConfig: DEFAULT_RIDER_CONFIG,
            departureMs,
            envProvenance: mappedProv,
          });
          setRoundTrip(rt);
          setSelectedRouteId(rt.alternative?.route.id ?? null);
        } else {
          setRoundTrip(null);
          const result = await client.computeRoutes(id, {
            origin: pair.origin,
            destination: pair.destination,
            hourly: envEntry.hourly,
            riderConfig: DEFAULT_RIDER_CONFIG,
            departureMs,
            customWeights: currentWeights,
            envProvenance: mappedProv,
          });
          if (result) {
            setSuite(result);
            setSelectedRouteId((prev) =>
              prev && result.alternatives.some((a) => a.route.id === prev)
                ? prev
                : (result.alternatives[0]?.route.id ?? null),
            );
          }
        }
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setComputing(false);
        setLoadingCity(false);
      }
    },
    [ensureCityLoaded],
  );

  // Trigger initial load / city switch
  React.useEffect(() => {
    setLoadingCity(true);
    setActiveFixture(fixturesRef.current.get(cityId) ?? null);
    const timer = window.setTimeout(() => {
      void runComputation(cityId, mode, weights);
    }, 120);
    return () => window.clearTimeout(timer);
  }, [cityId, mode, weights, runComputation]);

  async function handleSimulateDetour() {
    const client = workerRef.current;
    const refAlt =
      suite?.alternatives.find((a) => a.route.id === selectedRouteId) ??
      suite?.alternatives[0];
    if (!client || !refAlt) return;
    const blockedId =
      refAlt.problematicSegment?.edgeId ?? refAlt.edgeIds[Math.floor(refAlt.edgeIds.length / 2)];
    if (!blockedId) return;

    const envEntry = hourlyRef.current.get(cityId) ?? { hourly: [], provenance: 'unknown' as const };
    const mappedProv =
      envEntry.provenance === 'modelled' || envEntry.provenance === 'cached'
        ? envEntry.provenance
        : 'unknown';

    setComputing(true);
    try {
      const res = await client.computeSmartDetour(cityId, {
        referenceAlternative: refAlt,
        blockedEdgeId: blockedId,
        hourly: envEntry.hourly,
        riderConfig: DEFAULT_RIDER_CONFIG,
        departureMs: Date.now(),
        envProvenance: mappedProv,
      });
      setDetour(res);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setComputing(false);
    }
  }

  const selectedAlt =
    mode === 'roundtrip'
      ? roundTrip?.alternative ?? null
      : (suite?.alternatives.find((a) => a.route.id === selectedRouteId) ??
          suite?.alternatives[0] ??
          null);

  const sliderKeys: Array<{ key: keyof ObjectiveWeights; label: string }> = [
    { key: 'speed', label: 'Speed' },
    { key: 'cleanAir', label: 'Clean Air' },
    { key: 'safety', label: 'Safety' },
    { key: 'lowClimbing', label: 'Low Climbing' },
    { key: 'shade', label: 'Shade' },
  ];

  return (
    <section className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold tracking-tight">
            Routing &amp; Pareto Frontier Sandbox (Module A)
          </h2>
          <p className="text-xs text-muted-foreground">
            Real Binary Min-Heap A* over cached OSM street graphs in a dedicated Web Worker with
            strict 5-objective Pareto filtering, round-trip loops, and smart detours.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <ProvenanceBadge provenance="cached" source="OSM Graph" />
          <ProvenanceBadge provenance={envProv} source="Env" />
        </div>
      </div>

      <Card>
        <CardHeader className="pb-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Route className="h-4 w-4 text-cyan-accent" />
                {DEMO_PAIRS[cityId].origin.label} → {mode === 'roundtrip' ? '5 km Loop' : DEMO_PAIRS[cityId].destination.label}
              </CardTitle>
              <CardDescription className="mt-1 flex flex-wrap items-center gap-3 text-xs">
                <span className="inline-flex items-center gap-1">
                  <Cpu className="h-3.5 w-3.5 text-cyan-accent" />
                  {computing || loadingCity
                    ? 'Computing in Web Worker...'
                    : mode === 'roundtrip' && roundTrip
                      ? `${roundTrip.computeTimeMs} ms`
                      : suite
                        ? `${suite.computeTimeMs} ms (precompute ${suite.precomputeTimeMs} ms)`
                        : 'Ready'}
                </span>
                {suite && mode === 'p2p' ? (
                  <span>
                    {suite.paretoFrontierIds.length} Pareto-optimal · {suite.dominatedIds.length}{' '}
                    dominated
                  </span>
                ) : null}
              </CardDescription>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <div className="flex rounded-lg border border-border bg-elevated p-1">
                {CITY_LIST.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setCityId(c.id)}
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
              <div className="flex rounded-lg border border-border bg-elevated p-1">
                <button
                  type="button"
                  onClick={() => setMode('p2p')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    mode === 'p2p'
                      ? 'bg-cyan-500/20 text-cyan-accent'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Point-to-Point
                </button>
                <button
                  type="button"
                  onClick={() => setMode('roundtrip')}
                  className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    mode === 'roundtrip'
                      ? 'bg-cyan-500/20 text-cyan-accent'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Round-Trip 5 km
                </button>
              </div>
              <Button
                variant="secondary"
                size="sm"
                onClick={() => void handleSimulateDetour()}
                disabled={mode === 'roundtrip' || !suite || computing}
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span>Simulate Detour Around Worst Segment</span>
              </Button>
            </div>
          </div>
        </CardHeader>

        <CardContent className="space-y-4">
          {error ? (
            <div className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/10 p-3 text-xs text-red-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          {suite?.constraintRelaxedWarning ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-200">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{suite.constraintRelaxedWarning}</span>
            </div>
          ) : null}

          {detour ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
              <span>{detour.note}</span>
              <Button variant="ghost" size="sm" onClick={() => setDetour(null)}>
                <RotateCcw className="h-3 w-3" />
                <span>Clear</span>
              </Button>
            </div>
          ) : null}

          <div className="grid gap-4 lg:grid-cols-5">
            {/* SVG Corridor Map */}
            <div className="lg:col-span-3 space-y-2">
              <CorridorSvgMap
                fixture={activeFixture}
                alternatives={suite?.alternatives ?? []}
                roundTripAlt={mode === 'roundtrip' ? (roundTrip?.alternative ?? null) : null}
                detourAlt={detour?.detourAlternative ?? null}
                selectedId={selectedRouteId}
              />
              <div className="flex flex-wrap items-center gap-3 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#F97316]" /> Fastest
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#22C55E]" /> Lowest Exposure
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#A855F7]" /> Flattest
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#3B82F6]" /> Safest
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-[#06B6D4]" /> Balanced
                </span>
                {detour?.detourAlternative ? (
                  <span className="inline-flex items-center gap-1.5 text-rose-300">
                    <span className="h-0.5 w-3 border-t-2 border-dashed border-rose-400" /> Detour
                  </span>
                ) : null}
              </div>
            </div>

            {/* Sliders */}
            <div className="lg:col-span-2 flex flex-col justify-between rounded-xl border border-border bg-elevated p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium">Custom Objective Weights</span>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => setWeights(ROUTE_PROFILES.balanced.weights)}
                  className="h-7 px-2 text-[11px]"
                >
                  <RefreshCw className="h-3 w-3" />
                  <span>Reset</span>
                </Button>
              </div>
              <div className="space-y-2.5">
                {sliderKeys.map(({ key, label }) => (
                  <div key={key} className="space-y-1">
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="text-muted-foreground">{label}</span>
                      <span className="font-mono tabular-nums text-foreground">
                        {Math.round(weights[key] * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={2}
                      value={Math.round(weights[key] * 100)}
                      onChange={(e) =>
                        setWeights((prev) => ({
                          ...prev,
                          [key]: Number(e.target.value) / 100,
                        }))
                      }
                      className="w-full accent-cyan-400"
                      aria-label={`${label} weight`}
                    />
                  </div>
                ))}
              </div>
              {selectedAlt ? (
                <div className="border-t border-border/70 pt-2.5 space-y-1">
                  <div className="text-[11px] font-medium text-cyan-accent">
                    Why selected ({selectedAlt.route.label})
                  </div>
                  <ul className="space-y-0.5 text-[11px] text-muted-foreground">
                    {selectedAlt.whySelected.slice(0, 4).map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          </div>

          {/* Alternatives & Pareto Table */}
          {mode === 'p2p' && suite && suite.alternatives.length > 0 ? (
            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-elevated text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Route / Badges</th>
                    <th className="px-3 py-2 font-medium">Pareto</th>
                    <th className="px-3 py-2 text-right font-medium">Dist</th>
                    <th className="px-3 py-2 text-right font-medium">Time</th>
                    <th className="px-3 py-2 text-right font-medium">Ascent</th>
                    <th className="px-3 py-2 text-right font-medium">PM2.5 Dose</th>
                    <th className="px-3 py-2 text-right font-medium">Safety</th>
                    <th className="px-3 py-2 text-right font-medium">Difficulty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 bg-surface">
                  {suite.alternatives.map((alt) => {
                    const isSel = alt.route.id === selectedRouteId;
                    return (
                      <tr
                        key={alt.route.id}
                        onClick={() => setSelectedRouteId(alt.route.id)}
                        className={`cursor-pointer transition-colors hover:bg-elevated/80 ${
                          isSel ? 'bg-elevated' : ''
                        }`}
                      >
                        <td className="px-3 py-2">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <span
                              className="h-2.5 w-2.5 rounded-full"
                              style={{ backgroundColor: alt.route.color }}
                            />
                            <span className="font-medium text-foreground">{alt.route.label}</span>
                            {alt.winnerBadges.map((b) => (
                              <Badge key={b} variant="default" className="px-1.5 py-0 text-[10px]">
                                {b}
                              </Badge>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2">
                          {alt.route.isParetoOptimal ? (
                            <Badge variant="measured" className="px-1.5 py-0 text-[10px]">
                              Frontier
                            </Badge>
                          ) : (
                            <Badge variant="unknown" className="px-1.5 py-0 text-[10px]">
                              Rank {alt.paretoRank}
                            </Badge>
                          )}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {(alt.effortSummary.totalDurationS / 60).toFixed(1)} min
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {alt.effortSummary.totalAscentM.toFixed(0)} m
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {alt.pollutionSummary.inhaledDoseUg !== null
                            ? `${alt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                            : '—'}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {alt.safetySummary.avgScore.toFixed(1)}
                        </td>
                        <td className="px-3 py-2 text-right font-mono tabular-nums">
                          {alt.effortSummary.difficultyScore.toFixed(1)}/10
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : null}
        </CardContent>
      </Card>
    </section>
  );
}
