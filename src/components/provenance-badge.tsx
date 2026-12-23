import { Badge } from '@/components/ui/badge';
import { PROVENANCE_LABELS } from '@/lib/constants';
import type { DataProvenance } from '@/types/citycyclist';

interface ProvenanceBadgeProps {
  provenance: DataProvenance;
  source?: string;
  className?: string;
}

/**
 * Displays the exact DataProvenance tier on every metric or telemetry block.
 */
export function ProvenanceBadge({ provenance, source, className }: ProvenanceBadgeProps) {
  const info = PROVENANCE_LABELS[provenance];
  return (
    <Badge
      variant={provenance}
      title={source ? `${info.description} Source: ${source}` : info.description}
      className={className}
    >
      <span className="h-1.5 w-1.5 rounded-full bg-current" aria-hidden="true" />
      <span>{info.label}</span>
      {source ? <span className="opacity-70">· {source}</span> : null}
    </Badge>
  );
}
