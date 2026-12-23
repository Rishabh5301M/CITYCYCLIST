'use client';

import { Layers, X } from 'lucide-react';
import {
  MAP_LAYER_META,
  type MapLayerId,
  type MapLayerState,
} from '@/lib/planner/layer-config';

interface LayersDrawerProps {
  layers: MapLayerState;
  onToggleLayer: (id: MapLayerId) => void;
  onClearAll: () => void;
  pm25Range: { min: number; max: number } | null;
  openAqStationCount: number;
  onClose: () => void;
}

export function LayersDrawer({
  layers,
  onToggleLayer,
  onClearAll,
  pm25Range,
  openAqStationCount,
  onClose,
}: LayersDrawerProps) {
  const infraLayers = MAP_LAYER_META.filter((l) => l.group === 'infra');
  const envLayers = MAP_LAYER_META.filter((l) => l.group === 'env');
  const activeCount = Object.values(layers).filter(Boolean).length;

  return (
    <div className="pointer-events-auto max-h-[65vh] w-72 max-w-[86vw] overflow-y-auto rounded-xl border border-border bg-surface/95 p-3 text-xs shadow-panel backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
          <Layers className="h-3.5 w-3.5 text-cc-accent" />
          Map Layers ({activeCount})
        </span>
        <div className="flex items-center gap-2">
          {activeCount > 0 ? (
            <button
              type="button"
              onClick={onClearAll}
              className="text-[10px] text-cc-accent hover:underline"
            >
              Clear All
            </button>
          ) : null}
          <button
            type="button"
            onClick={onClose}
            className="text-muted-foreground hover:text-foreground"
            aria-label="Close layers panel"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      <div className="mt-2.5 space-y-1">
        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Safety &amp; Infrastructure (C2/C3)
        </div>
        {infraLayers.map((meta) => (
          <label
            key={meta.id}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-elevated"
          >
            <span className="flex items-center gap-2 text-[11px] text-foreground">
              <input
                type="checkbox"
                checked={layers[meta.id]}
                onChange={() => onToggleLayer(meta.id)}
                className="accent-cyan-400"
              />
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: meta.dotColor }}
              />
              <span>{meta.label}</span>
            </span>
          </label>
        ))}
      </div>

      <div className="mt-3 space-y-1 border-t border-border pt-2.5">
        <div className="px-1 text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">
          Environmental Overlays
        </div>
        {envLayers.map((meta) => (
          <label
            key={meta.id}
            className="flex cursor-pointer items-center justify-between gap-2 rounded-lg px-1.5 py-1 hover:bg-elevated"
          >
            <span className="flex items-center gap-2 text-[11px] text-foreground">
              <input
                type="checkbox"
                checked={layers[meta.id]}
                onChange={() => onToggleLayer(meta.id)}
                className="accent-cyan-400"
              />
              <span
                className="h-2.5 w-2.5 shrink-0 rounded-full"
                style={{ backgroundColor: meta.dotColor }}
              />
              <span>{meta.label}</span>
            </span>
            {meta.id === 'openaq_stations' ? (
              <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                {openAqStationCount}
              </span>
            ) : null}
          </label>
        ))}

        {layers.route_pm25 && pm25Range ? (
          <div className="mt-1.5 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-[10px] text-muted-foreground">
            <div className="flex justify-between font-mono tabular-nums">
              <span>{pm25Range.min} µg/m³</span>
              <span>{pm25Range.max} µg/m³</span>
            </div>
            <div
              className="mt-1 h-1.5 w-full rounded-full"
              style={{
                background: 'linear-gradient(to right, #22C55E, #EAB308, #F97316, #EF4444)',
              }}
            />
          </div>
        ) : null}

        {layers.route_shade ? (
          <p className="mt-1 text-[10px] text-muted-foreground">
            Sunlit amber → shaded teal (low confidence: incomplete OSM heights/canopy).
          </p>
        ) : null}
      </div>
    </div>
  );
}
