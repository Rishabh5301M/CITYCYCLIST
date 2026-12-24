'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Mountain, Radio, Shield, Thermometer, Wind } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Skeleton } from '@/components/ui/skeleton';
import { Surface } from '@/components/ui/surface';
import { CITIES } from '@/lib/constants';
import type {
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  StationLookupResult,
} from '@/types/citycyclist';

interface DemoCitySpec {
  id: CityId;
  corridor: string;
  focusLabel: string;
  summary: string;
  icon: typeof Wind;
  pillClass: string;
}

const DEMO_CARDS: DemoCitySpec[] = [
  {
    id: 'delhi',
    corridor: 'Connaught Place → India Gate',
    focusLabel: 'Air & exposure',
    summary:
      'Compare exposed arterials against park-adjacent avenues using CAMS regional air quality and OpenAQ sensors.',
    icon: Wind,
    pillClass: 'bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300',
  },
  {
    id: 'san-francisco',
    corridor: 'Embarcadero → Alamo Square',
    focusLabel: 'Elevation & effort',
    summary:
      'Balance coastal headwinds, smoothed climbing profiles, and human vs e-bike mechanical wattage across steep streets.',
    icon: Mountain,
    pillClass: 'bg-sky-50 text-sky-700 dark:bg-sky-950/50 dark:text-sky-300',
  },
  {
    id: 'bengaluru',
    corridor: 'Cubbon Park → Indiranagar',
    focusLabel: 'Infrastructure & safety',
    summary:
      'Contrast dedicated cycleways and calm park corridors against complex junctions and missing street-lighting tags.',
    icon: Shield,
    pillClass: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300',
  },
];

interface CityTelemetry {
  loading: boolean;
  envProv: DataProvenance;
  current: EnvCacheSnapshot['current'] | null;
  stations: StationLookupResult | null;
}

export function DemoCitiesSection() {
  const [data, setData] = React.useState<Record<CityId, CityTelemetry>>({
    delhi: { loading: true, envProv: 'unknown', current: null, stations: null },
    'san-francisco': { loading: true, envProv: 'unknown', current: null, stations: null },
    bengaluru: { loading: true, envProv: 'unknown', current: null, stations: null },
  });

  React.useEffect(() => {
    let active = true;
    void Promise.all(
      DEMO_CARDS.map(async (spec) => {
        const city = CITIES[spec.id];
        const [lon, lat] = city.center;
        const [envRes, stRes] = await Promise.allSettled([
          fetch(`/api/environment?lat=${lat}&lon=${lon}&hours=6&pastDays=0`, {
            cache: 'no-store',
          }),
          fetch(`/api/stations?lat=${lat}&lon=${lon}&radiusKm=15`, {
            cache: 'no-store',
          }),
        ]);

        let envProv: DataProvenance = 'unknown';
        let current: EnvCacheSnapshot['current'] | null = null;
        if (envRes.status === 'fulfilled' && envRes.value.ok) {
          const json = (await envRes.value.json()) as {
            provenance?: DataProvenance;
            current?: EnvCacheSnapshot['current'] | null;
          };
          envProv = json.provenance ?? 'modelled';
          current = json.current ?? null;
        }

        let stations: StationLookupResult | null = null;
        if (stRes.status === 'fulfilled' && stRes.value.ok) {
          stations = (await stRes.value.json()) as StationLookupResult;
        }

        if (!active) return;
        setData((prev) => ({
          ...prev,
          [spec.id]: { loading: false, envProv, current, stations },
        }));
      }),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid gap-5 md:grid-cols-3">
      {DEMO_CARDS.map((spec) => {
        const city = CITIES[spec.id];
        const Icon = spec.icon;
        const item = data[spec.id];
        const cur = item.current;
        const nearestStation =
          item.stations?.status === 'available'
            ? (item.stations.stations.find((s) => s.pm25UgM3 !== null) ??
              item.stations.stations[0] ??
              null)
            : null;
        const displayProv: DataProvenance = item.loading
          ? 'unknown'
          : nearestStation && nearestStation.pm25UgM3 !== null
            ? 'measured'
            : item.envProv;

        return (
          <div key={spec.id} className="glass-card flex flex-col justify-between gap-5 rounded-2xl p-5">
            <div className="space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <span className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-semibold ${spec.pillClass}`}>
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.7} aria-hidden="true" />
                    <span>{spec.focusLabel}</span>
                  </span>
                  <h3 className="mt-2 font-display text-base font-semibold text-foreground">{city.name}</h3>
                  <p className="text-xs text-muted-foreground">{spec.corridor}</p>
                </div>
                <ProvenanceBadge provenance={displayProv} />
              </div>

              <p className="text-xs leading-relaxed text-muted-foreground">{spec.summary}</p>

              {item.loading ? (
                <Skeleton className="h-16 w-full" />
              ) : (
                <div className="grid grid-cols-3 gap-2 rounded-md border border-border bg-subtle p-2.5 text-xs">
                  <div>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Thermometer className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      <span>Temp</span>
                    </div>
                    <div className="mt-0.5 font-sans font-semibold tabular-nums text-foreground">
                      {cur?.temperatureC !== null && cur?.temperatureC !== undefined
                        ? `${cur.temperatureC.toFixed(0)}°C`
                        : 'Unknown'}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Wind className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      <span>Wind</span>
                    </div>
                    <div className="mt-0.5 font-sans font-semibold tabular-nums text-foreground">
                      {cur?.windSpeedKmh !== null && cur?.windSpeedKmh !== undefined
                        ? `${cur.windSpeedKmh.toFixed(0)} km/h`
                        : 'Unknown'}
                    </div>
                  </div>
                  <div>
                    <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Radio className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
                      <span>PM₂.₅</span>
                    </div>
                    <div className="mt-0.5 font-sans font-semibold tabular-nums text-foreground">
                      {nearestStation && nearestStation.pm25UgM3 !== null
                        ? `${nearestStation.pm25UgM3.toFixed(0)} µg`
                        : cur?.pm25UgM3 !== null && cur?.pm25UgM3 !== undefined
                          ? `${cur.pm25UgM3.toFixed(0)} µg`
                          : 'Unknown'}
                    </div>
                  </div>
                </div>
              )}
            </div>

            <Button asChild variant="secondary" size="sm" className="w-full justify-between rounded-xl">
              <Link href={`/planner?city=${spec.id}&preset=true`}>
                <span>Launch {city.name} Demo</span>
                <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
              </Link>
            </Button>
          </div>
        );
      })}
    </div>
  );
}
