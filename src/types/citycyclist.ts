/**
 * CityCyclist — Shared Domain & API TypeScript Contracts
 *
 * Architectural invariant:
 * Every environmental, elevation, safety, weather, or routing metric MUST carry
 * a `DataProvenance` tag ("measured" | "modelled" | "estimated" | "cached" | "unknown")
 * along with its source name and timestamp/freshness metadata.
 */

export type GeoCoordinate = readonly [lng: number, lat: number];

export type BoundingBox = readonly [
  west: number,
  south: number,
  east: number,
  north: number,
];

export type CityId = 'delhi' | 'san-francisco' | 'bengaluru';

/* -------------------------------------------------------------------------- */
/*  Provenance & Data Confidence                                              */
/* -------------------------------------------------------------------------- */

export type DataProvenance =
  | 'measured'
  | 'modelled'
  | 'estimated'
  | 'cached'
  | 'unknown';

export interface DataSourceMeta {
  /** Exact reliability tier of this datum. */
  provenance: DataProvenance;
  /** Human-readable provider/model name (e.g. "OpenAQ v3", "Open-Meteo CAMS", "SRTM DEM"). */
  source: string;
  /** ISO-8601 timestamp when the measurement/model run was produced or fetched. */
  timestamp: string;
  /** Age of the datum in seconds at evaluation time, when known. */
  freshnessSeconds: number | null;
  /** Maximum recommended cache TTL in seconds for this source. */
  ttlSeconds?: number;
  /** Optional licence or attribution note (e.g. "ODbL 1.0", "CC-BY 4.0"). */
  license?: string;
  /** Optional station ID, dataset version, or API endpoint identifier. */
  referenceId?: string;
  /** Optional note explaining fallback/imputation when provenance !== "measured". */
  note?: string;
}

export interface ProvenancedValue<T> {
  value: T;
  meta: DataSourceMeta;
}

export interface DomainConfidenceScore {
  /** Normalized confidence score from 0 (no reliable data) to 1 (fresh direct measurement). */
  score: number;
  provenance: DataProvenance;
  /** Fraction (0..1) of route length covered by direct or fresh source data. */
  coverageRatio: number;
  source: string;
  timestamp: string;
  freshnessSeconds: number | null;
  warnings: string[];
}

export interface ConfidenceBreakdown {
  /** Weighted overall confidence score (0..1). */
  overall: number;
  label: 'high' | 'moderate' | 'low' | 'degraded';
  routing: DomainConfidenceScore;
  elevation: DomainConfidenceScore;
  airQuality: DomainConfidenceScore;
  safety: DomainConfidenceScore;
  surface: DomainConfidenceScore;
  weatherAndShade: DomainConfidenceScore;
  /** True if one or more upstream engines failed and fell back gracefully. */
  degraded: boolean;
  /** Human-readable list of fallback/degradation notices shown transparently in the UI. */
  notices: string[];
}

/* -------------------------------------------------------------------------- */
/*  Road Network Graph                                                        */
/* -------------------------------------------------------------------------- */

export type RoadClass =
  | 'cycleway'
  | 'path'
  | 'footway'
  | 'living_street'
  | 'residential'
  | 'service'
  | 'unclassified'
  | 'tertiary'
  | 'secondary'
  | 'primary'
  | 'trunk'
  | 'track'
  | 'unknown';

export type SurfaceType =
  | 'asphalt'
  | 'concrete'
  | 'paving_stones'
  | 'compacted'
  | 'fine_gravel'
  | 'gravel'
  | 'dirt'
  | 'cobblestone'
  | 'unpaved'
  | 'unknown';

export type CycleInfrastructure =
  | 'protected_track'
  | 'painted_lane'
  | 'shared_bus_lane'
  | 'shared_lane'
  | 'greenway'
  | 'mixed_traffic'
  | 'dismount'
  | 'unknown';

export interface IntersectionMeta {
  hasTrafficSignal: boolean;
  hasStopSign: boolean;
  hasCrossing: boolean;
  crossingType?: 'zebra' | 'pelican' | 'toucan' | 'unmarked' | 'grade_separated' | 'unknown';
  isRoundabout: boolean;
  turnCount: number;
  /** Relative right-hook / left-hook conflict risk (0 = minimal, 1 = severe). */
  conflictRisk: number;
  estimatedWaitSeconds: number;
  provenance: DataSourceMeta;
}

export interface GraphNode {
  id: string;
  osmId?: number;
  lat: number;
  lng: number;
  /** Elevation in metres above mean sea level, or null if unavailable. */
  elevationM: number | null;
  elevationMeta?: DataSourceMeta;
  intersection?: IntersectionMeta;
  /** IDs of outgoing graph edges for fast adjacency traversal. */
  outgoingEdgeIds: string[];
}

export interface GraphEdge {
  id: string;
  osmWayId?: number;
  fromNodeId: string;
  toNodeId: string;
  /** Ordered polyline coordinates [lng, lat][] following road geometry. */
  coordinates: GeoCoordinate[];
  lengthM: number;
  roadClass: RoadClass;
  name?: string;
  oneWay: boolean;
  surface: SurfaceType;
  infrastructure: CycleInfrastructure;
  lit: boolean | null;
  /** Posted speed limit in km/h if tagged or inferred. */
  maxSpeedKmh: number | null;
  /** Relative motor-vehicle traffic load (0 = car-free, 1 = heavy arterial). */
  trafficLoad: number | null;
  /** Fraction of edge shaded by trees/buildings during the target window (0..1). */
  canopyShadeBase: number | null;
  /** Elevation change from start to end in metres (positive = uphill). */
  elevationDeltaM: number | null;
  /** Average signed grade percentage across the edge. */
  gradePct: number | null;
  /** Access flags derived from OSM tags. */
  flags: SegmentFlag[];
  /** Provenance metadata for the base graph geometry and road attributes. */
  meta: DataSourceMeta;
  surfaceMeta?: DataSourceMeta;
  elevationMeta?: DataSourceMeta;
}

