'use client';

import * as React from 'react';
import { ChevronDown, ChevronRight, Layers, X } from 'lucide-react';
import { Surface } from '@/components/ui/surface';
import {
  MAP_LAYER_META,
  type MapLayerId,
  type MapLayerState,
} from '@/lib/planner/layer-config';

export type MapStyleMode = 'street' | 'cycle' | 'dark';

interface LayersDrawerProps {
  layers: MapLayerState;
  onToggleLayer: (id: MapLayerId) => void;
  onClearAll: () => void;
  mapStyleMode?: MapStyleMode;
  onChangeMapStyleMode?: (mode: MapStyleMode) => void;
  pm25Range: { min: number; max: number } | null;
  openAqStationCount: number;
  activeHazardCount: number;
  onClose: () => void;
}

const GROUPS: Array<{
  id: string;
  label: string;
  layerIds: MapLayerId[];
}> = [
  {
    id: 'cycling_infra',
    label: 'Cycling Infrastructure',
    layerIds: ['cycleways', 'shared_paths', 'unmapped_infra'],
  },
  {
    id: 'road_surface',
    label: 'Road & Surface Conditions',
    layerIds: [
      'major_roads',
      'residential',
      'high_speed',
      'complex_intersections',
      'steep_sections',
      'poor_surface',
      'street_lighting',
      'restricted_stairs',
    ],
  },
  {
    id: 'environmental',
    label: 'Environmental Overlays',
    layerIds: ['route_pm25', 'route_shade', 'route_heat_hotspots', 'openaq_stations'],
  },
];

