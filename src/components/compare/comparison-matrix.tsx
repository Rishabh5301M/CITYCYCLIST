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
import { RouteSwatch } from '@/components/ui/route-swatch';
import { Surface } from '@/components/ui/surface';
import { ROUTE_VISUAL_STYLES } from '@/lib/constants';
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

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-strong)',
  borderRadius: 10,
  fontSize: 11,
  color: 'var(--text-primary)',
};

function makeUniqueShortLabels(routes: RoutedAlternative[]): string[] {
  const counts = new Map<string, number>();
  const baseLabels = routes.map((r) => {
    const lbl = r.route.label;
    if (lbl.startsWith('Diverse')) return 'Alt';
    if (lbl.startsWith('Lowest')) return 'Low Exp';
    if (lbl.startsWith('Low-Arterial')) return 'Low Art';
    if (lbl.includes(' ')) return lbl.split(' ')[0] ?? lbl;
    return lbl;
  });
  for (const b of baseLabels) {
    counts.set(b, (counts.get(b) ?? 0) + 1);
  }
  const seen = new Map<string, number>();
  return baseLabels.map((b) => {
    if ((counts.get(b) ?? 0) <= 1) return b;
    const idx = (seen.get(b) ?? 0) + 1;
    seen.set(b, idx);
    return `${b} ${idx}`;
  });
}