export interface CityGraph {
  cityId: CityId;
  bbox: BoundingBox;
  builtAt: string;
  version: string;
  nodes: Record<string, GraphNode>;
  edges: Record<string, GraphEdge>;
  nodeCount: number;
  edgeCount: number;
  meta: DataSourceMeta;
}

/* -------------------------------------------------------------------------- */
/*  Rider Configuration & Profiles                                            */
/* -------------------------------------------------------------------------- */

export type BikeType = 'road' | 'hybrid' | 'mtb' | 'ebike';

export type CyclistProfile = 'beginner' | 'commuter' | 'recreational' | 'road';

export type RouteProfileId =
  | 'fastest'
  | 'cleanest'
  | 'flattest'
  | 'safest'
  | 'quietest'
  | 'coolest'
  | 'smoothest'
  | 'balanced'
  | 'ebike'
  | 'beginner';

export interface ObjectiveWeights {
  speed: number;
  cleanAir: number;
  safety: number;
  lowClimbing: number;
  surfaceQuality: number;
  trafficAvoidance: number;
  shade: number;
}

export interface RiderConfig {
  bikeType: BikeType;
  cyclistProfile: CyclistProfile;
  /** Rider body mass in kg. */
  riderMassKg: number;
  /** Bike + cargo mass in kg. */
  bikeMassKg: number;
  /** Target flat-ground cruising speed in km/h (adjusted by grade, surface, wind). */
  targetCruiseSpeedKmh: number;
  /** Functional Threshold Power in watts, used for effort bands and ventilation modelling. */
  ftpWatts: number;
  /** Maximum grade (%) the rider prefers not to exceed without strong penalty. */
  maxComfortGradePct: number;
  /** E-bike assist parameters when bikeType === "ebike". */
  ebikeAssist?: {
    enabled: boolean;
    maxAssistWatts: number;
    maxAssistSpeedKmh: number;
    batteryCapacityWh: number;
    assistLevel: 'eco' | 'tour' | 'sport' | 'turbo';
  };
  /** Avoid unlit segments at night when true. */
  preferLitAtNight: boolean;
  /** Avoid cobblestone, dirt, and heavy gravel when true. */
  avoidRoughSurfaces: boolean;
  /** Optional rider-specified custom objective weights overriding profile defaults. */
  customWeights?: Partial<ObjectiveWeights>;
}

/* -------------------------------------------------------------------------- */
/*  Segment Metrics & Computed Routes                                         */
/* -------------------------------------------------------------------------- */

export type SegmentFlag =
  | 'steep_climb'
  | 'steep_descent'
  | 'high_pm25'
  | 'high_no2'
  | 'high_traffic'
  | 'unlit_at_night'
  | 'rough_surface'
  | 'unpaved'
  | 'no_bike_lane'
  | 'protected_lane'
  | 'complex_intersection'
  | 'construction_hazard'
  | 'waterlogging_risk'
  | 'dismount_required'
  | 'avoid_zone_near'
  | 'headwind'
  | 'heat_exposure'
  | 'shaded_corridor'
  | 'missing_data';

export interface SegmentProvenanceMap {
  routing: DataSourceMeta;
  elevation: DataSourceMeta;
  airQuality: DataSourceMeta;
  effort: DataSourceMeta;
  safety: DataSourceMeta;
  shade: DataSourceMeta;
  weather: DataSourceMeta;
}

export interface SegmentMetrics {
  segmentId: string;
  edgeId: string;
  edgeIndex: number;
  coordinates: GeoCoordinate[];
  roadName?: string;
  roadClass: RoadClass;
  surface: SurfaceType;
  infrastructure: CycleInfrastructure;

  distanceM: number;
  durationS: number;
  elevationGainM: number;
  elevationLossM: number;
  gradePct: number;

  pm25UgM3: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  co: number | null;
  aqi: number | null;

  /** Minute ventilation rate (m^3/min) driven by modelled metabolic power output. */
  ventilationM3Min: number | null;
  /** Estimated inhaled PM2.5 mass (micrograms) over this segment. */
  inhaledDoseUg: number | null;
  /** Modelled total mechanical cycling power in watts (gravity + rolling + aero). */
  powerWatts: number | null;

  /** Composite segment safety score (0 = high risk, 100 = very safe). */
  safetyScore: number | null;
  /** Fraction of segment length shaded (0 = full sun, 1 = fully shaded). */
  shadeFraction: number | null;
  /** Signed headwind component in m/s (positive = headwind, negative = tailwind). */
  headwindMps: number | null;
  /** Effective ambient/apparent air temperature in °C along this segment. */
  temperatureC: number | null;

  flags: SegmentFlag[];
  provenance: SegmentProvenanceMap;
}

export interface RouteTotals {
  distanceM: number;
  durationS: number;
  avgSpeedKmh: number;
  elevationGainM: number;
  elevationLossM: number;
  maxGradePct: number;
  avgGradePct: number;
  avgPm25UgM3: number | null;
  maxPm25UgM3: number | null;
  avgPm10: number | null;
  avgNo2: number | null;
  avgO3: number | null;
  avgCo: number | null;
  avgAqi: number | null;
  peakAqi: number | null;
  avgVentilationM3Min: number | null;
  totalInhaledDoseUg: number | null;
  avgPowerWatts: number | null;
  maxPowerWatts: number | null;
  estimatedEnergyWh: number | null;
  estimatedKcal: number | null;
  safetyScore: number | null;
  minSafetyScore: number | null;
  avgShadeFraction: number | null;
  avgHeadwindMps: number | null;
  avgTemperatureC: number | null;
  protectedLaneRatio: number;
  pavedRatio: number;
  litRatio: number | null;
  intersectionCount: number;
  trafficSignalCount: number;
  /** Relative distance-weighted traffic score (0 = quiet, 1 = heavy). */
  trafficExposure: number | null;
}

export interface RouteNormalizedScores {
  speed: number;
  cleanAir: number;
  safety: number;
  lowClimbing: number;
  surfaceQuality: number;
  trafficAvoidance: number;
  shade: number;
  /** Weighted scalar score under the active ObjectiveWeights (0..1, higher is better). */
  composite: number;
}

