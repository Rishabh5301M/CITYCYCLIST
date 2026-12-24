'use client';

import * as React from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Layers, X } from 'lucide-react';
import { MAP_DEFAULTS } from '@/lib/constants';
import type { HexCellProperties, HexGridFeatureCollection } from '@/lib/analytics/city-insights';
import type { StationLookupResult } from '@/types/citycyclist';

export type HexLayerMode = 'infra_gap' | 'junction_density' | 'monitoring_gap';

interface InsightsHexMapProps {
  center: [number, number];
  hexGrid: HexGridFeatureCollection;
  stations: StationLookupResult | null;
  mode: HexLayerMode;
  onModeChange: (next: HexLayerMode) => void;
  isLightMode: boolean;
}

const SRC_HEX = 'cc-insights-hex';
const SRC_ST = 'cc-insights-stations';

const LAYER_OPTIONS: Array<{
  id: HexLayerMode;
  label: string;
  description: string;
  stops: Array<{ color: string; label: string }>;
}> = [
  {
    id: 'infra_gap',
    label: 'Infrastructure gap',
    description: 'Major road km without mapped cycleways',
    stops: [
      { color: '#0F766E', label: 'Low' },
      { color: '#79A89B', label: 'Moderate' },
      { color: '#D18A38', label: 'Elevated' },
      { color: '#C65F57', label: 'High' },
    ],
  },
  {
    id: 'junction_density',
    label: 'Complex junctions',
    description: '4+ way or hierarchy-jump junctions per hex',
    stops: [
      { color: '#79A89B', label: '0–4' },
      { color: '#3979B8', label: '5–14' },
      { color: '#7967B8', label: '15–24' },
      { color: '#C65F57', label: '25+' },
    ],
  },
  {
    id: 'monitoring_gap',
    label: 'Monitoring gap',
    description: 'Distance to nearest OpenAQ v3 station',
    stops: [
      { color: '#18866B', label: '< 2 km' },
      { color: '#79A89B', label: '2–4 km' },
      { color: '#D18A38', label: '4–8 km' },
      { color: '#C65F57', label: '> 8 km' },
    ],
  },
];

function hexFillColor(mode: HexLayerMode): maplibregl.ExpressionSpecification {
  if (mode === 'junction_density') {
    return [
      'interpolate',
      ['linear'],
      ['get', 'complexJunctionCount'],
      0,
      '#79A89B',
      8,
      '#3979B8',
      18,
      '#7967B8',
      30,
      '#C65F57',
    ];
  }
  if (mode === 'monitoring_gap') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'nearestStationKm'], 15],
      0,
      '#18866B',
      3,
      '#79A89B',
      6,
      '#D18A38',
      10,
      '#C65F57',
    ];
  }
  return [
    'interpolate',
    ['linear'],
    ['get', 'infraGapScore'],
    0,
    '#0F766E',
    30,
    '#79A89B',
    65,
    '#D18A38',
    90,
    '#C65F57',
  ];
}

