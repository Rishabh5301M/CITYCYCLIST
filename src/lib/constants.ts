/**
 * CityCyclist — Static Geographic Configurations, Physics & Reference Constants
 *
 * Notice: NO fake live telemetry or synthetic pollutant values live here.
 * Only real-world city bounding boxes, open tile style defaults, WHO/EPA/CPCB
 * engineering reference thresholds, and route-profile metadata.
 */

import type {
  AqiScale,
  BikeType,
  BoundingBox,
  CityId,
  CyclistProfile,
  GeoCoordinate,
  ObjectiveWeights,
  RiderConfig,
  RouteProfileId,
} from '@/types/citycyclist';

/* -------------------------------------------------------------------------- */
/*  City Definitions & Bounding Boxes                                         */
/* -------------------------------------------------------------------------- */

export interface CityConfig {
  id: CityId;
  name: string;
  country: string;
  timezone: string;
  locale: string;
  center: GeoCoordinate;
  /** WGS84 [west, south, east, north] — broader city extent. */
  bbox: BoundingBox;
  /** Focused corridor bbox [west, south, east, north] used for cached OSM demo graphs. */
  graphBbox: BoundingBox;
  /** Short label describing the cached demo corridor. */
  corridorLabel: string;
  defaultZoom: number;
  minZoom: number;
  maxZoom: number;
  aqiScale: AqiScale;
  /** Curated real-world landmarks for quick-start route selection (no fake metrics). */
  sampleLocations: Array<{
    label: string;
    lat: number;
    lng: number;
  }>;
  contextNote: string;
}

export const CITIES: Record<CityId, CityConfig> = {
  delhi: {
    id: 'delhi',
    name: 'New Delhi',
    country: 'India',
    timezone: 'Asia/Kolkata',
    locale: 'en-IN',
    center: [77.2195, 28.6129],
    bbox: [76.98, 28.45, 77.38, 28.78],
    graphBbox: [77.206, 28.587, 77.241, 28.637],
    corridorLabel: 'Connaught Place ↔ India Gate ↔ Lodhi Gardens',
    defaultZoom: 13,
    minZoom: 10,
    maxZoom: 18,
    aqiScale: 'INDIA_NAQI',
    sampleLocations: [
      { label: 'India Gate', lat: 28.6129, lng: 77.2295 },
      { label: 'Connaught Place', lat: 28.6315, lng: 77.2167 },
      { label: 'Lodhi Garden', lat: 28.5931, lng: 77.2197 },
      { label: 'IIT Delhi Gate', lat: 28.545, lng: 77.1926 },
    ],
    contextNote: 'High seasonal particulate variability; flat terrain with wide tree-lined Lutyens corridors vs. dense arterials.',
  },
  'san-francisco': {
    id: 'san-francisco',
    name: 'San Francisco',
    country: 'United States',
    timezone: 'America/Los_Angeles',
    locale: 'en-US',
    center: [-122.4194, 37.779],
    bbox: [-122.52, 37.70, -122.35, 37.84],
    graphBbox: [-122.439, 37.767, -122.394, 37.796],
    corridorLabel: 'Embarcadero / Market St ↔ Alamo Square / Hayes Valley',
    defaultZoom: 13,
    minZoom: 10.5,
    maxZoom: 18,
    aqiScale: 'US_EPA',
    sampleLocations: [
      { label: 'Ferry Building', lat: 37.7955, lng: -122.3937 },
      { label: 'Golden Gate Park (Panhandle)', lat: 37.7726, lng: -122.4445 },
      { label: 'Mission Dolores Park', lat: 37.7596, lng: -122.4269 },
      { label: 'Crissy Field', lat: 37.8044, lng: -122.4642 },
    ],
    contextNote: 'Steep coastal topography, strong marine headwinds, dense bike lane network, and strong wildfire/PM2.5 sensitivity.',
  },
  bengaluru: {
    id: 'bengaluru',
    name: 'Bengaluru',
    country: 'India',
    timezone: 'Asia/Kolkata',
    locale: 'en-IN',
    center: [77.612, 12.976],
    bbox: [77.46, 12.83, 77.74, 13.10],
    graphBbox: [77.586, 12.966, 77.646, 12.987],
    corridorLabel: 'Cubbon Park ↔ MG Road ↔ Indiranagar',
    defaultZoom: 13,
    minZoom: 10,
    maxZoom: 18,
    aqiScale: 'INDIA_NAQI',
    sampleLocations: [
      { label: 'Cubbon Park', lat: 12.9763, lng: 77.5929 },
      { label: 'Indiranagar 100ft Rd', lat: 12.9784, lng: 77.6408 },
      { label: 'Lalbagh Botanical Garden', lat: 12.9507, lng: 77.5848 },
      { label: 'IISc Main Gate', lat: 13.0219, lng: 77.5671 },
    ],
    contextNote: 'Rolling Deccan terrain with notable canopy corridors, junction bottlenecks, and localized corridor NO2/PM2.5 spikes.',
  },
};