export interface RouteExplanation {
  summary: string;
  /** Key quantitative advantages vs. the fastest baseline route. */
  strengths: string[];
  /** Explicit trade-offs accepted by choosing this route. */
  tradeOffs: string[];
  /** Actionable alerts (e.g., steep climbs, PM2.5 spikes, unlit stretches). */
  warnings: string[];
  /** Comparison delta relative to the fastest computed option. */
  vsFastest: {
    durationDeltaS: number;
    distanceDeltaM: number;
    inhaledDoseDeltaPct: number | null;
    pm25DeltaPct: number | null;
    elevationGainDeltaM: number;
    safetyScoreDelta: number | null;
    shadeDeltaPct: number | null;
  } | null;
  /** Attribution of which objectives drove selection. */
  dominantObjectives: Array<keyof ObjectiveWeights>;
  provenanceNote: string;
}

export interface ElevationProfilePoint {
  distanceM: number;
  elevationM: number | null;
  gradePct: number;
  pm25UgM3: number | null;
  safetyScore: number | null;
  shadeFraction: number | null;
  powerWatts: number | null;
  inhaledDoseCumulativeUg: number | null;
}

export interface ComputedRoute {
  id: string;
  cityId: CityId;
  profileId: RouteProfileId;
  label: string;
  color: string;
  isParetoOptimal: boolean;
  /** True if this route is dominated by another route across all active objectives. */
  dominatedByRouteId: string | null;
  /** Geometry as GeoJSON LineString coordinates [lng, lat][]. */
  coordinates: GeoCoordinate[];
  bbox: BoundingBox;
  waypoints: Waypoint[];
  weightsUsed: ObjectiveWeights;
  riderConfig: RiderConfig;
  departureIso: string;
  totals: RouteTotals;
  normalizedScores: RouteNormalizedScores;
  segments: SegmentMetrics[];
  elevationProfile: ElevationProfilePoint[];
  explanation: RouteExplanation;
  confidence: ConfidenceBreakdown;
  computedAt: string;
  computeDurationMs: number;
  /** Unique hash of inputs used for caching and reproducibility. */
  cacheKey: string;
}

export interface ParetoResult {
  requestId: string;
  cityId: CityId;
  origin: Waypoint;
  destination: Waypoint;
  viaWaypoints: Waypoint[];
  avoidZonesApplied: AvoidZone[];
  departureIso: string;
  routes: ComputedRoute[];
  /** IDs of non-dominated routes on the Pareto frontier. */
  paretoFrontierIds: string[];
  /** IDs of routes dominated on every objective (kept only when requested for transparency). */
  dominatedIds: string[];
  recommendedRouteId: string | null;
  fastestRouteId: string | null;
  cleanestRouteId: string | null;
  safestRouteId: string | null;
  flattestRouteId: string | null;
  coolestRouteId: string | null;
  /** Snapshot of atmospheric & weather conditions applied during computation. */
  environment: EnvironmentalSnapshot;
  /** Warnings from upstream engines (e.g., partial AQ coverage, DEM fallback). */
  engineNotices: string[];
  computedAt: string;
  totalComputeMs: number;
}

/* -------------------------------------------------------------------------- */
/*  Waypoints & Avoid Zones                                                   */
/* -------------------------------------------------------------------------- */

export interface Waypoint {
  id: string;
  label: string;
  lat: number;
  lng: number;
  address?: string;
  role: 'origin' | 'destination' | 'via';
  source: 'search' | 'map_click' | 'geolocation' | 'preset' | 'saved';
}

export type AvoidZoneReason =
  | 'construction'
  | 'unsafe_junction'
  | 'heavy_pollution'
  | 'waterlogging'
  | 'personal_preference'
  | 'hazard_report';

export interface AvoidZone {
  id: string;
  label: string;
  /** Circular zone center & radius, or GeoJSON Polygon ring. */
  shape:
    | {
        type: 'circle';
        center: GeoCoordinate;
        radiusM: number;
      }
    | {
        type: 'polygon';
        /** Closed linear ring [lng, lat][] (first coordinate === last coordinate). */
        coordinates: GeoCoordinate[];
      };
  reason: AvoidZoneReason;
  /** Hard exclusion removes edges completely; soft applies a multiplier penalty. */
  mode: 'hard' | 'soft';
  penaltyFactor: number;
  active: boolean;
  createdAt: string;
  expiresAt?: string | null;
  source: 'user' | 'hazard_report' | 'system';
}

/* -------------------------------------------------------------------------- */
/*  POIs, Community Hazard Reports, Saved Journeys & Analytics                */
/* -------------------------------------------------------------------------- */

export type POICategory =
  | 'bike_shop'
  | 'repair_station'
  | 'bike_parking'
  | 'bikeshare_dock'
  | 'drinking_water'
  | 'restroom'
  | 'shade_park'
  | 'ev_charging'
  | 'medical'
  | 'transit_hub';

export interface POIItem {
  id: string;
  cityId: CityId;
  name: string;
  category: POICategory;
  lat: number;
  lng: number;
  address?: string;
  openingHours?: string;
  amenities?: string[];
  distanceFromRouteM?: number;
  meta: DataSourceMeta;
}

export type HazardType =
  | 'pothole'
  | 'broken_glass'
  | 'broken_surface'
  | 'obstruction'
  | 'missing_markings'
  | 'construction'
  | 'closure'
  | 'unsafe_junction'
  | 'waterlogging'
  | 'blocked_lane'
  | 'poor_lighting'
  | 'aggressive_traffic'
  | 'stray_animals'
  | 'other';

export type HazardSeverity = 'low' | 'medium' | 'high' | 'critical';

export type HazardVerificationStatus =
  | 'unverified'
  | 'community_confirmed'
  | 'moderator_verified'
  | 'disputed'
  | 'expired'
  | 'resolved';

