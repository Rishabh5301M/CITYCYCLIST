'use client';

import * as React from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { X } from 'lucide-react';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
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
  if (metric === 'wind') {
    return [
      'interpolate',
      ['linear'],
      ['get', 'devScore'],
      -0.15,
      '#596A63',
      0,
      '#3979B8',
      0.22,
      '#0F766E',
    ];
  }
  return [
    'interpolate',
    ['linear'],
    ['get', 'devScore'],
    -0.15,
    '#18866B',
    0,
    '#D18A38',
    0.2,
    '#C65F57',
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
    sensorType: string | null;
    parameters: string[];
  } | null>(null);

  const roadGeoJson = React.useMemo<GeoJSON.FeatureCollection>(() => {
    if (!fixture) return { type: 'FeatureCollection', features: [] };
    const nodeMap = new Map(fixture.nodes.map((n) => [n.id, n]));
    const features: GeoJSON.Feature[] = [];
    const step = Math.max(1, Math.floor(fixture.edges.length / 4000));
    for (let i = 0; i < fixture.edges.length; i += step) {
      const e = fixture.edges[i];
      if (!e) continue;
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
      const devScore =
        metric === 'temp'
          ? e.buildingDensityProxy * 0.24 - (e.parkAdjacent ? 0.16 : 0)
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
          sensorType: s.sensorType ?? (s.isReferenceGrade ? 'reference_grade' : 'unknown'),
          parameters: (s.parameters ?? []).join(', '),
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
            'line-width': ['interpolate', ['linear'], ['zoom'], 11, 1.5, 15, 3.2],
            'line-opacity': 0.78,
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
            'circle-radius': 7.5,
            'circle-color': '#18866B',
            'circle-stroke-color': isLightMode ? '#FFFFFF' : '#101715',
            'circle-stroke-width': 2.5,
          },
        });
      }
    },
    [roadGeoJson, stationGeoJson, metric, isLightMode],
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
        setMapNotice('Basemap tiles unreachable; vector overlays remain active.');
      }
    });

    map.on('load', () => {
      el.querySelector('.maplibregl-ctrl-attrib')?.classList.remove('maplibregl-compact-show');
      attachLayers(map);
    });

    map.on('style.load', () => {
      attachLayers(map);
    });

    map.on('click', 'cc-env-stations-circle', (ev) => {
      const f = ev.features?.[0];
      if (!f || !f.properties) return;
      const rawParams = String(f.properties.parameters ?? '');
      setSelectedStation({
        name: String(f.properties.name ?? 'Monitoring Station'),
        pm25UgM3:
          f.properties.pm25UgM3 !== null &&
          f.properties.pm25UgM3 !== undefined &&
          f.properties.pm25UgM3 !== 'null'
            ? Number(f.properties.pm25UgM3)
            : null,
        distanceKm: Number(f.properties.distanceKm ?? 0),
        lastUpdated: f.properties.lastUpdated ? String(f.properties.lastUpdated) : null,
        sensorType: f.properties.sensorType ? String(f.properties.sensorType) : null,
        parameters: rawParams ? rawParams.split(',').map((p) => p.trim()).filter(Boolean) : [],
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

  const isWind = metric === 'wind';

  return (
    <div className="relative h-[260px] w-full overflow-hidden rounded-lg border border-border bg-subtle md:h-[420px]">
      <div ref={containerRef} className="h-full w-full" />

      <div className="pointer-events-none absolute left-3 right-14 top-3 rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] text-muted-foreground shadow-float">
        Estimated from ~45 km regional CAMS baseline + OSM road/park context — not street-level
        sensor readings.
        {mapNotice ? (
          <span className="ml-2 font-medium text-amber-800 dark:text-amber-300">
            · {mapNotice}
          </span>
        ) : null}
      </div>

      {/* Discrete opaque legend */}
      <div className="absolute bottom-3 left-3 flex flex-wrap items-center gap-3 rounded-lg border border-border bg-surface px-3 py-1.5 text-[11px] text-foreground shadow-float">
        {isWind ? (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#596A63]" />
              Sheltered
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#3979B8]" />
              Baseline
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#0F766E]" />
              Exposed
            </span>
          </>
        ) : (
          <>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#18866B]" />
              Lower / Park
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#D18A38]" />
              Baseline
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2.5 w-3 rounded-sm bg-[#C65F57]" />
              Arterial peak
            </span>
          </>
        )}
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-full border-2 border-white bg-[#18866B] dark:border-[#101715]" />
          OpenAQ measured
        </span>
      </div>

      {selectedStation ? (
        <div className="absolute right-3 top-14 z-10 w-64 rounded-lg border border-border bg-surface p-3 text-xs shadow-float">
          <div className="flex items-start justify-between gap-2">
            <div className="font-semibold text-foreground">{selectedStation.name}</div>
            <button
              type="button"
              onClick={() => setSelectedStation(null)}
              aria-label="Close station details"
              className="rounded p-0.5 text-muted-foreground hover:bg-subtle hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
          <div className="mt-2 font-mono text-sm font-semibold text-foreground tabular-nums">
            PM₂.₅:{' '}
            {selectedStation.pm25UgM3 !== null
              ? `${selectedStation.pm25UgM3} µg/m³`
              : 'Unknown'}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground tabular-nums">
            {selectedStation.distanceKm} km away ·{' '}
            {selectedStation.lastUpdated
              ? new Date(selectedStation.lastUpdated).toLocaleString()
              : 'Timestamp unknown'}
          </div>
          <div className="mt-1 text-[11px] text-muted-foreground">
            Sensor: {selectedStation.sensorType ?? 'Unknown'}
          </div>
          {selectedStation.parameters.length > 0 ? (
            <div className="mt-1 text-[11px] text-muted-foreground">
              Parameters: {selectedStation.parameters.join(', ')}
            </div>
          ) : null}
          <div className="mt-2">
            <ProvenanceBadge provenance="measured" source="OpenAQ v3" />
          </div>
        </div>
      ) : null}
    </div>
  );
}
