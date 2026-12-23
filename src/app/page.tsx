import Link from 'next/link';
import {
  Activity,
  ArrowRight,
  Clock,
  Compass,
  Cpu,
  Database,
  GitBranch,
  Layers,
  MessageSquareText,
  PlayCircle,
  Shield,
  Sparkles,
  Sun,
  Wind,
  Wrench,
  Zap,
} from 'lucide-react';
import { DemoCityLaunchers } from '@/components/landing/demo-city-launchers';
import { HeroRoutePreview } from '@/components/landing/hero-route-preview';
import { LiveCityStrip } from '@/components/landing/live-city-strip';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { DataProvenance } from '@/types/citycyclist';

const CORE_DIMENSIONS = [
  {
    title: 'Air & Exposure',
    icon: Wind,
    color: '#22C55E',
    formula: 'D = Σ (Cᵢ · V_E,ᵢ · tᵢ)',
    description:
      '3-layer hybrid PM2.5 combining Open-Meteo CAMS regional background, live OpenAQ v3 IDW bias calibration, and bounded OSM road-context heuristics — coupled to physiological minute ventilation.',
  },
  {
    title: 'Effort & Physics',
    icon: Zap,
    color: '#A855F7',
    formula: 'P = P_grav + P_roll + P_aero + P_acc',
    description:
      'Distance-weighted GLO-90 elevation smoothing, signed headwind/tailwind aero drag, rolling resistance by surface, and separate e-bike motor vs human rider wattage.',
  },
  {
    title: 'Safety & Infrastructure',
    icon: Shield,
    color: '#3B82F6',
    formula: 'S = clamp(w₁I + w₂L + w₃R − w₄H)',
    description:
      'Cycleway separation, dynamic dusk/night lighting penalties driven by NOAA solar altitude, multi-way unprotected junction alerts, surface quality, and active C4 hazard reports.',
  },
] as const;

const ENGINE_PIPELINE = [
  {
    step: '01',
    title: 'OSM Graph + GLO-90 Ele',
    sub: 'Cached directed corridors',
    icon: Database,
  },
  {
    step: '02',
    title: 'OpenAQ / CAMS / Weather',
    sub: 'Live measured & modelled',
    icon: Activity,
  },
  {
    step: '03',
    title: 'Precomputed Typed Buffers',
    sub: 'Flat Float64Array caches',
    icon: Layers,
  },
  {
    step: '04',
    title: 'Multi-Objective A*',
    sub: 'Web Worker min-heap',
    icon: Cpu,
  },
  {
    step: '05',
    title: '5-Obj Pareto Frontier',
    sub: 'Strict dominance filter',
    icon: GitBranch,
  },
  {
    step: '06',
    title: 'Explainable Routes',
    sub: 'Deltas, alerts & detours',
    icon: Compass,
  },
] as const;

const FEATURE_CARDS = [
  {
    title: 'Pareto Route Explorer',
    icon: GitBranch,
    description:
      'Non-dominated trade-offs across time, inhaled dose, climbing, safety, and shade — with length-weighted Jaccard dedup so routes never clone.',
  },
  {
    title: 'Environmental Route Replay',
    icon: PlayCircle,
    description:
      'Synchronized distance scrubber tying elevation grade, mechanical wattage, canopy shade, and cumulative inhaled PM2.5 dose to exact streets.',
  },
  {
    title: 'Departure-Time Optimizer',
    icon: Clock,
    description:
      'Ranks daytime and evening cycling hours across the 24-hour Open-Meteo forecast using estimated inhaled dose, heat stress, rain, wind, and UV.',
  },
  {
    title: 'Solar Shade-Aware Routing',
    icon: Sun,
    description:
      'Pure-TypeScript NOAA solar altitude and azimuth aligned against street bearings, building density proxies, and adjacent park canopy corridors.',
  },
  {
    title: 'Explainable Decisions',
    icon: Sparkles,
    description:
      'Transparent way-type splits, complex junction triggers, fastest-baseline deltas, worst-segment callouts, and one-click smart detours.',
  },
  {
    title: 'CityCyclist AI Assistant',
    icon: MessageSquareText,
    description:
      'Maps natural-language trip intent (“flat, shaded ride avoiding traffic”) directly onto deterministic objective weights and hard constraints.',
  },
] as const;

