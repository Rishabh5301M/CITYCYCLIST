'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, ChevronDown } from 'lucide-react';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Surface } from '@/components/ui/surface';

const TOC_ITEMS = [
  { id: 'overview', label: 'Overview' },
  { id: 'data-sources', label: 'Data Sources' },
  { id: 'routing', label: 'Routing' },
  { id: 'pareto', label: 'Pareto Filter' },
  { id: 'pollution', label: 'Pollution & Exposure' },
  { id: 'effort', label: 'Effort & Biomechanics' },
  { id: 'safety', label: 'Safety & Infrastructure' },
  { id: 'thermal', label: 'Shade & Thermal' },
  { id: 'limitations', label: 'Known Limitations' },
  { id: 'credits', label: 'Credits & Help' },
] as const;

const DATA_MATRIX = [
  {
    source: 'OpenStreetMap / Overpass API',
    license: 'ODbL 1.0',
    resolution: 'Street / node / polygon',
    freshness: 'Pre-cached corridor fixtures (refreshable)',
    limitation: 'Lighting, surface, and access tags vary by city',
    provenance: 'cached' as const,
  },
  {
    source: 'Open-Meteo Air Quality (CAMS)',
    license: 'CC BY 4.0',
    resolution: '~45 km global forecast grid',
    freshness: 'Hourly forecast + trailing 24 h',
    limitation: 'Regional forecast; cannot see street-canyon plumes alone',
    provenance: 'modelled' as const,
  },
  {
    source: 'Open-Meteo Weather Forecast',
    license: 'CC BY 4.0',
    resolution: '~9–25 km global numerical model',
    freshness: 'Hourly (temp, wind, rain, UV)',
    limitation: 'Regional model; microclimates vary along streets',
    provenance: 'modelled' as const,
  },
  {
    source: 'Open-Meteo Elevation (GLO-90)',
    license: 'CC BY 4.0 / Copernicus',
    resolution: '~90 m DEM (0.002° grid + smoothing)',
    freshness: 'Static topography',
    limitation: 'Blurs short ramps, bridges, and underpasses',
    provenance: 'modelled' as const,
  },
  {
    source: 'OpenAQ v3 Ground Stations',
    license: 'Station-specific open licenses',
    resolution: 'Point reference / low-cost sensors',
    freshness: 'Live API (X-API-Key required)',
    limitation: 'Falls back to CAMS modelled data if key unset or unavailable',
    provenance: 'measured' as const,
  },
  {
    source: 'OpenFreeMap / CARTO Vector Tiles',
    license: 'OSM ODbL / BSD style',
    resolution: 'Vector tiles (zoom 0–18)',
    freshness: 'Continuous',
    limitation: 'External basemap style; fallback style configured',
    provenance: 'cached' as const,
  },
];

interface ModelDoc {
  id: string;
  heading: string;
  summary: string;
  formula: string;
  variables: string;
  sources: string;
  assumptions: string;
  limitations: string;
}

