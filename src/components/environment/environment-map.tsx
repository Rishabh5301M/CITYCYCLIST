'use client';

import * as React from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_DEFAULTS } from '@/lib/constants';
import { computeMicroenvironmentAdjustment } from '@/lib/engines';
import type {
  CityGraphFixture,
  EnvCacheSnapshot,
  StationLookupResult,
} from '@/types/citycyclist';

export type EnvMetricLayer =
  | 'pm25'
  | 'pm10'
  | 'no2'
  | 'o3'
  | 'co'
  | 'aqi'
  | 'temp'
  | 'wind';

interface EnvironmentMapProps {
  fixture: CityGraphFixture | null;
  center: [number, number];
  envCurrent: EnvCacheSnapshot['current'] | null;
  metric: EnvMetricLayer;
  stations: StationLookupResult | null;
  isLightMode: boolean;
}

const SRC_ROADS = 'cc-env-roads';
const SRC_STATIONS = 'cc-env-stations';

function metricColorExpression(metric: EnvMetricLayer): maplibregl.ExpressionSpecification {
  if (metric === 'temp') {
    return [
      'interpolate',
      ['linear'],
      ['get', 'devScore'],
      -0.15,
      '#14B8A6',
      0,
      '#F59E0B',
      0.22,
      '#EF4444',
    ];
  }
  if (metric === 'wind') {
    return [
      'interpolate',
      ['linear'],
      ['get', 'devScore'],
      -0.15,
      '#38BDF8',
      0,
      '#22D3EE',
      0.22,
      '#6366F1',
    ];
  }
  return [
    'interpolate',
    ['linear'],
    ['get', 'devScore'],
    -0.15,
    '#22C55E',
    0,
    '#F59E0B',
    0.2,
    '#EF4444',
  ];
}