export interface HazardReport {
  id: string;
  cityId: CityId;
  type: HazardType;
  severity: HazardSeverity;
  title: string;
  description: string;
  lat: number;
  lng: number;
  /** Optional street/corridor label for quick scanning. */
  locationLabel?: string;
  reportedAt: string;
  /** ISO-8601 expiry timestamp after which report is excluded from active routing penalties. */
  expiresAt: string;
  updatedAt: string;
  verificationStatus: HazardVerificationStatus;
  upvotes: number;
  downvotes: number;
  /** Whether the hazard should actively influence routing safety scores / soft avoid zones. */
  affectsRouting: boolean;
  meta: DataSourceMeta;
}

export interface SavedJourney {
  id: string;
  name: string;
  cityId: CityId;
  origin: Waypoint;
  destination: Waypoint;
  viaWaypoints: Waypoint[];
  profileId: RouteProfileId;
  riderConfig: RiderConfig;
  avoidZones: AvoidZone[];
  /** Compact summary snapshot of the saved route when bookmarked. */
  snapshot: {
    distanceM: number;
    durationS: number;
    elevationGainM: number;
    avgPm25UgM3: number | null;
    totalInhaledDoseUg: number | null;
    safetyScore: number | null;
    avgShadeFraction: number | null;
    coordinates: GeoCoordinate[];
    confidenceOverall: number;
    savedFromTimestamp: string;
  };
  tags: string[];
  notes?: string;
  isFavorite: boolean;
  createdAt: string;
  updatedAt: string;
  lastUsedAt?: string | null;
  storageBackend: 'local_storage' | 'supabase';
}

export interface TripAnalytics {
  id: string;
  savedJourneyId?: string | null;
  cityId: CityId;
  completedAt: string;
  profileId: RouteProfileId;
  distanceM: number;
  durationS: number;
  elevationGainM: number;
  estimatedKcal: number | null;
  estimatedInhaledDoseUg: number | null;
  /** Estimated PM2.5 dose avoided compared against the fastest baseline route. */
  doseAvoidedVsFastestUg: number | null;
  /** Estimated CO2 tailpipe emissions avoided versus an equivalent solo car trip (g). */
  co2AvoidedGrams: number;
  avgPm25UgM3: number | null;
  safetyScore: number | null;
  meta: DataSourceMeta;
}

/* -------------------------------------------------------------------------- */
/*  Environmental Telemetry, Monitoring Stations & Departure Windows          */
/* -------------------------------------------------------------------------- */

export type AqiScale = 'US_EPA' | 'INDIA_NAQI';

export type AqiCategory =
  | 'good'
  | 'moderate'
  | 'sensitive'
  | 'unhealthy'
  | 'very_unhealthy'
  | 'hazardous'
  | 'unknown';

export interface MonitoringStation {
  id: string;
  provider: 'openaq' | 'cpcb' | 'airnow' | 'purpleair' | 'other';
  name: string;
  cityId: CityId;
  lat: number;
  lng: number;
  distanceFromCenterKm?: number;
  isReferenceGrade: boolean;
  pollutants: {
    pm25UgM3: number | null;
    pm10: number | null;
    no2: number | null;
    o3: number | null;
    co: number | null;
  };
  aqi: number | null;
  aqiScale: AqiScale;
  aqiCategory: AqiCategory;
  lastUpdated: string;
  meta: DataSourceMeta;
}

export interface WeatherConditions {
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedMps: number | null;
  windGustMps: number | null;
  /** Meteorological wind direction in degrees (direction wind blows FROM, 0 = North). */
  windDirectionDeg: number | null;
  precipitationMmHr: number | null;
  cloudCoverPct: number | null;
  solarRadiationWm2: number | null;
  uvIndex: number | null;
  solarElevationDeg: number | null;
  solarAzimuthDeg: number | null;
  isDaylight: boolean;
  meta: DataSourceMeta;
}

export interface PollutantSummary {
  pm25UgM3: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  co: number | null;
  aqi: number | null;
  aqiScale: AqiScale;
  aqiCategory: AqiCategory;
  dominantPollutant: 'pm25' | 'pm10' | 'no2' | 'o3' | 'co' | null;
  meta: DataSourceMeta;
}

export interface EnvironmentalSnapshot {
  cityId: CityId;
  timestamp: string;
  pollutants: PollutantSummary;
  weather: WeatherConditions;
  stations: MonitoringStation[];
  stationCount: number;
  activeStationCount: number;
  /** Interpolation method used when mapping stations/grids to route segments. */
  spatialMethod: 'idw_stations' | 'cams_grid' | 'hybrid_idw_cams' | 'unavailable';
  /** Coverage ratio of station data across the city bbox (0..1). */
  stationCoverageRatio: number;
  notices: string[];
  meta: DataSourceMeta;
}

export interface DepartureWindowOption {
  /** ISO-8601 start timestamp of the candidate departure hour. */
  departureIso: string;
  /** Local display label (e.g. "06:30 IST", "18:00 PDT"). */
  localLabel: string;
  hoursFromNow: number;
  isRecommended: boolean;
  recommendationScore: number;
  predictedPm25UgM3: number | null;
  predictedPm10: number | null;
  predictedNo2: number | null;
  predictedO3: number | null;
  predictedAqi: number | null;
  aqiCategory: AqiCategory;
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  windSpeedMps: number | null;
  windDirectionDeg: number | null;
  precipitationProbabilityPct: number | null;
  uvIndex: number | null;
  solarElevationDeg: number | null;
  /** Estimated total inhaled PM2.5 dose for the active route at this departure hour. */
  estimatedInhaledDoseUg: number | null;
  /** Estimated route duration accounting for forecasted headwind/tailwind. */
  estimatedDurationS: number | null;
  estimatedShadeFraction: number | null;
  rationale: string;
  meta: DataSourceMeta;
}

/* -------------------------------------------------------------------------- */
/*  Prompt 1 Extensions — Compact Cached Graph Fixtures & API Payloads        */
/* -------------------------------------------------------------------------- */

export interface CompactGraphNode {
  id: string;
  lat: number;
  lon: number;
  eleM: number | null;
  degree: number;
  crossing: boolean;
  trafficSignals: boolean;
}

