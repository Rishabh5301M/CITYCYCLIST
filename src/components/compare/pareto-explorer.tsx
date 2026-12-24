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
import { RouteSwatch } from '@/components/ui/route-swatch';
import { Surface } from '@/components/ui/surface';
import { ROUTE_VISUAL_STYLES } from '@/lib/constants';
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

  const colorByRouteId = React.useMemo(
    () => new Map(routes.map((r) => [r.route.id, ROUTE_VISUAL_STYLES[r.route.profileId].stroke])),
    [routes],
  );

  return (
    <Surface variant="flat" padding="lg" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-foreground">
            Interactive Pareto Route Explorer
          </h2>
          <p className="mt-1 text-xs text-muted-foreground">
            Click any point to sync selection across cards and charts. Both axes are minimized
            (bottom-left is ideal).
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowDef((d) => !d)}
          className="inline-flex min-h-[34px] items-center gap-1.5 rounded-md border border-border bg-subtle px-2.5 py-1 text-[11px] font-medium text-muted-foreground hover:text-foreground"
        >
          <Info className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span>Definition</span>
        </button>
      </div>

      {showDef ? (
        <p className="rounded-md border border-border bg-[var(--brand-soft)] px-3 py-2 text-[11px] text-[var(--status-success-fg)]">
          Pareto-optimal: no other candidate beats this route on every minimized objective.
        </p>
      ) : null}

      <div className="flex flex-wrap items-center gap-3 text-xs">
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">X-Axis</span>
          <select
            value={xKey}
            onChange={(e) => setXKey(e.target.value as ParetoAxisKey)}
            className="min-h-[38px] rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {AXIS_KEYS.map((k) => (
              <option key={k} value={k}>
                {PARETO_AXIS_META[k].label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex items-center gap-2">
          <span className="text-muted-foreground">Y-Axis</span>
          <select
            value={yKey}
            onChange={(e) => setYKey(e.target.value as ParetoAxisKey)}
            className="min-h-[38px] rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {AXIS_KEYS.map((k) => (
              <option key={k} value={k}>
                {PARETO_AXIS_META[k].label}
              </option>
            ))}
          </select>
        </label>
        {omittedCount > 0 ? (
          <span className="text-[11px] text-[var(--status-warning-fg)]">
            {omittedCount} route(s) omitted (missing metric).
          </span>
        ) : null}
      </div>

      <div className="grid gap-4 lg:grid-cols-12">
        <div className="h-[300px] lg:col-span-8">
          {points.length === 0 ? (
            <div className="flex h-full items-center justify-center rounded-lg border border-border bg-subtle text-xs text-muted-foreground">
              Selected axis data unavailable. Choose another metric.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart margin={{ top: 12, right: 20, bottom: 22, left: 12 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                <XAxis
                  type="number"
                  dataKey="x"
                  name={xMeta.label}
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  domain={['auto', 'auto']}
                  label={{
                    value: xMeta.shortLabel,
                    position: 'insideBottom',
                    offset: -12,
                    fill: 'var(--text-secondary)',
                    fontSize: 11,
                  }}
                />
                <YAxis
                  type="number"
                  dataKey="y"
                  name={yMeta.label}
                  stroke="var(--text-secondary)"
                  fontSize={11}
                  domain={['auto', 'auto']}
                  label={{
                    value: yMeta.shortLabel,
                    angle: -90,
                    position: 'insideLeft',
                    fill: 'var(--text-secondary)',
                    fontSize: 11,
                  }}
                />
                <Tooltip
                  cursor={{ strokeDasharray: '3 3', stroke: 'var(--border-strong)' }}
                  content={({ payload }) => {
                    const raw = payload?.find((p) => p.payload && 'isParetoOptimal' in p.payload)
                      ?.payload as ParetoChartPoint | undefined;
                    if (!raw) return null;
                    return (
                      <div className="rounded-lg border border-cc-border-strong bg-surface p-2.5 text-[11px] shadow-float">
                        <div className="font-semibold text-foreground">{raw.label}</div>
                        <div className="mt-1 font-mono text-muted-foreground tabular-nums">
                          {xMeta.shortLabel}: {raw.x} · {yMeta.shortLabel}: {raw.y}
                        </div>
                        {raw.isParetoOptimal ? (
                          <div className="mt-1 font-medium text-[var(--status-success-fg)]">
                            Pareto-optimal (Frontier)
                          </div>
                        ) : (
                          <div className="mt-1 text-[var(--status-warning-fg)]">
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
                    stroke="var(--border-strong)"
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
                    const strokeColor = colorByRouteId.get(pt.id) ?? pt.color;
                    return (
                      <Cell
                        key={pt.id}
                        fill={pt.isParetoOptimal ? strokeColor : '#8A9691'}
                        fillOpacity={pt.isParetoOptimal ? 0.95 : 0.6}
                        stroke={isSel ? 'var(--text-primary)' : 'var(--bg-surface)'}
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

        {/* Selected Route Detail Panel */}
        <div className="flex flex-col justify-between gap-4 rounded-lg border border-border bg-subtle p-4 lg:col-span-4">
          {selectedAlt ? (
            <>
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <RouteSwatch
                    profileId={selectedAlt.route.profileId}
                    labelOverride={selectedAlt.route.label}
                  />
                  {selectedAlt.route.isParetoOptimal ? (
                    <Badge variant="measured">Pareto Optimal</Badge>
                  ) : (
                    <Badge variant="unknown">Rank {selectedAlt.paretoRank}</Badge>
                  )}
                </div>

                {selectedAlt.route.explanation.vsFastest ? (
                  <dl className="divide-y divide-border rounded-md border border-border bg-surface px-3 py-1 text-xs">
                    <div className="flex justify-between py-1.5">
                      <dt className="text-muted-foreground">Time vs Fastest</dt>
                      <dd className="font-mono font-medium tabular-nums text-foreground">
                        {selectedAlt.route.explanation.vsFastest.durationDeltaS >= 0 ? '+' : ''}
                        {(selectedAlt.route.explanation.vsFastest.durationDeltaS / 60).toFixed(1)} min
                      </dd>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <dt className="text-muted-foreground">Distance delta</dt>
                      <dd className="font-mono font-medium tabular-nums text-foreground">
                        {selectedAlt.route.explanation.vsFastest.distanceDeltaM >= 0 ? '+' : ''}
                        {Math.round(selectedAlt.route.explanation.vsFastest.distanceDeltaM)} m
                      </dd>
                    </div>
                    <div className="flex justify-between py-1.5">
                      <dt className="text-muted-foreground">Est. dose delta</dt>
                      <dd className="font-mono font-medium tabular-nums text-foreground">
                        {selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct !== null
                          ? `${selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct > 0 ? '+' : ''}${selectedAlt.route.explanation.vsFastest.inhaledDoseDeltaPct.toFixed(0)}%`
                          : 'Unknown'}
                      </dd>
                    </div>
                  </dl>
                ) : null}

                <ul className="space-y-1 text-xs text-muted-foreground">
                  {selectedAlt.whySelected.slice(0, 3).map((b, i) => (
                    <li key={i}>• {b}</li>
                  ))}
                </ul>
              </div>

              <Button asChild variant="primary" size="sm" className="w-full min-h-[40px]">
                <Link href={plannerHrefForRoute(selectedAlt.route.id)}>
                  <span>Open on Planner Map</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </Link>
              </Button>
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Select a route dot to inspect details.</p>
          )}
        </div>
      </div>
    </Surface>
  );
}
