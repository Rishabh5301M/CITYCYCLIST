import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Surface } from '@/components/ui/surface';
import { cn } from '@/lib/utils';
import type { DataProvenance } from '@/types/citycyclist';

export interface WhyThisRouteRow {
  label: string;
  value: string;
}

export interface WhyThisRoutePanelProps {
  title?: string;
  summary: string;
  rows: WhyThisRouteRow[];
  provenance?: DataProvenance;
  provenanceSource?: string;
  className?: string;
}

/**
 * Deterministic route explanation block: heading, optional provenance pill,
 * one plain sentence, and aligned `tabular-nums` label/value rows.
 */
export function WhyThisRoutePanel({
  title = 'Why this route',
  summary,
  rows,
  provenance,
  provenanceSource,
  className,
}: WhyThisRoutePanelProps) {
  return (
    <Surface variant="inset" padding="md" className={cn('space-y-3', className)}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-foreground">{title}</h3>
        {provenance ? <ProvenanceBadge provenance={provenance} source={provenanceSource} /> : null}
      </div>
      <p className="text-xs leading-relaxed text-secondary-foreground text-[var(--text-secondary)]">
        {summary}
      </p>
      {rows.length > 0 ? (
        <dl className="divide-y divide-border border-t border-border pt-1 text-xs">
          {rows.map((row) => (
            <div key={row.label} className="flex items-baseline justify-between gap-3 py-1.5">
              <dt className="text-muted-foreground">{row.label}</dt>
              <dd className="font-mono font-medium text-foreground tabular-nums">{row.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Surface>
  );
}
