'use client';

import * as React from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_DEFAULTS } from '@/lib/constants';
import type { HexCellProperties, HexGridFeatureCollection } from '@/lib/analytics/city-insights';
import type { StationLookupResult } from '@/types/citycyclist';

export type HexLayerMode = 'infra_gap' | 'junction_density' | 'monitoring_gap';

interface InsightsHexMapProps {
  center: [number, number];
  hexGrid: HexGridFeatureCollection;
  stations: StationLookupResult | null;
  mode: HexLayerMode;
  isLightMode: boolean;
}

const SRC_HEX = 'cc-insights-hex';
const SRC_ST = 'cc-insights-stations';

function hexFillColor(mode: HexLayerMode): maplibregl.ExpressionSpecification {
  if (mode === 'junction_density') {
    return [
      'interpolate',
      ['linear'],
      ['get', 'complexJunctionCount'],
      0,
      '#1E293B',
      5,
      '#3B82F6',
      15,
      '#A855F7',
      30,
      '#EF4444',
    ];
  }
  if (mode === 'monitoring_gap') {
    return [
      'interpolate',
      ['linear'],
      ['coalesce', ['get', 'nearestStationKm'], 15],
      0,
      '#10B981',
      3,
      '#F59E0B',
      8,
      '#EF4444',
    ];
  }
  return [
    'interpolate',
    ['linear'],
    ['get', 'infraGapScore'],
    0,
    '#0E7490',
    35,
    '#F59E0B',
    75,
    '#EF4444',
  ];
}

export function InsightsHexMap({
  center,
  hexGrid,
  stations,
  mode,
  isLightMode,
}: InsightsHexMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const [mapNotice, setMapNotice] = React.useState<string | null>(null);
  const [selectedHex, setSelectedHex] = React.useState<HexCellProperties | null>(null);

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

  const attachLayers = React.useCallback(
    (map: maplibregl.Map) => {
      if (!map.getSource(SRC_HEX)) {
        map.addSource(SRC_HEX, { type: 'geojson', data: hexGrid as unknown as GeoJSON.FeatureCollection });
      }
      if (!map.getLayer('cc-hex-fill')) {
        map.addLayer({
          id: 'cc-hex-fill',
          type: 'fill',
          source: SRC_HEX,
          paint: {
            'fill-color': hexFillColor(mode),
            'fill-opacity': 0.56,
          },
        });
      }
      if (!map.getLayer('cc-hex-outline')) {
        map.addLayer({
          id: 'cc-hex-outline',
          type: 'line',
          source: SRC_HEX,
          paint: {
            'line-color': '#0F172A',
            'line-width': 1,
            'line-opacity': 0.7,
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
            'circle-color': '#22C55E',
            'circle-stroke-color': '#FFFFFF',
            'circle-stroke-width': 2,
          },
        });
      }
    },
    [hexGrid, stationFc, mode],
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
    });
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
    map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
    mapRef.current = map;

    map.on('error', () => {
      if (!triedFallback) {
        triedFallback = true;
        setMapNotice('Primary basemap unavailable — switched to fallback vector style.');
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
          p.nearestStationKm !== null && p.nearestStationKm !== undefined && p.nearestStationKm !== 'null'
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

  return (
    <div className="relative h-[400px] w-full overflow-hidden rounded-2xl border border-border bg-surface">
      <div ref={containerRef} className="h-full w-full" />
      <div className="absolute bottom-3 left-3 rounded-lg border border-border bg-surface/90 px-3 py-1.5 text-[10px] text-muted-foreground backdrop-blur">
        Turf.js 0.4 km hex grid · Click any cell for exact road km, junction counts &amp; station distance.
        {mapNotice ? <span className="ml-2 text-amber-300">· {mapNotice}</span> : null}
      </div>
      {selectedHex ? (
        <div className="absolute left-3 top-3 w-60 rounded-xl border border-border bg-surface/95 p-3 text-xs shadow-panel backdrop-blur">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-foreground">Hex Cell Summary</span>
            <button
              type="button"
              onClick={() => setSelectedHex(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              ×
            </button>
          </div>
          <div className="mt-2 space-y-1 font-mono text-[11px] tabular-nums text-muted-foreground">
            <div>
              Road edges: <strong className="text-foreground">{selectedHex.edgeCount}</strong> ({selectedHex.totalRoadKm} km)
            </div>
            <div>
              Major w/o bikeway:{' '}
              <strong className="text-amber-400">{selectedHex.majorRoadNoCyclewayKm} km</strong>
            </div>
            <div>
              Complex junctions:{' '}
              <strong className="text-purple-400">{selectedHex.complexJunctionCount}</strong>
            </div>
            <div>
              Infra gap score:{' '}
              <strong className="text-cc-accent">{selectedHex.infraGapScore}/100</strong>
            </div>
            <div>
              Nearest OpenAQ:{' '}
              <strong className="text-emerald-400">
                {selectedHex.nearestStationKm !== null ? `${selectedHex.nearestStationKm} km` : 'n/a'}
              </strong>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}
