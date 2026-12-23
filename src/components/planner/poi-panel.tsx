'use client';

import { MapPin, X } from 'lucide-react';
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
    <div className="pointer-events-auto w-72 max-w-[85vw] rounded-xl border border-border bg-surface/95 p-3 text-xs shadow-panel backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <MapPin className="h-3.5 w-3.5 text-cc-accent" />
          Cycling POIs ({visibleCount})
        </span>
        <div className="flex items-center gap-2">
          {activeGroups.size > 0 ? (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[10px] text-cc-accent hover:underline"
            >
              Clear
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Close POIs panel"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 4 Spatial Filters */}
      <div className="mt-2.5 grid grid-cols-2 gap-1">
        {SPATIAL_OPTIONS.map((opt) => (
          <button
            key={opt.id}
            type="button"
            onClick={() => onChangeSpatialFilter(opt.id)}
            className={`rounded-md border px-2 py-1 text-[10px] font-medium transition-colors ${
              spatialFilter === opt.id
                ? 'border-primary/60 bg-primary/15 text-cc-accent'
                : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
            }`}
          >
            {opt.id === '5min' ? `${opt.label} (~${fiveMinRadiusM}m)` : opt.label}
          </button>
        ))}
      </div>

      {/* 7 Categories */}
      <div className="mt-2.5 space-y-1">
        {POI_GROUPS.map((grp) => {
          const checked = activeGroups.has(grp.id);
          const count = countsByGroup[grp.id] ?? 0;
          return (
            <label
              key={grp.id}
              className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-2 py-1.5 transition-colors hover:bg-elevated"
            >
              <span className="flex items-center gap-2 text-[11px]">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={() => onToggleGroup(grp.id)}
                  className="accent-cyan-400"
                />
                <span
                  className="h-2.5 w-2.5 shrink-0 rounded-full"
                  style={{ backgroundColor: grp.color }}
                />
                <span className="text-foreground">{grp.label}</span>
              </span>
              <span className="font-mono text-[10px] tabular-nums text-muted-foreground">
                {count}
              </span>
            </label>
          );
        })}
      </div>

      <p className="mt-2 border-t border-border/70 pt-2 text-[10px] text-muted-foreground">
        OSM POI completeness varies by city.
      </p>
    </div>
  );
}
