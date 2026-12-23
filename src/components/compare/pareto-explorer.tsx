'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  CartesianGrid,
  Cell,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Scatter,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight, Info } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import {
  PARETO_AXIS_META,
  computeParetoFrontierLine,
  extractParetoChartPoints,
  type ParetoAxisKey,
  type ParetoChartPoint,
} from '@/lib/compare/helpers';
import type { RoutedAlternative } from '@/types/citycyclist';

interface ParetoExplorerProps {
  routes: RoutedAlternative[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  plannerHrefForRoute: (routeId: string) => string;
}

const AXIS_KEYS: ParetoAxisKey[] = [
  'durationMin',
  'inhaledDoseUg',
  'totalAscentM',
  'safetyRisk',
  'heatExposure',
  'mechanicalWorkKj',
  'distanceKm',
];

export function ParetoExplorer({
  routes,
  selectedRouteId,
  onSelectRoute,
  plannerHrefForRoute,
}: ParetoExplorerProps) {
  const [xKey, setXKey] = React.useState<ParetoAxisKey>('durationMin');
  const [yKey, setYKey] = React.useState<ParetoAxisKey>('inhaledDoseUg');
  const [showDef, setShowDef] = React.useState(false);

  const { points, omittedCount } = React.useMemo(
    () => extractParetoChartPoints(routes, xKey, yKey),
    [routes, xKey, yKey],
  );
  const frontierLine = React.useMemo(() => computeParetoFrontierLine(points), [points]);
  const selectedAlt =
    routes.find((r) => r.route.id === selectedRouteId) ?? routes[0] ?? null;

  const xMeta = PARETO_AXIS_META[xKey];
  const yMeta = PARETO_AXIS_META[yKey];

  return (
    <Card>
      <CardHeader className="pb-3">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <CardTitle className="text-base">Interactive Pareto Route Explorer</CardTitle>
            <CardDescription className="mt-1 text-xs">
              Click any point to inspect its trade-offs across the page. Both axes are minimized
              (bottom-left is ideal).
            </CardDescription>
          </div>
          <button
            type="button"
            onClick={() => setShowDef((d) => !d)}
            className="inline-flex items-center gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1 text-[11px] text-muted-foreground hover:text-foreground"
          >
            <Info className="h-3.5 w-3.5 text-cc-accent" />
            <span>Definition</span>
          </button>
        </div>
        {showDef ? (
          <p className="mt-2 rounded-lg border border-primary/30 bg-primary/10 px-3 py-2 text-[11px] text-cc-accent">
            Pareto-optimal: no other candidate beats it on every minimized objective.
          </p>
        ) : null}
      </CardHeader>

      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">X-Axis:</span>
            <select
              value={xKey}
              onChange={(e) => setXKey(e.target.value as ParetoAxisKey)}
              className="rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-foreground"
            >
              {AXIS_KEYS.map((k) => (
                <option key={k} value={k}>
                  {PARETO_AXIS_META[k].label}
                </option>
              ))}
            </select>
          </label>
          <label className="flex items-center gap-2">
            <span className="text-muted-foreground">Y-Axis:</span>
            <select
              value={yKey}
              onChange={(e) => setYKey(e.target.value as ParetoAxisKey)}
              className="rounded-lg border border-border bg-elevated px-2.5 py-1 text-xs text-foreground"
            >
              {AXIS_KEYS.map((k) => (
                <option key={k} value={k}>
                  {PARETO_AXIS_META[k].label}
                </option>
              ))}
            </select>
          </label>
          {omittedCount > 0 ? (
            <span className="text-[11px] text-amber-300">
              {omittedCount} route(s) omitted (missing metric).
            </span>
          ) : null}
        </div>

        <div className="grid gap-4 lg:grid-cols-12">
          <div className="h-[300px] lg:col-span-8">
            {points.length === 0 ? (
              <div className="flex h-full items-center justify-center rounded-xl border border-border bg-elevated text-xs text-muted-foreground">
                Selected axis data unavailable (e.g. PM2.5 missing). Choose another axis.
              </div>
            ) : (
              <ResponsiveContainer width="100%" height="100%">
                <ComposedChart margin={{ top: 12, right: 20, bottom: 20, left: 10 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                  <XAxis
                    type="number"
                    dataKey="x"
                    name={xMeta.label}
                    stroke="#94A3B8"
                    fontSize={10}
                    domain={['auto', 'auto']}
                    label={{
                      value: xMeta.shortLabel,
                      position: 'insideBottom',
                      offset: -10,
                      fill: '#94A3B8',
                      fontSize: 10,
                    }}
                  />
                  <YAxis
                    type="number"
                    dataKey="y"
                    name={yMeta.label}
                    stroke="#94A3B8"
                    fontSize={10}
                    domain={['auto', 'auto']}
                    label={{
                      value: yMeta.shortLabel,
                      angle: -90,
                      position: 'insideLeft',
                      fill: '#94A3B8',
                      fontSize: 10,
                    }}
                  />
                  <Tooltip
                    cursor={{ strokeDasharray: '3 3', stroke: '#334155' }}
                    content={({ payload }) => {
                      const raw = payload?.find((p) => p.payload && 'isParetoOptimal' in p.payload)
                        ?.payload as ParetoChartPoint | undefined;
                      if (!raw) return null;
                      return (
                        <div className="rounded-lg border border-border bg-surface p-2.5 text-[11px] shadow-panel">
                          <div className="font-semibold text-foreground">{raw.label}</div>
                          <div className="mt-1 font-mono text-muted-foreground tabular-nums">
                            {xMeta.shortLabel}: {raw.x} · {yMeta.shortLabel}: {raw.y}
                          </div>
                          {raw.isParetoOptimal ? (
                            <div className="mt-1 text-emerald-400">Pareto-optimal (Frontier)</div>
                          ) : (
                            <div className="mt-1 text-amber-300">
                              Dominated by: {raw.dominatedByLabels.join(', ') || 'Another option'}
                            </div>
                          )}
                        </div>
                      );
                    }}
                  />
                  {frontierLine.length >= 2 ? (
                    <Line
                      data={frontierLine}
                      type="linear"
                      dataKey="y"
                      stroke="#00E5FF"
                      strokeWidth={2}
                      strokeDasharray="5 4"
                      dot={false}
                      isAnimationActive={false}
                    />
                  ) : null}
                  <Scatter
                    data={points}
                    isAnimationActive={false}
                    onClick={(pt) => {
                      const id = (pt as unknown as ParetoChartPoint)?.id;
                      if (id) onSelectRoute(id);
                    }}
                  >
                    {points.map((pt) => {
                      const isSel = pt.id === selectedRouteId;
                      return (
                        <Cell
                          key={pt.id}
                          fill={pt.isParetoOptimal ? pt.color : '#64748B'}
                          fillOpacity={pt.isParetoOptimal ? 0.95 : 0.6}
                          stroke={isSel ? '#F8FAFC' : '#070B14'}
                          strokeWidth={isSel ? 3 : 1.5}
                          cursor="pointer"
                        />
                      );
                    })}
                  </Scatter>
                </ComposedChart>
              </ResponsiveContainer>
            )}
          </div>

          {/* Selected Route Detail Card */}
          <div className="flex flex-col justify-between gap-3 rounded-xl border border-border bg-elevated p-4 lg:col-span-4">
            {selectedAlt ? (
              <>
                <div className="space-y-2.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-2 text-sm font-semibold">
                      <span
                        className="h-3 w-3 rounded-full"
                        style={{ backgroundColor: selectedAlt.route.color }}
                      />
                      {selectedAlt.route.label}
                    </span>
                    {selectedAlt.route.isParetoOptimal ? (
                      <Badge variant="measured" className="text-[10px]">
                        Pareto Optimal
                      </Badge>
                    ) : (
                      <Badge variant="unknown" className="text-[10px]">
                        Rank {selectedAlt.paretoRank}
                      </Badge>
                    )}
                  </div>

                  {selectedAlt.route.explanation.vsFastest ? (
                    <div className="rounded-lg bg-surface px-2.5 py-2 font-mono text-[11px] tabular-nums text-muted-foreground">
                      vs Fastest:{' '}
                      {(selectedAlt.route.explanation.vsFastest.durationDeltaS / 60).toFixed(1)} min
                      · {Math.round(selectedAlt.route.explanation.vsFastest.distanceDeltaM)} m
                      {selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct !== null
                        ? ` · ${selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct > 0 ? '+' : ''}${selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct.toFixed(0)}% dose`
                        : ''}
                    </div>
                  ) : null}

                  <ul className="space-y-1 text-xs text-muted-foreground">
                    {selectedAlt.whySelected.map((b, i) => (
                      <li key={i}>• {b}</li>
                    ))}
                  </ul>
                </div>

                <Button asChild size="sm" className="w-full">
                  <Link href={plannerHrefForRoute(selectedAlt.route.id)}>
                    <span>Open on Planner Map</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </Button>
              </>
            ) : (
              <p className="text-xs text-muted-foreground">Select a route dot to inspect details.</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
