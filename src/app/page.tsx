import Link from 'next/link';
import { ArrowRight, Leaf, ShieldCheck, TrendingDown } from 'lucide-react';
import { DemoCitiesSection } from '@/components/landing/demo-cities-section';
import { HeroSkyBanner, MidMeadowBanner } from '@/components/landing/hero-banner';
import { HeroRoutePreview } from '@/components/landing/hero-route-preview';
import { JourneyComposer } from '@/components/landing/journey-composer';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Surface } from '@/components/ui/surface';
import type { DataProvenance } from '@/types/citycyclist';

const CORE_DIMENSIONS = [
  {
    title: 'Air & Exposure',
    metric: 'PM₂.₅ · V_E dose',
    icon: Leaf,
    wellClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
    description:
      'Combines regional CAMS air-quality forecasts, OSM road-context heuristics, and live OpenAQ v3 calibration when available — paired with exertion-based inhaled dose estimates.',
  },
  {
    title: 'Effort & Elevation',
    metric: 'GLO-90 · Watts',
    icon: TrendingDown,
    wellClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
    description:
      'Smoothed GLO-90 elevation profiles, signed headwind and tailwind drag, rolling resistance by road surface, and separate e-bike assist versus human rider wattage.',
  },
  {
    title: 'Safety & Infrastructure',
    metric: 'OSM · Solar lighting',
    icon: ShieldCheck,
    wellClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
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
    <div className="space-y-16 pb-16 lg:space-y-24 lg:pb-24">
      {/* 1. Full-Bleed Cobalt Sky Hero Banner + Straddling Frosted Journey Composer */}
      <div>
        <HeroSkyBanner />
        <div className="relative z-10 mx-auto -mt-12 max-w-[1120px] px-4 sm:px-6 md:-mt-16 lg:px-8">
          <JourneyComposer />
        </div>
      </div>

      {/* 2. Elevated Browser-Frame Interactive Route Preview */}
      <section
        aria-labelledby="preview-heading"
        className="mx-auto max-w-[1280px] space-y-5 px-4 sm:px-6 lg:px-8"
      >
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2
              id="preview-heading"
              className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground"
            >
              Compare route trade-offs on real streets
            </h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Switch cities or click any alternative to inspect distance, climbing, estimated
              exposure, and safety.
            </p>
          </div>
        </div>
        <HeroRoutePreview />
      </section>

      {/* 3. Three Core Trade-Off Cards */}
      <section
        aria-labelledby="dimensions-heading"
        className="mx-auto max-w-[1280px] space-y-6 px-4 sm:px-6 lg:px-8"
      >
        <h2
          id="dimensions-heading"
          className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground"
        >
          Three dimensions on every segment
        </h2>
        <div className="grid gap-5 md:grid-cols-3">
          {CORE_DIMENSIONS.map((dim) => {
            const Icon = dim.icon;
            return (
              <div key={dim.title} className="glass-card space-y-3 rounded-2xl p-6">
                <div className="flex items-center justify-between gap-2">
                  <div
                    className={`flex h-11 w-11 items-center justify-center rounded-xl ${dim.wellClass}`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                  </div>
                  <span className="rounded-full bg-subtle px-2.5 py-1 text-[11px] font-medium tabular-nums text-muted-foreground">
                    {dim.metric}
                  </span>
                </div>
                <h3 className="font-display text-base font-semibold text-foreground">{dim.title}</h3>
                <p className="text-sm leading-relaxed text-muted-foreground">{dim.description}</p>
              </div>
            );
          })}
        </div>
      </section>

      {/* 4. Mid-Page Meadow / Nature Open Data Banner */}
      <MidMeadowBanner />

      {/* 5. Consolidated Demo Cities Row */}
      <section
        id="demo-cities"
        aria-labelledby="cities-heading"
        className="mx-auto max-w-[1280px] scroll-mt-24 space-y-6 px-4 sm:px-6 lg:px-8"
      >
        <div>
          <h2
            id="cities-heading"
            className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground"
          >
            Explore 3 demonstration cities
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">
            Pre-cached OpenStreetMap corridors paired with live Open-Meteo and OpenAQ v3 telemetry.
          </p>
        </div>
        <DemoCitiesSection />
      </section>

      {/* 6. 3-Step How It Works + 5-Tier Provenance Strip + Calm Closing CTA */}
      <div className="mx-auto max-w-[1280px] space-y-16 px-4 sm:px-6 lg:px-8">
        <section aria-labelledby="how-heading" className="space-y-6">
          <h2
            id="how-heading"
            className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground"
          >
            How CityCyclist works
          </h2>
          <div className="grid gap-5 md:grid-cols-3">
            {HOW_IT_WORKS.map((item) => (
              <div key={item.step} className="glass-card space-y-2 rounded-2xl p-6">
                <span className="inline-flex h-7 items-center rounded-full bg-subtle px-2.5 text-xs font-semibold tabular-nums text-sky-accent">
                  {item.step}
                </span>
                <h3 className="font-display text-sm font-semibold text-foreground">{item.title}</h3>
                <p className="text-xs leading-relaxed text-muted-foreground">{item.description}</p>
              </div>
            ))}
          </div>
          <div>
            <Link
              href="/methodology"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-accent hover:underline"
            >
              <span>Read the full technical pipeline &amp; equations</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>
        </section>

        <section aria-labelledby="transparency-heading" className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h2
                id="transparency-heading"
                className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground"
              >
                Transparent data provenance
              </h2>
              <p className="mt-1 text-sm text-muted-foreground">
                Every metric carries its source tier so modelled or missing data is never disguised
                as measured.
              </p>
            </div>
            <Link
              href="/methodology"
              className="inline-flex items-center gap-1.5 text-xs font-medium text-sky-accent hover:underline"
            >
              <span>Read Full Methodology</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </div>

          <Surface variant="flat" padding="none" className="divide-y divide-border overflow-hidden rounded-2xl">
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

        <section>
          <div className="glass-card flex flex-col items-center justify-between gap-4 rounded-3xl p-6 text-center sm:flex-row sm:p-8 sm:text-left">
            <div className="space-y-1">
              <h2 className="font-display text-xl font-bold text-foreground">
                Compare your next ride across air, effort, and safety
              </h2>
              <p className="text-xs text-muted-foreground">Free, open, zero login required.</p>
            </div>
            <div className="flex flex-wrap items-center gap-2.5">
              <Button asChild variant="primary" size="md" className="rounded-xl">
                <Link href="/planner">
                  <span>Open Route Planner</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
              </Button>
              <Button asChild variant="outline" size="md" className="rounded-xl">
                <Link href="/diagnostics">Engine Diagnostics</Link>
              </Button>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