export function InsightsHexMap({
  center,
  hexGrid,
  stations,
  mode,
  onModeChange,
  isLightMode,
}: InsightsHexMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const popoverRef = React.useRef<HTMLDivElement | null>(null);
  const [mapNotice, setMapNotice] = React.useState<string | null>(null);
  const [selectedHex, setSelectedHex] = React.useState<HexCellProperties | null>(null);
  const [layersOpen, setLayersOpen] = React.useState(false);

  const stationFc = React.useMemo<GeoJSON.FeatureCollection>(() => {
    if (!stations || stations.status !== 'available') {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: stations.stations.map((s) => ({
        type: 'Feature',
        properties: { name: s.name, pm25UgM3: s.pm25UgM3 },
        geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
      })),
    };
  }, [stations]);

  React.useEffect(() => {
    if (!layersOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLayersOpen(false);
    };
    const onPointerDown = (e: MouseEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        setLayersOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    document.addEventListener('mousedown', onPointerDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      document.removeEventListener('mousedown', onPointerDown);
    };
  }, [layersOpen]);

  const attachLayers = React.useCallback(
    (map: maplibregl.Map) => {
      if (!map.getSource(SRC_HEX)) {
        map.addSource(SRC_HEX, {
          type: 'geojson',
          data: hexGrid as unknown as GeoJSON.FeatureCollection,
        });
      }
      if (!map.getLayer('cc-hex-fill')) {
        map.addLayer({
          id: 'cc-hex-fill',
          type: 'fill',
          source: SRC_HEX,
          paint: {
            'fill-color': hexFillColor(mode),
            'fill-opacity': isLightMode ? 0.48 : 0.56,
          },
        });
      }
      if (!map.getLayer('cc-hex-outline')) {
        map.addLayer({
          id: 'cc-hex-outline',
          type: 'line',
          source: SRC_HEX,
          paint: {
            'line-color': isLightMode ? '#FFFFFF' : '#101715',
            'line-width': 1,
            'line-opacity': 0.75,
          },
        });
      }
      if (!map.getSource(SRC_ST)) {
        map.addSource(SRC_ST, { type: 'geojson', data: stationFc });
      }
      if (!map.getLayer('cc-hex-st-circle')) {
        map.addLayer({
          id: 'cc-hex-st-circle',
          type: 'circle',
          source: SRC_ST,
          paint: {
            'circle-radius': 6,
            'circle-color': '#18866B',
            'circle-stroke-color': '#FFFFFF',
            'circle-stroke-width': 2,
          },
        });
      }
    },
    [hexGrid, stationFc, mode, isLightMode],
  );

  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const primaryStyle = isLightMode ? MAP_DEFAULTS.lightStyleUrl : MAP_DEFAULTS.darkStyleUrl;
    const fallbackStyle = isLightMode
      ? MAP_DEFAULTS.fallbackLightStyleUrl
      : MAP_DEFAULTS.fallbackDarkStyleUrl;
    let triedFallback = false;
    setMapNotice(null);

    const map = new maplibregl.Map({
      container: el,
      style: primaryStyle,
      center,
      zoom: 12.2,
      attributionControl: false,
      cooperativeGestures: true,
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    mapRef.current = map;

    map.on('error', () => {
      if (!triedFallback) {
        triedFallback = true;
        setMapNotice('Primary basemap unavailable — switched to fallback style.');
        map.setStyle(fallbackStyle);
      } else {
        setMapNotice('Basemap tiles unreachable; hex-grid overlay remains active.');
      }
    });

    map.on('load', () => {
      el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      attachLayers(map);
    });
    map.on('style.load', () => attachLayers(map));

    map.on('click', 'cc-hex-fill', (ev) => {
      const p = ev.features?.[0]?.properties;
      if (!p) return;
      setSelectedHex({
        cellId: String(p.cellId ?? ''),
        edgeCount: Number(p.edgeCount ?? 0),
        totalRoadKm: Number(p.totalRoadKm ?? 0),
        complexJunctionCount: Number(p.complexJunctionCount ?? 0),
        majorRoadNoCyclewayKm: Number(p.majorRoadNoCyclewayKm ?? 0),
        infraGapScore: Number(p.infraGapScore ?? 0),
        nearestStationKm:
          p.nearestStationKm !== null &&
          p.nearestStationKm !== undefined &&
          p.nearestStationKm !== 'null'
            ? Number(p.nearestStationKm)
            : null,
      });
    });

    map.on('mouseenter', 'cc-hex-fill', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'cc-hex-fill', () => {
      map.getCanvas().style.cursor = '';
    });

    return () => {
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isLightMode]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({ center, zoom: 12.2, duration: 500 });
    setSelectedHex(null);
  }, [center]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const hexSrc = map.getSource(SRC_HEX) as maplibregl.GeoJSONSource | undefined;
    if (hexSrc) hexSrc.setData(hexGrid as unknown as GeoJSON.FeatureCollection);
    const stSrc = map.getSource(SRC_ST) as maplibregl.GeoJSONSource | undefined;
    if (stSrc) stSrc.setData(stationFc);
    if (map.getLayer('cc-hex-fill')) {
      map.setPaintProperty('cc-hex-fill', 'fill-color', hexFillColor(mode));
    }
  }, [hexGrid, stationFc, mode]);

  const activeLayer = LAYER_OPTIONS.find((l) => l.id === mode) ?? LAYER_OPTIONS[0]!;

  return (
    <div className="relative h-[280px] w-full overflow-hidden rounded-lg border border-border bg-subtle md:h-[460px]">
      <div ref={containerRef} className="h-full w-full" />

      {/* Collapsible opaque Layers popover */}
      <div ref={popoverRef} className="absolute left-3 top-3 z-10">
        <button
          type="button"
          onClick={() => setLayersOpen((o) => !o)}
          aria-expanded={layersOpen}
          className="inline-flex min-h-[36px] items-center gap-1.5 rounded-lg border border-border bg-surface px-3 text-xs font-medium text-foreground shadow-float hover:bg-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <Layers className="h-3.5 w-3.5 text-[var(--brand-primary)]" />
          <span>Layers</span>
        </button>

        {layersOpen ? (
          <div className="mt-2 w-64 rounded-lg border border-border bg-surface p-2 shadow-float">
            <div className="px-2 pb-1.5 pt-1 text-[11px] font-semibold text-muted-foreground">
              Hex-grid overlay (0.4 km cells)
            </div>
            <div className="space-y-1">
              {LAYER_OPTIONS.map((opt) => {
                const active = opt.id === mode;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => {
                      onModeChange(opt.id);
                      setLayersOpen(false);
                    }}
                    className={`w-full rounded-md border px-2.5 py-2 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                      active
                        ? 'border-[var(--brand-primary)] bg-[var(--brand-soft)]'
                        : 'border-transparent hover:bg-subtle'
                    }`}
                  >
                    <div className="text-xs font-medium text-foreground">{opt.label}</div>
                    <div className="mt-0.5 text-[11px] text-muted-foreground">
                      {opt.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        ) : null}
      </div>

      {/* Discrete opaque legend */}
      <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] text-foreground shadow-float">
        <span className="font-medium text-muted-foreground">{activeLayer.label}:</span>
        {activeLayer.stops.map((s) => (
          <span key={s.label} className="inline-flex items-center gap-1">
            <span
              className="h-2.5 w-3 rounded-sm"
              style={{ backgroundColor: s.color }}
            />
            <span>{s.label}</span>
          </span>
        ))}
        {mapNotice ? (
          <span className="text-amber-800 dark:text-amber-300">· {mapNotice}</span>
        ) : null}
      </div>

      {selectedHex ? (
        <div className="absolute right-12 top-3 z-10 w-60 rounded-lg border border-border bg-surface p-3 text-xs shadow-float">
          <div className="flex items-center justify-between gap-2">
            <span className="font-semibold text-foreground">Hex cell summary</span>
            <button
              type="button"
              onClick={() => setSelectedHex(null)}
              aria-label="Close hex cell summary"
              className="rounded p-0.5 text-muted-foreground hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            <div className="flex justify-between">
              <span>Road edges</span>
              <strong className="text-foreground">
                {selectedHex.edgeCount} ({selectedHex.totalRoadKm} km)
              </strong>
            </div>
            <div className="flex justify-between">
              <span>Major no-bikeway</span>
              <strong className="text-foreground">{selectedHex.majorRoadNoCyclewayKm} km</strong>
            </div>
            <div className="flex justify-between">
              <span>Complex junctions</span>
              <strong className="text-foreground">{selectedHex.complexJunctionCount}</strong>
            </div>
            <div className="flex justify-between">
              <span>Infra gap score</span>
              <strong className="text-foreground">{selectedHex.infraGapScore}/100</strong>
            </div>
            <div className="flex justify-between">
              <span>Nearest OpenAQ</span>
              <strong className="text-foreground">
                {selectedHex.nearestStationKm !== null
                  ? `${selectedHex.nearestStationKm} km`
                  : 'Unknown'}
              </strong>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