const MODELS: ModelDoc[] = [
  {
    id: 'routing',
    heading: 'Multi-Objective Routing & Hard Access Rules',
    summary:
      'Finds optimal weighted cycling paths across one-way street graphs while excluding closed, private, or unpermitted ways before search begins.',
    formula:
      'C(e) = d_e · Σ w_k · norm_k(e) · p_reuse(e),   h(n) = haversine(n, goal) · minCostPerM',
    variables:
      'd_e = edge length (m); w_k = normalized objective weights; norm_k(e) = normalized edge cost per objective; p_reuse(e) = diversity penalty for alternative paths; h(n) = admissible lower-bound heuristic.',
    sources: 'OpenStreetMap corridor fixtures indexed inside the browser Web Worker.',
    assumptions:
      'Snapping restricts origin and destination to the largest directed strongly connected component so one-way networks always stay mutually reachable.',
    limitations:
      'Bundled legacy fixtures omit raw bicycle, foot, and construction tags until rebuilt with npm.cmd run data:build.',
  },
  {
    id: 'pareto',
    heading: '5-Objective Pareto Dominance Filter',
    summary:
      'Keeps only routes that are not strictly outperformed on every objective simultaneously, so every card shown in comparisons represents a genuine trade-off.',
    formula:
      'x ≺ y  ⟺  ∀i ∈ {time, dose, ascent, risk, heat}: x_i ≤ y_i  ∧  ∃j: x_j < y_j',
    variables:
      'time = travel duration (s); dose = estimated inhaled PM₂.₅ (µg); ascent = smoothed elevation gain (m); risk = 100 − safety score; heat = thermal exposure.',
    sources: 'Derived from the post-processed outputs of the effort, pollution, safety, and thermal engines.',
    assumptions:
      'Near-duplicate candidates with Jaccard length overlap above 0.88 are merged before Pareto ranking.',
    limitations:
      'When PM₂.₅ readings are unavailable, pollution objectives are skipped rather than coerced to zero.',
  },
  {
    id: 'pollution',
    heading: '3-Layer Hybrid Pollution & Exposure Model',
    summary:
      'Combines a regional forecast baseline with street-context heuristics and optional live OpenAQ station calibration, then multiplies by estimated breathing rate.',
    formula:
      'C_seg = C_CAMS · b_IDW_OpenAQ · m_OSM(highway, cycleway, park, dust, wind),   D = Σ C_i · (V_E,i / 1000) · t_i',
    variables:
      'C_CAMS = regional hourly PM₂.₅ (µg/m³); b_IDW_OpenAQ = inverse-distance-weighted residual factor when authenticated fresh stations exist; m_OSM = heuristic microenvironment multiplier; V_E = minute ventilation (L/min); t_i = segment duration (min).',
    sources: 'Open-Meteo CAMS (~45 km grid), OpenStreetMap road/park context, OpenAQ v3 (when live key is configured).',
    assumptions:
      'Output A (official 24 h observed CPCB PM₂.₅ sub-index) requires at least 16 valid hourly station measurements and returns Unknown/null otherwise. Output B (hourly CAMS Forecast Indicator) is explicitly labelled as a proxy — not official CPCB AQI. The Estimated Exposure Sensitivity Range (±18% ventilation/biomechanics, +16% missing OpenAQ calibration, +12% cached baseline, +10% OSM heuristic) reflects transparent model assumptions, not a statistically derived confidence interval.',
    limitations:
      'Multipliers are estimated microenvironment heuristics, not an empirically validated street-level dispersion model. Station-validation studies and formal sensitivity analysis are planned future work.',
  },
  {
    id: 'effort',
    heading: 'Cycling Biomechanics & Surface Confidence',
    summary:
      'Models wheel power, rider exertion, and climb difficulty separately from how much of the route actually has mapped OSM surface tags.',
    formula:
      'P_wheel = P_grav + P_roll + P_aero + P_accel,   V_E = clamp(25 · (0.25 + 0.0108 · P_rider), 10, 90) L/min',
    variables:
      'P_grav = gravity climb power; P_roll = rolling resistance using C_rr; P_aero = signed aerodynamic drag (tailwinds supported); P_accel = stop/start power; P_rider = human watts excluding e-bike motor assist.',
    sources: 'Open-Meteo GLO-90 elevation (distance-weighted smoothing), OSM surface tags, and rider/bike presets.',
    assumptions:
      'Untagged road surfaces fall back to a default smooth-paved rolling resistance coefficient (C_rr), separated explicitly from the route’s Surface-Data Confidence (% known surface distance).',
    limitations:
      'Unmapped rough or unpaved segments can shift estimated effort and route rankings.',
  },
  {
    id: 'safety',
    heading: 'Safety Suitability & Junction Complexity',
    summary:
      'Scores street suitability from mapped bike infrastructure, lighting at the rider’s solar elevation, road class, and junction complexity without guessing missing tags.',
    formula:
      'S_i = clamp(0, 100, w_1 · I + w_2 · L(solarAlt) + w_3 · R − w_4 · H_hazards)',
    variables:
      'I = separated/painted/shared cycling infrastructure; L = lighting score weighted more heavily below 6° solar altitude; R = road class, speed, and surface quality; H = stairs, restrictions, and active hazard reports.',
    sources: 'OpenStreetMap road, cycleway, lighting, and junction topology plus user-submitted hazard reports.',
    assumptions:
      'The Low-Arterial-Preference profile uses OSM highway=* road classes rather than measured traffic volume or decibel noise.',
    limitations:
      'Estimated route suitability score — not a validated crash probability. Missing OSM tags stay labelled Unknown.',
  },
  {
    id: 'thermal',
    heading: 'Solar Position, Heat & Shade Heuristic',
    summary:
      'Computes sun angle and azimuth in pure TypeScript to estimate street canyon shadows, dusk transitions, heat stress, and wet-road braking risk.',
    formula:
      'shade = f(solarAltitude, |sin(azimuth − roadBearing)|, buildingDensityProxy, parkAdjacent)',
    variables:
      'solarAltitude / azimuth = NOAA/Spencer solar angles (deg); roadBearing = edge compass bearing; buildingDensityProxy = OSM building footprint density; parkAdjacent = adjacent greenway/park flag.',
    sources: 'Open-Meteo hourly weather (temp, feels-like, wind, precipitation, UV) and OSM building/park geometry.',
    assumptions:
      'When precipitation or apparent temperature inputs are missing or non-finite, heat stress and wet-road risk return Unknown instead of defaulting to Low or dry.',
    limitations:
      'OSM building heights and tree-canopy polygons are incomplete in many corridors; shade estimates carry low confidence when height tags are absent.',
  },
];