export interface CompactGraphEdge {
  id: string;
  from: string;
  to: string;
  distanceM: number;
  highway: string;
  surface: string | null;
  cycleway: string | null;
  lit: boolean | null;
  maxspeedKph: number | null;
  oneway: boolean;
  access: string | null;
  bicycle?: string | null;
  foot?: string | null;
  construction?: string | null;
  sharedPath: boolean;
  stairs: boolean;
  name: string | null;
  parkAdjacent: boolean;
  buildingDensityProxy: number;
  bearingDeg: number;
}

export interface GraphTagCompleteness {
  cyclewayPct: number;
  surfacePct: number;
  litPct: number;
  maxspeedPct: number;
  heightPct: number;
}

export interface GraphConnectedComponents {
  count: number;
  largestComponentNodes: number;
  largestComponentRatio: number;
}

export interface CityGraphFixtureMeta {
  cityId: CityId;
  cityName: string;
  corridorLabel: string;
  fetchedAt: string;
  bbox: BoundingBox;
  overpassMirror: string;
  attribution: string;
  nodeCount: number;
  edgeCount: number;
  poiCount: number;
  eleSource: 'open-meteo-glo90' | 'unavailable';
  eleNote: string;
  elevatedNodeRatio: number;
  parkPolygonCount: number;
  buildingWayCount: number;
  connectedComponents: GraphConnectedComponents;
  tagCompleteness: GraphTagCompleteness;
  provenance: DataSourceMeta;
}

export interface CityGraphFixture {
  meta: CityGraphFixtureMeta;
  nodes: CompactGraphNode[];
  edges: CompactGraphEdge[];
  pois: POIItem[];
}

export interface EnvHourlyPoint {
  time: string;
  pm25UgM3: number | null;
  pm10: number | null;
  no2: number | null;
  o3: number | null;
  co: number | null;
  usAqi: number | null;
  europeanAqi: number | null;
  dust: number | null;
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  relativeHumidityPct: number | null;
  windSpeedKmh: number | null;
  windDirectionDeg: number | null;
  precipitationProbabilityPct: number | null;
  precipitationMm: number | null;
  uvIndex: number | null;
  visibilityM: number | null;
  weatherCode: number | null;
}

export interface EnvCacheSnapshot {
  cityId: CityId;
  lat: number;
  lon: number;
  fetchedAt: string;
  provenance: DataProvenance;
  airQualitySource: DataSourceMeta;
  weatherSource: DataSourceMeta;
  note: string;
  current: {
    pm25UgM3: number | null;
    pm10: number | null;
    no2: number | null;
    o3: number | null;
    co: number | null;
    usAqi: number | null;
    europeanAqi: number | null;
    dust: number | null;
    temperatureC: number | null;
    apparentTemperatureC: number | null;
    relativeHumidityPct: number | null;
    windSpeedKmh: number | null;
    windDirectionDeg: number | null;
    precipitationProbabilityPct: number | null;
    precipitationMm: number | null;
    uvIndex: number | null;
    visibilityM: number | null;
    weatherCode: number | null;
  };
  hourly: EnvHourlyPoint[];
  stationsAttempted?: {
    status: 'available' | 'unavailable';
    reason?: string;
    stationCount: number;
  };
}

export type StationStatusCode =
  | 'available'
  | 'ok_empty'
  | 'unconfigured'
  | 'auth_error'
  | 'rate_limited'
  | 'upstream_error';

export interface StationLookupResult {
  status: 'available' | 'unavailable';
  statusCode?: StationStatusCode;
  provenance: DataProvenance;
  stations: Array<{
    id: string;
    name: string;
    provider: string;
    lat: number;
    lon: number;
    distanceKm: number;
    pm25UgM3: number | null;
    lastUpdated: string | null;
    isReferenceGrade: boolean;
    sensorType?: 'reference_grade' | 'air_sensor' | 'unknown';
    parameters?: string[];
    provenance: DataProvenance;
  }>;
  reason?: string;
  meta: DataSourceMeta;
}

export interface ExternalRouteResult {
  mode: 'external-corridor-fallback';
  distanceM: number;
  durationS: number;
  coordinates: GeoCoordinate[];
  provider: string;
  note: string;
  meta: DataSourceMeta;
}

/* -------------------------------------------------------------------------- */
/*  Prompt 2 Extensions — Effort (Module D) & Hybrid Pollution (Module B)     */
/* -------------------------------------------------------------------------- */

export type ClimbDifficultyLabel = 'Easy' | 'Moderate' | 'Challenging' | 'Steep' | 'Extreme';

export interface ElevationSampleInput {
  distanceM: number;
  rawEleM: number | null;
  surface?: string | null;
  highway?: string;
}

export interface SmoothedElevationSample {
  distanceM: number;
  rawEleM: number | null;
  smoothedEleM: number | null;
  gradePct: number;
}

export interface SegmentEffortInput {
  segmentId?: string;
  distanceM: number;
  gradePct: number;
  surface?: string | null;
  highway?: string;
  headwindMps?: number;
  /** Optional acceleration restart penalty energy event at an intersection/stop. */
  stopRestart?: boolean;
  /** Optional override speed (m/s). If omitted, uses estimateSegmentSpeedMps(). */
  speedMps?: number;
  /** True when cyclist must dismount and walk (~4.5 km/h). */
  isDismount?: boolean;
}

export interface SegmentEffortMetrics {
  segmentId: string;
  distanceM: number;
  durationS: number;
  speedMps: number;
  gradePct: number;
  headwindMps: number;
  gravityWatts: number;
  rollingWatts: number;
  aeroWatts: number;
  accelWatts: number;
  wheelPowerWatts: number;
  motorAssistWatts: number;
  riderPowerWatts: number;
  riderWorkKj: number;
  motorAssistKj: number;
  energyKcal: number;
  /** True when the segment grade exceeds 5%. */
  isSteep: boolean;
  isDismount?: boolean;
}

export type SurfaceConfidenceLevel = 'High' | 'Moderate' | 'Low' | 'Unknown';

