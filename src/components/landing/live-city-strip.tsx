'use client';

import * as React from 'react';
import { Radio, Thermometer, Wind } from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Card, CardContent } from '@/components/ui/card';
import { CITY_LIST } from '@/lib/constants';
import { computeIndiaNaqiPm25 } from '@/lib/engines';
import type {
  CityId,
  DataProvenance,
  EnvCacheSnapshot,
  StationLookupResult,
} from '@/types/citycyclist';

interface CityLiveTelemetry {
  cityId: CityId;
  loading: boolean;
  envProv: DataProvenance;
  current: EnvCacheSnapshot['current'] | null;
  stations: StationLookupResult | null;
}

function compassLabel(deg: number | null): string {
  if (deg === null || !Number.isFinite(deg)) return '';
  const dirs = ['N', 'NE', 'E', 'SE', 'S', 'SW', 'W', 'NW'];
  return dirs[Math.round(deg / 45) % 8] ?? '';
}

export function LiveCityStrip() {
  const [data, setData] = React.useState<Record<CityId, CityLiveTelemetry>>(() => ({
    delhi: { cityId: 'delhi', loading: true, envProv: 'unknown', current: null, stations: null },
    'san-francisco': {
      cityId: 'san-francisco',
      loading: true,
      envProv: 'unknown',
      current: null,
      stations: null,
    },
    bengaluru: {
      cityId: 'bengaluru',
      loading: true,
      envProv: 'unknown',
      current: null,
      stations: null,
    },
  }));

  React.useEffect(() => {
    let active = true;
    void Promise.all(
      CITY_LIST.map(async (city) => {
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
          const j = (await envRes.value.json()) as {
            provenance?: DataProvenance;
            current?: EnvCacheSnapshot['current'] | null;
          };
          envProv = j.provenance ?? 'modelled';
          current = j.current ?? null;
        }

        let stations: StationLookupResult | null = null;
        if (stRes.status === 'fulfilled' && stRes.value.ok) {
          stations = (await stRes.value.json()) as StationLookupResult;
        }

        if (!active) return;
        setData((prev) => ({
          ...prev,
          [city.id]: { cityId: city.id, loading: false, envProv, current, stations },
        }));
      }),
    );

    return () => {
      active = false;
    };
  }, []);

  return (
    <div className="grid gap-4 md:grid-cols-3">
      {CITY_LIST.map((city) => {
        const item = data[city.id];
        const cur = item.current;
        const nearestStation =
          item.stations?.status === 'available'
            ? (item.stations.stations.find((s) => s.pm25UgM3 !== null) ??
              item.stations.stations[0] ??
              null)
            : null;
        const indiaNaqi =
          city.aqiScale === 'INDIA_NAQI'
            ? computeIndiaNaqiPm25(cur?.pm25UgM3 ?? null, item.envProv)
            : null;

        return (
          <Card key={city.id} className="overflow-hidden">
            <CardContent className="space-y-3 p-5">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <h3 className="text-base font-semibold tracking-tight">{city.name}</h3>
                  <p className="text-xs text-muted-foreground">{city.country}</p>
                </div>
                <ProvenanceBadge provenance={item.loading ? 'unknown' : item.envProv} />
              </div>

              {item.loading ? (
                <div className="h-24 animate-pulse rounded-lg bg-elevated" />
              ) : (
                <>
                  <div className="grid grid-cols-2 gap-2 text-xs">
                    <div className="rounded-lg border border-border bg-elevated px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Thermometer className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Temp / Feels
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                        {cur?.temperatureC !== null && cur?.temperatureC !== undefined
                          ? `${cur.temperatureC.toFixed(1)}°C`
                          : '—'}
                        <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                          {cur?.apparentTemperatureC !== null &&
                          cur?.apparentTemperatureC !== undefined
                            ? `/ ${Math.round(cur.apparentTemperatureC)}°`
                            : ''}
                        </span>
                      </div>
                    </div>

                    <div className="rounded-lg border border-border bg-elevated px-3 py-2">
                      <div className="flex items-center gap-1.5 text-[11px] text-muted-foreground">
                        <Wind className="h-3.5 w-3.5" strokeWidth={1.5} />
                        Wind
                      </div>
                      <div className="mt-1 font-mono text-sm font-semibold tabular-nums">
                        {cur?.windSpeedKmh !== null && cur?.windSpeedKmh !== undefined
                          ? `${Math.round(cur.windSpeedKmh)} km/h`
                          : '—'}
                        <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                          {compassLabel(cur?.windDirectionDeg ?? null)}
                        </span>
                      </div>
                    </div>
                  </div>

                  {/* CAMS Regional Baseline */}
                  <div className="flex items-center justify-between rounded-lg border border-border bg-elevated px-3 py-2 text-xs">
                    <div>
                      <div className="text-[11px] text-muted-foreground">
                        CAMS PM2.5 ·{' '}
                        {city.aqiScale === 'INDIA_NAQI'
                          ? 'Forecast PM2.5 Proxy (not CPCB)'
                          : 'US AQI'}
                      </div>
                      <div className="mt-0.5 font-mono font-semibold tabular-nums">
                        {cur?.pm25UgM3 !== null && cur?.pm25UgM3 !== undefined
                          ? `${cur.pm25UgM3.toFixed(1)} µg/m³`
                          : '—'}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      {indiaNaqi && indiaNaqi.aqi !== null ? (
                        <>
                          <div className="text-sm font-semibold">{indiaNaqi.aqi}</div>
                          <div className="text-[11px] text-muted-foreground">
                            {indiaNaqi.category}
                          </div>
                        </>
                      ) : (
                        <>
                          <div className="text-sm font-semibold">
                            {cur?.usAqi !== null && cur?.usAqi !== undefined
                              ? Math.round(cur.usAqi)
                              : '—'}
                          </div>
                          <div className="text-[11px] text-muted-foreground">US AQI</div>
                        </>
                      )}
                    </div>
                  </div>

                  {/* Nearest Live OpenAQ Station */}
                  <div className="rounded-lg border border-border bg-surface px-3 py-2 text-[11px]">
                    <div className="flex items-center justify-between gap-2">
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Radio className="h-3.5 w-3.5 text-muted-foreground" strokeWidth={1.5} />
                        OpenAQ Ground Sensor
                      </span>
                      <ProvenanceBadge
                        provenance={nearestStation ? 'measured' : 'unknown'}
                      />
                    </div>
                    {nearestStation ? (
                      <div className="mt-2 flex items-center justify-between gap-2 text-muted-foreground">
                        <span className="truncate">
                          {nearestStation.name} ({nearestStation.distanceKm} km ·{' '}
                          {item.stations?.stations.length ?? 0} active)
                        </span>
                        <span className="shrink-0 font-mono font-semibold tabular-nums text-foreground">
                          {nearestStation.pm25UgM3 !== null
                            ? `${nearestStation.pm25UgM3} µg/m³`
                            : 'n/a'}
                        </span>
                      </div>
                    ) : (
                      <p className="mt-1 text-muted-foreground">
                        {item.stations?.reason ?? 'Station feed unavailable — CAMS baseline active.'}
                      </p>
                    )}
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        );
      })}
    </div>
  );
}