export function EnvironmentMap({
  fixture,
  center,
  envCurrent,
  metric,
  stations,
  isLightMode,
}: EnvironmentMapProps) {
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const [mapNotice, setMapNotice] = React.useState<string | null>(null);
  const [selectedStation, setSelectedStation] = React.useState<{
    name: string;
    pm25UgM3: number | null;
    distanceKm: number;
    lastUpdated: string | null;
  } | null>(null);

  const roadGeoJson = React.useMemo<GeoJSON.FeatureCollection>(() => {
    if (!fixture) return { type: 'FeatureCollection', features: [] };
    const nodeMap = new Map(fixture.nodes.map((n) => [n.id, n]));
    const features: GeoJSON.Feature[] = [];
    // Keep up to 4000 segments for fast smooth WebGL rendering
    const step = Math.max(1, Math.floor(fixture.edges.length / 4000));
    for (let i = 0; i < fixture.edges.length; i += step) {
      const e = fixture.edges[i]!;
      const fn = nodeMap.get(e.from);
      const tn = nodeMap.get(e.to);
      if (!fn || !tn) continue;
      const micro = computeMicroenvironmentAdjustment({
        highway: e.highway,
        cycleway: e.cycleway,
        surface: e.surface,
        parkAdjacent: e.parkAdjacent,
        buildingDensityProxy: e.buildingDensityProxy,
        windSpeedKmh: envCurrent?.windSpeedKmh ?? null,
        precipitationMm: envCurrent?.precipitationMm ?? null,
      });
      // devScore: negative = cleaner/cooler proxy, positive = hotter/more polluted arterial proxy
      const devScore =
        metric === 'temp'
          ? (e.buildingDensityProxy * 0.24 - (e.parkAdjacent ? 0.16 : 0))
          : micro.multiplier - 1;
      features.push({
        type: 'Feature',
        properties: { devScore },
        geometry: {
          type: 'LineString',
          coordinates: [
            [fn.lon, fn.lat],
            [tn.lon, tn.lat],
          ],
        },
      });
    }
    return { type: 'FeatureCollection', features };
  }, [fixture, envCurrent?.windSpeedKmh, envCurrent?.precipitationMm, metric]);

  const stationGeoJson = React.useMemo<GeoJSON.FeatureCollection>(() => {
    if (!stations || stations.status !== 'available') {
      return { type: 'FeatureCollection', features: [] };
    }
    return {
      type: 'FeatureCollection',
      features: stations.stations.map((s) => ({
        type: 'Feature',
        properties: {
          name: s.name,
          pm25UgM3: s.pm25UgM3,
          distanceKm: s.distanceKm,
          lastUpdated: s.lastUpdated,
        },
        geometry: {
          type: 'Point',
          coordinates: [s.lon, s.lat],
        },
      })),
    };
  }, [stations]);

  const attachLayers = React.useCallback(
    (map: maplibregl.Map) => {
      if (!map.getSource(SRC_ROADS)) {
        map.addSource(SRC_ROADS, { type: 'geojson', data: roadGeoJson });
      }
      if (!map.getLayer('cc-env-roads-line')) {
        map.addLayer({
          id: 'cc-env-roads-line',
          type: 'line',
          source: SRC_ROADS,
          paint: {
            'line-color': metricColorExpression(metric),
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.4, 15, 3.2],
            'line-opacity': 0.72,
          },
        });
      }
      if (!map.getSource(SRC_STATIONS)) {
        map.addSource(SRC_STATIONS, { type: 'geojson', data: stationGeoJson });
      }
      if (!map.getLayer('cc-env-stations-circle')) {
        map.addLayer({
          id: 'cc-env-stations-circle',
          type: 'circle',
          source: SRC_STATIONS,
          paint: {
            'circle-radius': 8,
            'circle-color': '#10B981',
            'circle-stroke-color': '#070B14',
            'circle-stroke-width': 2.5,
          },
        });
      }
    },
    [roadGeoJson, stationGeoJson, metric],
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
      zoom: 12.6,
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
        setMapNotice('Basemap tiles unreachable; vector overlays remain active.');
      }
    });

    map.on('load', () => {
      const attrib = el.querySelector('.maplibregl-ctrl-attrib');
      attrib?.classList.remove('maplibregl-compact-show');
      attachLayers(map);
    });

    map.on('style.load', () => {
      attachLayers(map);
    });

    map.on('click', 'cc-env-stations-circle', (ev) => {
      const f = ev.features?.[0];
      if (!f || !f.properties) return;
      setSelectedStation({
        name: String(f.properties.name ?? 'Monitoring Station'),
        pm25UgM3:
          f.properties.pm25UgM3 !== null && f.properties.pm25UgM3 !== undefined && f.properties.pm25UgM3 !== 'null'
            ? Number(f.properties.pm25UgM3)
            : null,
        distanceKm: Number(f.properties.distanceKm ?? 0),
        lastUpdated: f.properties.lastUpdated ? String(f.properties.lastUpdated) : null,
      });
    });

    map.on('mouseenter', 'cc-env-stations-circle', () => {
      map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'cc-env-stations-circle', () => {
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
    map.flyTo({ center, zoom: 12.6, duration: 500 });
  }, [center]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.isStyleLoaded()) return;
    const roadSrc = map.getSource(SRC_ROADS) as maplibregl.GeoJSONSource | undefined;
    if (roadSrc) roadSrc.setData(roadGeoJson);
    const stSrc = map.getSource(SRC_STATIONS) as maplibregl.GeoJSONSource | undefined;
    if (stSrc) stSrc.setData(stationGeoJson);
    if (map.getLayer('cc-env-roads-line')) {
      map.setPaintProperty('cc-env-roads-line', 'line-color', metricColorExpression(metric));
    }
  }, [roadGeoJson, stationGeoJson, metric]);

  return (
    <div className="relative h-[420px] w-full overflow-hidden rounded-2xl border border-border bg-surface">
      <div ref={containerRef} className="h-full w-full" />
      <div className="pointer-events-none absolute left-3 top-3 right-14 rounded-lg border border-border bg-surface/90 px-3 py-1.5 text-[11px] text-muted-foreground backdrop-blur">
        Estimated from ~45 km regional CAMS baseline + OSM road/park context — not street-level
        sensor readings.
        {mapNotice ? <span className="ml-2 text-amber-300">· {mapNotice}</span> : null}
      </div>

      {/* Compact legend */}
      <div className="absolute bottom-3 left-3 flex items-center gap-3 rounded-lg border border-border bg-surface/90 px-3 py-1.5 text-[10px] backdrop-blur">
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-3 rounded-sm bg-emerald-500" />
          Lower / Park
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-3 rounded-sm bg-amber-500" />
          Baseline
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2 w-3 rounded-sm bg-red-500" />
          Arterial Peak
        </span>
        <span className="inline-flex items-center gap-1">
          <span className="h-2.5 w-2.5 rounded-full border border-black bg-emerald-400" />
          OpenAQ Measured
        </span>
      </div>

      {selectedStation ? (
        <div className="absolute right-3 top-14 w-64 rounded-xl border border-emerald-500/40 bg-surface/95 p-3 text-xs shadow-panel backdrop-blur">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-foreground">{selectedStation.name}</div>
            <button
              type="button"
              onClick={() => setSelectedStation(null)}
              className="text-muted-foreground hover:text-foreground"
            >
              ×
            </button>
          </div>
          <div className="mt-1 font-mono text-emerald-400">
            PM2.5: {selectedStation.pm25UgM3 !== null ? `${selectedStation.pm25UgM3} µg/m³` : 'n/a'}
          </div>
          <div className="mt-0.5 text-[10px] text-muted-foreground">
            {selectedStation.distanceKm} km away ·{' '}
            {selectedStation.lastUpdated
              ? new Date(selectedStation.lastUpdated).toLocaleString()
              : 'Timestamp n/a'}
          </div>
          <div className="mt-1 text-[10px] font-medium text-emerald-300">
            Provenance: Measured (OpenAQ v3)
          </div>
        </div>
      ) : null}
    </div>
  );
}
