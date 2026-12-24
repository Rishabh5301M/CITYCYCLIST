'use client';

import * as React from 'react';
import maplibregl, { type GeoJSONSource, type Map as MapLibreMap, type Marker } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import {
  AlertTriangle,
  Bike,
  CloudSun,
  Cpu,
  Crosshair,
  Flag,
  GitBranch,
  Layers,
  MapPin,
  Maximize2,
  Radio,
  ShieldAlert,
  SquareDashed,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { CITIES, MAP_DEFAULTS, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import {
  buildActiveRouteOverlayGeoJson,
  buildCityOverlayGeoJson,
  type MapLayerId,
  type MapLayerState,
} from '@/lib/planner/layer-config';
import type {
  FilteredPoi,
  PoiGroupId,
  PoiSpatialFilter,
  RouteReplayState,
} from '@/lib/planner/poi-filter';
import type { PlannerCitySelection, PlannerWaypointPoint } from '@/lib/planner/url-state';
import type {
  AvoidZone,
  BoundingBox,
  CityGraphFixture,
  CityId,
  ExternalRouteResult,
  GeoCoordinate,
  HazardReport,
  RouteIntersectionAnalysis,
  RoutedAlternative,
  SmartDetourResult,
  StationLookupResult,
} from '@/types/citycyclist';
import { HazardReportModal } from './hazard-report-modal';
import { LayersDrawer, type MapStyleMode } from './layers-drawer';
import { PoiPanel } from './poi-panel';

export type MapClickMode = 'none' | 'origin' | 'destination' | 'waypoint' | 'avoid_rect' | 'report_hazard';

interface PlannerMapProps {
  city: PlannerCitySelection;
  fixture: CityGraphFixture | null;
  isLightMode: boolean;
  origin: PlannerWaypointPoint;
  destination: PlannerWaypointPoint;
  waypoints: PlannerWaypointPoint[];
  alternatives: RoutedAlternative[];
  selectedRouteId: string | null;
  sharedEdgeIds: string[];
  showSharedSegments: boolean;
  onToggleSharedSegments: () => void;
  avoidZones: AvoidZone[];
  clickMode: MapClickMode;
  onChangeClickMode: (mode: MapClickMode) => void;
  onUpdateOrigin: (pt: PlannerWaypointPoint) => void;
  onUpdateDestination: (pt: PlannerWaypointPoint) => void;
  onUpdateWaypoint: (index: number, pt: PlannerWaypointPoint) => void;
  onAddWaypoint: (pt: PlannerWaypointPoint) => void;
  onAddAvoidZone: (zone: AvoidZone) => void;
  onSelectRoute: (routeId: string) => void;
  detour: SmartDetourResult | null;
  onSimulateDetour: (alt: RoutedAlternative, edgeId: string) => void;
  onClearDetour: () => void;
  onApplyAvoidAroundEdge: (edgeId: string, label: string) => void;
  externalRoute: ExternalRouteResult | null;
  fitSignal: number;
  loading: boolean;
  computeMs: number | null;
  banners: Array<{ tone: 'info' | 'warn' | 'error'; text: string }>;
  highlightWorstSignal: number;
  /* Prompt 7 props */
  layers: MapLayerState;
  onToggleLayer: (id: MapLayerId) => void;
  onClearLayers: () => void;
  stations: StationLookupResult | null;
  hazards: HazardReport[];
  onCreateHazard: (payload: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>) => void;
  onConfirmHazard: (reportId: string) => void;
  onDeleteHazard: (reportId: string) => void;
  filteredPois: FilteredPoi[];
  poiActiveGroups: Set<PoiGroupId>;
  onTogglePoiGroup: (g: PoiGroupId) => void;
  onClearPoiGroups: () => void;
  poiSpatialFilter: PoiSpatialFilter;
  onChangePoiSpatialFilter: (f: PoiSpatialFilter) => void;
  poiCountsByGroup: Record<PoiGroupId, number>;
  fiveMinRadiusM: number;
  hoverCursorPoint: { lat: number; lon: number; label: string } | null;
  replayState: RouteReplayState | null;
  resizeSignal?: number;
  conditionsContent?: React.ReactNode;
  hasConditionWarnings?: boolean;
}

const SRC_BBOX = 'cc-city-bbox';
const SRC_CYCLOSM = 'cc-cyclosm-src';
const LYR_CYCLOSM = 'cc-cyclosm-raster';
const SRC_CITY_OVERLAY = 'cc-city-overlay';
const SRC_ROUTES = 'cc-routes';
const SRC_ROUTE_OVERLAY = 'cc-route-overlay';
const SRC_SHARED = 'cc-shared';
const SRC_DETOUR = 'cc-detour';
const SRC_AVOID = 'cc-avoid-zones';
const SRC_AVOID_PREVIEW = 'cc-avoid-preview';
const SRC_EXTERNAL = 'cc-external-route';
const SRC_INTERSECTIONS = 'cc-intersections';
const SRC_STATIONS = 'cc-stations';
const SRC_POIS = 'cc-pois';
const SRC_HAZARDS = 'cc-hazards';

function emptyFc(): GeoJSON.FeatureCollection {
  return { type: 'FeatureCollection', features: [] };
}

function bboxToLineFeature(bbox: BoundingBox): GeoJSON.FeatureCollection {
  const [w, s, e, n] = bbox;
  return {
    type: 'FeatureCollection',
    features: [
      {
        type: 'Feature',
        properties: {},
        geometry: {
          type: 'LineString',
          coordinates: [
            [w, s],
            [e, s],
            [e, n],
            [w, n],
            [w, s],
          ],
        },
      },
    ],
  };
}

function avoidZonesToFc(zones: AvoidZone[]): GeoJSON.FeatureCollection {
  const features: GeoJSON.Feature[] = [];
  for (const z of zones) {
    if (!z.active) continue;
    if (z.shape.type === 'polygon' && z.shape.coordinates.length >= 4) {
      features.push({
        type: 'Feature',
        properties: { id: z.id, label: z.label },
        geometry: {
          type: 'Polygon',
          coordinates: [z.shape.coordinates.map(([lng, lat]) => [lng, lat])],
        },
      });
    } else if (z.shape.type === 'circle') {
      const [cLng, cLat] = z.shape.center;
      const rLat = z.shape.radiusM / 111_000;
      const rLng = z.shape.radiusM / (111_000 * Math.cos((cLat * Math.PI) / 180));
      const ring: Array<[number, number]> = [];
      for (let i = 0; i <= 24; i++) {
        const a = (i / 24) * Math.PI * 2;
        ring.push([cLng + Math.cos(a) * rLng, cLat + Math.sin(a) * rLat]);
      }
      features.push({
        type: 'Feature',
        properties: { id: z.id, label: z.label },
        geometry: { type: 'Polygon', coordinates: [ring] },
      });
    }
  }
  return { type: 'FeatureCollection', features };
}

function makeMarkerElement(label: string, bg: string, size = 26): HTMLDivElement {
  const el = document.createElement('div');
  el.style.width = `${size}px`;
  el.style.height = `${size}px`;
  el.style.borderRadius = '9999px';
  el.style.backgroundColor = bg;
  el.style.color = '#101715';
  el.style.border = '2.5px solid #F8FAFC';
  el.style.boxShadow = '0 2px 8px rgba(0,0,0,0.45)';
  el.style.display = 'flex';
  el.style.alignItems = 'center';
  el.style.justifyContent = 'center';
  el.style.fontSize = '11px';
  el.style.fontWeight = '700';
  el.style.cursor = 'grab';
  el.textContent = label;
  return el;
}

export function PlannerMap(props: PlannerMapProps) {
  const {
    city,
    fixture,
    isLightMode,
    origin,
    destination,
    waypoints,
    alternatives,
    selectedRouteId,
    sharedEdgeIds,
    showSharedSegments,
    onToggleSharedSegments,
    avoidZones,
    clickMode,
    onChangeClickMode,
    onUpdateOrigin,
    onUpdateDestination,
    onUpdateWaypoint,
    onAddWaypoint,
    onAddAvoidZone,
    onSelectRoute,
    detour,
    onSimulateDetour,
    onClearDetour,
    onApplyAvoidAroundEdge,
    externalRoute,
    fitSignal,
    loading,
    computeMs,
    banners,
    highlightWorstSignal,
    layers,
    onToggleLayer,
    onClearLayers,
    stations,
    hazards,
    onCreateHazard,
    onConfirmHazard,
    onDeleteHazard,
    filteredPois,
    poiActiveGroups,
    onTogglePoiGroup,
    onClearPoiGroups,
    poiSpatialFilter,
    onChangePoiSpatialFilter,
    poiCountsByGroup,
    fiveMinRadiusM,
    hoverCursorPoint,
    replayState,
    resizeSignal = 0,
    conditionsContent,
    hasConditionWarnings = false,
  } = props;

  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const mapRef = React.useRef<MapLibreMap | null>(null);
  const markersRef = React.useRef<Marker[]>([]);
  const worstMarkerRef = React.useRef<Marker | null>(null);
  const hoverMarkerRef = React.useRef<Marker | null>(null);
  const replayMarkerRef = React.useRef<Marker | null>(null);
  const styleReadyRef = React.useRef(false);
  const usedFallbackStyleRef = React.useRef(false);
  const avoidFirstCornerRef = React.useRef<GeoCoordinate | null>(null);

  const [styleError, setStyleError] = React.useState<string | null>(null);
  const [mapStyleMode, setMapStyleMode] = React.useState<MapStyleMode>(
    isLightMode ? 'street' : 'dark',
  );
  const mapStyleModeRef = React.useRef<MapStyleMode>(mapStyleMode);
  mapStyleModeRef.current = mapStyleMode;
  const [activeStyleLabel, setActiveStyleLabel] = React.useState<string>('Liberty');
  const [worstPopupOpen, setWorstPopupOpen] = React.useState(false);
  const [avoidHint, setAvoidHint] = React.useState<string | null>(null);

  const [openDrawer, setOpenDrawer] = React.useState<'none' | 'layers' | 'pois' | 'conditions'>('none');
  const [reportDraftCoord, setReportDraftCoord] = React.useState<{ lat: number; lng: number } | null>(null);
  const [activeIntersection, setActiveIntersection] = React.useState<RouteIntersectionAnalysis | null>(null);
  const [activeStation, setActiveStation] = React.useState<NonNullable<StationLookupResult['stations']>[number] | null>(null);
  const [activePoi, setActivePoi] = React.useState<FilteredPoi | null>(null);
  const [activeHazard, setActiveHazard] = React.useState<HazardReport | null>(null);
  const [activeSegmentIdx, setActiveSegmentIdx] = React.useState<number | null>(null);

  const selectedAlt = React.useMemo(
    () => alternatives.find((a) => a.route.id === selectedRouteId) ?? alternatives[0] ?? null,
    [alternatives, selectedRouteId],
  );

  const cityOverlayFc = React.useMemo(
    () => buildCityOverlayGeoJson(fixture, layers),
    [fixture, layers],
  );

  const { fc: routeOverlayFc, pm25Range } = React.useMemo(
    () => buildActiveRouteOverlayGeoJson(selectedAlt, layers),
    [selectedAlt, layers],
  );

  const clickModeRef = React.useRef(clickMode);
  clickModeRef.current = clickMode;

  const dataLookupRef = React.useRef({
    intersections: [] as RouteIntersectionAnalysis[],
    stations: [] as StationLookupResult['stations'],
    pois: [] as FilteredPoi[],
    hazards: [] as HazardReport[],
    selectedAlt: null as RoutedAlternative | null,
  });
  dataLookupRef.current = {
    intersections: selectedAlt?.safetySummary.intersections ?? [],
    stations: stations?.stations ?? [],
    pois: filteredPois,
    hazards,
    selectedAlt,
  };

  const callbacksRef = React.useRef({
    onUpdateOrigin,
    onUpdateDestination,
    onAddWaypoint,
    onAddAvoidZone,
    onChangeClickMode,
    onSelectRoute,
  });
  callbacksRef.current = {
    onUpdateOrigin,
    onUpdateDestination,
    onAddWaypoint,
    onAddAvoidZone,
    onChangeClickMode,
    onSelectRoute,
  };

  React.useEffect(() => {
    if (highlightWorstSignal > 0 && selectedAlt?.problematicSegment) {
      setWorstPopupOpen(true);
    }
  }, [highlightWorstSignal, selectedAlt?.problematicSegment]);

  // Install / re-install all GPU-accelerated GeoJSON layers on every style.load
  const installDataLayers = React.useCallback((map: MapLibreMap) => {
    const ensureSource = (id: string) => {
      if (!map.getSource(id)) {
        map.addSource(id, { type: 'geojson', data: emptyFc() });
      }
    };

    ensureSource(SRC_BBOX);
    ensureSource(SRC_CITY_OVERLAY);
    ensureSource(SRC_AVOID);
    ensureSource(SRC_AVOID_PREVIEW);
    ensureSource(SRC_ROUTES);
    ensureSource(SRC_ROUTE_OVERLAY);
    ensureSource(SRC_SHARED);
    ensureSource(SRC_DETOUR);
    ensureSource(SRC_EXTERNAL);
    ensureSource(SRC_INTERSECTIONS);
    ensureSource(SRC_STATIONS);
    ensureSource(SRC_POIS);
    ensureSource(SRC_HAZARDS);

    if (!map.getSource(SRC_CYCLOSM)) {
      map.addSource(SRC_CYCLOSM, {
        type: 'raster',
        tiles: [...MAP_DEFAULTS.cyclosmTileUrls],
        tileSize: 256,
        attribution: '© CyclOSM (CC-BY-SA)',
      });
    }
    if (!map.getLayer(LYR_CYCLOSM)) {
      map.addLayer({
        id: LYR_CYCLOSM,
        type: 'raster',
        source: SRC_CYCLOSM,
        layout: {
          visibility: mapStyleModeRef.current === 'cycle' ? 'visible' : 'none',
        },
        paint: {
          'raster-opacity': 0.8,
        },
      });
    }

    if (!map.getLayer('cc-city-bbox-line')) {
      map.addLayer({
        id: 'cc-city-bbox-line',
        type: 'line',
        source: SRC_BBOX,
        paint: {
          'line-color': '#22D3EE',
          'line-width': 1.5,
          'line-dasharray': [4, 4],
          'line-opacity': 0.5,
        },
      });
    }

    if (!map.getLayer('cc-city-overlay-solid')) {
      map.addLayer({
        id: 'cc-city-overlay-solid',
        type: 'line',
        source: SRC_CITY_OVERLAY,
        filter: ['==', ['get', 'dashed'], 0],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-opacity': 0.78,
        },
      });
      map.addLayer({
        id: 'cc-city-overlay-dashed',
        type: 'line',
        source: SRC_CITY_OVERLAY,
        filter: ['==', ['get', 'dashed'], 1],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': ['get', 'width'],
          'line-dasharray': [2, 2],
          'line-opacity': 0.7,
        },
      });
    }

    if (!map.getLayer('cc-avoid-fill')) {
      map.addLayer({
        id: 'cc-avoid-fill',
        type: 'fill',
        source: SRC_AVOID,
        paint: { 'fill-color': '#EF4444', 'fill-opacity': 0.2 },
      });
      map.addLayer({
        id: 'cc-avoid-line',
        type: 'line',
        source: SRC_AVOID,
        paint: { 'line-color': '#F87171', 'line-width': 2, 'line-dasharray': [3, 2] },
      });
    }

    if (!map.getLayer('cc-avoid-preview-line')) {
      map.addLayer({
        id: 'cc-avoid-preview-line',
        type: 'line',
        source: SRC_AVOID_PREVIEW,
        paint: { 'line-color': '#F97316', 'line-width': 2, 'line-dasharray': [3, 3] },
      });
    }

    if (!map.getLayer('cc-routes-inactive')) {
      map.addLayer({
        id: 'cc-routes-inactive',
        type: 'line',
        source: SRC_ROUTES,
        filter: ['==', ['get', 'active'], false],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': ['get', 'color'],
          'line-width': 3.5,
          'line-opacity': 0.62,
          'line-dasharray': [2.2, 1.5],
        },
      });
    }

    if (!map.getLayer('cc-routes-active-casing')) {
      map.addLayer({
        id: 'cc-routes-active-casing',
        type: 'line',
        source: SRC_ROUTES,
        filter: ['==', ['get', 'active'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: {
          'line-color': !document.documentElement.classList.contains('dark') ? '#FFFFFF' : '#0F1614',
          'line-width': 9,
          'line-opacity': 0.92,
        },
      });
    }
    if (!map.getLayer('cc-routes-active')) {
      map.addLayer({
        id: 'cc-routes-active',
        type: 'line',
        source: SRC_ROUTES,
        filter: ['==', ['get', 'active'], true],
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': 5.5, 'line-opacity': 0.98 },
      });
    }

    if (!map.getLayer('cc-route-overlay-line')) {
      map.addLayer({
        id: 'cc-route-overlay-line',
        type: 'line',
        source: SRC_ROUTE_OVERLAY,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': ['get', 'color'], 'line-width': ['get', 'width'], 'line-opacity': 0.98 },
      });
    }

    if (!map.getLayer('cc-shared-line')) {
      map.addLayer({
        id: 'cc-shared-line',
        type: 'line',
        source: SRC_SHARED,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#E2E8F0', 'line-width': 3, 'line-dasharray': [2, 2], 'line-opacity': 0.85 },
      });
    }

    if (!map.getLayer('cc-detour-line')) {
      map.addLayer({
        id: 'cc-detour-line',
        type: 'line',
        source: SRC_DETOUR,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#F43F5E', 'line-width': 4.5, 'line-dasharray': [4, 3], 'line-opacity': 0.95 },
      });
    }

    if (!map.getLayer('cc-external-line')) {
      map.addLayer({
        id: 'cc-external-line',
        type: 'line',
        source: SRC_EXTERNAL,
        layout: { 'line-join': 'round', 'line-cap': 'round' },
        paint: { 'line-color': '#38BDF8', 'line-width': 5, 'line-opacity': 0.9 },
      });
    }

    if (!map.getLayer('cc-intersections-circle')) {
      map.addLayer({
        id: 'cc-intersections-circle',
        type: 'circle',
        source: SRC_INTERSECTIONS,
        paint: {
          'circle-radius': 6,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 1.8,
          'circle-stroke-color': '#101715',
        },
      });
    }

    if (!map.getLayer('cc-pois-circle')) {
      map.addLayer({
        id: 'cc-pois-circle',
        type: 'circle',
        source: SRC_POIS,
        paint: {
          'circle-radius': 5.5,
          'circle-color': ['get', 'color'],
          'circle-stroke-width': 1.5,
          'circle-stroke-color': '#101715',
        },
      });
    }

    if (!map.getLayer('cc-stations-circle')) {
      map.addLayer({
        id: 'cc-stations-circle',
        type: 'circle',
        source: SRC_STATIONS,
        paint: {
          'circle-radius': 8,
          'circle-color': '#10B981',
          'circle-stroke-width': 2.5,
          'circle-stroke-color': '#F8FAFC',
        },
      });
    }

    if (!map.getLayer('cc-hazards-circle')) {
      map.addLayer({
        id: 'cc-hazards-circle',
        type: 'circle',
        source: SRC_HAZARDS,
        paint: {
          'circle-radius': 8,
          'circle-color': '#F59E0B',
          'circle-stroke-width': 2.2,
          'circle-stroke-color': '#7C2D12',
        },
      });
    }
  }, []);

  // Push latest GeoJSON data into all sources
  const syncSources = React.useCallback(() => {
    const map = mapRef.current;
    if (!map || !styleReadyRef.current) return;

    (map.getSource(SRC_BBOX) as GeoJSONSource | undefined)?.setData(
      city === 'global' ? emptyFc() : bboxToLineFeature(CITIES[city].graphBbox),
    );
    (map.getSource(SRC_CITY_OVERLAY) as GeoJSONSource | undefined)?.setData(cityOverlayFc);
    (map.getSource(SRC_ROUTE_OVERLAY) as GeoJSONSource | undefined)?.setData(routeOverlayFc);

    const routesSrc = map.getSource(SRC_ROUTES) as GeoJSONSource | undefined;
    if (routesSrc) {
      routesSrc.setData({
        type: 'FeatureCollection',
        features: alternatives.map((alt) => ({
          type: 'Feature',
          properties: {
            id: alt.route.id,
            color: ROUTE_VISUAL_STYLES[alt.route.profileId].stroke,
            active: alt.route.id === (selectedAlt?.route.id ?? ''),
          },
          geometry: {
            type: 'LineString',
            coordinates: alt.route.coordinates.map(([lng, lat]) => [lng, lat]),
          },
        })),
      });
    }

    const sharedSrc = map.getSource(SRC_SHARED) as GeoJSONSource | undefined;
    if (sharedSrc) {
      if (showSharedSegments && sharedEdgeIds.length > 0 && selectedAlt) {
        const sharedSet = new Set(sharedEdgeIds);
        sharedSrc.setData({
          type: 'FeatureCollection',
          features: selectedAlt.route.segments
            .filter((s) => sharedSet.has(s.edgeId))
            .map((s) => ({
              type: 'Feature',
              properties: {},
              geometry: {
                type: 'LineString',
                coordinates: s.coordinates.map(([lng, lat]) => [lng, lat]),
              },
            })),
        });
      } else {
        sharedSrc.setData(emptyFc());
      }
    }

    (map.getSource(SRC_DETOUR) as GeoJSONSource | undefined)?.setData(
      detour?.detourAlternative
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: detour.detourAlternative.route.coordinates.map(([lng, lat]) => [lng, lat]),
                },
              },
            ],
          }
        : emptyFc(),
    );

    (map.getSource(SRC_EXTERNAL) as GeoJSONSource | undefined)?.setData(
      externalRoute && externalRoute.coordinates.length >= 2
        ? {
            type: 'FeatureCollection',
            features: [
              {
                type: 'Feature',
                properties: {},
                geometry: {
                  type: 'LineString',
                  coordinates: externalRoute.coordinates.map(([lng, lat]) => [lng, lat]),
                },
              },
            ],
          }
        : emptyFc(),
    );

    (map.getSource(SRC_AVOID) as GeoJSONSource | undefined)?.setData(avoidZonesToFc(avoidZones));

    (map.getSource(SRC_INTERSECTIONS) as GeoJSONSource | undefined)?.setData(
      layers.complex_intersections && selectedAlt
        ? {
            type: 'FeatureCollection',
            features: selectedAlt.safetySummary.intersections.map((j) => ({
              type: 'Feature',
              properties: {
                nodeId: j.nodeId,
                color:
                  j.severity === 'high'
                    ? '#EF4444'
                    : j.severity === 'moderate'
                      ? '#F59E0B'
                      : '#38BDF8',
              },
              geometry: { type: 'Point', coordinates: [j.lon, j.lat] },
            })),
          }
        : emptyFc(),
    );

    (map.getSource(SRC_STATIONS) as GeoJSONSource | undefined)?.setData(
      layers.openaq_stations && stations?.status === 'available'
        ? {
            type: 'FeatureCollection',
            features: stations.stations.map((s) => ({
              type: 'Feature',
              properties: { id: s.id },
              geometry: { type: 'Point', coordinates: [s.lon, s.lat] },
            })),
          }
        : emptyFc(),
    );

    (map.getSource(SRC_POIS) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: filteredPois.map((p) => ({
        type: 'Feature',
        properties: { id: p.id, color: p.color },
        geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
      })),
    });

    (map.getSource(SRC_HAZARDS) as GeoJSONSource | undefined)?.setData({
      type: 'FeatureCollection',
      features: hazards.map((h) => ({
        type: 'Feature',
        properties: { id: h.id },
        geometry: { type: 'Point', coordinates: [h.lng, h.lat] },
      })),
    });
  }, [
    city,
    cityOverlayFc,
    routeOverlayFc,
    alternatives,
    selectedAlt,
    sharedEdgeIds,
    showSharedSegments,
    detour,
    externalRoute,
    avoidZones,
    layers.complex_intersections,
    layers.openaq_stations,
    stations,
    filteredPois,
    hazards,
  ]);

  const syncSourcesRef = React.useRef(syncSources);
  syncSourcesRef.current = syncSources;

  // Initialize MapLibre once
  React.useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const initialStyle = isLightMode ? MAP_DEFAULTS.lightStyleUrl : MAP_DEFAULTS.darkStyleUrl;
    usedFallbackStyleRef.current = false;
    setActiveStyleLabel(
      isLightMode
        ? mapStyleModeRef.current === 'cycle'
          ? 'Liberty + CyclOSM'
          : 'Liberty'
        : 'Fiord Dark',
    );

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: initialStyle,
      center: [origin.lon, origin.lat],
      zoom: 13,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.AttributionControl({
        compact: true,
        customAttribution: MAP_DEFAULTS.attribution,
      }),
      'bottom-right',
    );
    map.addControl(new maplibregl.NavigationControl({ showCompass: true }), 'bottom-right');

    // Collapse MapLibre v5's default open attribution strip to a crisp info toggle pill
    const collapseAttrib = () => {
      const el = containerRef.current?.querySelector('.maplibregl-ctrl-attrib');
      if (el) el.classList.remove('maplibregl-compact-show');
    };
    collapseAttrib();

    map.on('style.load', () => {
      styleReadyRef.current = true;
      setStyleError(null);
      installDataLayers(map);
      syncSourcesRef.current();
      window.setTimeout(collapseAttrib, 0);
    });

    map.on('error', () => {
      if (!styleReadyRef.current && !usedFallbackStyleRef.current) {
        usedFallbackStyleRef.current = true;
        const fallback = !document.documentElement.classList.contains('dark')
          ? MAP_DEFAULTS.fallbackLightStyleUrl
          : MAP_DEFAULTS.fallbackDarkStyleUrl;
        setActiveStyleLabel('CARTO GL Fallback');
        try {
          map.setStyle(fallback);
        } catch {
          setStyleError('Vector basemap CDN unreachable — routes still render over fallback grid.');
        }
      } else if (!styleReadyRef.current) {
        setStyleError('Vector basemap CDN unreachable — check network connection.');
      }
    });

    // Helper clearing detail popups cleanly before opening another
    const closeAllCards = () => {
      setActiveIntersection(null);
      setActiveStation(null);
      setActivePoi(null);
      setActiveHazard(null);
      setActiveSegmentIdx(null);
      setWorstPopupOpen(false);
    };

    const bindCircleClick = (layerId: string, onPick: (id: string) => void) => {
      map.on('click', layerId, (e) => {
        if (clickModeRef.current !== 'none') return;
        const id = e.features?.[0]?.properties?.id ?? e.features?.[0]?.properties?.nodeId;
        if (typeof id === 'string') {
          e.originalEvent?.stopPropagation?.();
          closeAllCards();
          onPick(id);
        }
      });
      map.on('mouseenter', layerId, () => {
        if (clickModeRef.current === 'none') map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', layerId, () => {
        if (clickModeRef.current === 'none') map.getCanvas().style.cursor = '';
      });
    };

    bindCircleClick('cc-intersections-circle', (nodeId) => {
      const found = dataLookupRef.current.intersections.find((j) => j.nodeId === nodeId);
      if (found) setActiveIntersection(found);
    });
    bindCircleClick('cc-stations-circle', (id) => {
      const found = dataLookupRef.current.stations.find((s) => s.id === id);
      if (found) setActiveStation(found);
    });
    bindCircleClick('cc-pois-circle', (id) => {
      const found = dataLookupRef.current.pois.find((p) => p.id === id);
      if (found) setActivePoi(found);
    });
    bindCircleClick('cc-hazards-circle', (id) => {
      const found = dataLookupRef.current.hazards.find((h) => h.id === id);
      if (found) setActiveHazard(found);
    });

    map.on('click', 'cc-routes-inactive', (e) => {
      if (clickModeRef.current !== 'none') return;
      const rid = e.features?.[0]?.properties?.id;
      if (typeof rid === 'string') callbacksRef.current.onSelectRoute(rid);
    });
    map.on('mouseenter', 'cc-routes-inactive', () => {
      if (clickModeRef.current === 'none') map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'cc-routes-inactive', () => {
      if (clickModeRef.current === 'none') map.getCanvas().style.cursor = '';
    });

    // Clickable Segment Inspector on active route
    map.on('click', 'cc-routes-active', (e) => {
      if (clickModeRef.current !== 'none') return;
      const curAlt = dataLookupRef.current.selectedAlt;
      if (!curAlt || curAlt.route.segments.length === 0) return;
      const { lng, lat } = e.lngLat;
      let bestIdx = 0;
      let bestDist = Infinity;
      curAlt.route.segments.forEach((seg, idx) => {
        for (const [sLng, sLat] of seg.coordinates) {
          const d = (sLng - lng) * (sLng - lng) + (sLat - lat) * (sLat - lat);
          if (d < bestDist) {
            bestDist = d;
            bestIdx = idx;
          }
        }
      });
      e.originalEvent?.stopPropagation?.();
      closeAllCards();
      setActiveSegmentIdx(bestIdx);
    });
    map.on('mouseenter', 'cc-routes-active', () => {
      if (clickModeRef.current === 'none') map.getCanvas().style.cursor = 'pointer';
    });
    map.on('mouseleave', 'cc-routes-active', () => {
      if (clickModeRef.current === 'none') map.getCanvas().style.cursor = '';
    });

    map.on('click', (e) => {
      const mode = clickModeRef.current;
      if (mode === 'none') return;
      const { lng, lat } = e.lngLat;

      if (mode === 'report_hazard') {
        closeAllCards();
        setReportDraftCoord({ lat, lng });
        callbacksRef.current.onChangeClickMode('none');
      } else if (mode === 'origin') {
        callbacksRef.current.onUpdateOrigin({ lat, lon: lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` });
        callbacksRef.current.onChangeClickMode('none');
      } else if (mode === 'destination') {
        callbacksRef.current.onUpdateDestination({ lat, lon: lng, label: `${lat.toFixed(4)}, ${lng.toFixed(4)}` });
        callbacksRef.current.onChangeClickMode('none');
      } else if (mode === 'waypoint') {
        callbacksRef.current.onAddWaypoint({ lat, lon: lng, label: `Stop (${lat.toFixed(3)}, ${lng.toFixed(3)})` });
        callbacksRef.current.onChangeClickMode('none');
      } else if (mode === 'avoid_rect') {
        if (!avoidFirstCornerRef.current) {
          avoidFirstCornerRef.current = [lng, lat];
          setAvoidHint('Click opposite corner to complete Avoid Zone rectangle.');
        } else {
          const [lng1, lat1] = avoidFirstCornerRef.current;
          avoidFirstCornerRef.current = null;
          setAvoidHint(null);
          const minLng = Math.min(lng1, lng);
          const maxLng = Math.max(lng1, lng);
          const minLat = Math.min(lat1, lat);
          const maxLat = Math.max(lat1, lat);
          if (Math.abs(maxLng - minLng) > 1e-5 && Math.abs(maxLat - minLat) > 1e-5) {
            callbacksRef.current.onAddAvoidZone({
              id: `az_${Date.now()}`,
              label: `Avoid Zone (${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })})`,
              shape: {
                type: 'polygon',
                coordinates: [
                  [minLng, minLat],
                  [maxLng, minLat],
                  [maxLng, maxLat],
                  [minLng, maxLat],
                  [minLng, minLat],
                ],
              },
              reason: 'personal_preference',
              mode: 'hard',
              penaltyFactor: 20,
              active: true,
              createdAt: new Date().toISOString(),
              source: 'user',
            });
          }
          (map.getSource(SRC_AVOID_PREVIEW) as GeoJSONSource | undefined)?.setData(emptyFc());
          callbacksRef.current.onChangeClickMode('none');
        }
      }
    });

    map.on('mousemove', (e) => {
      if (clickModeRef.current !== 'avoid_rect' || !avoidFirstCornerRef.current) return;
      const [lng1, lat1] = avoidFirstCornerRef.current;
      const { lng, lat } = e.lngLat;
      (map.getSource(SRC_AVOID_PREVIEW) as GeoJSONSource | undefined)?.setData({
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: {},
            geometry: {
              type: 'LineString',
              coordinates: [
                [lng1, lat1],
                [lng, lat1],
                [lng, lat],
                [lng1, lat],
                [lng1, lat1],
              ],
            },
          },
        ],
      });
    });

    mapRef.current = map;

    return () => {
      markersRef.current.forEach((m) => m.remove());
      markersRef.current = [];
      worstMarkerRef.current?.remove();
      hoverMarkerRef.current?.remove();
      replayMarkerRef.current?.remove();
      styleReadyRef.current = false;
      map.remove();
      mapRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Theme & basemap style switcher sync
  const prevLightRef = React.useRef(isLightMode);
  React.useEffect(() => {
    if (prevLightRef.current === isLightMode) return;
    prevLightRef.current = isLightMode;
    setMapStyleMode((prev) =>
      isLightMode ? (prev === 'dark' ? 'street' : prev) : 'dark',
    );
  }, [isLightMode]);

  const prevAppliedBaseRef = React.useRef<'light' | 'dark'>(isLightMode ? 'light' : 'dark');
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    const nextBase: 'light' | 'dark' = mapStyleMode === 'dark' ? 'dark' : 'light';
    setActiveStyleLabel(
      mapStyleMode === 'cycle'
        ? 'Liberty + CyclOSM'
        : mapStyleMode === 'dark'
          ? 'Fiord Dark'
          : 'Liberty',
    );

    if (prevAppliedBaseRef.current !== nextBase) {
      prevAppliedBaseRef.current = nextBase;
      styleReadyRef.current = false;
      const nextStyle = usedFallbackStyleRef.current
        ? nextBase === 'light'
          ? MAP_DEFAULTS.fallbackLightStyleUrl
          : MAP_DEFAULTS.fallbackDarkStyleUrl
        : nextBase === 'light'
          ? MAP_DEFAULTS.lightStyleUrl
          : MAP_DEFAULTS.darkStyleUrl;
      map.setStyle(nextStyle);
      window.setTimeout(() => map.resize(), 120);
    } else if (styleReadyRef.current && map.getLayer(LYR_CYCLOSM)) {
      map.setLayoutProperty(
        LYR_CYCLOSM,
        'visibility',
        mapStyleMode === 'cycle' ? 'visible' : 'none',
      );
    }
  }, [mapStyleMode]);

  // Click mode cursor & banner hint
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (clickMode === 'none') {
      avoidFirstCornerRef.current = null;
      setAvoidHint(null);
      map.getCanvas().style.cursor = '';
      if (styleReadyRef.current) {
        (map.getSource(SRC_AVOID_PREVIEW) as GeoJSONSource | undefined)?.setData(emptyFc());
      }
    } else {
      map.getCanvas().style.cursor = 'crosshair';
      if (clickMode === 'avoid_rect') {
        setAvoidHint('Click first corner on map to draw Avoid Zone rectangle.');
      } else if (clickMode === 'report_hazard') {
        setAvoidHint('Click anywhere on the map to report a road hazard.');
      } else {
        setAvoidHint(`Click map to place ${clickMode}.`);
      }
    }
  }, [clickMode]);

  // Sync GeoJSON sources on any data change
  React.useEffect(() => {
    syncSources();
  }, [syncSources]);

  // Sync draggable Origin, Destination & Waypoint markers
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    markersRef.current.forEach((m) => m.remove());
    markersRef.current = [];

    const startMarker = new maplibregl.Marker({
      element: makeMarkerElement('A', '#22C55E', 28),
      draggable: true,
    })
      .setLngLat([origin.lon, origin.lat])
      .addTo(map);
    startMarker.on('dragend', () => {
      const ll = startMarker.getLngLat();
      onUpdateOrigin({ lat: ll.lat, lon: ll.lng, label: `${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}` });
    });
    markersRef.current.push(startMarker);

    waypoints.forEach((wp, idx) => {
      const wm = new maplibregl.Marker({
        element: makeMarkerElement(String(idx + 1), '#22D3EE', 24),
        draggable: true,
      })
        .setLngLat([wp.lon, wp.lat])
        .addTo(map);
      wm.on('dragend', () => {
        const ll = wm.getLngLat();
        onUpdateWaypoint(idx, { lat: ll.lat, lon: ll.lng, label: `Stop ${idx + 1}` });
      });
      markersRef.current.push(wm);
    });

    const endMarker = new maplibregl.Marker({
      element: makeMarkerElement('B', '#F97316', 28),
      draggable: true,
    })
      .setLngLat([destination.lon, destination.lat])
      .addTo(map);
    endMarker.on('dragend', () => {
      const ll = endMarker.getLngLat();
      onUpdateDestination({ lat: ll.lat, lon: ll.lng, label: `${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}` });
    });
    markersRef.current.push(endMarker);
  }, [origin, destination, waypoints, onUpdateOrigin, onUpdateDestination, onUpdateWaypoint]);

  // Worst-segment pulsing marker (pure React click state — zero Range.setEnd race)
  React.useEffect(() => {
    const map = mapRef.current;
    worstMarkerRef.current?.remove();
    worstMarkerRef.current = null;
    if (!map || !selectedAlt?.problematicSegment) return;

    const seg = selectedAlt.route.segments[selectedAlt.problematicSegment.segmentIndex];
    if (!seg || seg.coordinates.length === 0) return;
    const coord = seg.coordinates[Math.floor(seg.coordinates.length / 2)]!;

    const el = document.createElement('button');
    el.type = 'button';
    el.title = 'Inspect worst segment & simulate detour';
    el.style.width = '24px';
    el.style.height = '24px';
    el.style.borderRadius = '9999px';
    el.style.backgroundColor = '#F59E0B';
    el.style.border = '2px solid #101715';
    el.style.color = '#101715';
    el.style.fontSize = '12px';
    el.style.fontWeight = '800';
    el.style.cursor = 'pointer';
    el.style.boxShadow = '0 0 0 6px rgba(245, 158, 11, 0.25)';
    el.textContent = '!';
    el.addEventListener('click', (ev) => {
      ev.stopPropagation();
      ev.preventDefault();
      window.getSelection?.()?.removeAllRanges();
      setActiveIntersection(null);
      setActiveStation(null);
      setActivePoi(null);
      setActiveHazard(null);
      setWorstPopupOpen((prev) => !prev);
    });

    worstMarkerRef.current = new maplibregl.Marker({ element: el })
      .setLngLat([coord[0], coord[1]])
      .addTo(map);
  }, [selectedAlt]);

  // Synced Analytics Chart Hover Marker
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !hoverCursorPoint) {
      hoverMarkerRef.current?.remove();
      hoverMarkerRef.current = null;
      return;
    }
    if (!hoverMarkerRef.current) {
      const el = document.createElement('div');
      el.style.width = '14px';
      el.style.height = '14px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = '#2DD4BF';
      el.style.border = '2.5px solid #101715';
      el.style.boxShadow = '0 0 0 5px rgba(45, 212, 191, 0.28)';
      el.style.pointerEvents = 'none';
      hoverMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([hoverCursorPoint.lon, hoverCursorPoint.lat])
        .addTo(map);
    } else {
      hoverMarkerRef.current.setLngLat([hoverCursorPoint.lon, hoverCursorPoint.lat]);
    }
  }, [hoverCursorPoint]);

  // Glowing Ringed Environmental Route Replay Cyclist Marker
  React.useEffect(() => {
    const map = mapRef.current;
    if (!map || !replayState) {
      replayMarkerRef.current?.remove();
      replayMarkerRef.current = null;
      return;
    }
    if (!replayMarkerRef.current) {
      const el = document.createElement('div');
      el.style.width = '20px';
      el.style.height = '20px';
      el.style.borderRadius = '9999px';
      el.style.backgroundColor = '#0F766E';
      el.style.border = '3px solid #FFFFFF';
      el.style.boxShadow = '0 0 0 8px rgba(15, 118, 110, 0.25), 0 2px 10px rgba(0,0,0,0.45)';
      el.style.pointerEvents = 'none';
      replayMarkerRef.current = new maplibregl.Marker({ element: el })
        .setLngLat([replayState.lon, replayState.lat])
        .addTo(map);
    } else {
      replayMarkerRef.current.setLngLat([replayState.lon, replayState.lat]);
    }
  }, [replayState]);

  const fitBoundsNow = React.useCallback(() => {
    const map = mapRef.current;
    if (!map) return;
    const coords: Array<[number, number]> = [
      [origin.lon, origin.lat],
      [destination.lon, destination.lat],
      ...waypoints.map((w): [number, number] => [w.lon, w.lat]),
    ];
    if (selectedAlt) {
      for (const [lng, lat] of selectedAlt.route.coordinates) coords.push([lng, lat]);
    } else if (externalRoute) {
      for (const [lng, lat] of externalRoute.coordinates) coords.push([lng, lat]);
    }
    const bounds = new maplibregl.LngLatBounds(coords[0]!, coords[0]!);
    for (const c of coords) bounds.extend(c);
    map.fitBounds(bounds, { padding: 64, maxZoom: 15.5, duration: 550 });
  }, [origin, destination, waypoints, selectedAlt, externalRoute]);

  React.useEffect(() => {
    if (fitSignal > 0) fitBoundsNow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitSignal]);

  // Trigger map.resize() cleanly whenever sidebar collapses or bottom analytics drawer toggles
  React.useEffect(() => {
    if (resizeSignal <= 0) return;
    const t = window.setTimeout(() => mapRef.current?.resize(), 120);
    return () => window.clearTimeout(t);
  }, [resizeSignal]);

  const activeLayerCount = Object.values(layers).filter(Boolean).length;
  const activeSeg =
    activeSegmentIdx !== null && selectedAlt ? selectedAlt.route.segments[activeSegmentIdx] ?? null : null;
  const activeSegEffort =
    activeSegmentIdx !== null && selectedAlt ? selectedAlt.effortSummary.segments[activeSegmentIdx] ?? null : null;
  const activeSegPoll =
    activeSegmentIdx !== null && selectedAlt ? selectedAlt.pollutionSummary.segments[activeSegmentIdx] ?? null : null;
  const activeSegThermal =
    activeSegmentIdx !== null && selectedAlt ? selectedAlt.thermalSummary.segments[activeSegmentIdx] ?? null : null;

  const activeModeHint =
    avoidHint ??
    (clickMode === 'report_hazard'
      ? 'Click anywhere on the map to drop a hazard pin.'
      : clickMode === 'waypoint'
        ? 'Click on the map to add an intermediate stop.'
        : clickMode === 'origin'
          ? 'Click on the map to set origin.'
          : clickMode === 'destination'
            ? 'Click on the map to set destination.'
            : null);

  return (
    <div className="relative h-full w-full overflow-hidden bg-subtle">
      <div ref={containerRef} className="h-full w-full" />

      {/* Desktop Opaque Floating Map Toolbar */}
      <div className="pointer-events-none absolute inset-x-3 top-3 z-20 hidden items-start justify-between gap-2 md:flex">
        <div className="flex flex-col items-start gap-2">
          <div className="pointer-events-auto flex flex-wrap items-center gap-1 rounded-lg border border-cc-border-strong bg-surface p-1 shadow-float">
            <Button
              variant={openDrawer === 'layers' || activeLayerCount > 0 ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setOpenDrawer((d) => (d === 'layers' ? 'none' : 'layers'))}
              className="h-8 px-2.5 text-xs"
            >
              <Layers className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>Layers{activeLayerCount > 0 ? ` (${activeLayerCount})` : ''}</span>
            </Button>
            <Button
              variant={clickMode === 'avoid_rect' ? 'primary' : 'ghost'}
              size="sm"
              title="Draw Avoid Area"
              aria-label="Draw Avoid Area"
              onClick={() => {
                setOpenDrawer('none');
                onChangeClickMode(clickMode === 'avoid_rect' ? 'none' : 'avoid_rect');
              }}
              className="h-8 px-2.5 text-xs"
            >
              <SquareDashed className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Avoid Area</span>
            </Button>
            <Button
              variant={openDrawer === 'pois' || filteredPois.length > 0 ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setOpenDrawer((d) => (d === 'pois' ? 'none' : 'pois'))}
              className="h-8 px-2.5 text-xs"
            >
              <MapPin className="h-3.5 w-3.5 text-[#18866B]" aria-hidden="true" />
              <span>POIs{filteredPois.length > 0 ? ` (${filteredPois.length})` : ''}</span>
            </Button>
            <Button
              variant={clickMode === 'report_hazard' ? 'primary' : 'ghost'}
              size="sm"
              disabled={city === 'global'}
              onClick={() => {
                setOpenDrawer('none');
                onChangeClickMode(clickMode === 'report_hazard' ? 'none' : 'report_hazard');
              }}
              className="h-8 px-2.5 text-xs"
            >
              <Flag className="h-3.5 w-3.5 text-[#D18A38]" aria-hidden="true" />
              <span>Report Issue</span>
            </Button>
            <Button variant="ghost" size="sm" onClick={fitBoundsNow} className="h-8 px-2.5 text-xs">
              <Maximize2 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Fit Route</span>
            </Button>
            <Button
              variant={mapStyleMode === 'cycle' ? 'secondary' : 'ghost'}
              size="sm"
              title="Toggle CyclOSM Cycle Lanes"
              aria-label="Toggle CyclOSM cycle lanes"
              onClick={() =>
                setMapStyleMode((m) => (m === 'cycle' ? (isLightMode ? 'street' : 'dark') : 'cycle'))
              }
              className="h-8 px-2.5 text-xs"
            >
              <Bike className="h-3.5 w-3.5 text-[#128760]" aria-hidden="true" />
              <span className="hidden lg:inline">CyclOSM</span>
            </Button>
            <Button
              variant={openDrawer === 'conditions' ? 'secondary' : 'ghost'}
              size="sm"
              onClick={() => setOpenDrawer((d) => (d === 'conditions' ? 'none' : 'conditions'))}
              className="relative h-8 px-2.5 text-xs"
            >
              <CloudSun className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              <span>Conditions &amp; Alerts</span>
              {hasConditionWarnings ? (
                <span
                  className="ml-0.5 h-2 w-2 rounded-full bg-[#D18A38]"
                  aria-label="Active warnings"
                />
              ) : null}
            </Button>
          </div>

          {openDrawer === 'layers' ? (
            <LayersDrawer
              layers={layers}
              onToggleLayer={onToggleLayer}
              onClearAll={onClearLayers}
              mapStyleMode={mapStyleMode}
              onChangeMapStyleMode={setMapStyleMode}
              pm25Range={pm25Range}
              openAqStationCount={stations?.status === 'available' ? stations.stations.length : 0}
              activeHazardCount={hazards.length}
              onClose={() => setOpenDrawer('none')}
            />
          ) : null}

          {openDrawer === 'pois' ? (
            <PoiPanel
              activeGroups={poiActiveGroups}
              onToggleGroup={onTogglePoiGroup}
              onClearAll={onClearPoiGroups}
              spatialFilter={poiSpatialFilter}
              onChangeSpatialFilter={onChangePoiSpatialFilter}
              countsByGroup={poiCountsByGroup}
              fiveMinRadiusM={fiveMinRadiusM}
              visibleCount={filteredPois.length}
              onClose={() => setOpenDrawer('none')}
            />
          ) : null}

          {openDrawer === 'conditions' && conditionsContent ? conditionsContent : null}

          {reportDraftCoord && city !== 'global' ? (
            <HazardReportModal
              cityId={city as CityId}
              lat={reportDraftCoord.lat}
              lng={reportDraftCoord.lng}
              existingHazards={hazards}
              onSubmitReport={(payload) => {
                onCreateHazard(payload);
                setReportDraftCoord(null);
              }}
              onConfirmExisting={(rid) => {
                onConfirmHazard(rid);
                setReportDraftCoord(null);
              }}
              onClose={() => setReportDraftCoord(null)}
            />
          ) : null}
        </div>

        <div className="pointer-events-auto flex items-center gap-2 rounded-lg border border-cc-border-strong bg-surface px-3 py-1.5 text-[11px] font-medium shadow-float">
          <Cpu className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span className="font-sans tabular-nums text-foreground">
            {loading
              ? 'Computing...'
              : computeMs !== null
                ? `${computeMs.toFixed(0)} ms`
                : 'Ready'}
          </span>
          <span className="hidden text-muted-foreground lg:inline">· {activeStyleLabel}</span>
        </div>
      </div>

      {/* Mobile Right-Edge Vertical Thumb Stack (>= 44x44px opaque buttons) */}
      <div className="pointer-events-none absolute right-3 top-16 z-20 flex flex-col gap-2 md:hidden">
        <button
          type="button"
          onClick={() => setOpenDrawer((d) => (d === 'layers' ? 'none' : 'layers'))}
          aria-label="Toggle map layers"
          className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border shadow-float ${
            openDrawer === 'layers' || activeLayerCount > 0
              ? 'border-brand bg-[var(--brand-soft)] text-brand'
              : 'border-cc-border-strong bg-surface text-foreground'
          }`}
        >
          <Layers className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setOpenDrawer((d) => (d === 'pois' ? 'none' : 'pois'))}
          aria-label="Toggle cycling POIs"
          className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border shadow-float ${
            openDrawer === 'pois' || filteredPois.length > 0
              ? 'border-brand bg-[var(--brand-soft)] text-brand'
              : 'border-cc-border-strong bg-surface text-foreground'
          }`}
        >
          <MapPin className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() =>
            setMapStyleMode((m) => (m === 'cycle' ? (isLightMode ? 'street' : 'dark') : 'cycle'))
          }
          aria-label="Toggle CyclOSM cycle lanes"
          className={`pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border shadow-float ${
            mapStyleMode === 'cycle'
              ? 'border-sky-accent bg-[var(--brand-soft)] text-sky-accent'
              : 'border-cc-border-strong bg-surface-popover text-foreground'
          }`}
        >
          <Bike className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={fitBoundsNow}
          aria-label="Fit route bounds"
          className="pointer-events-auto flex h-11 w-11 items-center justify-center rounded-full border border-cc-border-strong bg-surface text-foreground shadow-float"
        >
          <Maximize2 className="h-5 w-5" aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={() => setOpenDrawer((d) => (d === 'conditions' ? 'none' : 'conditions'))}
          aria-label="Toggle conditions and alerts"
          className={`pointer-events-auto relative flex h-11 w-11 items-center justify-center rounded-full border shadow-float ${
            openDrawer === 'conditions'
              ? 'border-brand bg-[var(--brand-soft)] text-brand'
              : 'border-cc-border-strong bg-surface text-foreground'
          }`}
        >
          <CloudSun className="h-5 w-5" aria-hidden="true" />
          {hasConditionWarnings ? (
            <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-[#D18A38]" />
          ) : null}
        </button>
      </div>

      {/* Mobile Open Popover Container */}
      {openDrawer !== 'none' ? (
        <div className="pointer-events-none absolute left-3 right-16 top-16 z-30 flex flex-col items-start md:hidden">
          {openDrawer === 'layers' ? (
            <LayersDrawer
              layers={layers}
              onToggleLayer={onToggleLayer}
              onClearAll={onClearLayers}
              mapStyleMode={mapStyleMode}
              onChangeMapStyleMode={setMapStyleMode}
              pm25Range={pm25Range}
              openAqStationCount={stations?.status === 'available' ? stations.stations.length : 0}
              activeHazardCount={hazards.length}
              onClose={() => setOpenDrawer('none')}
            />
          ) : openDrawer === 'pois' ? (
            <PoiPanel
              activeGroups={poiActiveGroups}
              onToggleGroup={onTogglePoiGroup}
              onClearAll={onClearPoiGroups}
              spatialFilter={poiSpatialFilter}
              onChangeSpatialFilter={onChangePoiSpatialFilter}
              countsByGroup={poiCountsByGroup}
              fiveMinRadiusM={fiveMinRadiusM}
              visibleCount={filteredPois.length}
              onClose={() => setOpenDrawer('none')}
            />
          ) : conditionsContent ? (
            conditionsContent
          ) : null}
        </div>
      ) : null}

      {/* Mobile Report Modal */}
      {reportDraftCoord && city !== 'global' ? (
        <div className="pointer-events-none absolute inset-x-3 top-16 z-30 flex justify-center md:hidden">
          <HazardReportModal
            cityId={city as CityId}
            lat={reportDraftCoord.lat}
            lng={reportDraftCoord.lng}
            existingHazards={hazards}
            onSubmitReport={(payload) => {
              onCreateHazard(payload);
              setReportDraftCoord(null);
            }}
            onConfirmExisting={(rid) => {
              onConfirmHazard(rid);
              setReportDraftCoord(null);
            }}
            onClose={() => setReportDraftCoord(null)}
          />
        </div>
      ) : null}

      {/* Single Non-Overlapping Top-Center Status Chip */}
      {activeModeHint ? (
        <div className="pointer-events-none absolute inset-x-3 top-16 z-20 flex justify-center md:top-14">
          <div className="pointer-events-auto flex items-center gap-2 rounded-full border border-brand bg-surface px-3.5 py-1.5 text-xs font-medium text-foreground shadow-float">
            <Crosshair className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
            <span>{activeModeHint}</span>
            <button
              type="button"
              onClick={() => {
                avoidFirstCornerRef.current = null;
                setAvoidHint(null);
                onChangeClickMode('none');
              }}
              className="ml-1 flex h-5 w-5 items-center justify-center rounded-full text-muted-foreground hover:bg-subtle hover:text-foreground"
              aria-label="Cancel map mode"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        </div>
      ) : null}

      {/* Slim Map Status Banners */}
      <div className="pointer-events-none absolute right-3 top-16 z-10 hidden flex-col items-end gap-1.5 md:flex">
        {styleError ? (
          <div className="pointer-events-auto flex items-center gap-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-surface px-3 py-1.5 text-xs text-[var(--status-warning-fg)] shadow-float">
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{styleError}</span>
          </div>
        ) : null}
        {banners.map((b, i) => (
          <div
            key={i}
            className={`pointer-events-auto flex items-center gap-2 rounded-md border px-3 py-1.5 text-xs shadow-float ${
              b.tone === 'error'
                ? 'border-[var(--status-error-stroke)]/40 bg-[var(--status-error-bg)] text-[var(--status-error-fg)]'
                : b.tone === 'warn'
                  ? 'border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
                  : 'border-border bg-surface text-foreground'
            }`}
          >
            <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
            <span>{b.text}</span>
          </div>
        ))}
      </div>

      {/* Floating Declarative Detail Cards (Bottom-Left) */}
      <div className="pointer-events-none absolute bottom-4 left-3 right-3 z-20 flex flex-col items-start gap-2">
        {/* Clickable Segment Inspector Card */}
        {activeSeg && selectedAlt ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto w-80 max-w-[92vw] bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-foreground">
                {activeSeg.roadName ?? activeSeg.edgeId}
              </span>
              <button type="button" onClick={() => setActiveSegmentIdx(null)} aria-label="Close segment inspector">
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
              <span>Class: <strong className="text-foreground">{activeSeg.roadClass}</strong></span>
              <span>Grade: <strong className="font-sans text-foreground">{activeSeg.gradePct.toFixed(1)}%</strong></span>
              <span>
                Surface:{' '}
                <strong className="text-foreground">{activeSeg.surface ?? 'Unknown'}</strong>
              </span>
              <span>
                Lighting:{' '}
                <strong className="text-foreground">
                  {activeSeg.flags.includes('unlit_at_night')
                    ? 'Unlit at night'
                    : activeSegThermal?.shade.isNight === true
                      ? 'Night / dusk'
                      : 'Mapped / Unknown'}
                </strong>
              </span>
              <span>
                Exposure factor:{' '}
                <strong className="font-sans text-foreground">
                  ×{activeSegPoll?.microenvironment.multiplier.toFixed(2) ?? '1.00'}
                </strong>
              </span>
              <span>
                Power:{' '}
                <strong className="font-sans text-foreground">
                  {activeSegEffort ? `${activeSegEffort.riderPowerWatts.toFixed(0)} W` : '—'}
                </strong>
              </span>
            </div>
            {activeSeg.flags.includes('dismount_required') ? (
              <p className="mt-1.5 text-[11px] font-medium text-[var(--status-warning-fg)]">
                Dismount / walking segment (~4.5 km/h).
              </p>
            ) : null}
            <div className="mt-2.5 flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 px-2.5 text-[11px]"
                onClick={() => onSimulateDetour(selectedAlt, activeSeg.edgeId)}
              >
                <GitBranch className="h-3.5 w-3.5" aria-hidden="true" />
                <span>Detour / Avoid</span>
              </Button>
            </div>
          </Surface>
        ) : null}

        {/* Complex Junction Popup */}
        {activeIntersection ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto max-w-sm border-[var(--status-warning-stroke)]/40 bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="font-semibold text-foreground">Complex Junction</span>
                <Badge
                  variant={activeIntersection.severity === 'high' ? 'estimated' : 'outline'}
                  className="capitalize"
                >
                  {activeIntersection.severity}
                </Badge>
              </div>
              <button type="button" onClick={() => setActiveIntersection(null)} aria-label="Close">
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-1.5 font-sans text-[11px] text-muted-foreground tabular-nums">
              {activeIntersection.degree}-way · {activeIntersection.incomingHighway} →{' '}
              {activeIntersection.outgoingHighway} · Turn{' '}
              {activeIntersection.turnAngleDeg ?? 0}° ·{' '}
              {activeIntersection.trafficSignals ? 'Signal' : activeIntersection.crossing ? 'Crossing' : 'No signal'}
            </div>
            <ul className="mt-1.5 space-y-0.5 text-[11px] text-[var(--status-warning-fg)]">
              {activeIntersection.reasons.map((r, i) => (
                <li key={i}>• {r}</li>
              ))}
            </ul>
          </Surface>
        ) : null}

        {/* OpenAQ Station Popup */}
        {activeStation ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto max-w-sm border-[#18866b]/40 bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                <Radio className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
                {activeStation.name}
              </span>
              <button type="button" onClick={() => setActiveStation(null)} aria-label="Close">
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
              </button>
            </div>
            <div className="mt-1.5 flex items-center gap-2">
              <ProvenanceBadge provenance="measured" source={activeStation.provider} />
              <span className="font-sans text-xs font-semibold tabular-nums text-foreground">
                {activeStation.pm25UgM3 !== null ? `${activeStation.pm25UgM3} µg/m³` : 'Unknown'}
              </span>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {activeStation.distanceKm} km from center ·{' '}
              {activeStation.lastUpdated
                ? new Date(activeStation.lastUpdated).toLocaleString()
                : 'Timestamp unavailable'}
            </p>
          </Surface>
        ) : null}

        {/* POI Popup */}
        {activePoi ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto max-w-sm bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <span className="font-semibold text-foreground">{activePoi.name}</span>
              <button type="button" onClick={() => setActivePoi(null)} aria-label="Close">
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1 text-[11px] text-muted-foreground">
              {activePoi.category.replaceAll('_', ' ')} · {activePoi.computedDistanceM} m away
              {activePoi.openingHours ? ` · ${activePoi.openingHours}` : ''}
            </p>
          </Surface>
        ) : null}

        {/* Road Hazard Popup */}
        {activeHazard ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto max-w-sm border-[var(--status-warning-stroke)]/40 bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="font-semibold text-foreground">{activeHazard.title}</span>
                <Badge variant="estimated" className="capitalize">
                  {activeHazard.verificationStatus.replaceAll('_', ' ')}
                </Badge>
              </div>
              <button type="button" onClick={() => setActiveHazard(null)} aria-label="Close">
                <X className="h-4 w-4 text-muted-foreground hover:text-foreground" aria-hidden="true" />
              </button>
            </div>
            {activeHazard.description ? (
              <p className="mt-1 text-[11px] text-muted-foreground">{activeHazard.description}</p>
            ) : null}
            <p className="mt-1 text-[11px] text-muted-foreground">
              Severity: {activeHazard.severity} · Expires{' '}
              {new Date(activeHazard.expiresAt).toLocaleDateString()} · Saved locally
            </p>
            <div className="mt-2.5 flex items-center gap-2">
              <Button
                size="sm"
                variant="secondary"
                className="h-7 px-2.5 text-[11px]"
                onClick={() => onConfirmHazard(activeHazard.id)}
              >
                <ThumbsUp className="h-3 w-3" aria-hidden="true" />
                <span>Confirm ({activeHazard.upvotes})</span>
              </Button>
              <Button
                size="sm"
                variant="ghost"
                className="h-7 px-2 text-[11px] text-[var(--status-error-fg)]"
                onClick={() => {
                  onDeleteHazard(activeHazard.id);
                  setActiveHazard(null);
                }}
              >
                <Trash2 className="h-3 w-3" aria-hidden="true" />
                <span>Delete</span>
              </Button>
            </div>
          </Surface>
        ) : null}

        {/* Worst-Segment & Smart Detour Card */}
        {worstPopupOpen && selectedAlt?.problematicSegment ? (
          <Surface variant="float" padding="sm" className="pointer-events-auto max-w-sm border-[var(--status-warning-stroke)]/40 bg-surface text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-1.5 font-semibold text-[var(--status-warning-fg)]">
                <ShieldAlert className="h-4 w-4" aria-hidden="true" />
                <span>Worst Segment ({selectedAlt.problematicSegment.category})</span>
              </div>
              <button
                type="button"
                onClick={() => setWorstPopupOpen(false)}
                className="text-muted-foreground hover:text-foreground"
                aria-label="Close worst segment card"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <p className="mt-1.5 text-muted-foreground">
              <strong className="text-foreground">
                {selectedAlt.problematicSegment.roadName ?? selectedAlt.problematicSegment.edgeId}:
              </strong>{' '}
              {selectedAlt.problematicSegment.reason}
            </p>

            {detour && detour.avoidedEdgeId === selectedAlt.problematicSegment.edgeId ? (
              <div className="mt-2.5 space-y-2 rounded-md border border-[var(--status-error-stroke)]/40 bg-[var(--status-error-bg)] p-2.5 text-[11px]">
                <p className="text-foreground">{detour.note}</p>
                {detour.feasible ? (
                  <div className="flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      className="h-7 px-2.5 text-[11px]"
                      onClick={() => {
                        onApplyAvoidAroundEdge(
                          selectedAlt.problematicSegment!.edgeId,
                          selectedAlt.problematicSegment!.roadName ?? 'Blocked Segment',
                        );
                        setWorstPopupOpen(false);
                      }}
                    >
                      Apply as Avoid Area
                    </Button>
                    <Button
                      size="sm"
                      variant="ghost"
                      className="h-7 px-2 text-[11px]"
                      onClick={onClearDetour}
                    >
                      Clear Preview
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="mt-2.5 flex items-center gap-2">
                <Button
                  size="sm"
                  variant="secondary"
                  className="h-7 px-2.5 text-[11px]"
                  onClick={() =>
                    onSimulateDetour(selectedAlt, selectedAlt.problematicSegment!.edgeId)
                  }
                >
                  <GitBranch className="h-3 w-3" aria-hidden="true" />
                  <span>Simulate Detour</span>
                </Button>
              </div>
            )}
          </Surface>
        ) : null}
      </div>
    </div>
  );
}
