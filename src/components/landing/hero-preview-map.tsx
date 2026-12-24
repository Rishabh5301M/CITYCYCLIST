'use client';

import * as React from 'react';
import maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { MAP_DEFAULTS, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import type { CityGraphFixture, CityId, RoutedAlternative } from '@/types/citycyclist';

export interface HeroPreviewMapProps {
  cityId: CityId;
  fixture: CityGraphFixture | null;
  alternatives: RoutedAlternative[];
  selectedAlt: RoutedAlternative | null;
  center: [number, number];
}

const SRC_UNSELECTED = 'hero-routes-unselected';
const SRC_SELECTED = 'hero-route-selected';
const LYR_UNSELECTED = 'hero-routes-unselected-line';
const LYR_SELECTED_CASING = 'hero-route-selected-casing';
const LYR_SELECTED = 'hero-route-selected-line';

function buildRouteFeature(alt: RoutedAlternative) {
  const style = ROUTE_VISUAL_STYLES[alt.route.profileId];
  return {
    type: 'Feature' as const,
    properties: {
      id: alt.route.id,
      color: style.stroke,
      dash: style.dashArray,
    },
    geometry: {
      type: 'LineString' as const,
      coordinates: alt.route.coordinates.map(([lon, lat]) => [lon, lat]),
    },
  };
}

export function HeroPreviewMap({
  cityId,
  fixture,
  alternatives,
  selectedAlt,
  center,
}: HeroPreviewMapProps) {
  const containerRef = React.useRef<HTMLDivElement>(null);
  const mapRef = React.useRef<maplibregl.Map | null>(null);
  const markersRef = React.useRef<maplibregl.Marker[]>([]);
  const styleReadyRef = React.useRef(false);
  const fallbackUsedRef = React.useRef(false);
  const [isDark, setIsDark] = React.useState(false);
  const [webglFailed, setWebglFailed] = React.useState(false);

  React.useEffect(() => {
    const sync = () => setIsDark(document.documentElement.classList.contains('dark'));
    sync();
    const obs = new MutationObserver(sync);
    obs.observe(document.documentElement, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  const syncData = React.useCallback(
    (map: maplibregl.Map) => {
      if (!styleReadyRef.current) return;

      const unselectedFeatures = alternatives
        .filter((a) => a.route.id !== selectedAlt?.route.id)
        .map(buildRouteFeature);
      const selectedFeatures = selectedAlt ? [buildRouteFeature(selectedAlt)] : [];

      const uSrc = map.getSource(SRC_UNSELECTED) as maplibregl.GeoJSONSource | undefined;
      if (uSrc) {
        uSrc.setData({ type: 'FeatureCollection', features: unselectedFeatures });
      }
      const sSrc = map.getSource(SRC_SELECTED) as maplibregl.GeoJSONSource | undefined;
      if (sSrc) {
        sSrc.setData({ type: 'FeatureCollection', features: selectedFeatures });
      }

      // Clear and re-mount origin/destination markers
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];

      const wps = selectedAlt?.route.waypoints ?? [];
      for (const wp of wps) {
        if (wp.role !== 'origin' && wp.role !== 'destination') continue;
        const el = document.createElement('div');
        el.style.width = '14px';
        el.style.height = '14px';
        el.style.borderRadius = '9999px';
        el.style.backgroundColor = wp.role === 'origin' ? '#18866B' : '#D18A38';
        el.style.border = `2.5px solid ${isDark ? '#0F1614' : '#FFFFFF'}`;
        el.style.boxShadow = '0 1px 4px rgba(0,0,0,0.25)';
        const marker = new maplibregl.Marker({ element: el })
          .setLngLat([wp.lng, wp.lat])
          .addTo(map);
        markersRef.current.push(marker);
      }

      // Fit bounds cleanly to selected route or city bbox
      const coords = selectedAlt?.route.coordinates ?? [];
      if (coords.length >= 2) {
        const bounds = new maplibregl.LngLatBounds();
        for (const c of coords) bounds.extend([c[0], c[1]]);
        map.fitBounds(bounds, { padding: 48, duration: 350, maxZoom: 15 });
      } else if (fixture) {
        const [w, s, e, n] = fixture.meta.bbox;
        map.fitBounds(
          [
            [w, s],
            [e, n],
          ],
          { padding: 32, duration: 350 },
        );
      }
    },
    [alternatives, selectedAlt, fixture, isDark],
  );

  const syncDataRef = React.useRef(syncData);
  syncDataRef.current = syncData;

  const installLayers = React.useCallback((map: maplibregl.Map, dark: boolean) => {
    if (!map.getSource(SRC_UNSELECTED)) {
      map.addSource(SRC_UNSELECTED, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getSource(SRC_SELECTED)) {
      map.addSource(SRC_SELECTED, {
        type: 'geojson',
        data: { type: 'FeatureCollection', features: [] },
      });
    }
    if (!map.getLayer(LYR_UNSELECTED)) {
      map.addLayer({
        id: LYR_UNSELECTED,
        type: 'line',
        source: SRC_UNSELECTED,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 3,
          'line-opacity': 0.55,
          'line-dasharray': [2, 1.5],
        },
      });
    }
    if (!map.getLayer(LYR_SELECTED_CASING)) {
      map.addLayer({
        id: LYR_SELECTED_CASING,
        type: 'line',
        source: SRC_SELECTED,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': dark ? '#0F1614' : '#FFFFFF',
          'line-width': 8,
          'line-opacity': 0.9,
        },
      });
    }
    if (!map.getLayer(LYR_SELECTED)) {
      map.addLayer({
        id: LYR_SELECTED,
        type: 'line',
        source: SRC_SELECTED,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 5,
          'line-opacity': 0.98,
        },
      });
    }
  }, []);

  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialDark = document.documentElement.classList.contains('dark');
    const styleUrl = initialDark ? MAP_DEFAULTS.darkStyleUrl : MAP_DEFAULTS.lightStyleUrl;
    fallbackUsedRef.current = false;

    let map: maplibregl.Map;
    try {
      map = new maplibregl.Map({
        container: containerRef.current,
        style: styleUrl,
        center,
        zoom: 13,
        cooperativeGestures: true,
        attributionControl: false,
      });
    } catch {
      setWebglFailed(true);
      return;
    }

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAP_DEFAULTS.attribution,
      }),
      'bottom-right',
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'bottom-right');

    const collapseAttrib = () => {
      const el = containerRef.current?.querySelector('.maplibregl-ctrl-attrib');
      if (el) el.classList.remove('maplibregl-compact-show');
    };
    collapseAttrib();

    map.on('style.load', () => {
      styleReadyRef.current = true;
      installLayers(map, document.documentElement.classList.contains('dark'));
      syncDataRef.current(map);
      window.setTimeout(collapseAttrib, 0);
    });

    map.on('error', () => {
      if (!styleReadyRef.current && !fallbackUsedRef.current) {
        fallbackUsedRef.current = true;
        const fallback = document.documentElement.classList.contains('dark')
          ? MAP_DEFAULTS.fallbackDarkStyleUrl
          : MAP_DEFAULTS.fallbackLightStyleUrl;
        try {
          map.setStyle(fallback);
        } catch {
          setWebglFailed(true);
        }
      }
    });

    mapRef.current = map;

    return () => {
      for (const m of markersRef.current) m.remove();
      markersRef.current = [];
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swap basemap style cleanly on light/dark theme change
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    styleReadyRef.current = false;
    fallbackUsedRef.current = false;
    const nextStyle = isDark ? MAP_DEFAULTS.darkStyleUrl : MAP_DEFAULTS.lightStyleUrl;
    map.setStyle(nextStyle);
  }, [isDark]);

  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;
    syncData(map);
  }, [cityId, syncData]);

  // Light schematic fallback if WebGL is unavailable in headless/restricted environment
  if (webglFailed) {
    const bbox = fixture?.meta.bbox ?? [center[0] - 0.02, center[1] - 0.02, center[0] + 0.02, center[1] + 0.02];
    const [west, south, east, north] = bbox;
    const spanX = Math.max(1e-5, east - west);
    const spanY = Math.max(1e-5, north - south);
    const proj = (lon: number, lat: number) => ({
      x: 20 + ((lon - west) / spanX) * 600,
      y: 340 - 20 - ((lat - south) / spanY) * 300,
    });

    return (
      <div className="relative h-[260px] w-full bg-subtle lg:h-[420px]">
        <svg viewBox="0 0 640 340" className="h-full w-full" role="img" aria-label="Corridor schematic preview">
          {alternatives.map((alt) => {
            const isSel = alt.route.id === selectedAlt?.route.id;
            const style = ROUTE_VISUAL_STYLES[alt.route.profileId];
            const pts = alt.route.coordinates
              .map(([lon, lat]) => {
                const p = proj(lon, lat);
                return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
              })
              .join(' ');
            return (
              <polyline
                key={alt.route.id}
                points={pts}
                fill="none"
                stroke={style.stroke}
                strokeWidth={isSel ? 4.5 : 2.5}
                strokeOpacity={isSel ? 0.98 : 0.45}
                strokeDasharray={isSel ? undefined : style.svgDashArray}
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            );
          })}
        </svg>
      </div>
    );
  }

  return <div ref={containerRef} className="h-[260px] w-full bg-subtle lg:h-[420px]" />;
}
