'use client';

import * as React from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ErrorBar,
  PolarAngleAxis,
  PolarGrid,
  PolarRadiusAxis,
  Radar,
  RadarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { buildNormalizedRadarData } from '@/lib/compare/helpers';
import type { RoutedAlternative } from '@/types/citycyclist';

interface ComparisonMatrixProps {
  routes: RoutedAlternative[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
}

interface MatrixRowDef {
  group: string;
  label: string;
  provenance: string;
  value: (r: RoutedAlternative) => string;
  raw: (r: RoutedAlternative) => number | null;
  prefer?: 'min' | 'max';
}

function makeUniqueShortLabels(routes: RoutedAlternative[]): string[] {
  const counts = new Map<string, number>();
  const raw = routes.map((r, i) => {
    const base = r.route.label.trim().split(/\s+/)[0] || `R${i + 1}`;
    return base.toLowerCase() === 'diverse' ? 'Alt' : base;
  });

  for (const label of raw) {
    counts.set(label, (counts.get(label) ?? 0) + 1);
  }

  const seen = new Map<string, number>();
  return raw.map((label) => {
    const total = counts.get(label) ?? 0;
    if (total <= 1 && label !== 'Alt') return label;
    const idx = (seen.get(label) ?? 0) + 1;
    seen.set(label, idx);
    return `${label} ${idx}`;
  });
}

export function ComparisonMatrix({
  routes,
  selectedRouteId,
  onSelectRoute,
}: ComparisonMatrixProps) {
  const [showRadar, setShowRadar] = React.useState(false);

  const rows: MatrixRowDef[] = React.useMemo(
    () => [
      {
        group: 'Geometry & Time',
        label: 'Distance',
        provenance: 'Cached OSM',
        value: (r) => `${(r.effortSummary.totalDistanceM / 1000).toFixed(2)} km`,
        raw: (r) => r.effortSummary.totalDistanceM,
        prefer: 'min',
      },
      {
        group: 'Geometry & Time',
        label: 'Travel Time',
        provenance: 'Modelled',
        value: (r) => `${(r.effortSummary.totalDurationS / 60).toFixed(1)} min`,
        raw: (r) => r.effortSummary.totalDurationS,
        prefer: 'min',
      },
      {
        group: 'Geometry & Time',
        label: 'Ascent / Descent',
        provenance: 'GLO-90 smoothed',
        value: (r) =>
          `↑${r.effortSummary.totalAscentM.toFixed(0)}m / ↓${r.effortSummary.totalDescentM.toFixed(0)}m`,
        raw: (r) => r.effortSummary.totalAscentM,
        prefer: 'min',
      },
      {
        group: 'Geometry & Time',
        label: 'Max / Steepest 100m',
        provenance: 'GLO-90 smoothed',
        value: (r) =>
          `${r.effortSummary.maxGradePct.toFixed(1)}% / ${r.effortSummary.steepest100mGradePct.toFixed(1)}%`,
        raw: (r) => r.effortSummary.steepest100mGradePct,
        prefer: 'min',
      },
      {
        group: 'Effort (D)',
        label: 'Avg Rider Power',
        provenance: 'Modelled',
        value: (r) =>
          `${r.effortSummary.avgRiderPowerWatts.toFixed(0)} W${
            r.effortSummary.avgMotorAssistWatts > 0
              ? ` (+${r.effortSummary.avgMotorAssistWatts.toFixed(0)}W motor)`
              : ''
          }`,
        raw: (r) => r.effortSummary.avgRiderPowerWatts,
        prefer: 'min',
      },
      {
        group: 'Effort (D)',
        label: 'Mechanical Work / kcal',
        provenance: 'Modelled',
        value: (r) =>
          `${r.effortSummary.totalWorkKj.toFixed(0)} kJ · ${r.effortSummary.energyKcal.toFixed(0)} kcal`,
        raw: (r) => r.effortSummary.totalWorkKj,
        prefer: 'min',
      },
      {
        group: 'Effort (D)',
        label: 'Difficulty (1–10)',
        provenance: 'Estimated',
        value: (r) => `${r.effortSummary.difficultyScore.toFixed(1)}/10`,
        raw: (r) => r.effortSummary.difficultyScore,
        prefer: 'min',
      },
      {
        group: 'Effort (D)',
        label: 'Surface-Data Confidence',
        provenance: 'OSM',
        value: (r) => {
          const sc = r.effortSummary.surfaceConfidence;
          if (!sc) return 'Unknown';
          return `${sc.level} (${sc.knownSurfacePct.toFixed(0)}% known · Crr ${sc.assumedCrr})`;
        },
        raw: (r) => r.effortSummary.surfaceConfidence?.knownSurfacePct ?? 0,
        prefer: 'max',
      },
      {
        group: 'Air Quality (B)',
        label: 'Est. Avg PM2.5',
        provenance: 'CAMS + L2/L3',
        value: (r) =>
          r.pollutionSummary.avgPm25UgM3 !== null
            ? `${r.pollutionSummary.avgPm25UgM3.toFixed(1)} µg/m³`
            : 'Unknown',
        raw: (r) => r.pollutionSummary.avgPm25UgM3,
        prefer: 'min',
      },
      {
        group: 'Air Quality (B)',
        label: 'Cumulative Exposure',
        provenance: 'Estimated',
        value: (r) =>
          r.pollutionSummary.exposureUgMinM3 !== null
            ? `${r.pollutionSummary.exposureUgMinM3.toFixed(0)} µg·min/m³`
            : 'Unknown',
        raw: (r) => r.pollutionSummary.exposureUgMinM3,
        prefer: 'min',
      },
      {
        group: 'Air Quality (B)',
        label: 'Inhaled Dose (sensitivity range)',
        provenance: 'Estimated',
        value: (r) => {
          const u = r.pollutionSummary.uncertainty;
          if (u.mid === null) return 'Unknown';
          return `${u.mid.toFixed(1)} µg (${u.low?.toFixed(0) ?? '?'}–${u.high?.toFixed(0) ?? '?'})`;
        },
        raw: (r) => r.pollutionSummary.inhaledDoseUg,
        prefer: 'min',
      },
      {
        group: 'Air Quality (B)',
        label: 'PM2.5 Factors & OpenAQ L3',
        provenance: 'Model/Est.',
        value: (r) => {
          const fb = r.pollutionSummary.factorBreakdown;
          if (!fb) return '—';
          const parts = [
            `CAMS ${fb.baselineCamsPm25UgM3?.toFixed(1) ?? '—'}`,
            fb.primaryArterialAdjustmentPct ? `Art ${fb.primaryArterialAdjustmentPct > 0 ? '+' : ''}${fb.primaryArterialAdjustmentPct}%` : null,
            fb.residentialAdjustmentPct ? `Res ${fb.residentialAdjustmentPct}%` : null,
            fb.cyclewayAdjustmentPct ? `Cyc ${fb.cyclewayAdjustmentPct}%` : null,
            fb.parkAdjacencyAdjustmentPct ? `Park ${fb.parkAdjacencyAdjustmentPct}%` : null,
            fb.openAqCalibration.applied
              ? `L3 ×${fb.openAqCalibration.biasRatio.toFixed(2)} (res ${fb.openAqCalibration.stationResidualUgM3 !== null ? `${fb.openAqCalibration.stationResidualUgM3 > 0 ? '+' : ''}${fb.openAqCalibration.stationResidualUgM3}` : '—'})`
              : 'L3 off',
          ].filter(Boolean);
          return parts.join(' · ');
        },
        raw: () => null,
      },
      {
        group: 'Safety & Surface (C)',
        label: 'Cycleway Coverage',
        provenance: 'OSM',
        value: (r) => `${r.safetySummary.wayTypeBreakdownPct.dedicatedCycleway.toFixed(1)}%`,
        raw: (r) => r.safetySummary.wayTypeBreakdownPct.dedicatedCycleway,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface (C)',
        label: 'Paved / Rough / Unknown',
        provenance: 'OSM',
        value: (r) =>
          `${r.safetySummary.surfaceBreakdownPct.smoothPaved.toFixed(0)}% / ${r.safetySummary.surfaceBreakdownPct.roughOrUnpaved.toFixed(0)}% / ${r.safetySummary.surfaceBreakdownPct.unknown.toFixed(0)}%`,
        raw: (r) => r.safetySummary.surfaceBreakdownPct.smoothPaved,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface (C)',
        label: 'Safety Suitability',
        provenance: 'Estimated',
        value: (r) => `${r.safetySummary.avgScore.toFixed(1)}/100`,
        raw: (r) => r.safetySummary.avgScore,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface (C)',
        label: 'Complex Junctions',
        provenance: 'C3 OSM',
        value: (r) =>
          `${r.safetySummary.complexJunctionCount} (${r.safetySummary.highSeverityJunctionCount} high)`,
        raw: (r) => r.safetySummary.complexJunctionCount,
        prefer: 'min',
      },
      {
        group: 'Weather & Shade (E)',
        label: 'Temp / Feels-like',
        provenance: 'Modelled',
        value: (r) =>
          r.thermalSummary.avgTemperatureC !== null
            ? `${r.thermalSummary.avgTemperatureC.toFixed(1)}°C / ${r.thermalSummary.avgApparentTemperatureC?.toFixed(0) ?? '—'}°C`
            : '—',
        raw: () => null,
      },
      {
        group: 'Weather & Shade (E)',
        label: 'Shade / Headwind',
        provenance: 'Estimated',
        value: (r) =>
          `${Math.round(r.thermalSummary.avgShadeFraction * 100)}% · ${
            r.thermalSummary.avgHeadwindMps !== null
              ? `${r.thermalSummary.avgHeadwindMps > 0 ? '+' : ''}${r.thermalSummary.avgHeadwindMps.toFixed(1)} m/s`
              : '—'
          }`,
        raw: (r) => r.thermalSummary.avgShadeFraction,
        prefer: 'max',
      },
      {
        group: 'Metadata',
        label: 'Data Confidence',
        provenance: 'Audit',
        value: (r) => `${Math.round(r.route.confidence.overall * 100)}/100`,
        raw: (r) => r.route.confidence.overall,
        prefer: 'max',
      },
    ],
    [],
  );

  const chartLabels = React.useMemo(() => makeUniqueShortLabels(routes), [routes]);

  const timeAscentData = React.useMemo(
    () =>
      routes.map((r, i) => ({
        name: chartLabels[i] ?? `R${i + 1}`,
        timeMin: Number((r.effortSummary.totalDurationS / 60).toFixed(1)),
        ascentM: Number(r.effortSummary.totalAscentM.toFixed(0)),
      })),
    [routes, chartLabels],
  );

  const doseData = React.useMemo(
    () =>
      routes
        .map((r, i) => ({ r, label: chartLabels[i] ?? `R${i + 1}` }))
        .filter(({ r }) => r.pollutionSummary.inhaledDoseUg !== null)
        .map(({ r, label }) => {
          const mid = r.pollutionSummary.uncertainty.mid ?? 0;
          const low = r.pollutionSummary.uncertainty.low ?? mid;
          const high = r.pollutionSummary.uncertainty.high ?? mid;
          return {
            name: label,
            dose: Number(mid.toFixed(1)),
            err: [Number((mid - low).toFixed(1)), Number((high - mid).toFixed(1))],
          };
        }),
    [routes, chartLabels],
  );

  const safetyData = React.useMemo(
    () =>
      routes.map((r, i) => ({
        name: chartLabels[i] ?? `R${i + 1}`,
        safety: Number(r.safetySummary.avgScore.toFixed(1)),
        cycleway: Number(r.safetySummary.wayTypeBreakdownPct.dedicatedCycleway.toFixed(1)),
      })),
    [routes, chartLabels],
  );

  const radar = React.useMemo(() => buildNormalizedRadarData(routes), [routes]);

  return (
    <div className="space-y-5">
      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-base">Side-by-Side Comparison Matrix</CardTitle>
          <CardDescription className="text-xs">
            Click any route header column to sync selection across the Pareto Explorer, Departure
            Planner, and Smart Detours below.
          </CardDescription>
        </CardHeader>
        <CardContent className="p-0">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[680px] text-left text-xs">
              <thead className="border-y border-border bg-elevated text-[11px]">
                <tr>
                  <th className="sticky left-0 z-10 bg-elevated px-4 py-2.5 font-medium text-muted-foreground">
                    Metric (Provenance)
                  </th>
                  {routes.map((r) => {
                    const isSel = r.route.id === selectedRouteId;
                    return (
                      <th
                        key={r.route.id}
                        onClick={() => onSelectRoute(r.route.id)}
                        className={`cursor-pointer px-3 py-2.5 font-semibold transition-colors ${
                          isSel ? 'bg-primary/15 text-foreground' : 'hover:bg-surface/70'
                        }`}
                      >
                        <div className="flex items-center gap-1.5">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: r.route.color }}
                          />
                          <span className="truncate">{r.route.label}</span>
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {r.route.isParetoOptimal ? (
                            <Badge variant="measured" className="px-1.5 py-0 text-[9px]">
                              Pareto
                            </Badge>
                          ) : (
                            <Badge variant="unknown" className="px-1.5 py-0 text-[9px]">
                              Rank {r.paretoRank}
                            </Badge>
                          )}
                        </div>
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody className="divide-y divide-border/70">
                {rows.map((row) => {
                  const nums = routes
                    .map((r) => row.raw(r))
                    .filter((v): v is number => v !== null && Number.isFinite(v));
                  const bestVal =
                    nums.length > 1 && row.prefer
                      ? row.prefer === 'min'
                        ? Math.min(...nums)
                        : Math.max(...nums)
                      : null;

                  return (
                    <tr key={row.label} className="hover:bg-elevated/40">
                      <td className="sticky left-0 z-10 bg-surface px-4 py-2">
                        <div className="font-medium text-foreground">{row.label}</div>
                        <div className="text-[10px] text-muted-foreground">{row.provenance}</div>
                      </td>
                      {routes.map((r) => {
                        const isSel = r.route.id === selectedRouteId;
                        const rv = row.raw(r);
                        const isBest =
                          bestVal !== null && rv !== null && Math.abs(rv - bestVal) < 1e-4;
                        return (
                          <td
                            key={r.route.id}
                            onClick={() => onSelectRoute(r.route.id)}
                            className={`cursor-pointer px-3 py-2 font-mono tabular-nums ${
                              isSel ? 'bg-primary/10' : ''
                            } ${isBest ? 'font-semibold text-emerald-400' : 'text-muted-foreground'}`}
                          >
                            {row.value(r)}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </CardContent>
      </Card>

      {/* Bar Charts Grid */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Travel Time vs Ascent</CardTitle>
          </CardHeader>
          <CardContent className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeAscentData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={10} />
                <YAxis yAxisId="time" stroke="#F97316" fontSize={10} unit="m" width={36} />
                <YAxis
                  yAxisId="ascent"
                  orientation="right"
                  stroke="#A855F7"
                  fontSize={10}
                  unit="m"
                  width={36}
                />
                <Tooltip
                  cursor={{ fill: 'rgba(34, 211, 238, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0E1626',
                    border: '1px solid #1F2E4A',
                    borderRadius: 8,
                    fontSize: 11,
                  }}
                />
                <Bar
                  yAxisId="time"
                  dataKey="timeMin"
                  name="Time (min)"
                  fill="#F97316"
                  radius={[4, 4, 0, 0]}
                />
                <Bar
                  yAxisId="ascent"
                  dataKey="ascentM"
                  name="Ascent (m)"
                  fill="#A855F7"
                  radius={[4, 4, 0, 0]}
                />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Inhaled PM2.5 Dose (sensitivity range)</CardTitle>
            <p className="text-[11px] text-muted-foreground">
              Reflects model assumptions, not a statistical confidence interval.
            </p>
          </CardHeader>
          <CardContent className="h-[210px]">
            {doseData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                PM2.5 baseline unavailable — dose omitted.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={doseData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                  <XAxis dataKey="name" stroke="#64748B" fontSize={10} />
                  <YAxis stroke="#64748B" fontSize={10} unit="µg" />
                  <Tooltip
                    cursor={{ fill: 'rgba(34, 211, 238, 0.08)' }}
                    contentStyle={{
                      backgroundColor: '#0E1626',
                      border: '1px solid #1F2E4A',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                  />
                  <Bar dataKey="dose" name="Dose (µg)" fill="#22C55E" radius={[4, 4, 0, 0]}>
                    <ErrorBar dataKey="err" width={6} strokeWidth={1.8} stroke="#86EFAC" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </CardContent>
        </Card>

        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-sm">Safety Score &amp; Cycleway %</CardTitle>
          </CardHeader>
          <CardContent className="h-[210px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={safetyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                <XAxis dataKey="name" stroke="#64748B" fontSize={10} />
                <YAxis stroke="#64748B" fontSize={10} domain={[0, 100]} />
                <Tooltip
                  cursor={{ fill: 'rgba(34, 211, 238, 0.08)' }}
                  contentStyle={{
                    backgroundColor: '#0E1626',
                    border: '1px solid #1F2E4A',
                    borderRadius: 8,
                    fontSize: 11,
                  }}
                />
                <Bar dataKey="safety" name="Safety (0–100)" fill="#3B82F6" radius={[4, 4, 0, 0]} />
                <Bar dataKey="cycleway" name="Cycleway %" fill="#00E5FF" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </CardContent>
        </Card>
      </div>

      {/* Optional Collapsed Radar Summary */}
      <Card>
        <CardHeader className="py-3">
          <button
            type="button"
            onClick={() => setShowRadar((s) => !s)}
            className="flex w-full items-center justify-between text-left text-xs font-semibold text-foreground hover:text-cc-accent"
          >
            <span>Show Radar Summary (Optional normalized 0–100 desirability view)</span>
            {showRadar ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
        </CardHeader>
        {showRadar ? (
          <CardContent className="space-y-2 pt-0">
            <p className="text-[11px] text-muted-foreground">
              Normalized 0–100 desirability (higher is better). Clean Air uses exponential scaling
              so route differences remain visible even under high regional PM2.5.
            </p>
            <div className="h-[260px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radar.data}>
                  <PolarGrid stroke="#1F2E4A" />
                  <PolarAngleAxis dataKey="subject" stroke="#94A3B8" fontSize={11} />
                  <PolarRadiusAxis angle={90} domain={[0, 100]} tick={{ fontSize: 9, fill: '#64748B' }} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: '#0E1626',
                      border: '1px solid #1F2E4A',
                      borderRadius: 8,
                      fontSize: 11,
                    }}
                    formatter={(value) => [`${value}/100`, undefined]}
                  />
                  {radar.series.map((s) => (
                    <Radar
                      key={s.id}
                      name={s.label}
                      dataKey={s.id}
                      stroke={s.color}
                      fill={s.color}
                      fillOpacity={0.14}
                      strokeWidth={2}
                    />
                  ))}
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </CardContent>
        ) : null}
      </Card>
    </div>
  );
}