export interface SurfaceDataConfidence {
  knownSurfacePct: number;
  unknownSurfacePct: number;
  unknownSurfaceDistanceM: number;
  totalDistanceM: number;
  assumedSurfaceLabel: string;
  assumedCrr: number;
  level: SurfaceConfidenceLevel;
  warning: string | null;
}

export interface RouteEffortSummary {
  /** D1 Elevation & climb geometry */
  totalDistanceM: number;
  totalDurationS: number;
  totalAscentM: number;
  totalDescentM: number;
  maxGradePct: number;
  avgGradePct: number;
  steepest100mGradePct: number;
  uphillDistanceM: number;
  downhillDistanceM: number;
  flatDistanceM: number;
  estimatedClimbTimeS: number;
  climbDifficultyLabel: ClimbDifficultyLabel;
  smoothingApplied: boolean;
  elevationProfile: SmoothedElevationSample[];
  /** D2 Physics power & energy */
  avgRiderPowerWatts: number;
  peakRiderPowerWatts: number;
  avgMotorAssistWatts: number;
  totalWorkKj: number;
  energyKcal: number;
  components: {
    gravityWorkKj: number;
    rollingWorkKj: number;
    aeroWorkKj: number;
    accelWorkKj: number;
    motorAssistKj: number;
  };
  /** D3 Route difficulty score (1..10) */
  difficultyScore: number;
  steepSegmentCount: number;
  segments: SegmentEffortMetrics[];
  surfaceConfidence?: SurfaceDataConfidence;
  provenance: DataSourceMeta;
}

export interface EffortVsPollutionDelta {
  distanceDeltaM: number;
  distanceDeltaPct: number | null;
  durationDeltaS: number;
  durationDeltaPct: number | null;
  ascentDeltaM: number;
  ascentDeltaPct: number | null;
  workDeltaKj: number;
  workDeltaPct: number | null;
  inhaledDoseDeltaUg: number | null;
  inhaledDoseDeltaPct: number | null;
  dosePerKmDeltaUg: number | null;
  dosePerKmDeltaPct: number | null;
}

export type IndiaNaqiCategory =
  | 'Good'
  | 'Satisfactory'
  | 'Moderate'
  | 'Poor'
  | 'Very Poor'
  | 'Severe'
  | 'Unknown';

export interface IndiaNaqiResult {
  aqi: number | null;
  category: IndiaNaqiCategory;
  note: string;
  provenance: DataProvenance;
}

export interface ObservedCpcbSubIndexResult {
  aqi: number | null;
  category: IndiaNaqiCategory;
  eligible: boolean;
  validHoursCount: number;
  requiredHoursCount: number;
  windowHours: number;
  reason: string;
  provenance: 'measured' | 'unknown';
}

export interface ForecastPm25IndicatorResult {
  aqi: number | null;
  category: IndiaNaqiCategory;
  label: 'Proxy — not official CPCB AQI';
  provenance: DataProvenance;
  note: string;
}

export interface IndiaNaqiSplitResult {
  observedCpcbPm25SubIndex: ObservedCpcbSubIndexResult;
  forecastPm25Indicator: ForecastPm25IndicatorResult;
}

export interface MicroenvironmentFactor {
  factor: string;
  effect: number;
  reason: string;
}

export interface MicroenvironmentAdjustment {
  multiplier: number;
  factors: MicroenvironmentFactor[];
  provenance: 'estimated';
}

export interface StationCalibrationResult {
  calibrationApplied: boolean;
  biasRatio: number;
  stationWeight: number;
  idwPm25UgM3: number | null;
  nearestStationKm: number | null;
  oldestReadingMinutes: number | null;
  stationsUsed: number;
  reason: string;
  provenance: DataProvenance;
}

export interface PollutionSegmentInput {
  segmentId?: string;
  distanceM: number;
  durationS: number;
  riderPowerWatts: number;
  highway: string;
  cycleway?: string | null;
  surface?: string | null;
  parkAdjacent?: boolean;
  buildingDensityProxy?: number;
  /** Regional CAMS baseline PM2.5 (µg/m³), or null when unavailable. */
  baselinePm25UgM3: number | null;
  windSpeedKmh?: number | null;
  precipitationMm?: number | null;
  roadName?: string | null;
}

export interface SegmentPollutionMetrics {
  segmentId: string;
  roadName: string | null;
  distanceM: number;
  durationS: number;
  riderPowerWatts: number;
  vo2LMin: number;
  veLMin: number;
  veM3Min: number;
  baselinePm25UgM3: number | null;
  /** Estimated segment ambient PM2.5 after Layer 2 heuristic + optional Layer 3 calibration. */
  estimatedPm25UgM3: number | null;
  /** Time-weighted exposure (µg·min/m³). */
  exposureUgMinM3: number | null;
  /** Inhaled PM2.5 dose (µg) over this segment. */
  inhaledDoseUg: number | null;
  microenvironment: MicroenvironmentAdjustment;
  provenance: DataProvenance;
}

export interface SensitivityRangeComponent {
  id: string;
  label: string;
  pct: number;
}

export interface PollutionUncertaintyBand {
  low: number | null;
  mid: number | null;
  high: number | null;
  relativeHalfWidthPct: number;
  drivers: string[];
  components?: SensitivityRangeComponent[];
  disclaimer?: string;
}

export interface PollutionFactorBreakdown {
  baselineCamsPm25UgM3: number | null;
  primaryArterialAdjustmentPct: number | null;
  residentialAdjustmentPct: number | null;
  cyclewayAdjustmentPct: number | null;
  parkAdjacencyAdjustmentPct: number | null;
  otherContextAdjustmentPct: number | null;
  overallMicroenvironmentMultiplier: number;
  openAqCalibration: {
    applied: boolean;
    statusLabel: string;
    biasRatio: number;
    offsetPct: number;
    stationResidualUgM3: number | null;
    measuredStationPm25UgM3: number | null;
    nearestStationKm: number | null;
  };
  methodologyNote: string;
}

