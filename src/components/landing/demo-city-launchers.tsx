'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, Mountain, Shield, Wind } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import type { CityGraphFixtureMeta, CityId } from '@/types/citycyclist';

const DEMO_CITY_CARDS: Array<{
  id: CityId;
  name: string;
  corridor: string;
  focus: string;
  description: string;
  accentColor: string;
  icon: typeof Wind;
}> = [
  {
    id: 'delhi',
    name: 'New Delhi',
    corridor: 'Connaught Place ↔ India Gate',
    focus: 'Air Quality & Environmental Routing',
    description:
      'Compare exposed arterials against shaded Lutyens avenues under live winter PM2.5, CAMS forecasts, and DPCC/IMD OpenAQ sensors.',
    accentColor: '#22C55E',
    icon: Wind,
  },
  {
    id: 'san-francisco',
    name: 'San Francisco',
    corridor: 'Embarcadero ↔ Alamo Square',
    focus: 'Elevation & Biomechanics',
    description:
      'Inspect smoothed GLO-90 climbing profiles, coastal headwinds, mechanical wattage, and e-bike assist trade-offs across steep corridors.',
    accentColor: '#A855F7',
    icon: Mountain,
  },
  {
    id: 'bengaluru',
    name: 'Bengaluru',
    corridor: 'Cubbon Park ↔ Indiranagar',
    focus: 'Cycling Infrastructure & Safety',
    description:
      'Contrast protected park corridors against mixed-traffic junctions with dusk/night lighting penalties, completeness tags, and KSPCB stations.',
    accentColor: '#3B82F6',
    icon: Shield,
  },
];

export function DemoCityLaunchers() {
  const [metaByCity, setMetaByCity] = React.useState<Partial<Record<CityId, CityGraphFixtureMeta>>>(
    {},
  );

  React.useEffect(() => {
    let active = true;
    void Promise.all(
      DEMO_CITY_CARDS.map(async (c) => {
        try {
          const res = await fetch(`/api/graph?city=${c.id}&summary=1`, { cache: 'force-cache' });
          if (!res.ok) return;
          const json = (await res.json()) as { meta?: CityGraphFixtureMeta };
          if (active && json.meta) {
            setMetaByCity((prev) => ({ ...prev, [c.id]: json.meta }));
          }
        } catch {
          // Leave count blank cleanly on fetch failure.
        }
      }),
    );
    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid gap-5 md:grid-cols-3">
      {DEMO_CITY_CARDS.map((city) => {
        const Icon = city.icon;
        const meta = metaByCity[city.id];
        return (
          <Card
            key={city.id}
            className="flex flex-col transition-colors hover:border-cc-border-strong"
          >
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span
                    className="h-2 w-2 rounded-full"
                    style={{ backgroundColor: city.accentColor }}
                  />
                  <Icon className="h-4 w-4 text-muted-foreground" strokeWidth={1.5} />
                </div>
                <span className="font-mono text-[11px] font-medium tabular-nums text-muted-foreground">
                  {meta
                    ? `${meta.nodeCount.toLocaleString()} nodes · ${meta.edgeCount.toLocaleString()} edges`
                    : 'Loading graph'}
                </span>
              </div>
              <CardTitle className="mt-3 text-lg">{city.name}</CardTitle>
              <CardDescription className="text-xs font-medium text-cc-accent">
                {city.corridor}
              </CardDescription>
            </CardHeader>

            <CardContent className="flex flex-1 flex-col justify-between gap-5">
              <div className="space-y-2">
                <p className="text-xs font-semibold text-foreground">{city.focus}</p>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  {city.description}
                </p>
              </div>
              <Button asChild size="sm" variant="secondary" className="w-full justify-between">
                <Link href={`/planner?city=${city.id}&preset=true`}>
                  <span>Launch {city.name} Demo</span>
                  <ArrowRight className="h-3.5 w-3.5" strokeWidth={1.5} />
                </Link>
              </Button>
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
