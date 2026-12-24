'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowRight,
  Compass,
  Globe,
  Layers,
  MapPin,
  Mountain,
  Radio,
} from 'lucide-react';
import { Button } from '@/components/ui/button';

export function HeroSkyBanner() {
  const [imgFailed, setImgFailed] = React.useState(false);

  return (
    <section className="relative flex min-h-[520px] w-full flex-col items-center justify-center overflow-hidden px-4 pb-24 pt-24 text-center sm:px-6 md:min-h-[580px] md:pb-28 md:pt-32">
      {/* Light-mode painterly cobalt sky backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 dark:hidden"
        style={{
          background:
            'linear-gradient(180deg, #164DA8 0%, #2B7BD6 52%, #8EC5F2 82%, #F2F7FC 100%)',
        }}
      >
        {!imgFailed ? (
          <img
            src="/images/hero-sky-banner.png"
            alt=""
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center"
          />
        ) : (
          <>
            <div
              className="absolute -left-24 bottom-8 h-64 w-[28rem] rounded-full opacity-55 blur-2xl"
              style={{ background: 'radial-gradient(circle, #ffffff 0%, rgba(255,255,255,0) 70%)' }}
            />
            <div
              className="absolute -right-24 bottom-12 h-72 w-[30rem] rounded-full opacity-55 blur-2xl"
              style={{ background: 'radial-gradient(circle, #e8f4ff 0%, rgba(232,244,255,0) 70%)' }}
            />
          </>
        )}
        {/* Readability scrim for crisp white display copy */}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, rgba(11, 39, 92, 0.42) 0%, rgba(16, 62, 140, 0.24) 55%, rgba(242, 247, 252, 0.85) 95%, #F2F7FC 100%)',
          }}
        />
      </div>

      {/* Dark-mode forest-slate dusk backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden dark:block"
        style={{
          background:
            'linear-gradient(180deg, #0B1B18 0%, #0D2320 48%, #0F1614 100%)',
        }}
      />

      {/* Centered Hero Content */}
      <div className="relative z-10 mx-auto max-w-3xl space-y-5">
        <div className="inline-flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/30 bg-white/15 px-3 py-1.5 text-xs font-medium text-white backdrop-blur-md dark:border-white/15 dark:bg-white/10">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/25 px-2 py-0.5 text-[11px] font-semibold text-white">
            <Radio className="h-3 w-3" aria-hidden="true" />
            Open Data
          </span>
          <span className="text-white/95">Real-time urban route &amp; exposure intelligence</span>
        </div>

        <h1 className="font-display text-[clamp(2.25rem,4.4vw,3.5rem)] font-extrabold leading-[1.08] tracking-[-0.03em] text-white drop-shadow-[0_2px_12px_rgba(12,35,80,0.22)]">
          Find a better way to get there
        </h1>

        <p className="mx-auto max-w-[58ch] text-base leading-relaxed text-white/90 sm:text-lg">
          Explore cycling routes that balance lower estimated exposure, easier climbs, and better
          street conditions across open maps and live environmental feeds.
        </p>

        <div className="flex flex-wrap items-center justify-center gap-3 pt-1">
          <Button
            asChild
            size="lg"
            className="rounded-xl bg-[#181A1F] px-6 text-white hover:bg-[#272C35] dark:bg-[#0D9488] dark:text-[#F0FDF9] dark:hover:bg-[#0F766E]"
          >
            <Link href="/planner">
              <span>Start Planning</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </Button>
          <a
            href="#demo-cities"
            className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-white/70 bg-white px-6 text-sm font-semibold text-[#141921] shadow-float transition-colors hover:bg-white/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/80 dark:border-white/20 dark:bg-white/10 dark:text-white dark:hover:bg-white/20"
          >
            <Compass className="h-4 w-4" aria-hidden="true" />
            <span>Explore Cities</span>
          </a>
        </div>
      </div>
    </section>
  );
}

const DATA_SOURCES = [
  {
    name: 'OpenStreetMap',
    meta: 'ODbL 1.0 · Street graph',
    icon: MapPin,
    wellClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
  {
    name: 'OpenFreeMap',
    meta: 'Liberty & Fiord vector tiles',
    icon: Layers,
    wellClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  {
    name: 'Open-Meteo CAMS',
    meta: 'Hourly air quality (~45 km)',
    icon: Globe,
    wellClass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  },
  {
    name: 'OpenAQ v3',
    meta: 'Live ground stations',
    icon: Radio,
    wellClass: 'bg-teal-50 text-teal-700 dark:bg-teal-950/50 dark:text-teal-300',
  },
  {
    name: 'Copernicus GLO-90',
    meta: '90 m global elevation',
    icon: Mountain,
    wellClass: 'bg-violet-50 text-violet-700 dark:bg-violet-950/50 dark:text-violet-300',
  },
] as const;

export function MidMeadowBanner() {
  const [imgFailed, setImgFailed] = React.useState(false);

  return (
    <section
      aria-labelledby="open-data-heading"
      className="relative w-full overflow-hidden py-16 sm:py-20"
    >
      {/* Light-mode airy meadow backdrop */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 dark:hidden"
        style={{
          background:
            'linear-gradient(180deg, #F2F7FC 0%, #E7F2F8 40%, #E8F3EB 100%)',
        }}
      >
        {!imgFailed ? (
          <img
            src="/images/mid-meadow-banner.png"
            alt=""
            onError={() => setImgFailed(true)}
            className="h-full w-full object-cover object-center opacity-70"
          />
        ) : null}
        <div
          className="absolute inset-0"
          style={{
            background:
              'linear-gradient(180deg, #F2F7FC 0%, rgba(242,247,252,0.45) 25%, rgba(232,243,235,0.55) 75%, #F2F7FC 100%)',
          }}
        />
      </div>

      {/* Dark-mode calm surface wash */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 hidden bg-[#121B18] dark:block"
      />

      <div className="relative z-10 mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
        <div className="glass-card rounded-3xl p-6 sm:p-8 lg:p-10">
          <div className="mx-auto max-w-2xl text-center">
            <h2
              id="open-data-heading"
              className="font-display text-2xl font-bold tracking-[-0.025em] text-foreground sm:text-3xl"
            >
              Powered by Open Environmental &amp; Mapping Data
            </h2>
            <p className="mt-2 text-sm text-muted-foreground">
              Every route combines open street geometry, regional atmospheric forecasts, elevation
              models, and live station calibration where available.
            </p>
          </div>

          <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            {DATA_SOURCES.map((src) => {
              const Icon = src.icon;
              return (
                <div
                  key={src.name}
                  className="flex flex-col items-start gap-2.5 rounded-2xl border border-border bg-surface-solid p-4"
                >
                  <div
                    className={`flex h-10 w-10 items-center justify-center rounded-xl ${src.wellClass}`}
                  >
                    <Icon className="h-5 w-5" strokeWidth={1.7} aria-hidden="true" />
                  </div>
                  <div>
                    <div className="text-sm font-semibold text-foreground">{src.name}</div>
                    <div className="mt-0.5 text-xs text-muted-foreground">{src.meta}</div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </section>
  );
}
