/**
 * CityCyclist — Planner URL Query State Serializer & Cross-Page Session Bridge
 *
 * Strict Zod-validated URL state ensuring shareable links round-trip cleanly
 * and malformed query parameters always fall back safely without crashing.
 */

import { z } from 'zod';
import { CITIES, DEFAULT_RIDER_CONFIG, ROUTE_PROFILES } from '@/lib/constants';
import type {
  BikeType,
  CityId,
  CyclistProfile,
  EnvCacheSnapshot,
  ObjectiveWeights,
  RouteProfileId,
  RoutingSuiteResult,
  StationLookupResult,
} from '@/types/citycyclist';

export type PlannerCitySelection = CityId | 'global';
export type PlannerMode = 'point' | 'loop';
export type HeadingBias = 'any' | 'N' | 'E' | 'S' | 'W';

export const HEADING_BIAS_DEG: Record<HeadingBias, number | undefined> = {
  any: undefined,
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

export interface PlannerWaypointPoint {
  lat: number;
  lon: number;
  label: string;
}

export interface PlannerUrlState {
  city: PlannerCitySelection;
  preset: boolean;
  from: PlannerWaypointPoint;
  to: PlannerWaypointPoint;
  wp: PlannerWaypointPoint[];
  mode: PlannerMode;
  loopKm: number;
  heading: HeadingBias;
  profile: RouteProfileId;
  weights: ObjectiveWeights;
  /** Departure offset in hours from now (0 = Now, 1..23 = future hour). */
  depHourOffset: number;
  bike: BikeType;
  rider: CyclistProfile;
  pace: number; // 0.75..1.35
  avoidUnpaved: boolean;
  avoidSteep: boolean;
  avoidNoCycleway: boolean;
  avoidStairs: boolean;
  maxGrade: number;
  selectedRouteId: string | null;
}

export const PLANNER_DEMO_PRESETS: Record<
  CityId,
  {
    origin: PlannerWaypointPoint;
    destination: PlannerWaypointPoint;
  }
> = {
  delhi: {
    origin: { lat: 28.6315, lon: 77.2167, label: 'Connaught Place' },
    destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
  },
  'san-francisco': {
    origin: { lat: 37.7955, lon: -122.3937, label: 'Embarcadero' },
    destination: { lat: 37.7763, lon: -122.4328, label: 'Alamo Square' },
  },
  bengaluru: {
    origin: { lat: 12.9763, lon: 77.5929, label: 'Cubbon Park' },
    destination: { lat: 12.9784, lon: 77.6408, label: 'Indiranagar' },
  },
};

const citySelSchema = z.enum(['delhi', 'san-francisco', 'bengaluru', 'global']);
const modeSchema = z.enum(['point', 'loop']);
const headingSchema = z.enum(['any', 'N', 'E', 'S', 'W']);
const bikeSchema = z.enum(['road', 'hybrid', 'mtb', 'ebike']);
const riderSchema = z.enum(['beginner', 'commuter', 'recreational', 'road']);
const profileSchema = z.enum([
  'fastest',
  'cleanest',
  'flattest',
  'safest',
  'quietest',
  'coolest',
  'smoothest',
  'balanced',
  'ebike',
  'beginner',
]);

function clampNum(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function encodePoint(p: PlannerWaypointPoint): string {
  const safeLabel = p.label.replaceAll('|', ' ').slice(0, 60);
  return `${p.lat.toFixed(5)},${p.lon.toFixed(5)},${encodeURIComponent(safeLabel)}`;
}

function decodePoint(raw: string | null): PlannerWaypointPoint | null {
  if (!raw) return null;
  const parts = raw.split(',');
  if (parts.length < 2) return null;
  const lat = Number.parseFloat(parts[0] ?? '');
  const lon = Number.parseFloat(parts[1] ?? '');
  if (!Number.isFinite(lat) || !Number.isFinite(lon)) return null;
  if (lat < -90 || lat > 90 || lon < -180 || lon > 180) return null;
  let label = 'Selected point';
  if (parts.length >= 3) {
    try {
      const joined = parts.slice(2).join(',');
      const decoded = decodeURIComponent(joined).trim();
      if (decoded) label = decoded.slice(0, 60);
    } catch {
      label = 'Selected point';
    }
  }
  return { lat, lon, label };
}

function encodeWeights(w: ObjectiveWeights): string {
  const vals = [
    w.speed,
    w.cleanAir,
    w.safety,
    w.lowClimbing,
    w.surfaceQuality,
    w.trafficAvoidance,
    w.shade,
  ];
  return vals.map((v) => Math.round(clampNum(v, 0, 1) * 100)).join(',');
}

function decodeWeights(raw: string | null, fallback: ObjectiveWeights): ObjectiveWeights {
  if (!raw) return { ...fallback };
  const parts = raw.split(',').map((s) => Number.parseFloat(s));
  if (parts.length !== 7 || parts.some((n) => !Number.isFinite(n) || n < 0 || n > 100)) {
    return { ...fallback };
  }
  return {
    speed: (parts[0] ?? 0) / 100,
    cleanAir: (parts[1] ?? 0) / 100,
    safety: (parts[2] ?? 0) / 100,
    lowClimbing: (parts[3] ?? 0) / 100,
    surfaceQuality: (parts[4] ?? 0) / 100,
    trafficAvoidance: (parts[5] ?? 0) / 100,
    shade: (parts[6] ?? 0) / 100,
  };
}

export function getDefaultPlannerState(city: PlannerCitySelection = 'delhi'): PlannerUrlState {
  const presetCity: CityId = city === 'global' ? 'delhi' : city;
  const pair = PLANNER_DEMO_PRESETS[presetCity];
  return {
    city,
    preset: true,
    from: { ...pair.origin },
    to: { ...pair.destination },
    wp: [],
    mode: 'point',
    loopKm: 5,
    heading: 'any',
    profile: 'balanced',
    weights: { ...ROUTE_PROFILES.balanced.weights },
    depHourOffset: 0,
    bike: DEFAULT_RIDER_CONFIG.bikeType,
    rider: DEFAULT_RIDER_CONFIG.cyclistProfile,
    pace: 1.0,
    avoidUnpaved: false,
    avoidSteep: false,
    avoidNoCycleway: false,
    avoidStairs: true,
    maxGrade: 7,
    selectedRouteId: null,
  };
}

export function parsePlannerSearchParams(
  searchParams: URLSearchParams | { get(key: string): string | null; getAll?(key: string): string[] },
): PlannerUrlState {
  const parsedCity = citySelSchema.safeParse(searchParams.get('city'));
  const city: PlannerCitySelection = parsedCity.success ? parsedCity.data : 'delhi';
  const defaults = getDefaultPlannerState(city);

  const preset = searchParams.get('preset') === 'true';
  const from = decodePoint(searchParams.get('from')) ?? defaults.from;
  const to = decodePoint(searchParams.get('to')) ?? defaults.to;

  const wpRawList =
    typeof searchParams.getAll === 'function'
      ? searchParams.getAll('wp')
      : searchParams.get('wp')
        ? [searchParams.get('wp')!]
        : [];
  const wp: PlannerWaypointPoint[] = [];
  for (const item of wpRawList) {
    for (const chunk of item.split('|')) {
      const pt = decodePoint(chunk);
      if (pt) wp.push(pt);
    }
  }

  const parsedMode = modeSchema.safeParse(searchParams.get('mode'));
  const mode: PlannerMode = parsedMode.success ? parsedMode.data : 'point';

  const rawLoopKm = Number.parseFloat(searchParams.get('loopKm') ?? '');
  const loopKm = Number.isFinite(rawLoopKm) ? clampNum(rawLoopKm, 2, 15) : 5;

  const parsedHeading = headingSchema.safeParse(searchParams.get('heading'));
  const heading: HeadingBias = parsedHeading.success ? parsedHeading.data : 'any';

  const parsedProfile = profileSchema.safeParse(searchParams.get('profile'));
  const profile: RouteProfileId = parsedProfile.success ? parsedProfile.data : 'balanced';

  const weights = decodeWeights(searchParams.get('w'), ROUTE_PROFILES[profile].weights);

  const rawDep = Number.parseInt(searchParams.get('dep') ?? '', 10);
  const depHourOffset = Number.isFinite(rawDep) ? clampNum(rawDep, 0, 23) : 0;

  const parsedBike = bikeSchema.safeParse(searchParams.get('bike'));
  const bike: BikeType = parsedBike.success ? parsedBike.data : defaults.bike;

  const parsedRider = riderSchema.safeParse(searchParams.get('rider'));
  const rider: CyclistProfile = parsedRider.success ? parsedRider.data : defaults.rider;

  const rawPace = Number.parseFloat(searchParams.get('pace') ?? '');
  const pace = Number.isFinite(rawPace) ? clampNum(rawPace, 0.75, 1.35) : 1.0;

  const avoidCsv = searchParams.get('avoid');
  const avoidSet = new Set(
    avoidCsv ? avoidCsv.split(',').map((s) => s.trim().toLowerCase()) : ['stairs'],
  );

  const rawMaxGrade = Number.parseFloat(searchParams.get('maxGrade') ?? '');
  const maxGrade = Number.isFinite(rawMaxGrade) ? clampNum(rawMaxGrade, 2, 15) : 7;

  const selectedRouteId = searchParams.get('route') || null;

  return {
    city,
    preset,
    from,
    to,
    wp: wp.slice(0, 6),
    mode,
    loopKm,
    heading,
    profile,
    weights,
    depHourOffset,
    bike,
    rider,
    pace,
    avoidUnpaved: avoidSet.has('unpaved'),
    avoidSteep: avoidSet.has('steep'),
    avoidNoCycleway: avoidSet.has('nocycleway'),
    avoidStairs: avoidSet.has('stairs'),
    maxGrade,
    selectedRouteId,
  };
}

export function serializePlannerStateToQuery(state: PlannerUrlState): string {
  const params = new URLSearchParams();
  params.set('city', state.city);
  if (state.preset) params.set('preset', 'true');
  params.set('from', encodePoint(state.from));
  params.set('to', encodePoint(state.to));
  if (state.wp.length > 0) {
    params.set('wp', state.wp.map(encodePoint).join('|'));
  }
  params.set('mode', state.mode);
  if (state.mode === 'loop') {
    params.set('loopKm', state.loopKm.toFixed(1));
    if (state.heading !== 'any') params.set('heading', state.heading);
  }
  params.set('profile', state.profile);
  params.set('w', encodeWeights(state.weights));
  if (state.depHourOffset > 0) params.set('dep', String(state.depHourOffset));
  params.set('bike', state.bike);
  params.set('rider', state.rider);
  if (Math.abs(state.pace - 1) > 0.01) params.set('pace', state.pace.toFixed(2));

  const avoids: string[] = [];
  if (state.avoidUnpaved) avoids.push('unpaved');
  if (state.avoidSteep) avoids.push('steep');
  if (state.avoidNoCycleway) avoids.push('nocycleway');
  if (state.avoidStairs) avoids.push('stairs');
  params.set('avoid', avoids.join(','));
  if (state.avoidSteep) params.set('maxGrade', String(state.maxGrade));
  if (state.selectedRouteId) params.set('route', state.selectedRouteId);

  return params.toString();
}

/* -------------------------------------------------------------------------- */
/*  Cross-Page Session Snapshot Bridge (Planner -> /compare)                  */
/* -------------------------------------------------------------------------- */

const SESSION_KEY = 'citycyclist:v1:planner_snapshot';

export interface PlannerSessionSnapshot {
  savedAt: string;
  city: PlannerCitySelection;
  cityName: string;
  queryString: string;
  suite: RoutingSuiteResult;
  envCurrent: EnvCacheSnapshot['current'] | null;
  stations: StationLookupResult | null;
}

export function savePlannerSessionSnapshot(snapshot: Omit<PlannerSessionSnapshot, 'savedAt' | 'cityName'>): void {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return;
  try {
    const cityName =
      snapshot.city === 'global' ? 'Global Corridor' : CITIES[snapshot.city].name;
    const payload: PlannerSessionSnapshot = {
      ...snapshot,
      cityName,
      savedAt: new Date().toISOString(),
    };
    window.sessionStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {
    // Ignore storage quota failures cleanly.
  }
}

export function loadPlannerSessionSnapshot(): PlannerSessionSnapshot | null {
  if (typeof window === 'undefined' || typeof window.sessionStorage === 'undefined') return null;
  try {
    const raw = window.sessionStorage.getItem(SESSION_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as PlannerSessionSnapshot;
    if (!parsed?.suite || !Array.isArray(parsed.suite.alternatives)) return null;
    return parsed;
  } catch {
    return null;
  }
}