export interface RoutePollutionSummary {
  /** Strictly separate metric 1: concentration */
  avgPm25UgM3: number | null;
  peakPm25UgM3: number | null;
  /** Strictly separate metric 2: cumulative time-weighted exposure (µg·min/m³) */
  exposureUgMinM3: number | null;
  /** Strictly separate metric 3: estimated inhaled dose (µg) */
  inhaledDoseUg: number | null;
  dosePerKmUg: number | null;
  avgVeLMin: number | null;
  peakVeLMin: number | null;
  uncertainty: PollutionUncertaintyBand;
  factorBreakdown?: PollutionFactorBreakdown;
  calibration: StationCalibrationResult;
  indiaNaqi: IndiaNaqiResult;
  cpcbSplit?: IndiaNaqiSplitResult;
  segments: SegmentPollutionMetrics[];
  provenance: DataProvenance;
  meta: DataSourceMeta;
}

export interface PollutionHotspot {
  rank: number;
  segmentId: string;
  roadName: string | null;
  distanceM: number;
  estimatedPm25UgM3: number;
  inhaledDoseUg: number;
  multiplier: number;
  primaryReason: string;
}

export interface PollutionTimelinePoint {
  segmentIndex: number;
  segmentId: string;
  cumulativeDistanceM: number;
  pm25UgM3: number | null;
  veLMin: number;
  segmentDoseUg: number | null;
  cumulativeDoseUg: number | null;
}

export interface DataConfidenceResult {
  score: number;
  breakdown: ConfidenceBreakdown;
}

/* -------------------------------------------------------------------------- */
/*  Prompt 3 Extensions — Module C (Safety) & Module E (Solar / Shade / Temp) */
/* -------------------------------------------------------------------------- */

export interface SafetyEdgeInput {
  id: string;
  highway: string;
  surface?: string | null;
  cycleway?: string | null;
  lit?: boolean | null;
  maxspeedKph?: number | null;
  widthM?: number | null;
  access?: string | null;
  bicycle?: string | null;
  foot?: string | null;
  construction?: string | null;
  sharedPath?: boolean;
  stairs?: boolean;
  distanceM?: number;
  name?: string | null;
  fromLat?: number;
  fromLon?: number;
  toLat?: number;
  toLon?: number;
}

export interface SafetyEvaluationContext {
  /** Driven by Module E solar altitude (< 6° = dusk/night). */
  isNightOrDusk: boolean;
  activeHazards?: HazardReport[];
  /** Custom weighting overrides (defaults sum to 1 for I/L/R, subtract H). */
  weights?: {
    infra?: number;
    lighting?: number;
    road?: number;
    hazard?: number;
  };
  /** Distance threshold in metres for matching active hazards to an edge. */
  hazardMatchRadiusM?: number;
}

export interface EdgeSafetyResult {
  edgeId: string;
  /** Estimated route suitability score (0–100). Not a validated crash probability. */
  score: number;
  infraScore: number;
  lightingScore: number;
  roadScore: number;
  hazardPenalty: number;
  /** Fraction (0..1) of key OSM safety attributes actually mapped on this edge. */
  completenessRatio: number;
  unknownFields: string[];
  matchedHazardIds: string[];
  isNightOrDusk: boolean;
  warnings: string[];
  accessClassification?: EdgeAccessClassification;
  caveat: string;
  provenance: 'estimated';
}

export type IntersectionSeverity = 'low' | 'moderate' | 'high';

export interface RouteIntersectionAnalysis {
  nodeId: string;
  nodeIndex: number;
  lat: number;
  lon: number;
  degree: number;
  crossing: boolean;
  trafficSignals: boolean;
  turnAngleDeg: number | null;
  incomingHighway: string;
  outgoingHighway: string;
  severity: IntersectionSeverity;
  reasons: string[];
}

export interface RouteSafetySummary {
  /** Distance-weighted average suitability score (0–100). */
  avgScore: number;
  minScore: number;
  maxScore: number;
  worstEdgeId: string | null;
  worstEdgeName: string | null;
  totalDistanceM: number;
  wayTypeBreakdownPct: {
    dedicatedCycleway: number;
    sharedPath: number;
    residential: number;
    tertiarySecondary: number;
    primaryTrunk: number;
    unknown: number;
  };
  surfaceBreakdownPct: {
    smoothPaved: number;
    roughOrUnpaved: number;
    unknown: number;
  };
  lightingBreakdownPct: {
    lit: number;
    unlit: number;
    unknown: number;
  };
  complexJunctionCount: number;
  highSeverityJunctionCount: number;
  minCompletenessRatio: number;
  avgCompletenessRatio: number;
  matchedHazardCount: number;
  dismountCount?: number;
  dismountDistanceM?: number;
  caveat: string;
  provenance: 'estimated';
  intersections: RouteIntersectionAnalysis[];
  meta: DataSourceMeta;
}

export interface SolarPosition {
  /** Solar elevation/altitude above horizon in degrees (negative = night). */
  altitudeDeg: number;
  /** Solar azimuth in degrees clockwise from true North (0..360°). */
  azimuthDeg: number;
  /** True when altitudeDeg <= 0°. */
  isNight: boolean;
  /** True when altitudeDeg < 6° (civil twilight dusk/dawn or night). */
  isNightOrDusk: boolean;
  declinationDeg: number;
  equationOfTimeMin: number;
}

export type HeatStressLevel = 'Low' | 'Moderate' | 'Caution' | 'Extreme' | 'Unknown';

export interface HeatStressClassification {
  level: HeatStressLevel;
  guidance: string;
}

export type WindDirectionLabel =
  | 'Headwind'
  | 'Tailwind'
  | 'Crosswind'
  | 'Quartering Headwind'
  | 'Quartering Tailwind'
  | 'Calm';

export interface WindComponentResult {
  /** Positive = headwind opposing travel, negative = tailwind assisting travel (m/s). */
  headwindMps: number;
  /** Signed lateral wind component (m/s, positive = from right / starboard). */
  crosswindMps: number;
  windSpeedMps: number;
  label: WindDirectionLabel;
}

export interface EdgeShadeEstimate {
  /** Estimated fraction of segment shaded (0 = full sun, 1 = fully shaded / night). */
  shadeFraction: number;
  isNight: boolean;
  shadeConfidence: 'low' | 'moderate';
  note: string;
  factors: Array<{ factor: string; contribution: number; reason: string }>;
  provenance: 'estimated';
}

