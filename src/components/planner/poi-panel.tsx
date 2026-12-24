'use client';

import { MapPin, X } from 'lucide-react';
import { Surface } from '@/components/ui/surface';
import {
  POI_GROUPS,
  type PoiGroupId,
  type PoiSpatialFilter,
} from '@/lib/planner/poi-filter';

interface PoiPanelProps {
  activeGroups: Set<PoiGroupId>;
  onToggleGroup: (groupId: PoiGroupId) => void;
  onClearAll: () => void;
  spatialFilter: PoiSpatialFilter;
  onChangeSpatialFilter: (filter: PoiSpatialFilter) => void;
  countsByGroup: Record<PoiGroupId, number>;
  fiveMinRadiusM: number;
  visibleCount: number;
  onClose: () => void;
}

const SPATIAL_OPTIONS: Array<{ id: PoiSpatialFilter; label: string }> = [
  { id: 'along_route', label: 'Along route' },
  { id: '500m', label: '≤ 500 m' },
  { id: '1km', label: '≤ 1 km' },
  { id: '5min', label: '≤ 5 min ride' },
];

export function PoiPanel({
  activeGroups,
  onToggleGroup,
  onClearAll,
  spatialFilter,
  onChangeSpatialFilter,
  countsByGroup,
  fiveMinRadiusM,
  visibleCount,
  onClose,
}: PoiPanelProps) {
  return (
    <Surface
      variant="float"
      padding="sm"
      className="pointer-events-auto w-72 max-w-[88vw] rounded-2xl bg-surface-popover text-xs backdrop-blur-md dark:bg-[#16201D]/95"
    >
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <MapPin className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          Cycling POIs ({visibleCount})
        </span>
        <div className="flex items-center gap-2">
          {activeGroups.size > 0 ? (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[11px] font-medium text-brand hover:underline"
            >
              Clear
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-subtle hover:text-foreground"
            aria-label="Close POIs panel"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* 4 Spatial Filters */}
      <div className="mt-2.5 grid grid-cols-2 gap-1.5">
        {SPATIAL_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeSpatialFilter(opt.id)}
            className={`min-h-[34px] rounded-sm border px-2 py-1 text-[11px] font-medium transition-colors ${
              spatialFilter === opt.id
                ? 'border-brand bg-[var(--brand-soft)] text-brand'
                : 'border-border bg-subtle text-muted-foreground hover:text-foreground'
            }`}
          >
            {opt.id === '5min' ? `≤ 5 min (~${fiveMinRadiusM}m)` : opt.label}
          </button>
        ))}
      </div>

      {/* Category Checkboxes */}
      <div className="mt-2.5 space-y-0.5">
        {POI_GROUPS.map((grp) => {
          const checked = activeGroups.has(grp.id);
          const count = countsByGroup[grp.id] ?? 0;
          return (
            <label
              key={grp.id}
              className="flex min-h-[34px] cursor-pointer items-center justify-between gap-2 rounded-sm px-2 py-1 transition-colors hover:bg-subtle"
            >
              <span className="flex items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleGroup(grp.id)}
                  className="h-3.5 w-3.5 accent-[#0F766E]"
                />
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: grp.color }}
                  aria-hidden="true"
                />
                <span className="text-foreground">{grp.label}</span>
              </span>
              <span className="font-sans text-[11px] tabular-nums text-muted-foreground">
                {count}
              </span>
            </label>
          );
        })}
      </div>

      <p className="mt-2 border-t border-border pt-2 text-[11px] text-muted-foreground">
        OpenStreetMap POI completeness varies by city.
      </p>
    </Surface>
  );
}