export const CITY_LIST: CityConfig[] = Object.values(CITIES);

export const DEFAULT_CITY_ID: CityId = 'delhi';

/* -------------------------------------------------------------------------- */
/*  MapLibre Vector Styles & Attribution (No heavy tile.openstreetmap.org)    */
/* -------------------------------------------------------------------------- */

const cartoKeySuffix = process.env.NEXT_PUBLIC_CARTO_KEY
  ? `?key=${encodeURIComponent(process.env.NEXT_PUBLIC_CARTO_KEY)}`
  : '';

export const MAP_DEFAULTS = {
  /** Colourful free open vector styles (overridable via NEXT_PUBLIC_MAP_STYLE_* env vars). */
  darkStyleUrl:
    process.env.NEXT_PUBLIC_MAP_STYLE_DARK ||
    'https://tiles.openfreemap.org/styles/fiord',
  lightStyleUrl:
    process.env.NEXT_PUBLIC_MAP_STYLE_LIGHT ||
    'https://tiles.openfreemap.org/styles/liberty',
  fallbackDarkStyleUrl: cartoKeySuffix
    ? `https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json${cartoKeySuffix}`
    : 'https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json',
  fallbackLightStyleUrl: cartoKeySuffix
    ? `https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json${cartoKeySuffix}`
    : 'https://tiles.openfreemap.org/styles/bright',
  cyclosmTileUrls: [
    'https://a.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    'https://b.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
    'https://c.tile-cyclosm.openstreetmap.fr/cyclosm/{z}/{x}/{y}.png',
  ],
  attribution:
    '© <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">OpenStreetMap</a> contributors (ODbL) · Tiles © <a href="https://openfreemap.org" target="_blank" rel="noreferrer">OpenFreeMap</a> · Cycle overlay © <a href="https://www.cyclosm.org" target="_blank" rel="noreferrer">CyclOSM</a> (CC-BY-SA)',
  osmLicenseUrl: 'https://www.openstreetmap.org/copyright',
} as const;

/* -------------------------------------------------------------------------- */
/*  Route Profile Metadata & Default Objective Weights                        */
/* -------------------------------------------------------------------------- */

export interface RouteProfileConfig {
  id: RouteProfileId;
  label: string;
  shortLabel: string;
  description: string;
  /** Semantic hex colour aligned with Tailwind tokens. */
  color: string;
  weights: ObjectiveWeights;
}

