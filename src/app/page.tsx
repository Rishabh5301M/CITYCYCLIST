import Link from 'next/link';
import { ArrowRight, Shield, Wind, Zap } from 'lucide-react';
import { DemoCitiesSection } from '@/components/landing/demo-cities-section';
import { HeroRoutePreview } from '@/components/landing/hero-route-preview';
import { JourneyComposer } from '@/components/landing/journey-composer';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Surface } from '@/components/ui/surface';
import type { DataProvenance } from '@/types/citycyclist';

const CORE_DIMENSIONS = [
  {
    title: 'Air & Exposure',
    icon: Wind,
    description:
      'Combines regional CAMS air-quality forecasts, OSM road-context heuristics, and live OpenAQ v3 calibration when available — paired with exertion-based inhaled dose estimates.',
  },
  {
    title: 'Effort & Elevation',
    icon: Zap,
    description:
      'Smoothed GLO-90 elevation profiles, signed headwind and tailwind drag, rolling resistance by road surface, and separate e-bike assist versus human rider wattage.',
  },
  {
    title: 'Safety & Infrastructure',
    icon: Shield,
    description:
      'Dedicated cycleways, dusk and night lighting penalties from solar altitude, complex junction notices, surface completeness, and community hazard reports.',
  },
] as const;

const HOW_IT_WORKS = [
  {
    step: '01',
    title: 'Pick start, destination & priorities',
    description: 'Search live places or launch a preloaded corridor in one click.',
  },
  {
    step: '02',
    title: 'Compute real trade-offs in-browser',
    description:
      'Multi-objective A* routing, environmental layering, and Pareto filtering run inside a Web Worker.',
  },
  {
    step: '03',
    title: 'Compare, inspect & export',
    description:
      'Review alternatives, adjust departure timing, inspect segments, and export GPX or GeoJSON.',
  },
] as const;

const PROVENANCE_ROWS: Array<{
  tier: DataProvenance;
  description: string;
}> = [
  {
    tier: 'measured',
    description: 'Direct OpenAQ v3 ground-station observations with distance and timestamp freshness.',
  },
  {
    tier: 'modelled',
    description: 'Open-Meteo CAMS (~45 km grid), weather forecasts, and GLO-90 elevation models.',
  },
  {
    tier: 'estimated',
    description: 'OSM road-context heuristics, inhaled dose, cycling power, shade, and suitability scores.',
  },
  {
    tier: 'cached',
    description: 'Pre-built OpenStreetMap corridor graphs and outage fallback snapshots.',
  },
  {
    tier: 'unknown',
    description: 'Missing OSM tags or unavailable upstream readings — never fabricated as safe or low.',
  },
];

export default function HomePage() {
  return (
    <div className="mx-auto max-w-[1440px] space-y-16 px-4 py-10 sm:px-6 lg:space-y-24 lg:px-8 lg:py-14">
      {/* 1. Hero & Floating Journey Composer */}
      <section className="mx-auto max-w-4xl space-y-6">
        <div className="space-y-3">
          <h1 className="text-[clamp(2rem,3.6vw,3rem)] font-semibold leading-[1.12] tracking-tight text-foreground">
            Find a better way to get there
          </h1>
          <p className="max-w-2xl text-base leading-relaxed text-[var(--text-secondary)]">
            Explore routes that balance lower estimated exposure, easier climbs, and better cycling
            conditions.
          </p>
        </div>

        <JourneyComposer />
      </section>

      {/* 2. Interactive Route Preview */}
      <section aria-labelledby="preview-heading" className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 id="preview-heading" className="text-xl font-semibold tracking-tight text-foreground">
              Compare route trade-offs on real streets
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Switch cities or click any alternative to inspect distance, climbing, estimated exposure, and safety.
            </p>
          </div>
        </div>
        <HeroRoutePreview />
      </section>

      {/* 3. Three Core Dimensions */}
      <section aria-labelledby="dimensions-heading" className="space-y-6">
        <h2 id="dimensions-heading" className="text-xl font-semibold tracking-tight text-foreground">
          Three dimensions on every segment
        </h2>
        <div className="grid gap-8 md:grid-cols-3">
          {CORE_DIMENSIONS.map((dim) => {
            const Icon = dim.icon;
            return (
              <div key={dim.title} className="space-y-2.5 border-t border-border pt-5">
                <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                  <Icon className="h-4 w-4 text-brand" strokeWidth={1.5} aria-hidden="true" />
                  <h3>{dim.title}</h3>
                </div>
                <p className="text-sm leading-relaxed text-muted-foreground">{dim.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Explore 3 Demonstration Cities */}
      <section id="demo-cities" aria-labelledby="cities-heading" className="space-y-6 scroll-mt-20">
        <div>
          <h2 id="cities-heading" className="text-xl font-semibold tracking-tight text-foreground">
            Explore 3 demonstration cities
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pre-cached OpenStreetMap corridors paired with live Open-Meteo and OpenAQ v3 telemetry.
          </p>
        </div>
        <DemoCitiesSection />
      </section>

      {/* 5. How CityCyclist Works */}
      <section aria-labelledby="how-heading" className="space-y-6">
        <h2 id="how-heading" className="text-xl font-semibold tracking-tight text-foreground">
          How CityCyclist works
        </h2>
        <div className="grid gap-6 md:grid-cols-3">
          {HOW_IT_WORKS.map((item) => (
            <Surface key={item.step} variant="inset" padding="md" className="space-y-2">
              <span className="font-mono text-xs font-semibold tabular-nums text-brand">
                {item.step}
              </span>
              <h3 className="text-sm font-semibold text-foreground">{item.title}</h3>
              <p className="text-xs leading-relaxed text-muted-foreground">{item.description}</p>
            </Surface>
          ))}
        </div>
        <div>
          <Link
            href="/methodology"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            <span>Read the full technical pipeline &amp; equations</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>
      </section>

      {/* 6. Data Transparency Strip */}
      <section aria-labelledby="transparency-heading" className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 id="transparency-heading" className="text-xl font-semibold tracking-tight text-foreground">
              Transparent data provenance
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Every metric carries its source tier so modelled or missing data is never disguised as measured.
            </p>
          </div>
          <Link
            href="/methodology"
            className="inline-flex items-center gap-1.5 text-xs font-medium text-brand hover:underline"
          >
            <span>Read Full Methodology</span>
            <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
          </Link>
        </div>

        <Surface variant="flat" padding="none" className="divide-y divide-border overflow-hidden">
          {PROVENANCE_ROWS.map((row) => (
            <div
              key={row.tier}
              className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:gap-6"
            >
              <div className="w-32 shrink-0">
                <ProvenanceBadge provenance={row.tier} />
              </div>
              <p className="text-xs leading-relaxed text-muted-foreground">{row.description}</p>
            </div>
          ))}
        </Surface>
      </section>

      {/* 7. Calm Closing CTA */}
      <section>
        <Surface
          variant="inset"
          padding="lg"
          className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-semibold text-foreground">
              Compare your next ride across air, effort, and safety
            </h2>
            <p className="text-xs text-muted-foreground">Free, open, zero login required.</p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button asChild variant="primary" size="md">
              <Link href="/planner">
                <span>Open Route Planner</span>
                <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="md">
              <Link href="/diagnostics">Engine Diagnostics</Link>
            </Button>
          </div>
        </Surface>
      </section>
    </div>
  );
}