export function LayersDrawer({
  layers,
  onToggleLayer,
  onClearAll,
  mapStyleMode = 'street',
  onChangeMapStyleMode,
  pm25Range,
  openAqStationCount,
  activeHazardCount,
  onClose,
}: LayersDrawerProps) {
  const [openGroups, setOpenGroups] = React.useState<Record<string, boolean>>({
    cycling_infra: true,
    road_surface: false,
    environmental: true,
    hazards: false,
  });

  const activeCount = Object.values(layers).filter(Boolean).length;
  const metaById = React.useMemo(
    () => new Map(MAP_LAYER_META.map((m) => [m.id, m])),
    [],
  );

  const toggleGroup = (gid: string) =>
    setOpenGroups((prev) => ({ ...prev, [gid]: !prev[gid] }));

  return (
    <Surface
      variant="float"
      padding="sm"
      className="pointer-events-auto max-h-[65vh] w-72 max-w-[88vw] overflow-y-auto rounded-2xl bg-surface-popover text-xs backdrop-blur-md dark:bg-[#16201D]/95"
    >
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <Layers className="h-3.5 w-3.5 text-sky-accent" aria-hidden="true" />
          Map Layers ({activeCount})
        </span>
        <div className="flex items-center gap-2">
          {activeCount > 0 ? (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[11px] font-medium text-sky-accent hover:underline"
            >
              Clear All
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="flex h-7 w-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-subtle hover:text-foreground"
            aria-label="Close layers panel"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Basemap Style Switcher */}
      {onChangeMapStyleMode ? (
        <div className="mt-2.5 border-b border-border pb-2.5">
          <div className="mb-1.5 text-[11px] font-semibold text-muted-foreground">
            Basemap Style
          </div>
          <div className="grid grid-cols-3 gap-1 rounded-md border border-border bg-subtle p-0.5">
            {(
              [
                { id: 'street', label: 'Street' },
                { id: 'cycle', label: 'CyclOSM' },
                { id: 'dark', label: 'Dark' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChangeMapStyleMode(opt.id)}
                className={`min-h-[30px] rounded-sm px-2 text-[11px] font-medium transition-colors ${
                  mapStyleMode === opt.id
                    ? 'bg-surface-solid text-sky-accent shadow-sm'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      ) : null}

      <div className="mt-2 divide-y divide-border">
        {GROUPS.map((grp) => {
          const isOpen = openGroups[grp.id] ?? false;
          const groupActive = grp.layerIds.filter((id) => layers[id]).length;
          return (
            <div key={grp.id} className="py-1.5">
              <button
                type="button"
                onClick={() => toggleGroup(grp.id)}
                className="flex min-h-[34px] w-full items-center justify-between rounded-sm px-1 text-left text-[11px] font-semibold text-foreground hover:bg-subtle"
              >
                <span className="inline-flex items-center gap-1.5">
                  {isOpen ? (
                    <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
                  )}
                  <span>{grp.label}</span>
                </span>
                {groupActive > 0 ? (
                  <span className="font-sans text-[11px] font-semibold text-sky-accent tabular-nums">
                    {groupActive}
                  </span>
                ) : null}
              </button>

              {isOpen ? (
                <div className="mt-1 space-y-0.5 pl-1">
                  {grp.layerIds.map((id) => {
                    const meta = metaById.get(id);
                    if (!meta) return null;
                    return (
                      <label
                        key={meta.id}
                        className="flex min-h-[34px] cursor-pointer items-center justify-between gap-2 rounded-sm px-1.5 py-1 hover:bg-subtle"
                      >
                        <span className="flex items-center gap-2 text-[11px] text-foreground">
                          <input
                            type="checkbox"
                            checked={layers[meta.id]}
                            onChange={() => onToggleLayer(meta.id)}
                            className="h-3.5 w-3.5 accent-[#0284C7]"
                          />
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full"
                            style={{ backgroundColor: meta.dotColor }}
                            aria-hidden="true"
                          />
                          <span>{meta.label}</span>
                        </span>
                        {meta.id === 'openaq_stations' ? (
                          <span className="font-sans text-[11px] text-muted-foreground tabular-nums">
                            {openAqStationCount}
                          </span>
                        ) : null}
                      </label>
                    );
                  })}

                  {grp.id === 'environmental' && layers.route_pm25 && pm25Range ? (
                    <div className="mt-1.5 rounded-sm border border-border bg-subtle px-2.5 py-1.5 text-[11px] text-muted-foreground">
                      <div className="flex justify-between font-sans tabular-nums">
                        <span>{pm25Range.min} µg/m³</span>
                        <span>{pm25Range.max} µg/m³</span>
                      </div>
                      <div
                        className="mt-1 h-1.5 w-full rounded-full"
                        style={{
                          background: 'linear-gradient(to right, #128760, #E08B17, #C65F57)',
                        }}
                      />
                    </div>
                  ) : null}

                  {grp.id === 'environmental' && layers.route_shade ? (
                    <p className="px-1.5 pt-1 text-[11px] leading-snug text-muted-foreground">
                      Sunlit amber → shaded teal (proxy based on OSM heights and parks).
                    </p>
                  ) : null}
                </div>
              ) : null}
            </div>
          );
        })}

        {/* Hazards Section */}
        <div className="py-1.5">
          <button
            type="button"
            onClick={() => toggleGroup('hazards')}
            className="flex min-h-[34px] w-full items-center justify-between rounded-sm px-1 text-left text-[11px] font-semibold text-foreground hover:bg-subtle"
          >
            <span className="inline-flex items-center gap-1.5">
              {openGroups.hazards ? (
                <ChevronDown className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-muted-foreground" aria-hidden="true" />
              )}
              <span>Hazards</span>
            </span>
            <span className="font-sans text-[11px] text-muted-foreground tabular-nums">
              {activeHazardCount}
            </span>
          </button>
          {openGroups.hazards ? (
            <p className="px-2 pt-1 text-[11px] leading-relaxed text-muted-foreground">
              {activeHazardCount > 0
                ? `${activeHazardCount} active local road report(s) shown on map. Click any marker to confirm or delete.`
                : 'No active road hazard reports in this corridor. Use Report Issue to flag one.'}
            </p>
          ) : null}
        </div>
      </div>
    </Surface>
  );
}