export const ROUTE_PROFILES: Record<RouteProfileId, RouteProfileConfig> = {
  fastest: {
    id: 'fastest',
    label: 'Fastest',
    shortLabel: 'Fast',
    description: 'Minimizes total travel time with light regard for climbing or air quality.',
    color: '#E08B17',
    weights: {
      speed: 0.72,
      cleanAir: 0.04,
      safety: 0.08,
      lowClimbing: 0.06,
      surfaceQuality: 0.06,
      trafficAvoidance: 0.02,
      shade: 0.02,
    },
  },
  cleanest: {
    id: 'cleanest',
    label: 'Lowest Estimated Exposure',
    shortLabel: 'Lowest Exposure',
    description: 'Minimizes estimated inhaled PM2.5 and corridor pollutant exposure using CAMS + OSM heuristics.',
    color: '#128760',
    weights: {
      speed: 0.08,
      cleanAir: 0.56,
      safety: 0.10,
      lowClimbing: 0.08,
      surfaceQuality: 0.04,
      trafficAvoidance: 0.10,
      shade: 0.04,
    },
  },
  flattest: {
    id: 'flattest',
    label: 'Flattest',
    shortLabel: 'Flat',
    description: 'Minimizes cumulative elevation gain and steep sustained gradients.',
    color: '#6B55CC',
    weights: {
      speed: 0.10,
      cleanAir: 0.08,
      safety: 0.08,
      lowClimbing: 0.58,
      surfaceQuality: 0.08,
      trafficAvoidance: 0.04,
      shade: 0.04,
    },
  },
  safest: {
    id: 'safest',
    label: 'Safest',
    shortLabel: 'Safe',
    description: 'Prioritizes protected bikeways, lower vehicle speeds, and simpler junctions.',
    color: '#1D6FD6',
    weights: {
      speed: 0.08,
      cleanAir: 0.08,
      safety: 0.50,
      lowClimbing: 0.04,
      surfaceQuality: 0.06,
      trafficAvoidance: 0.20,
      shade: 0.04,
    },
  },
  quietest: {
    id: 'quietest',
    label: 'Low-Arterial-Preference Route',
    shortLabel: 'Low-Arterial',
    description: 'Based on OSM road class, not measured traffic volume or noise; avoids high-order arterials.',
    color: '#1D6FD6',
    weights: {
      speed: 0.08,
      cleanAir: 0.18,
      safety: 0.24,
      lowClimbing: 0.04,
      surfaceQuality: 0.04,
      trafficAvoidance: 0.36,
      shade: 0.06,
    },
  },
  coolest: {
    id: 'coolest',
    label: 'Coolest & Shaded',
    shortLabel: 'Cool',
    description: 'Favours tree-canopy corridors and shaded streets to limit heat stress.',
    color: '#0284C7',
    weights: {
      speed: 0.10,
      cleanAir: 0.14,
      safety: 0.12,
      lowClimbing: 0.08,
      surfaceQuality: 0.04,
      trafficAvoidance: 0.06,
      shade: 0.46,
    },
  },
  smoothest: {
    id: 'smoothest',
    label: 'Smoothest Surface',
    shortLabel: 'Smooth',
    description: 'Sticks to asphalt and well-paved tracks while avoiding cobbles and gravel.',
    color: '#475569',
    weights: {
      speed: 0.14,
      cleanAir: 0.06,
      safety: 0.12,
      lowClimbing: 0.10,
      surfaceQuality: 0.48,
      trafficAvoidance: 0.06,
      shade: 0.04,
    },
  },
  balanced: {
    id: 'balanced',
    label: 'Balanced',
    shortLabel: 'Balanced',
    description: 'Pareto-oriented blend of speed, clean air, safety, climbing, and shade.',
    color: '#475569',
    weights: {
      speed: 0.22,
      cleanAir: 0.22,
      safety: 0.22,
      lowClimbing: 0.12,
      surfaceQuality: 0.08,
      trafficAvoidance: 0.08,
      shade: 0.06,
    },
  },
  ebike: {
    id: 'ebike',
    label: 'E-Bike Optimal',
    shortLabel: 'E-Bike',
    description: 'De-weights hill penalties while emphasizing safety, clean air, and battery range.',
    color: '#0284C7',
    weights: {
      speed: 0.24,
      cleanAir: 0.20,
      safety: 0.26,
      lowClimbing: 0.04,
      surfaceQuality: 0.10,
      trafficAvoidance: 0.10,
      shade: 0.06,
    },
  },
  beginner: {
    id: 'beginner',
    label: 'Beginner Friendly',
    shortLabel: 'Easy',
    description: 'Combines protected infrastructure, gentle grades, and calm streets.',
    color: '#128760',
    weights: {
      speed: 0.05,
      cleanAir: 0.13,
      safety: 0.34,
      lowClimbing: 0.20,
      surfaceQuality: 0.08,
      trafficAvoidance: 0.16,
      shade: 0.04,
    },
  },
};

export const PRIMARY_COMPARISON_PROFILES: RouteProfileId[] = [
  'fastest',
  'cleanest',
  'flattest',
  'safest',
  'balanced',
  'coolest',
];