const PROVENANCE_ROWS: Array<{
  tier: DataProvenance;
  examples: string;
  disclosure: string;
}> = [
  {
    tier: 'measured',
    examples: 'OpenAQ v3 ground PM2.5 reference & community sensors',
    disclosure: 'Direct station observation with distance and timestamp freshness.',
  },
  {
    tier: 'modelled',
    examples: 'Open-Meteo CAMS (~45 km grid), weather forecast, GLO-90 DEM',
    disclosure: 'Physics or atmospheric model outputs; coarse for micro street canyons.',
  },
  {
    tier: 'estimated',
    examples: 'OSM microenvironment multiplier, power, inhaled dose, shade, safety',
    disclosure: 'Heuristic & physiological estimates — never labelled as measured sensors.',
  },
  {
    tier: 'cached',
    examples: 'Pre-built OSM corridor graphs & outage fallback env snapshots',
    disclosure: 'Timestamped snapshots keeping routing responsive during API limits.',
  },
  {
    tier: 'unknown',
    examples: 'Missing OSM tags (lit, surface, maxspeed) or unavailable PM2.5',
    disclosure: 'Kept explicitly neutral/null and tracked in completeness ratios.',
  },
];

export default function LandingPage() {
  return (
    <div className="flex flex-col">
      {/* 1. Hero + 2. Interactive Multi-Route Visual Preview */}
      <section className="cc-gis-grid relative border-b border-border/70">
        <div className="mx-auto max-w-7xl px-4 pb-16 pt-12 sm:px-6 sm:pb-20 sm:pt-16">
          <div className="mx-auto max-w-3xl text-center">
            <Badge variant="default" className="mb-5 px-3 py-1 text-xs">
              Urban Mobility Intelligence · 3 Live Demo Cities
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight text-foreground sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]">
              Every ride deserves a better route.
            </h1>
            <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-muted-foreground sm:text-lg">
              Calculate real trade-offs between cycling time, inhaled air-pollution exposure,
              physical effort, and road infrastructure — powered by custom multi-objective A*
              routing.
            </p>
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/planner?city=delhi&preset=true">
                  <span>Start Planning — No Login</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="secondary" size="lg">
                <a href="#demo-cities">Explore 3 Demo Cities</a>
              </Button>
            </div>
            <p className="mt-5 text-xs font-medium tracking-wide text-muted-foreground">
              Real OSM Graphs · OpenAQ v3 Measured · Open-Meteo CAMS · Free &amp; Open
            </p>
          </div>

          <div className="mt-12 sm:mt-14">
            <HeroRoutePreview />
          </div>
        </div>
      </section>

      {/* 3. Three Core Dimensions */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="mb-10 max-w-2xl">
          <p className="text-xs font-medium text-cc-accent">Beyond Shortest-Path Navigation</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Three coupled urban cycling engines
          </h2>
          <p className="mt-2 text-sm text-muted-foreground">
            Every route edge is evaluated simultaneously for respiratory exposure, biomechanical
            effort, and road suitability before A* explores the street graph.
          </p>
        </div>

        <div className="grid gap-5 md:grid-cols-3">
          {CORE_DIMENSIONS.map((dim) => {
            const Icon = dim.icon;
            return (
              <Card key={dim.title} className="flex flex-col">
                <CardHeader>
                  <div
                    className="flex h-10 w-10 items-center justify-center rounded-xl border border-border bg-elevated"
                    style={{ color: dim.color }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <CardTitle className="mt-3 text-lg">{dim.title}</CardTitle>
                  <code className="mt-1 inline-block w-fit rounded-md border border-border bg-elevated px-2.5 py-1 text-[11px] text-cc-accent">
                    {dim.formula}
                  </code>
                </CardHeader>
                <CardContent>
                  <p className="text-sm leading-relaxed text-muted-foreground">
                    {dim.description}
                  </p>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 4. How the Routing Engine Works */}
      <section className="border-y border-border/70 bg-surface/40">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mb-10 max-w-2xl">
            <p className="text-xs font-medium text-cc-accent">Deterministic Architecture</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              How the routing engine works
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Graph indexing, telemetry enrichment, typed-array cost precomputation, and Pareto
              dominance filtering run cleanly in a dedicated Web Worker with zero server lock-in.
            </p>
          </div>

          <div className="grid gap-3 md:grid-cols-2 lg:grid-cols-6">
            {ENGINE_PIPELINE.map((item, idx) => {
              const Icon = item.icon;
              return (
                <div
                  key={item.step}
                  className="relative flex flex-col justify-between rounded-xl border border-border bg-surface p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-mono text-[11px] font-semibold text-cc-accent">
                      {item.step}
                    </span>
                    <Icon className="h-4 w-4 text-muted-foreground" />
                  </div>
                  <div className="mt-4">
                    <h3 className="text-xs font-semibold leading-snug text-foreground">
                      {item.title}
                    </h3>
                    <p className="mt-1 text-[11px] text-muted-foreground">{item.sub}</p>
                  </div>
                  {idx < ENGINE_PIPELINE.length - 1 ? (
                    <ArrowRight
                      className="pointer-events-none absolute -right-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 rounded-full border border-border bg-elevated p-0.5 text-cc-accent lg:block"
                      aria-hidden="true"
                    />
                  ) : null}
                </div>
              );
            })}
          </div>
        </div>
      </section>

      {/* 5. Live City Conditions Strip */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className="text-xs font-medium text-cc-accent">Live Environmental Telemetry</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Current conditions across demo cities
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Real Open-Meteo weather and CAMS particulate forecasts paired with live OpenAQ v3
              ground monitoring stations.
            </p>
          </div>
          <Button asChild variant="outline" size="sm">
            <Link href="/environment">
              <span>Inspect Stations &amp; Forecasts</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </Button>
        </div>

        <LiveCityStrip />
      </section>

      {/* 6. Three Preloaded Demo City Launcher Cards */}
      <section id="demo-cities" className="scroll-mt-20 border-y border-border/70 bg-surface/40">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mb-8 max-w-2xl">
            <p className="text-xs font-medium text-cc-accent">Preloaded OpenStreetMap Corridors</p>
            <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
              Explore 3 real-world demo cities
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Each corridor showcases a distinct urban cycling challenge using cached directed OSM
              networks enriched with GLO-90 elevation.
            </p>
          </div>

          <DemoCityLaunchers />
        </div>
      </section>

      {/* 7. Feature Showcase Grid */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <div className="mb-10 max-w-2xl">
          <p className="text-xs font-medium text-cc-accent">Product Capabilities</p>
          <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
            Built for transparent decision-making
          </h2>
        </div>

        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURE_CARDS.map((feat) => {
            const Icon = feat.icon;
            return (
              <Card key={feat.title}>
                <CardHeader className="pb-2">
                  <Icon className="h-5 w-5 text-cc-accent" />
                  <CardTitle className="mt-3 text-base">{feat.title}</CardTitle>
                </CardHeader>
                <CardContent>
                  <CardDescription className="text-xs leading-relaxed">
                    {feat.description}
                  </CardDescription>
                </CardContent>
              </Card>
            );
          })}
        </div>
      </section>

      {/* 8. Data Transparency & Methodology Preview */}
      <section className="border-y border-border/70 bg-surface/40">
        <div className="mx-auto max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
          <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <p className="text-xs font-medium text-cc-accent">Provenance First</p>
              <h2 className="mt-2 text-2xl font-semibold tracking-tight sm:text-3xl">
                Data transparency without black boxes
              </h2>
              <p className="mt-2 text-sm text-muted-foreground">
                Every environmental, elevation, safety, and routing metric carries an explicit
                provenance tier so riders always know what is observed versus modelled.
              </p>
            </div>
            <Button asChild variant="secondary" size="sm">
              <Link href="/methodology">
                <span>Read Full Methodology</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          </div>

          <div className="overflow-x-auto rounded-xl border border-border bg-surface">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-border bg-elevated text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-4 py-3 font-medium">Tier</th>
                  <th className="px-4 py-3 font-medium">Typical Sources</th>
                  <th className="px-4 py-3 font-medium">Disclosure Rule</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {PROVENANCE_ROWS.map((row) => (
                  <tr key={row.tier}>
                    <td className="px-4 py-3 align-top">
                      <ProvenanceBadge provenance={row.tier} />
                    </td>
                    <td className="px-4 py-3 align-top font-medium text-foreground">
                      {row.examples}
                    </td>
                    <td className="px-4 py-3 align-top text-muted-foreground">{row.disclosure}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* 9. Final Start Planning CTA */}
      <section className="mx-auto w-full max-w-7xl px-4 py-16 sm:px-6 sm:py-20">
        <Card className="overflow-hidden border-primary/25 bg-elevated/70">
          <CardContent className="flex flex-col items-center gap-6 px-6 py-12 text-center sm:px-10">
            <h2 className="max-w-xl text-2xl font-semibold tracking-tight sm:text-3xl">
              Compare your next commute across air quality, effort, and safety.
            </h2>
            <p className="max-w-xl text-sm text-muted-foreground">
              Free, open, zero login required. Saved routes and hazard reports persist locally in
              your browser, with optional Supabase PostGIS sync.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-3">
              <Button asChild size="lg">
                <Link href="/planner">
                  <span>Launch Route Planner</span>
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="lg">
                <Link href="/diagnostics">
                  <Wrench className="h-4 w-4" />
                  <span>Inspect Live Engine Diagnostics</span>
                </Link>
              </Button>
            </div>
          </CardContent>
        </Card>
      </section>
    </div>
  );
}
