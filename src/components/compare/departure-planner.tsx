'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  Bar,
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Clock } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { scoreDepartureWindows } from '@/lib/engines';
import type { PlannerCitySelection } from '@/lib/planner/url-state';
import type { EnvHourlyPoint, RoutedAlternative } from '@/types/citycyclist';

interface DeparturePlannerProps {
  city: PlannerCitySelection;
  selectedAlt: RoutedAlternative | null;
  hourly: EnvHourlyPoint[];
  applyDepartureHref: (hourOffset: number) => string;
}

const TZ_MAP: Record<string, { offset: number; label: string }> = {
  delhi: { offset: 5.5, label: 'IST' },
  bengaluru: { offset: 5.5, label: 'IST' },
  'san-francisco': { offset: -8, label: 'PST' },
};

export function DeparturePlanner({
  city,
  selectedAlt,
  hourly,
  applyDepartureHref,
}: DeparturePlannerProps) {
  const tz = TZ_MAP[city] ?? { offset: 0, label: 'UTC' };

  const windows = React.useMemo(() => {
    if (!selectedAlt || hourly.length === 0) return [];
    const avgMicro =
      selectedAlt.pollutionSummary.segments.reduce(
        (sum, s) => sum + s.microenvironment.multiplier,
        0,
      ) / Math.max(1, selectedAlt.pollutionSummary.segments.length);

    return scoreDepartureWindows({
      hourly,
      routeDurationS: selectedAlt.effortSummary.totalDurationS,
      avgRiderPowerWatts: selectedAlt.effortSummary.avgRiderPowerWatts,
      microMultiplier: avgMicro,
      calibrationBiasRatio: selectedAlt.pollutionSummary.calibration.biasRatio,
      timezoneOffsetHours: tz.offset,
      tzLabel: tz.label,
      provenance: selectedAlt.pollutionSummary.provenance === 'cached' ? 'cached' : 'modelled',
    });
  }, [selectedAlt, hourly, tz.offset, tz.label]);

  const chronoData = React.useMemo(
    () =>
      [...windows]
        .sort((a, b) => a.departureIso.localeCompare(b.departureIso))
        .map((w) => ({
          label: w.localLabel.split(' ')[0],
          dose: w.estimatedInhaledDoseUg ?? 0,
          temp: w.apparentTemperatureC ?? w.temperatureC,
          isRec: w.isRecommended,
        })),
    [windows],
  );

  const recommended = windows.find((w) => w.isRecommended) ?? windows[0] ?? null;

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="flex items-center gap-2 text-base">
              <Clock className="h-4 w-4 text-cc-accent" />
              Departure-Time Planner
            </CardTitle>
            <CardDescription className="mt-1 text-xs">
              Based on hourly modelled Open-Meteo forecasts (~45 km CAMS grid). Ranks daytime &amp;
              evening cycling hours for{' '}
              <strong className="text-foreground">{selectedAlt?.route.label ?? 'active route'}</strong>.
            </CardDescription>
          </div>
          {recommended ? (
            <Button asChild size="sm" variant="default">
              <Link
                href={applyDepartureHref(
                  Math.max(0, Math.min(23, Math.round(recommended.hoursFromNow))),
                )}
              >
                <span>Apply {recommended.localLabel}</span>
                <ArrowRight className="h-3.5 w-3.5" />
              </Link>
            </Button>
          ) : null}
        </div>
      </CardHeader>

      <CardContent className="space-y-4">
        {windows.length === 0 ? (
          <p className="rounded-lg border border-border bg-elevated p-4 text-xs text-muted-foreground">
            Hourly forecast unavailable — departure optimization omitted.
          </p>
        ) : (
          <>
            <div className="h-[220px] w-full">
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart data={chronoData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                  <XAxis dataKey="label" stroke="#64748B" fontSize={10} />
                  <YAxis yAxisId="left" stroke="#22C55E" fontSize={10} unit="µg" />
                  <YAxis yAxisId="right" orientation="right" stroke="#F59E0B" fontSize={10} unit="°C" />
                  <Tooltip
                    cursor={{ fill: 'rgba(34, 211, 238, 0.08)' }}
                    contentStyle={{
                      backgroundColor: '#0E1626',
                      border: '1px solid #1F2E4A',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                  />
                  <Bar yAxisId="left" dataKey="dose" name="Est. Inhaled Dose (µg)" radius={[4, 4, 0, 0]}>
                    {chronoData.map((entry, idx) => (
                      <Cell key={idx} fill={entry.isRec ? '#22C55E' : '#334155'} />
                    ))}
                  </Bar>
                  <Line
                    yAxisId="right"
                    type="monotone"
                    dataKey="temp"
                    name="Feels Like (°C)"
                    stroke="#F59E0B"
                    strokeWidth={2}
                    dot={false}
                  />
                </ComposedChart>
              </ResponsiveContainer>
            </div>

            <div className="overflow-x-auto rounded-xl border border-border">
              <table className="w-full min-w-[660px] text-left text-xs">
                <thead className="border-b border-border bg-elevated text-[11px] text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 font-medium">Local Hour</th>
                    <th className="px-3 py-2 text-right font-medium">CAMS PM2.5</th>
                    <th className="px-3 py-2 text-right font-medium">Est. Dose</th>
                    <th className="px-3 py-2 text-right font-medium">Feels °C</th>
                    <th className="px-3 py-2 text-right font-medium">Rain %</th>
                    <th className="px-3 py-2 text-right font-medium">UV</th>
                    <th className="px-3 py-2 text-right font-medium">Wind</th>
                    <th className="px-3 py-2 text-right font-medium">Score</th>
                    <th className="px-3 py-2 font-medium">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/70 bg-surface">
                  {windows.slice(0, 8).map((w) => (
                    <tr key={w.departureIso} className={w.isRecommended ? 'bg-emerald-500/5' : ''}>
                      <td className="px-3 py-2 font-mono tabular-nums text-foreground">
                        {w.localLabel}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.predictedPm25UgM3 !== null ? `${w.predictedPm25UgM3} µg/m³` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.estimatedInhaledDoseUg !== null
                          ? `${w.estimatedInhaledDoseUg.toFixed(1)} µg`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.apparentTemperatureC !== null ? `${w.apparentTemperatureC}°` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.precipitationProbabilityPct !== null &&
                        w.precipitationProbabilityPct !== undefined
                          ? `${w.precipitationProbabilityPct}%`
                          : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.uvIndex !== null ? w.uvIndex.toFixed(0) : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono tabular-nums">
                        {w.windSpeedMps !== null ? `${w.windSpeedMps.toFixed(1)} m/s` : '—'}
                      </td>
                      <td className="px-3 py-2 text-right font-mono font-semibold tabular-nums text-foreground">
                        {Math.round(w.recommendationScore)}
                      </td>
                      <td className="px-3 py-2">
                        {w.isRecommended ? (
                          <Badge variant="measured" className="px-1.5 py-0 text-[10px]">
                            Recommended
                          </Badge>
                        ) : (
                          <span className="text-[10px] text-muted-foreground">Candidate</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </CardContent>
    </Card>
  );
}