/* -------------------------------------------------------------------------- */
/*  Normalization & Engineering Reference Constants                           */
/* -------------------------------------------------------------------------- */

/**
 * Reference bounds used to normalize raw physical metrics into [0, 1] scores
 * prior to weighted multi-objective scoring and Pareto filtering.
 */
export const NORMALIZATION_REFS = {
  /** Max expected urban route segment speed baseline (km/h). */
  speedRefKmh: 28,
  /** Duration reference ceiling for a typical 10 km urban hop (seconds). */
  durationRefS: 3600,
  /** Grade (%) considered severely steep for urban commuting. */
  steepGradePct: 10,
  /** Cumulative elevation gain (m per km) normalized upper bound. */
  gainPerKmCeilingM: 35,
  /** PM2.5 ceiling (ug/m^3) for linear worst-case scaling (WHO 24h = 15, EPA = 35.4). */
  pm25CeilingUgM3: 150,
  /** PM2.5 WHO 2021 24-hour guideline (ug/m^3). */
  pm25Who24hUgM3: 15,
  /** PM10 ceiling (ug/m^3). */
  pm10CeilingUgM3: 250,
  /** NO2 ceiling (ug/m^3) — corridor exhaust proxy. */
  no2CeilingUgM3: 120,
  /** O3 ceiling (ug/m^3). */
  o3CeilingUgM3: 180,
  /** CO ceiling (ug/m^3). */
  coCeilingUgM3: 4000,
  /** Inhaled PM2.5 dose ceiling for a 10 km urban trip (ug). */
  inhaledDoseCeilingUg: 250,
  /** Reference cyclist mechanical power ceiling (watts). */
  powerRefWatts: 300,
  /** Safety score bounds. */
  safetyMin: 0,
  safetyMax: 100,
  /** Apparent temperature above which shade weighting ramps sharply (°C). */
  heatStressThresholdC: 29,
  /** Apparent temperature representing severe urban heat stress (°C). */
  heatStressExtremeC: 40,
} as const;

/**
 * Physical & physiological constants for the Effort and Inhaled Dose Engines.
 */
export const PHYSICS_CONSTANTS = {
  /** Gravitational acceleration (m/s^2). */
  gravityMps2: 9.80665,
  /** Standard sea-level air density at ~20°C (kg/m^3). */
  airDensityKgM3: 1.204,
  /** Human gross mechanical cycling efficiency (approx. 22–24%). */
  grossMetabolicEfficiency: 0.23,
  /** Energy conversion factor: 1 kcal = 4184 J. */
  joulesPerKcal: 4184,
  /** Resting minute ventilation (m^3/min, ~7.5 L/min). */
  restingVentilationM3Min: 0.0075,
  /** Slope linking mechanical watts to minute ventilation (m^3/min per watt, submaximal cycling). */
  ventilationPerWattM3Min: 0.00028,
  /** Assumed fraction of ambient PM2.5 deposited / retained for inhaled dose metric. */
  pm25IntakeEfficiency: 1.0,
  /** Average solo passenger car CO2 emissions factor (g/km, IEA/EPA urban baseline). */
  carCo2GramsPerKm: 192,
} as const;

/**
 * Rolling resistance (Crr), aerodynamic drag area (CdA), and drivetrain loss by bike type.
 */
export const BIKE_PHYSICS: Record<
  BikeType,
  {
    label: string;
    defaultMassKg: number;
    defaultCruiseSpeedKmh: number;
    /** Baseline rolling resistance coefficient on smooth asphalt. */
    crrAsphalt: number;
    /** Effective drag area Cd * A (m^2) in typical urban posture. */
    cdaM2: number;
    drivetrainEfficiency: number;
  }
> = {
  road: {
    label: 'Road Bike',
    defaultMassKg: 9,
    defaultCruiseSpeedKmh: 24,
    crrAsphalt: 0.004,
    cdaM2: 0.36,
    drivetrainEfficiency: 0.96,
  },
  hybrid: {
    label: 'Hybrid / Commuter',
    defaultMassKg: 13,
    defaultCruiseSpeedKmh: 19,
    crrAsphalt: 0.006,
    cdaM2: 0.48,
    drivetrainEfficiency: 0.94,
  },
  mtb: {
    label: 'Mountain Bike',
    defaultMassKg: 15,
    defaultCruiseSpeedKmh: 16,
    crrAsphalt: 0.009,
    cdaM2: 0.56,
    drivetrainEfficiency: 0.92,
  },
  ebike: {
    label: 'E-Bike (Pedelec)',
    defaultMassKg: 23,
    defaultCruiseSpeedKmh: 23,
    crrAsphalt: 0.0065,
    cdaM2: 0.52,
    drivetrainEfficiency: 0.93,
  },
};

