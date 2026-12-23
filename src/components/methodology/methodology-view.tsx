'use client';

import * as React from 'react';
import { CheckCircle2, Loader2, RefreshCw, ShieldAlert } from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';

interface SelfCheckItem {
  id: string;
  label: string;
  endpoint: string;
  status: 'idle' | 'checking' | 'ok' | 'degraded';
  detail: string;
}

const DATA_MATRIX = [
  {
    source: 'OpenStreetMap / Overpass API',
    license: 'ODbL 1.0',
    resolution: 'Street / node / polygon',
    frequency: 'Pre-cached corridor fixtures (refreshable)',
    provenance: 'cached' as const,
  },
  {
    source: 'Open-Meteo Air Quality (CAMS)',
    license: 'CC BY 4.0',
    resolution: '~45 km global forecast grid',
    frequency: 'Hourly forecast + trailing 24 h',
    provenance: 'modelled' as const,
  },
  {
    source: 'Open-Meteo Weather Forecast',
    license: 'CC BY 4.0',
    resolution: '~9–25 km global numerical model',
    frequency: 'Hourly (temp, wind, rain, UV)',
    provenance: 'modelled' as const,
  },
  {
    source: 'Open-Meteo Elevation (GLO-90)',
    license: 'CC BY 4.0 / Copernicus',
    resolution: '~90 m DEM (0.002° grid + rolling smooth)',
    frequency: 'Static topography',
    provenance: 'modelled' as const,
  },
  {
    source: 'OpenAQ v3 Ground Stations',
    license: 'Station-specific open licenses (X-API-Key required)',
    resolution: 'Point reference / low-cost sensors',
    frequency: 'Live API (IDW bias calibration when active)',
    provenance: 'measured' as const,
  },
  {
    source: 'OpenFreeMap / CARTO Vector Tiles',
    license: 'OSM ODbL / BSD style',
    resolution: 'Vector tiles (zoom 0–18)',
    frequency: 'Continuous',
    provenance: 'cached' as const,
  },
];

const EQUATIONS = [
  {
    title: '1. Multi-Objective A* Cost & Largest-SCC Snapping (Module A)',
    formula: 'C(e) = d_e · Σ w_k · norm_k(e) · p_reuse(e),   h(n) = haversine(n, goal) · minCostPerM',
    note: 'Binary Min-Heap A* over precomputed flat edge buffers. Admissible lower bound guarantees optimal weighted paths within the largest directed strongly connected component (critical on one-way graphs like San Francisco).',
  },
  {
    title: '2. Strict 5-Objective Pareto Dominance Filter',
    formula: 'x ≺ y  ⟺  ∀i ∈ {time, dose, ascent, risk, heat}: x_i ≤ y_i  ∧  ∃j: x_j < y_j',
    note: 'Every deduplicated candidate route (Jaccard length overlap > 0.88 merged) is evaluated after full smoothing/physics/env engines. Non-dominated options form the Pareto frontier.',
  },
  {
    title: '3. 3-Layer Hybrid Pollution Model & Sensitivity Range (Module B)',
    formula: 'C_seg = C_CAMS · b_IDW_OpenAQ · m_OSM(highway, cycleway, park, dust, wind)',
    note: 'Layer 1 regional baseline (modelled, ~45 km) + Layer 2 estimated microenvironment heuristics (not an empirically validated street-level dispersion model) + Layer 3 OpenAQ v3 IDW calibration when active. The Estimated Exposure Sensitivity Range (±18% VE/biomechanics, +16% missing OpenAQ calibration, +12% cached baseline, +10% OSM heuristic) reflects transparent model assumptions — not a statistically derived confidence interval. Station-validation and formal sensitivity analysis are planned future work.',
  },
  {
    title: '4. Cycling Power & Inhaled Dose Model (Modules D & B3)',
    formula: 'P_wheel = P_grav + P_roll + P_aero + P_accel,   V_E = clamp(25·(0.25 + 0.0108·P_rider), 10, 90) L/min,   D = Σ C_i · (V_E,i/1000) · t_i',
    note: 'E-bike motor assist watts are excluded from rider power P_rider so minute ventilation reflects true human exertion. Strong tailwinds preserve signed aerodynamic drag.',
  },
  {
    title: '5. Safety Suitability Score & C3 Junction Complexity (Module C)',
    formula: 'S_i = clamp(0, 100, w_1·I + w_2·L(solarAlt) + w_3·R − w_4·H_hazards)',
    note: 'Lighting penalties intensify automatically at dusk/night (NOAA solar altitude < 6°). Missing OSM tags stay explicitly marked Unknown. Estimated suitability score — NOT a validated crash probability.',
  },
  {
    title: '6. NOAA/Spencer Solar Position & Shade Heuristic (Module E)',
    formula: 'shade = f(solarAltitude, |sin(azimuth − roadBearing)|, buildingDensityProxy, parkAdjacent)',
    note: 'Pure TypeScript solar geometry requiring zero paid APIs. Flags dusk/night transitions, urban canyon shadows, and wet-road / heat-hotspot segments.',
  },
];

