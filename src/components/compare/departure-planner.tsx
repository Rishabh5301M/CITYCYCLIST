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
  const [isDark, setIsDark] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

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
    <div className="glass-card space-y-4 rounded-2xl p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
            <Clock className="h-4 w-4 text-brand" aria-hidden="true" />
            <span>Departure-Time Planner</span>
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Based on hourly modelled Open-Meteo forecasts (~45 km CAMS grid). Ranks daytime &amp;
            evening cycling hours for{' '}
            <strong className="text-foreground">{selectedAlt?.route.label ?? 'active route'}</strong>.
          </p>
        </div>
        {recommended ? (
          <Button asChild size="sm" variant="primary" className="min-h-[38px]">
            <Link
              href={applyDepartureHref(
                Math.max(0, Math.min(23, Math.round(recommended.hoursFromNow))),
              )}
            >
              <span>Apply {recommended.localLabel}</span>
              <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
            </Link>
          </Button>
        ) : null}
      </div>

      {windows.length === 0 ? (
        <p className="rounded-md border border-border bg-subtle p-4 text-xs text-muted-foreground">
          Hourly forecast unavailable — departure optimization omitted.
        </p>
      ) : (
        <>
          <div className="h-[220px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={chronoData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                <XAxis dataKey="label" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis yAxisId="left" stroke={isDark ? '#5EEAD4' : '#0284C7'} fontSize={11} unit="µg" />
                <YAxis yAxisId="right" orientation="right" stroke="#E8A317" fontSize={11} unit="°C" />
                <Tooltip
                  cursor={{ fill: isDark ? 'rgba(13, 148, 136, 0.14)' : 'rgba(2, 132, 199, 0.08)' }}
                  contentStyle={{
                    backgroundColor: isDark ? '#16201D' : '#181A1F',
                    border: isDark ? '1px solid #293833' : '1px solid #272C35',
                    borderRadius: 12,
                    fontSize: 12,
                    color: '#FFFFFF',
                  }}
                  itemStyle={{ color: '#FFFFFF' }}
                  labelStyle={{ color: '#CBD5E1' }}
                />
                <Bar yAxisId="left" dataKey="dose" name="Est. Inhaled Dose (µg)" radius={[6, 6, 0, 0]}>
                  {chronoData.map((entry, idx) => (
                    <Cell
                      key={idx}
                      fill={
                        entry.isRec
                          ? isDark
                            ? '#0D9488'
                            : '#0284C7'
                          : isDark
                            ? '#3B4E49'
                            : '#94A3B8'
                      }
                    />
                  ))}
                </Bar>
                <Line
                  yAxisId="right"
                  type="monotone"
                  dataKey="temp"
                  name="Feels Like (°C)"
                  stroke="#E8A317"
                  strokeWidth={2.2}
                  dot={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>

          {/* Desktop Table */}
          <div className="hidden overflow-x-auto rounded-lg border border-border md:block">
            <table className="w-full min-w-[660px] text-left text-xs">
              <thead className="border-b border-border bg-subtle text-[11px] text-muted-foreground">
                <tr>
                  <th className="px-3 py-2 font-medium">Local Hour</th>
                  <th className="px-3 py-2 text-right font-medium">CAMS PM₂.₅</th>
                  <th className="px-3 py-2 text-right font-medium">Est. Dose</th>
                  <th className="px-3 py-2 text-right font-medium">Feels °C</th>
                  <th className="px-3 py-2 text-right font-medium">Rain %</th>
                  <th className="px-3 py-2 text-right font-medium">UV</th>
                  <th className="px-3 py-2 text-right font-medium">Wind</th>
                  <th className="px-3 py-2 text-right font-medium">Score</th>
                  <th className="px-3 py-2 font-medium">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border bg-surface">
                {windows.slice(0, 8).map((w) => (
                  <tr
                    key={w.departureIso}
                    className={w.isRecommended ? 'bg-[var(--brand-soft)]/50' : ''}
                  >
                    <td className="px-3 py-2 font-sans tabular-nums text-foreground">
                      {w.localLabel}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.predictedPm25UgM3 !== null ? `${w.predictedPm25UgM3} µg/m³` : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.estimatedInhaledDoseUg !== null
                        ? `${w.estimatedInhaledDoseUg.toFixed(1)} µg`
                        : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.apparentTemperatureC !== null ? `${w.apparentTemperatureC}°` : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.precipitationProbabilityPct !== null &&
                      w.precipitationProbabilityPct !== undefined
                        ? `${w.precipitationProbabilityPct}%`
                        : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.uvIndex !== null ? w.uvIndex.toFixed(0) : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans tabular-nums">
                      {w.windSpeedMps !== null ? `${w.windSpeedMps.toFixed(1)} m/s` : 'Unknown'}
                    </td>
                    <td className="px-3 py-2 text-right font-sans font-semibold tabular-nums text-foreground">
                      {Math.round(w.recommendationScore)}
                    </td>
                    <td className="px-3 py-2">
                      {w.isRecommended ? (
                        <Badge variant="measured">Recommended</Badge>
                      ) : (
                        <span className="text-[11px] text-muted-foreground">Candidate</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Mobile Stacked Hour Cards */}
          <div className="space-y-2 md:hidden">
            {windows.slice(0, 6).map((w) => (
              <div
                key={w.departureIso}
                className={`rounded-lg border p-3 text-xs ${
                  w.isRecommended
                    ? 'border-brand bg-[var(--brand-soft)]/50'
                    : 'border-border bg-subtle'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-sans font-semibold tabular-nums text-foreground">
                    {w.localLabel}
                  </span>
                  {w.isRecommended ? (
                    <Badge variant="measured">Recommended</Badge>
                  ) : (
                    <span className="font-sans text-[11px] tabular-nums text-muted-foreground">
                      Score {Math.round(w.recommendationScore)}
                    </span>
                  )}
                </div>
                <div className="mt-1.5 grid grid-cols-3 gap-2 font-sans text-[11px] tabular-nums text-muted-foreground">
                  <span>
                    Dose{' '}
                    <strong className="text-foreground">
                      {w.estimatedInhaledDoseUg !== null
                        ? `${w.estimatedInhaledDoseUg.toFixed(1)}µg`
                        : 'Unknown'}
                    </strong>
                  </span>
                  <span>
                    Feels{' '}
                    <strong className="text-foreground">
                      {w.apparentTemperatureC !== null ? `${w.apparentTemperatureC}°` : '—'}
                    </strong>
                  </span>
                  <span>
                    Rain{' '}
                    <strong className="text-foreground">
                      {w.precipitationProbabilityPct !== null &&
                      w.precipitationProbabilityPct !== undefined
                        ? `${w.precipitationProbabilityPct}%`
                        : '—'}
                    </strong>
                  </span>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
