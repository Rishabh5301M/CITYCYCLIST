import { ROUTE_PROFILES, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { RouteProfileId } from '@/types/citycyclist';

export interface RouteSwatchProps {
  profileId: RouteProfileId;
  className?: string;
  showLabel?: boolean;
  labelOverride?: string;
}

/**
 * Colorblind-accessible route identifier rendering a dot + inline SVG line
 * pattern matching the route's map dash style alongside its text label.
 */
export function RouteSwatch({
  profileId,
  className,
  showLabel = true,
  labelOverride,
}: RouteSwatchProps) {
  const style = ROUTE_VISUAL_STYLES[profileId];
  const profile = ROUTE_PROFILES[profileId];
  const label = labelOverride ?? profile.shortLabel;

  return (
    <span className={cn('inline-flex min-w-0 items-center gap-1.5 text-xs font-medium text-foreground', className)}>
      <span
        className="h-2 w-2 shrink-0 rounded-full"
        style={{ backgroundColor: style.stroke }}
        aria-hidden="true"
      />
      <svg
        width="22"
        height="8"
        viewBox="0 0 22 8"
        className="shrink-0"
        aria-hidden="true"
      >
        <line
          x1="1"
          y1="4"
          x2="21"
          y2="4"
          stroke={style.stroke}
          strokeWidth={style.dashStyle === 'solid-cased' ? '3' : '2.2'}
          strokeLinecap="round"
          strokeDasharray={style.svgDashArray}
        />
      </svg>
      {showLabel ? <span className="truncate">{label}</span> : null}
    </span>
  );
}

export interface RouteBadgeProps {
  profileId: RouteProfileId;
  labelOverride?: string;
  className?: string;
}

export function RouteBadge({ profileId, labelOverride, className }: RouteBadgeProps) {
  const style = ROUTE_VISUAL_STYLES[profileId];
  const profile = ROUTE_PROFILES[profileId];
  const label = labelOverride ?? profile.shortLabel;

  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border border-border px-2.5 py-0.5 text-[11px] font-medium',
        'bg-[var(--route-badge-bg)] text-[var(--route-badge-fg)]',
        'dark:bg-[var(--route-badge-dark-bg)] dark:text-[var(--route-badge-dark-fg)]',
        className,
      )}
      style={
        {
          '--route-badge-bg': style.lightBadgeBg,
          '--route-badge-fg': style.lightBadgeFg,
          '--route-badge-dark-bg': style.darkBadgeBg,
          '--route-badge-dark-fg': style.darkBadgeFg,
        } as React.CSSProperties
      }
    >
      <svg width="16" height="6" viewBox="0 0 16 6" className="shrink-0" aria-hidden="true">
        <line
          x1="1"
          y1="3"
          x2="15"
          y2="3"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeDasharray={style.svgDashArray}
        />
      </svg>
      <span>{label}</span>
    </span>
  );
}