export const CYCLIST_PROFILE_DEFAULTS: Record<
  CyclistProfile,
  {
    label: string;
    defaultFtpWatts: number;
    maxComfortGradePct: number;
    recommendedRouteProfile: RouteProfileId;
  }
> = {
  beginner: {
    label: 'Beginner',
    defaultFtpWatts: 120,
    maxComfortGradePct: 4.5,
    recommendedRouteProfile: 'beginner',
  },
  commuter: {
    label: 'Daily Commuter',
    defaultFtpWatts: 165,
    maxComfortGradePct: 7.0,
    recommendedRouteProfile: 'balanced',
  },
  recreational: {
    label: 'Recreational',
    defaultFtpWatts: 185,
    maxComfortGradePct: 8.5,
    recommendedRouteProfile: 'coolest',
  },
  road: {
    label: 'Road / Fitness',
    defaultFtpWatts: 245,
    maxComfortGradePct: 12.0,
    recommendedRouteProfile: 'fastest',
  },
};

export const DEFAULT_RIDER_CONFIG: RiderConfig = {
  bikeType: 'hybrid',
  cyclistProfile: 'commuter',
  riderMassKg: 70,
  bikeMassKg: BIKE_PHYSICS.hybrid.defaultMassKg,
  targetCruiseSpeedKmh: BIKE_PHYSICS.hybrid.defaultCruiseSpeedKmh,
  ftpWatts: CYCLIST_PROFILE_DEFAULTS.commuter.defaultFtpWatts,
  maxComfortGradePct: CYCLIST_PROFILE_DEFAULTS.commuter.maxComfortGradePct,
  preferLitAtNight: true,
  avoidRoughSurfaces: true,
};

/* -------------------------------------------------------------------------- */
/*  Caching & Resilience TTLs (seconds)                                       */
/* -------------------------------------------------------------------------- */

export const CACHE_TTLS = {
  cityGraphS: 86_400, // 24 hours
  elevationS: 604_800, // 7 days (static topography)
  openAqStationsS: 900, // 15 minutes
  openMeteoWeatherS: 600, // 10 minutes
  openMeteoAirQualityS: 1_800, // 30 minutes
  routeComputationS: 300, // 5 minutes
  hazardReportDefaultExpiryS: 604_800, // 7 days
} as const;

export const LOCAL_STORAGE_KEYS = {
  savedJourneys: 'citycyclist:v1:saved_journeys',
  hazardReports: 'citycyclist:v1:hazard_reports',
  tripAnalytics: 'citycyclist:v1:trip_analytics',
  avoidZones: 'citycyclist:v1:avoid_zones',
  riderConfig: 'citycyclist:v1:rider_config',
  theme: 'citycyclist:v1:theme',
} as const;

/** Provenance tier display metadata for transparent UI badges. */
export const PROVENANCE_LABELS = {
  measured: {
    label: 'Measured',
    description: 'Direct sensor or reference monitoring station observation.',
  },
  modelled: {
    label: 'Modelled',
    description: 'Output from a numerical physics, atmospheric, or routing model.',
  },
  estimated: {
    label: 'Estimated',
    description: 'Spatially interpolated, proxy-derived, or heuristic fallback value.',
  },
  cached: {
    label: 'Cached',
    description: 'Previously fetched live observation served from cache within TTL.',
  },
  unknown: {
    label: 'Unknown',
    description: 'Data unavailable from upstream providers for this segment.',
  },
} as const;

export type RouteDashStyle = 'solid' | 'long-dash' | 'short-dash' | 'dash-dot' | 'solid-cased';