export function ComparisonMatrix({
  routes,
  selectedRouteId,
  onSelectRoute,
}: ComparisonMatrixProps) {
  const [showRadar, setShowRadar] = React.useState(false);
  const [showMatrix, setShowMatrix] = React.useState(false);

  const rows: MatrixRowDef[] = React.useMemo(
    () => [
      {
        group: 'Geometry & Time',
        label: 'Distance',
        provenance: 'OSM Graph',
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
        provenance: 'GLO-90',
        value: (r) =>
          `${r.effortSummary.totalAscentM.toFixed(0)} m / ${r.effortSummary.totalDescentM.toFixed(0)} m`,
        raw: (r) => r.effortSummary.totalAscentM,
        prefer: 'min',
      },
      {
        group: 'Geometry & Time',
        label: 'Max / Steepest 100 m',
        provenance: 'GLO-90',
        value: (r) =>
          `${r.effortSummary.maxGradePct.toFixed(1)}% / ${r.effortSummary.steepest100mGradePct.toFixed(1)}%`,
        raw: (r) => r.effortSummary.steepest100mGradePct,
        prefer: 'min',
      },
      {
        group: 'Effort',
        label: 'Avg Rider Power',
        provenance: 'Modelled',
        value: (r) =>
          r.effortSummary.avgMotorAssistWatts > 0
            ? `${r.effortSummary.avgRiderPowerWatts.toFixed(0)} W (+${r.effortSummary.avgMotorAssistWatts.toFixed(0)} W motor)`
            : `${r.effortSummary.avgRiderPowerWatts.toFixed(0)} W`,
        raw: (r) => r.effortSummary.avgRiderPowerWatts,
        prefer: 'min',
      },
      {
        group: 'Effort',
        label: 'Mechanical Work / Energy',
        provenance: 'Modelled',
        value: (r) =>
          `${r.effortSummary.totalWorkKj.toFixed(0)} kJ · ${r.effortSummary.energyKcal.toFixed(0)} kcal`,
        raw: (r) => r.effortSummary.totalWorkKj,
        prefer: 'min',
      },
      {
        group: 'Effort',
        label: 'Difficulty (1–10)',
        provenance: 'Estimated',
        value: (r) => `${r.effortSummary.difficultyScore.toFixed(1)}/10`,
        raw: (r) => r.effortSummary.difficultyScore,
        prefer: 'min',
      },
      {
        group: 'Effort',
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
        group: 'Air Quality',
        label: 'Est. Avg PM₂.₅',
        provenance: 'CAMS + context',
        value: (r) =>
          r.pollutionSummary.avgPm25UgM3 !== null
            ? `${r.pollutionSummary.avgPm25UgM3.toFixed(1)} µg/m³`
            : 'Unknown',
        raw: (r) => r.pollutionSummary.avgPm25UgM3,
        prefer: 'min',
      },
      {
        group: 'Air Quality',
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
        group: 'Air Quality',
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
        group: 'Air Quality',
        label: 'PM₂.₅ Factors & OpenAQ',
        provenance: 'Model/Est.',
        value: (r) => {
          const fb = r.pollutionSummary.factorBreakdown;
          if (!fb) return '—';
          const parts = [
            `CAMS ${fb.baselineCamsPm25UgM3?.toFixed(1) ?? '—'}`,
            fb.primaryArterialAdjustmentPct
              ? `Art ${fb.primaryArterialAdjustmentPct > 0 ? '+' : ''}${fb.primaryArterialAdjustmentPct}%`
              : null,
            fb.residentialAdjustmentPct ? `Res ${fb.residentialAdjustmentPct}%` : null,
            fb.cyclewayAdjustmentPct ? `Cyc ${fb.cyclewayAdjustmentPct}%` : null,
            fb.parkAdjacencyAdjustmentPct ? `Park ${fb.parkAdjacencyAdjustmentPct}%` : null,
            fb.openAqCalibration.applied
              ? `OpenAQ ×${fb.openAqCalibration.biasRatio.toFixed(2)}`
              : 'OpenAQ off',
          ].filter(Boolean);
          return parts.join(' · ');
        },
        raw: () => null,
      },
      {
        group: 'Safety & Surface',
        label: 'Cycleway Coverage',
        provenance: 'OSM',
        value: (r) => `${r.safetySummary.wayTypeBreakdownPct.dedicatedCycleway.toFixed(1)}%`,
        raw: (r) => r.safetySummary.wayTypeBreakdownPct.dedicatedCycleway,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface',
        label: 'Paved / Rough / Unknown',
        provenance: 'OSM',
        value: (r) =>
          `${r.safetySummary.surfaceBreakdownPct.smoothPaved.toFixed(0)}% / ${r.safetySummary.surfaceBreakdownPct.roughOrUnpaved.toFixed(0)}% / ${r.safetySummary.surfaceBreakdownPct.unknown.toFixed(0)}%`,
        raw: (r) => r.safetySummary.surfaceBreakdownPct.smoothPaved,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface',
        label: 'Safety Suitability',
        provenance: 'Estimated',
        value: (r) => `${r.safetySummary.avgScore.toFixed(1)}/100`,
        raw: (r) => r.safetySummary.avgScore,
        prefer: 'max',
      },
      {
        group: 'Safety & Surface',
        label: 'Complex Junctions',
        provenance: 'OSM',
        value: (r) =>
          `${r.safetySummary.complexJunctionCount} (${r.safetySummary.highSeverityJunctionCount} high)`,
        raw: (r) => r.safetySummary.complexJunctionCount,
        prefer: 'min',
      },
      {
        group: 'Weather & Shade',
        label: 'Temp / Feels-like',
        provenance: 'Modelled',
        value: (r) =>
          r.thermalSummary.avgTemperatureC !== null
            ? `${r.thermalSummary.avgTemperatureC.toFixed(1)}°C / ${r.thermalSummary.avgApparentTemperatureC?.toFixed(0) ?? '—'}°C`
            : 'Unknown',
        raw: () => null,
      },
      {
        group: 'Weather & Shade',
        label: 'Shade / Headwind',
        provenance: 'Estimated',
        value: (r) =>
          `${Math.round(r.thermalSummary.avgShadeFraction * 100)}% · ${
            r.thermalSummary.avgHeadwindMps !== null
              ? `${r.thermalSummary.avgHeadwindMps > 0 ? '+' : ''}${r.thermalSummary.avgHeadwindMps.toFixed(1)} m/s`
              : 'Unknown'
          }`,
        raw: (r) => r.thermalSummary.avgShadeFraction,
        prefer: 'max',
      },
      {
        group: 'Audit',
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
      {/* Supporting Comparison Charts */}
      <div className="grid gap-4 lg:grid-cols-3">
        <Surface variant="flat" padding="md" className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Travel Time vs Ascent</h3>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={timeAscentData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                <XAxis dataKey="name" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis yAxisId="time" stroke="#D18A38" fontSize={11} unit="m" />
                <YAxis yAxisId="ascent" orientation="right" stroke="#7967B8" fontSize={11} unit="m" />
                <Tooltip
                  cursor={{ fill: 'rgba(15, 118, 110, 0.08)' }}
                  contentStyle={TOOLTIP_STYLE}
                />
                <Bar yAxisId="time" dataKey="timeMin" name="Time (min)" fill="#D18A38" radius={[4, 4, 0, 0]} />
                <Bar yAxisId="ascent" dataKey="ascentM" name="Ascent (m)" fill="#7967B8" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Surface>

        <Surface variant="flat" padding="md" className="space-y-2">
          <div>
            <h3 className="text-sm font-semibold text-foreground">
              Inhaled PM₂.₅ Dose (sensitivity range)
            </h3>
            <p className="text-[11px] text-muted-foreground">
              Model assumptions, not a statistical confidence interval.
            </p>
          </div>
          <div className="h-[200px]">
            {doseData.length === 0 ? (
              <div className="flex h-full items-center justify-center text-xs text-muted-foreground">
                PM₂.₅ baseline unavailable — dose omitted.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={doseData}>
                  <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                  <XAxis dataKey="name" stroke="var(--text-secondary)" fontSize={11} />
                  <YAxis stroke="var(--text-secondary)" fontSize={11} unit="µg" />
                  <Tooltip
                    cursor={{ fill: 'rgba(15, 118, 110, 0.08)' }}
                    contentStyle={TOOLTIP_STYLE}
                  />
                  <Bar dataKey="dose" name="Dose (µg)" fill="#18866B" radius={[4, 4, 0, 0]}>
                    <ErrorBar dataKey="err" width={6} strokeWidth={1.8} stroke="#0F766E" />
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            )}
          </div>
        </Surface>

        <Surface variant="flat" padding="md" className="space-y-2">
          <h3 className="text-sm font-semibold text-foreground">Safety Score &amp; Cycleway %</h3>
          <div className="h-[220px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={safetyData}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                <XAxis dataKey="name" stroke="var(--text-secondary)" fontSize={11} />
                <YAxis stroke="var(--text-secondary)" fontSize={11} domain={[0, 100]} />
                <Tooltip
                  cursor={{ fill: 'rgba(15, 118, 110, 0.08)' }}
                  contentStyle={TOOLTIP_STYLE}
                />
                <Bar dataKey="safety" name="Safety (0–100)" fill="#3979B8" radius={[4, 4, 0, 0]} />
                <Bar dataKey="cycleway" name="Cycleway %" fill="#0F766E" radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Surface>
      </div>

      {/* Collapsible Radar Summary */}
      <Surface variant="flat" padding="none" className="overflow-hidden">
        <button
          type="button"
          onClick={() => setShowRadar((s) => !s)}
          aria-expanded={showRadar}
          className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-foreground hover:bg-subtle"
        >
          <span>Show Radar Summary (normalized 0–100 view)</span>
          {showRadar ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>
        {showRadar ? (
          <div className="space-y-2 border-t border-border px-4 py-4">
            <p className="text-[11px] text-muted-foreground">
              Relative 0–100 chart score (not a safe-air rating). Clean Air uses exponential
              scaling so route differences remain visible at high regional PM₂.₅.
            </p>
            <div className="h-[280px]">
              <ResponsiveContainer width="100%" height="100%">
                <RadarChart data={radar.data}>
                  <PolarGrid stroke="var(--border-default)" />
                  <PolarAngleAxis dataKey="subject" stroke="var(--text-secondary)" fontSize={11} />
                  <PolarRadiusAxis
                    angle={90}
                    domain={[0, 100]}
                    tick={{ fontSize: 11, fill: 'var(--text-muted)' }}
                  />
                  <Tooltip
                    contentStyle={TOOLTIP_STYLE}
                    formatter={(value) => [`${value}/100`, undefined]}
                  />
                  {radar.series.map((s) => {
                    const matched = routes.find((r) => r.route.id === s.id);
                    const strokeColor = matched
                      ? ROUTE_VISUAL_STYLES[matched.route.profileId].stroke
                      : s.color;
                    return (
                      <Radar
                        key={s.id}
                        name={s.label}
                        dataKey={s.id}
                        stroke={strokeColor}
                        fill={strokeColor}
                        fillOpacity={0.12}
                        strokeWidth={2}
                      />
                    );
                  })}
                </RadarChart>
              </ResponsiveContainer>
            </div>
          </div>
        ) : null}
      </Surface>

      {/* Collapsed-by-Default Advanced Technical Matrix */}
      <Surface variant="flat" padding="none" className="overflow-hidden">
        <button
          type="button"
          onClick={() => setShowMatrix((m) => !m)}
          aria-expanded={showMatrix}
          className="flex min-h-[48px] w-full items-center justify-between px-4 py-3 text-left text-xs font-semibold text-foreground hover:bg-subtle"
        >
          <span>Show full technical matrix ({rows.length} metrics)</span>
          {showMatrix ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
        </button>

        {showMatrix ? (
          <div className="border-t border-border">
            {/* Desktop Sticky-Column Table */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full min-w-[680px] text-left text-xs">
                <thead className="border-b border-border bg-subtle text-[11px]">
                  <tr>
                    <th className="sticky left-0 z-10 bg-subtle px-4 py-2.5 font-medium text-muted-foreground">
                      Metric (Provenance)
                    </th>
                    {routes.map((r) => {
                      const isSel = r.route.id === selectedRouteId;
                      return (
                        <th
                          key={r.route.id}
                          onClick={() => onSelectRoute(r.route.id)}
                          className={`cursor-pointer px-3 py-2.5 font-semibold transition-colors ${
                            isSel ? 'bg-[var(--brand-soft)] text-foreground' : 'hover:bg-surface'
                          }`}
                        >
                          <RouteSwatch
                            profileId={r.route.profileId}
                            labelOverride={r.route.label}
                          />
                          <div className="mt-1">
                            {r.route.isParetoOptimal ? (
                              <Badge variant="measured">Pareto</Badge>
                            ) : (
                              <Badge variant="unknown">Rank {r.paretoRank}</Badge>
                            )}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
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
                      <tr key={row.label} className="hover:bg-subtle/60">
                        <td className="sticky left-0 z-10 bg-surface px-4 py-2">
                          <div className="font-medium text-foreground">{row.label}</div>
                          <div className="text-[11px] text-muted-foreground">{row.provenance}</div>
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
                                isSel ? 'bg-[var(--brand-soft)]/45' : ''
                              } ${
                                isBest
                                  ? 'font-semibold text-[var(--status-success-fg)]'
                                  : 'text-muted-foreground'
                              }`}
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

            {/* Mobile Stacked Per-Route Key/Value Cards (zero horizontal overflow) */}
            <div className="space-y-3 p-4 md:hidden">
              {routes.map((r) => (
                <div
                  key={r.route.id}
                  className="rounded-lg border border-border bg-subtle p-3 text-xs"
                >
                  <div className="mb-2 flex items-center justify-between border-b border-border pb-2">
                    <RouteSwatch profileId={r.route.profileId} labelOverride={r.route.label} />
                    {r.route.isParetoOptimal ? (
                      <Badge variant="measured">Pareto</Badge>
                    ) : (
                      <Badge variant="unknown">Rank {r.paretoRank}</Badge>
                    )}
                  </div>
                  <dl className="divide-y divide-border/70">
                    {rows.map((row) => (
                      <div key={row.label} className="flex items-baseline justify-between gap-3 py-1.5">
                        <dt className="text-[11px] text-muted-foreground">{row.label}</dt>
                        <dd className="text-right font-mono text-[11px] font-medium tabular-nums text-foreground">
                          {row.value(r)}
                        </dd>
                      </div>
                    ))}
                  </dl>
                </div>
              ))}
            </div>
          </div>
        ) : null}
      </Surface>
    </div>
  );
}