export type WetRoadRiskLevel = 'low' | 'moderate' | 'high' | 'unknown';

export interface SegmentThermalMetrics {
  segmentId: string;
  distanceM: number;
  etaIso: string;
  temperatureC: number | null;
  apparentTemperatureC: number | null;
  heatStress: HeatStressClassification;
  uvIndex: number | null;
  effectiveUvIndex: number | null;
  uvGuidance: string;
  precipitationMm: number | null;
  precipitationProbabilityPct: number | null;
  wetRoadRisk: WetRoadRiskLevel;
  isHeatHotspot: boolean;
  wind: WindComponentResult | null;
  solar: SolarPosition;
  shade: EdgeShadeEstimate;
  provenance: DataProvenance;
}

export type WeatherAlertSeverity = 'info' | 'warning' | 'critical';

export interface WeatherAlert {
  id: string;
  type: 'heat_stress' | 'wet_road' | 'high_uv' | 'strong_wind' | 'low_visibility';
  severity: WeatherAlertSeverity;
  title: string;
  detail: string;
  provenance: DataProvenance;
}

export interface RouteThermalSummary {
  totalDistanceM: number;
  avgTemperatureC: number | null;
  peakTemperatureC: number | null;
  avgApparentTemperatureC: number | null;
  peakApparentTemperatureC: number | null;
  heatStress: HeatStressClassification;
  avgShadeFraction: number;
  avgHeadwindMps: number | null;
  wetRoadDistancePct: number;
  heatHotspotCount: number;
  peakUvIndex: number | null;
  alerts: WeatherAlert[];
  optimalDepartureSummary: string | null;
  segments: SegmentThermalMetrics[];
  provenance: DataProvenance;
  meta: DataSourceMeta;
}

export interface RouteThermalDelta {
  tempDeltaC: number | null;
  apparentTempDeltaC: number | null;
  shadeDeltaPct: number;
  headwindDeltaMps: number | null;
  wetRoadDistanceDeltaPct: number;
  heatHotspotDelta: number;
}

/* -------------------------------------------------------------------------- */
/*  Prompt 4 Extensions — Module A (Multi-Objective A*, Pareto, Detours)      */
/* -------------------------------------------------------------------------- */

export type EdgeAccessStatus = 'routable' | 'dismount' | 'excluded';
export type EdgeAccessReason =
  | 'allowed'
  | 'bicycle_no'
  | 'access_restricted'
  | 'footway_unpermitted'
  | 'construction_closed'
  | 'bicycle_dismount';

export interface EdgeAccessClassification {
  status: EdgeAccessStatus;
  reason: EdgeAccessReason;
  isDismount: boolean;
  closureExcluded: boolean;
  legacyCyclewayFallback?: boolean;
}

export interface GraphAccessDiagnostics {
  excludedBicycleNo: number;
  excludedAccessRestricted: number;
  excludedFootwayPedestrian: number;
  excludedConstructionClosed: number;
  dismountEdges: number;
  legacyCyclewayFallbackEdges?: number;
  missingTagCounts?: {
    bicycle: number;
    foot: number;
    construction: number;
  };
  legacyFixtureWarning?: string | null;
  missingAccessTagsNote: string;
}

export interface RoutingHardConstraints {
  avoidZones?: AvoidZone[];
  avoidUnpaved?: boolean;
  avoidStairs?: boolean;
  avoidDismount?: boolean;
  /** Maximum grade (%) before excluding (or heavily penalizing on soft relax). */
  avoidSteepPct?: number | null;
  avoidNoCycleway?: boolean;
}

export interface SnapResult {
  nodeIndex: number;
  nodeId: string;
  lat: number;
  lon: number;
  distanceM: number;
  outsideBboxWarning: boolean;
}

export interface ProblematicSegmentInfo {
  edgeId: string;
  segmentIndex: number;
  roadName: string | null;
  reason: string;
  category: 'climb' | 'pollution' | 'safety' | 'intersection' | 'heat' | 'stairs';
  severityScore: number;
}

export type RoutingEngineMode = 'local-graph' | 'external-corridor-fallback';

export interface RoutedAlternative {
  route: ComputedRoute;
  edgeIds: string[];
  matchedProfiles: RouteProfileId[];
  winnerBadges: string[];
  dominatedByIds: string[];
  paretoRank: number;
  sharedEdgeIds: string[];
  uniqueEdgeRatio: number;
  problematicSegment: ProblematicSegmentInfo | null;
  whySelected: string[];
  effortSummary: RouteEffortSummary;
  pollutionSummary: RoutePollutionSummary;
  safetySummary: RouteSafetySummary;
  thermalSummary: RouteThermalSummary;
  constraintRelaxedWarning: string | null;
  engineMode: RoutingEngineMode;
}

export interface RoutingSuiteResult {
  requestId: string;
  cityId: CityId;
  engineMode: RoutingEngineMode;
  originSnap: SnapResult | null;
  destinationSnap: SnapResult | null;
  alternatives: RoutedAlternative[];
  paretoFrontierIds: string[];
  dominatedIds: string[];
  sharedEdgeIds: string[];
  fastestRouteId: string | null;
  constraintRelaxedWarning: string | null;
  precomputeTimeMs: number;
  computeTimeMs: number;
  accessDiagnostics?: GraphAccessDiagnostics;
  notices: string[];
}

export interface RoundTripResult {
  feasible: boolean;
  alternative: RoutedAlternative | null;
  targetDistanceM: number;
  achievedDistanceM: number;
  overlapRatio: number;
  outboundHubId: string | null;
  note: string;
  computeTimeMs: number;
}

export interface SmartDetourResult {
  feasible: boolean;
  detourAlternative: RoutedAlternative | null;
  avoidedEdgeId: string;
  deltaDistanceM: number | null;
  deltaDurationS: number | null;
  deltaInhaledDoseUg: number | null;
  deltaSafetyScore: number | null;
  note: string;
}