export interface RouteVisualStyle {
  id: RouteProfileId;
  stroke: string;
  lightBadgeFg: string;
  lightBadgeBg: string;
  darkBadgeFg: string;
  darkBadgeBg: string;
  dashStyle: RouteDashStyle;
  /** MapLibre line-dasharray when unselected; selected routes render solid with subtle casing. */
  dashArray: readonly number[];
  svgDashArray?: string;
}

/**
 * Single source of truth for route semantic colors, AA badge pairs, and
 * color-independent dash patterns across maps, cards, charts, and legends.
 */
export const ROUTE_VISUAL_STYLES: Record<RouteProfileId, RouteVisualStyle> = {
  fastest: {
    id: 'fastest',
    stroke: '#E08B17',
    lightBadgeFg: '#7A4E05',
    lightBadgeBg: '#FEF4DC',
    darkBadgeFg: '#F3B76B',
    darkBadgeBg: '#332413',
    dashStyle: 'solid',
    dashArray: [],
  },
  cleanest: {
    id: 'cleanest',
    stroke: '#128760',
    lightBadgeFg: '#0E694A',
    lightBadgeBg: '#E6F4EF',
    darkBadgeFg: '#5BD0B2',
    darkBadgeBg: '#122B25',
    dashStyle: 'long-dash',
    dashArray: [10, 4],
    svgDashArray: '8 3',
  },
  flattest: {
    id: 'flattest',
    stroke: '#6B55CC',
    lightBadgeFg: '#513D99',
    lightBadgeBg: '#F2EFFA',
    darkBadgeFg: '#B4A6E8',
    darkBadgeBg: '#251F3A',
    dashStyle: 'short-dash',
    dashArray: [5, 3],
    svgDashArray: '4 3',
  },
  safest: {
    id: 'safest',
    stroke: '#1D6FD6',
    lightBadgeFg: '#16529E',
    lightBadgeBg: '#E8F2FC',
    darkBadgeFg: '#7DB4EB',
    darkBadgeBg: '#162738',
    dashStyle: 'dash-dot',
    dashArray: [8, 3, 2, 3],
    svgDashArray: '7 2.5 2 2.5',
  },
  quietest: {
    id: 'quietest',
    stroke: '#1D6FD6',
    lightBadgeFg: '#16529E',
    lightBadgeBg: '#E8F2FC',
    darkBadgeFg: '#7DB4EB',
    darkBadgeBg: '#162738',
    dashStyle: 'dash-dot',
    dashArray: [8, 3, 2, 3],
    svgDashArray: '7 2.5 2 2.5',
  },
  coolest: {
    id: 'coolest',
    stroke: '#0284C7',
    lightBadgeFg: '#0369A1',
    lightBadgeBg: '#E0F2FE',
    darkBadgeFg: '#7DD3FC',
    darkBadgeBg: '#122B38',
    dashStyle: 'long-dash',
    dashArray: [10, 4],
    svgDashArray: '8 3',
  },
  smoothest: {
    id: 'smoothest',
    stroke: '#475569',
    lightBadgeFg: '#334155',
    lightBadgeBg: '#EEF3F9',
    darkBadgeFg: '#CBD5E1',
    darkBadgeBg: '#222B28',
    dashStyle: 'short-dash',
    dashArray: [5, 3],
    svgDashArray: '4 3',
  },
  balanced: {
    id: 'balanced',
    stroke: '#475569',
    lightBadgeFg: '#334155',
    lightBadgeBg: '#EEF3F9',
    darkBadgeFg: '#CBD5E1',
    darkBadgeBg: '#222B28',
    dashStyle: 'solid-cased',
    dashArray: [],
  },
  ebike: {
    id: 'ebike',
    stroke: '#0284C7',
    lightBadgeFg: '#0369A1',
    lightBadgeBg: '#E0F2FE',
    darkBadgeFg: '#7DD3FC',
    darkBadgeBg: '#122B38',
    dashStyle: 'solid',
    dashArray: [],
  },
  beginner: {
    id: 'beginner',
    stroke: '#128760',
    lightBadgeFg: '#0E694A',
    lightBadgeBg: '#E6F4EF',
    darkBadgeFg: '#5BD0B2',
    darkBadgeBg: '#122B25',
    dashStyle: 'long-dash',
    dashArray: [10, 4],
    svgDashArray: '8 3',
  },
};
