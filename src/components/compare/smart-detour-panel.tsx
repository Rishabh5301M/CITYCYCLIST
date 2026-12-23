'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, GitBranch, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { pickTopProblematicSegments, type RankedProblematicSegment } from '@/lib/compare/helpers';
import type { RoutedAlternative, SmartDetourResult } from '@/types/citycyclist';

interface SmartDetourPanelProps {
  selectedAlt: RoutedAlternative | null;
  onSimulateDetour: (edgeId: string) => Promise<SmartDetourResult | null>;
  plannerHref: string;
}

export function SmartDetourPanel({
  selectedAlt,
  onSimulateDetour,
  plannerHref,
}: SmartDetourPanelProps) {
  const segments = React.useMemo(
    () => pickTopProblematicSegments(selectedAlt, 3),
    [selectedAlt],
  );
  const [busyEdgeId, setBusyEdgeId] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<Record<string, SmartDetourResult>>({});

  React.useEffect(() => {
    setResults({});
  }, [selectedAlt?.route.id]);

  async function handleRun(seg: RankedProblematicSegment) {
    setBusyEdgeId(seg.edgeId);
    try {
      const res = await onSimulateDetour(seg.edgeId);
      if (res) {
        setResults((prev) => ({ ...prev, [seg.edgeId]: res }));
      }
    } finally {
      setBusyEdgeId(null);
    }
  }

  return (
    <Card>
      <CardHeader className="pb-3">
        <CardTitle className="flex items-center gap-2 text-base">
          <ShieldAlert className="h-4 w-4 text-amber-400" />
          Smart Detour Calculator
        </CardTitle>
        <CardDescription className="text-xs">
          Top 3 distinct problematic segments along{' '}
          <strong className="text-foreground">{selectedAlt?.route.label ?? 'active route'}</strong>.
          Simulate real A* reroutes excluding each segment.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-3">
        {segments.length === 0 ? (
          <p className="text-xs text-muted-foreground">No segments available for detour analysis.</p>
        ) : (
          segments.map((seg) => {
            const res = results[seg.edgeId];
            return (
              <div
                key={seg.edgeId}
                className="rounded-xl border border-border bg-elevated p-3.5 text-xs space-y-2"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{seg.streetName}</span>
                    <Badge variant="estimated" className="px-1.5 py-0 text-[10px]">
                      {seg.category}
                    </Badge>
                    <code className="text-[11px] text-cc-accent">{seg.metricLabel}</code>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="h-7 px-2.5 text-[11px]"
                    disabled={busyEdgeId === seg.edgeId}
                    onClick={() => void handleRun(seg)}
                  >
                    <GitBranch className="h-3 w-3" />
                    <span>{busyEdgeId === seg.edgeId ? 'Computing...' : 'Simulate Detour'}</span>
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground">{seg.reason}</p>

                {res ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-primary/30 bg-surface px-3 py-2 text-[11px]">
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">{res.note}</div>
                      {res.feasible ? (
                        <div className="font-mono text-muted-foreground tabular-nums">
                          {res.deltaDurationS !== null
                            ? `${res.deltaDurationS >= 0 ? '+' : ''}${(res.deltaDurationS / 60).toFixed(1)} min`
                            : ''}{' '}
                          ·{' '}
                          {res.deltaDistanceM !== null
                            ? `${res.deltaDistanceM >= 0 ? '+' : ''}${Math.round(res.deltaDistanceM)} m`
                            : ''}{' '}
                          {res.deltaInhaledDoseUg !== null
                            ? `· ${res.deltaInhaledDoseUg >= 0 ? '+' : ''}${res.deltaInhaledDoseUg.toFixed(1)} µg dose`
                            : ''}{' '}
                          {res.deltaSafetyScore !== null
                            ? `· Safety ${res.deltaSafetyScore >= 0 ? '+' : ''}${res.deltaSafetyScore.toFixed(1)}`
                            : ''}
                        </div>
                      ) : null}
                    </div>
                    <Button asChild size="sm" variant="outline" className="h-7 px-2.5 text-[11px]">
                      <Link href={plannerHref}>
                        <span>Open Avoid Zone in Planner</span>
                        <ArrowRight className="h-3 w-3" />
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </CardContent>
    </Card>
  );
}
