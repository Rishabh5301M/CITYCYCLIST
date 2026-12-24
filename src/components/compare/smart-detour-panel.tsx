'use client';

import * as React from 'react';
import Link from 'next/link';
import { ArrowRight, GitBranch, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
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
    <Surface variant="flat" padding="lg" className="space-y-4">
      <div>
        <h2 className="flex items-center gap-2 text-base font-semibold text-foreground">
          <ShieldAlert className="h-4 w-4 text-[var(--status-warning-stroke)]" aria-hidden="true" />
          <span>Smart Detour Calculator</span>
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Top 3 distinct problematic segments along{' '}
          <strong className="text-foreground">{selectedAlt?.route.label ?? 'active route'}</strong>.
          Simulate real A* reroutes excluding each segment.
        </p>
      </div>

      <div className="space-y-3">
        {segments.length === 0 ? (
          <p className="text-xs text-muted-foreground">No segments available for detour analysis.</p>
        ) : (
          segments.map((seg) => {
            const res = results[seg.edgeId];
            return (
              <div
                key={seg.edgeId}
                className="space-y-2 rounded-lg border border-border bg-subtle p-3.5 text-xs"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold text-foreground">{seg.streetName}</span>
                    <Badge variant="estimated">{seg.category}</Badge>
                    <code className="text-[11px] text-brand">{seg.metricLabel}</code>
                  </div>
                  <Button
                    size="sm"
                    variant="secondary"
                    className="min-h-[36px] text-[11px]"
                    disabled={busyEdgeId === seg.edgeId}
                    onClick={() => void handleRun(seg)}
                  >
                    <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{busyEdgeId === seg.edgeId ? 'Computing...' : 'Simulate Detour'}</span>
                  </Button>
                </div>

                <p className="text-[11px] text-muted-foreground">{seg.reason}</p>

                {res ? (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-brand/30 bg-surface px-3 py-2 text-[11px]">
                    <div className="space-y-0.5">
                      <div className="font-medium text-foreground">{res.note}</div>
                      {res.feasible ? (
                        <div className="font-mono tabular-nums text-muted-foreground">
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
                    <Button asChild size="sm" variant="outline" className="min-h-[34px] text-[11px]">
                      <Link href={plannerHref}>
                        <span>Open Avoid Area in Planner</span>
                        <ArrowRight className="h-3 w-3" aria-hidden="true" />
                      </Link>
                    </Button>
                  </div>
                ) : null}
              </div>
            );
          })
        )}
      </div>
    </Surface>
  );
}