export function MethodologyView() {
  const [jumpTarget, setJumpTarget] = React.useState<string>('overview');

  const handleJump = (id: string) => {
    setJumpTarget(id);
    const el = document.getElementById(id);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] px-4 py-6 sm:px-6 lg:px-8">
      <div className="flex flex-col gap-6 lg:flex-row lg:items-start lg:gap-10">
        {/* Sticky left index on desktop */}
        <aside
          aria-label="Methodology sections"
          className="hidden w-[240px] shrink-0 lg:sticky lg:top-20 lg:block lg:self-start"
        >
          <div className="space-y-1">
            <div className="px-2.5 pb-2 text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">
              Contents
            </div>
            {TOC_ITEMS.map((item) => (
              <a
                key={item.id}
                href={`#${item.id}`}
                onClick={(e) => {
                  e.preventDefault();
                  handleJump(item.id);
                }}
                className={`block rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                  jumpTarget === item.id
                    ? 'bg-[var(--brand-soft)] text-[var(--brand-primary)]'
                    : 'text-muted-foreground hover:bg-subtle hover:text-foreground'
                }`}
              >
                {item.label}
              </a>
            ))}
          </div>
        </aside>

        {/* Main readable documentation column */}
        <main className="min-w-0 flex-1 space-y-8 lg:max-w-[74ch]">
          {/* Header */}
          <header className="space-y-2">
            <p className="text-xs font-medium text-muted-foreground">
              Methodology &amp; Data Transparency
            </p>
            <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
              Scientific Model, Provenance &amp; Known Limitations
            </h1>
            <p className="text-sm leading-relaxed text-muted-foreground">
              CityCyclist separates measured sensor readings, numerical atmospheric and elevation
              models, street-context estimates, cached snapshots, and missing tags so riders can
              audit every number honestly.
            </p>
          </header>

          {/* Mobile/tablet jump select */}
          <div className="lg:hidden">
            <label className="block space-y-1">
              <span className="text-[11px] font-medium text-muted-foreground">
                Jump to section
              </span>
              <select
                value={jumpTarget}
                onChange={(e) => handleJump(e.target.value)}
                className="h-11 w-full rounded-md border border-border bg-surface px-3 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {TOC_ITEMS.map((item) => (
                  <option key={item.id} value={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {/* Link to moved Engine Diagnostics */}
          <Surface
            variant="inset"
            padding="sm"
            className="flex flex-wrap items-center justify-between gap-2 text-xs"
          >
            <span className="text-muted-foreground">
              Looking for live API, OpenAQ auth, graph tag, or cache status?
            </span>
            <Link
              href="/diagnostics"
              className="inline-flex items-center gap-1 font-medium text-[var(--brand-primary)] hover:underline"
            >
              <span>Open Engine Diagnostics</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Surface>

          {/* OVERVIEW */}
          <section id="overview" className="scroll-mt-20 space-y-4">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              How CityCyclist works
            </h2>
            <p className="text-sm leading-relaxed text-muted-foreground">
              Five cooperating engines evaluate every candidate street segment independently so an
              outage in one feed degrades gracefully without breaking routing.
            </p>

            {/* Lightweight HTML/SVG architecture flow */}
            <Surface variant="flat" padding="md" className="space-y-3">
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-5">
                {[
                  { step: '1', title: 'Inputs', desc: 'OSM graph, CAMS, weather, OpenAQ' },
                  { step: '2', title: 'Engines', desc: 'Effort, exposure, safety, shade' },
                  { step: '3', title: 'Routing', desc: 'Hard access & multi-objective A*' },
                  { step: '4', title: 'Filter', desc: '5-objective Pareto ranking' },
                  { step: '5', title: 'Explain', desc: 'Provenance & Unknown tags' },
                ].map((node) => (
                  <div
                    key={node.step}
                    className="rounded-md border border-border bg-subtle p-2.5 text-center"
                  >
                    <div className="font-sans text-[11px] font-semibold text-sky-accent tabular-nums">
                      {node.step}
                    </div>
                    <div className="mt-0.5 text-xs font-semibold text-foreground">{node.title}</div>
                    <div className="mt-0.5 text-[11px] leading-snug text-muted-foreground">
                      {node.desc}
                    </div>
                  </div>
                ))}
              </div>
            </Surface>
          </section>

          {/* DATA SOURCES */}
          <section id="data-sources" className="scroll-mt-20 space-y-4">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Data Sources &amp; Provenance
            </h2>

            {/* Desktop table */}
            <Surface variant="flat" padding="none" className="hidden overflow-hidden md:block">
              <table className="w-full text-left text-xs">
                <thead className="border-b border-border bg-subtle text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3.5 py-2.5 font-medium">Dataset</th>
                    <th className="px-3.5 py-2.5 font-medium">License</th>
                    <th className="px-3.5 py-2.5 font-medium">Resolution</th>
                    <th className="px-3.5 py-2.5 font-medium">Freshness</th>
                    <th className="px-3.5 py-2.5 font-medium">Limitations</th>
                    <th className="px-3.5 py-2.5 font-medium">Provenance</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {DATA_MATRIX.map((row) => (
                    <tr key={row.source}>
                      <td className="px-3.5 py-2.5 font-medium text-foreground">{row.source}</td>
                      <td className="px-3.5 py-2.5 text-muted-foreground">{row.license}</td>
                      <td className="px-3.5 py-2.5 text-muted-foreground">{row.resolution}</td>
                      <td className="px-3.5 py-2.5 text-muted-foreground">{row.freshness}</td>
                      <td className="px-3.5 py-2.5 text-muted-foreground">{row.limitation}</td>
                      <td className="px-3.5 py-2.5">
                        <ProvenanceBadge provenance={row.provenance} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </Surface>

            {/* Mobile stacked cards */}
            <div className="space-y-3 md:hidden">
              {DATA_MATRIX.map((row) => (
                <Surface key={row.source} variant="flat" padding="md" className="space-y-2 text-xs">
                  <div className="flex items-start justify-between gap-2">
                    <h3 className="font-semibold text-foreground">{row.source}</h3>
                    <ProvenanceBadge provenance={row.provenance} />
                  </div>
                  <dl className="grid grid-cols-1 gap-1.5 text-[11px]">
                    <div>
                      <dt className="text-muted-foreground">License</dt>
                      <dd className="font-medium text-foreground">{row.license}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Resolution</dt>
                      <dd className="text-foreground">{row.resolution}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Freshness</dt>
                      <dd className="text-foreground">{row.freshness}</dd>
                    </div>
                    <div>
                      <dt className="text-muted-foreground">Limitations</dt>
                      <dd className="text-muted-foreground">{row.limitation}</dd>
                    </div>
                  </dl>
                </Surface>
              ))}
            </div>
          </section>

          {/* 6 EXPANDABLE MODEL ACCORDIONS */}
          <section className="space-y-3">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Model Equations &amp; Assumptions
            </h2>
            <p className="text-xs text-muted-foreground">
              Each section summarizes the approach in plain language. Expand to inspect equations,
              variables, sources, and limitations.
            </p>

            <div className="space-y-3">
              {MODELS.map((m) => (
                <details
                  key={m.id}
                  id={m.id}
                  className="group scroll-mt-20 rounded-2xl border border-border bg-surface-solid shadow-sm"
                >
                  <summary className="flex cursor-pointer list-none items-start justify-between gap-3 p-4 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
                    <div className="space-y-1">
                      <h3 className="text-sm font-semibold text-foreground">{m.heading}</h3>
                      <p className="text-xs leading-relaxed text-muted-foreground">{m.summary}</p>
                    </div>
                    <ChevronDown className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
                  </summary>

                  <div className="space-y-3 border-t border-border px-4 pb-4 pt-3 text-xs">
                    <div className="overflow-x-auto rounded-md border border-border bg-subtle px-3 py-2.5 font-mono text-xs text-foreground">
                      {m.formula}
                    </div>
                    <dl className="space-y-2 leading-relaxed">
                      <div>
                        <dt className="font-semibold text-foreground">Variables</dt>
                        <dd className="text-muted-foreground">{m.variables}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">Data sources</dt>
                        <dd className="text-muted-foreground">{m.sources}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">Assumptions</dt>
                        <dd className="text-muted-foreground">{m.assumptions}</dd>
                      </div>
                      <div>
                        <dt className="font-semibold text-foreground">Limitations</dt>
                        <dd className="text-muted-foreground">{m.limitations}</dd>
                      </div>
                    </dl>
                  </div>
                </details>
              ))}
            </div>
          </section>

          {/* KNOWN LIMITATIONS (VISIBLE BY DEFAULT) */}
          <section id="limitations" className="scroll-mt-20 space-y-3">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Known Limitations
            </h2>
            <Surface variant="flat" padding="md">
              <ul className="list-disc space-y-2 pl-5 text-xs leading-relaxed text-muted-foreground">
                <li>
                  <strong className="text-foreground">Not medical advice:</strong> Lower estimated
                  inhaled PM₂.₅ dose does not guarantee specific health or medical outcomes.
                </li>
                <li>
                  <strong className="text-foreground">CAMS resolution (~45 km):</strong> Regional
                  air-quality forecasts cannot resolve street-canyon plumes without dense local
                  reference monitors.
                </li>
                <li>
                  <strong className="text-foreground">OSM tag completeness varies:</strong>{' '}
                  Unmapped street lighting, surface quality, or bike lanes stay explicitly labelled{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">Unknown</code> and
                  are never assumed safe or lit.
                </li>
                <li>
                  <strong className="text-foreground">GLO-90 elevation smoothing:</strong> ~90 m DEM
                  samples deduplicated on a 0.002° grid blur short ramps, bridges, and underpasses.
                </li>
                <li>
                  <strong className="text-foreground">OpenAQ v3 authentication:</strong> Requires a
                  server-side{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">
                    OPENAQ_API_KEY
                  </code>{' '}
                  sent via{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">X-API-Key</code>.
                  Missing keys, auth failures, rate limits, upstream errors, and empty radii are
                  reported explicitly and fall back to CAMS modelled forecasts.
                </li>
                <li>
                  <strong className="text-foreground">Modelled / estimated ≠ measured:</strong>{' '}
                  Microenvironment multipliers, safety suitability scores, and shade proxies are
                  transparent heuristics, not direct telemetry or validated crash probabilities.
                </li>
                <li>
                  <strong className="text-foreground">Legacy fixture tags:</strong> Bundled city
                  JSON fixtures omit raw{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">bicycle</code>,{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">foot</code>, and{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">
                    construction
                  </code>{' '}
                  tags until rebuilt with{' '}
                  <code className="rounded bg-subtle px-1 py-0.5 text-foreground">
                    npm.cmd run data:build
                  </code>
                  .
                </li>
              </ul>
            </Surface>
          </section>

          {/* CREDITS & DISCLOSURE */}
          <section id="credits" className="scroll-mt-20 space-y-3">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Credits &amp; Licensing
            </h2>
            <Surface variant="flat" padding="md" className="space-y-3 text-xs leading-relaxed text-muted-foreground">
              <p>
                Map data © <strong className="text-foreground">OpenStreetMap contributors</strong>{' '}
                (ODbL 1.0). Vector basemap styles via OpenFreeMap and CARTO. Weather, air quality,
                and GLO-90 elevation models via{' '}
                <strong className="text-foreground">Open-Meteo</strong> (CC BY 4.0). Ground station
                observations via <strong className="text-foreground">OpenAQ v3</strong>. Mapping
                rendered with <strong className="text-foreground">MapLibre GL JS</strong> and
                spatial analysis with <strong className="text-foreground">Turf.js</strong>.
              </p>
              <p>
                <strong className="text-foreground">
                  AI-Assistance Disclosure (UrbanForge Hackathon):
                </strong>{' '}
                AI coding assistants were used during prototyping, TypeScript architecture
                scaffolding, engine verification tests, and documentation drafting. All routing
                math, physics formulas, OSM corridor parsing, API routes, and provenance guarantees
                were reviewed and verified via strict TypeScript checks and Vitest unit tests. The
                in-app AI Assistant runs strictly in grounded tool-calling mode (or zero-key local
                deterministic mode) and never fabricates telemetry.
              </p>
            </Surface>
          </section>

          {/* HELP & QUICK GUIDE */}
          <section id="help" className="scroll-mt-20 space-y-3 pb-8">
            <h2 className="text-xl font-semibold tracking-tight text-foreground">
              Quick-Start Help
            </h2>
            <Surface variant="flat" padding="md" className="space-y-4 text-xs leading-relaxed text-muted-foreground">
              <ul className="list-disc space-y-1.5 pl-5">
                <li>
                  <strong className="text-foreground">Objective sliders:</strong> Open{' '}
                  <em>Preferences</em> in the planner to trade off speed, lower estimated exposure,
                  flatness, safety, surface quality, low-arterial streets, and shade.
                </li>
                <li>
                  <strong className="text-foreground">Pareto scatter plot:</strong> On{' '}
                  <Link href="/compare" className="text-[var(--brand-primary)] hover:underline">
                    /compare
                  </Link>
                  , click any dot on the Pareto Explorer chart to highlight that route and inspect
                  its deltas.
                </li>
                <li>
                  <strong className="text-foreground">Segment inspection:</strong> Click or hover
                  along any computed route on the map to inspect grade, surface, safety score, and
                  estimated exposure for individual segments.
                </li>
                <li>
                  <strong className="text-foreground">Exports:</strong> Export any saved or active
                  route as GPX, GeoJSON, or a printable summary report from{' '}
                  <Link href="/saved" className="text-[var(--brand-primary)] hover:underline">
                    /saved
                  </Link>{' '}
                  using the ⋯ menu.
                </li>
              </ul>

              <div className="flex flex-wrap gap-2">
                <Link
                  href="/planner?city=delhi&preset=true"
                  className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-subtle px-3 text-xs font-medium text-foreground hover:border-cc-border-strong"
                >
                  Try New Delhi corridor →
                </Link>
                <Link
                  href="/planner?city=san-francisco&preset=true"
                  className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-subtle px-3 text-xs font-medium text-foreground hover:border-cc-border-strong"
                >
                  Try San Francisco corridor →
                </Link>
                <Link
                  href="/planner?city=bengaluru&preset=true"
                  className="inline-flex min-h-[36px] items-center rounded-full border border-border bg-subtle px-3 text-xs font-medium text-foreground hover:border-cc-border-strong"
                >
                  Try Bengaluru corridor →
                </Link>
              </div>

              <div className="rounded-md border border-border bg-subtle px-3 py-2 text-xs text-foreground">
                <strong>Pre-ride safety reminder:</strong> Plan before riding; stop safely before
                checking your phone.
              </div>
            </Surface>
          </section>
        </main>
      </div>
    </div>
  );
}