export function MethodologyView() {
  const [checks, setChecks] = React.useState<SelfCheckItem[]>([
    { id: 'graph', label: 'City Graph Fixture (Delhi)', endpoint: '/api/graph?city=delhi&summary=1', status: 'idle', detail: 'Not checked yet' },
    { id: 'env', label: 'Open-Meteo CAMS & Weather', endpoint: '/api/environment?lat=28.6315&lon=77.2167&hours=12&pastDays=0', status: 'idle', detail: 'Not checked yet' },
    { id: 'stations', label: 'OpenAQ v3 Ground Stations', endpoint: '/api/stations?lat=28.6315&lon=77.2167&radiusKm=15', status: 'idle', detail: 'Not checked yet' },
    { id: 'ai', label: 'AI Assistant Backend Mode', endpoint: '/api/ai/assistant', status: 'idle', detail: 'Not checked yet' },
  ]);
  const [running, setRunning] = React.useState(false);

  const runSelfCheck = React.useCallback(async () => {
    setRunning(true);
    setChecks((prev) => prev.map((c) => ({ ...c, status: 'checking', detail: 'Checking...' })));

    const results = await Promise.all(
      checks.map(async (item): Promise<SelfCheckItem> => {
        try {
          const res = await fetch(item.endpoint, { cache: 'no-store' });
          if (!res.ok) {
            return { ...item, status: 'degraded', detail: `HTTP ${res.status}` };
          }
          const json = (await res.json()) as Record<string, unknown>;
          if (item.id === 'graph') {
            const meta = json.meta as { nodeCount?: number; edgeCount?: number } | undefined;
            return {
              ...item,
              status: 'ok',
              detail: `HTTP 200 · ${meta?.nodeCount ?? '?'} nodes · ${meta?.edgeCount ?? '?'} edges`,
            };
          }
          if (item.id === 'env') {
            return {
              ...item,
              status: 'ok',
              detail: `HTTP 200 · provenance=${String(json.provenance ?? 'unknown')}`,
            };
          }
          if (item.id === 'stations') {
            const count = Array.isArray(json.stations) ? json.stations.length : 0;
            return {
              ...item,
              status: json.status === 'available' ? 'ok' : 'degraded',
              detail:
                json.status === 'available'
                  ? `HTTP 200 · ${count} live measured station(s)`
                  : `[${String(json.statusCode ?? 'unavailable')}] ${String(json.reason ?? 'CAMS modelled fallback active')}`,
            };
          }
          return {
            ...item,
            status: 'ok',
            detail: String(json.modeLabel ?? 'Ready'),
          };
        } catch (err) {
          return {
            ...item,
            status: 'degraded',
            detail: err instanceof Error ? err.message : 'Request failed',
          };
        }
      }),
    );

    setChecks(results);
    setRunning(false);
  }, [checks]);

  return (
    <div className="mx-auto w-full max-w-[1200px] space-y-6 px-4 py-6 sm:px-6">
      <div className="space-y-1.5">
        <p className="text-[11px] font-semibold uppercase tracking-wider text-cc-accent">
          Page 7 · Methodology &amp; Data Transparency
        </p>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">
          Scientific Model, Provenance &amp; Known Limitations
        </h1>
        <p className="max-w-3xl text-sm text-muted-foreground">
          CityCyclist separates measured sensor readings, numerical atmospheric/elevation models,
          osm-derived estimates, cached snapshots, and missing tags so riders and judges can audit
          every output honestly.
        </p>
      </div>

      {/* Interactive System Self-Check */}
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-3 pb-3">
          <div>
            <CardTitle className="text-base">Live System Self-Check</CardTitle>
            <CardDescription className="text-xs">
              Verify real backend endpoints, provenance status, and AI assistant mode without
              exposing any server-side secrets.
            </CardDescription>
          </div>
          <Button size="sm" onClick={() => void runSelfCheck()} disabled={running}>
            {running ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                <span>Checking...</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Run Self-Check</span>
              </>
            )}
          </Button>
        </CardHeader>
        <CardContent className="grid gap-2.5 sm:grid-cols-2">
          {checks.map((c) => (
            <div
              key={c.id}
              className="flex items-start justify-between gap-2 rounded-xl border border-border bg-elevated p-3 text-xs"
            >
              <div className="min-w-0">
                <div className="font-medium text-foreground">{c.label}</div>
                <div className="mt-0.5 truncate font-mono text-[10px] text-muted-foreground">
                  {c.detail}
                </div>
              </div>
              {c.status === 'ok' ? (
                <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
              ) : c.status === 'degraded' ? (
                <ShieldAlert className="h-4 w-4 shrink-0 text-amber-400" />
              ) : c.status === 'checking' ? (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin text-cc-accent" />
              ) : (
                <Badge variant="outline" className="text-[10px]">
                  Idle
                </Badge>
              )}
            </div>
          ))}
        </CardContent>
      </Card>

      {/* Dataset & API Matrix */}
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Dataset &amp; API Matrix</CardTitle>
        </CardHeader>
        <CardContent className="overflow-x-auto p-0">
          <table className="w-full min-w-[680px] text-left text-xs">
            <thead className="border-y border-border bg-elevated text-[11px] text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Source</th>
                <th className="px-4 py-2.5 font-medium">License / Terms</th>
                <th className="px-4 py-2.5 font-medium">Spatial Resolution</th>
                <th className="px-4 py-2.5 font-medium">Update Frequency</th>
                <th className="px-4 py-2.5 font-medium">Provenance</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border/70">
              {DATA_MATRIX.map((row) => (
                <tr key={row.source}>
                  <td className="px-4 py-2.5 font-medium text-foreground">{row.source}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{row.license}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{row.resolution}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{row.frequency}</td>
                  <td className="px-4 py-2.5">
                    <ProvenanceBadge provenance={row.provenance} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </CardContent>
      </Card>

      {/* Mathematical Equations & Assumptions */}
      <div className="grid gap-4 md:grid-cols-2">
        {EQUATIONS.map((eq) => (
          <Card key={eq.title}>
            <CardHeader className="pb-2">
              <CardTitle className="text-sm">{eq.title}</CardTitle>
            </CardHeader>
            <CardContent className="space-y-2">
              <div className="overflow-x-auto rounded-lg border border-border bg-elevated px-3 py-2 font-mono text-[11px] text-cc-accent">
                {eq.formula}
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{eq.note}</p>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Limitations & Disclaimers */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">Known Limitations &amp; Disclaimers</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <strong className="text-foreground">Not medical advice:</strong> Lower estimated
              inhaled PM2.5 dose does not guarantee specific health or medical outcomes.
            </li>
            <li>
              <strong className="text-foreground">CAMS resolution (~45 km):</strong> Regional air
              quality forecasts cannot resolve street-canyon plumes without dense local reference
              monitors.
            </li>
            <li>
              <strong className="text-foreground">OSM tag completeness varies:</strong> Unmapped
              street lighting, surface quality, or bike lanes are explicitly labelled{' '}
              <code>Unknown</code> and never fabricated as safe or lit.
            </li>
            <li>
              <strong className="text-foreground">GLO-90 elevation smoothing:</strong> ~90 m DEM
              samples deduplicated on a 0.002° grid blur short ramps, bridges, and underpasses.
            </li>
            <li>
              <strong className="text-foreground">OpenAQ v3 authentication:</strong> Requires a
              server-side <code>OPENAQ_API_KEY</code> sent via <code>X-API-Key</code>. Missing
              keys (<code>unconfigured</code>), <code>auth_error</code>, <code>rate_limited</code>
              , <code>upstream_error</code>, and <code>ok_empty</code> are separated explicitly
              and fall back to CAMS modelled forecasts.
            </li>
            <li>
              <strong className="text-foreground">CPCB sub-index vs Forecast indicator:</strong>{' '}
              The official Observed CPCB PM2.5 sub-index requires 24-hour measured station readings
              with at least 16 valid hours and returns <code>null</code> otherwise; hourly CAMS
              outputs render solely as a <em>Proxy — not official CPCB AQI</em> indicator.
            </li>
            <li>
              <strong className="text-foreground">Hard access &amp; dismount rules:</strong>{' '}
              <code>bicycle=no</code>, <code>access=private/no</code> (without bicycle permission),
              unpermitted <code>footway/pedestrian</code>, and <code>construction/closed</code> ways
              are excluded before Tarjan SCC &amp; snapping. Bundled city fixtures omit raw{' '}
              <code>bicycle</code>/<code>foot</code>/<code>construction</code> tags until rebuilt
              with <code>npm.cmd run data:build</code>.
            </li>
            <li>
              <strong className="text-foreground">Modelled/estimated ≠ sensor readings:</strong>{' '}
              Microenvironment multipliers, safety suitability scores, and shade proxies are
              transparent heuristics, not direct telemetry or validated crash probabilities.
            </li>
            <li>
              <strong className="text-foreground">Low-Arterial-Preference vs noise/traffic:</strong>{' '}
              The Low-Arterial-Preference profile uses OSM <code>highway=*</code> road classes and
              does not measure real-time traffic volume or decibel noise.
            </li>
            <li>
              <strong className="text-foreground">Unknown road surfaces &amp; effort:</strong>{' '}
              Untagged OSM surfaces default to smooth paved (<code>C_rr</code>) with explicit{' '}
              <code>Surface-Data Confidence</code> reporting; unmapped rough segments may shift
              effort scores and rankings.
            </li>
          </ul>
        </CardContent>
      </Card>

      {/* Licensing & AI-Assistance Disclosure */}
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="text-base">
            Credits, Licensing &amp; UrbanForge AI-Assistance Disclosure
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs text-muted-foreground">
          <p>
            Map data © <strong className="text-foreground">OpenStreetMap contributors</strong>{' '}
            (ODbL 1.0). Vector basemap styles via OpenFreeMap / CARTO. Atmospheric, weather, and
            GLO-90 elevation models via <strong className="text-foreground">Open-Meteo</strong>{' '}
            (CC BY 4.0). Ground air quality observations via{' '}
            <strong className="text-foreground">OpenAQ v3</strong>. Mapping rendered with{' '}
            <strong className="text-foreground">MapLibre GL JS</strong> and spatial analysis with{' '}
            <strong className="text-foreground">Turf.js</strong>.
          </p>
          <p>
            <strong className="text-foreground">AI-Assistance Disclosure (UrbanForge Hackathon):</strong>{' '}
            AI coding assistants were used during prototyping, TypeScript architecture scaffolding,
            engine verification tests, and documentation drafting. All routing math, physics
            formulas, OSM corridor parsing, API routes, and provenance guarantees were reviewed and
            verified via automated TypeScript strict checks and Vitest unit tests. The in-app AI
            Assistant runs strictly in grounded tool-calling mode (or zero-key local deterministic
            mode) and never fabricates telemetry.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}
