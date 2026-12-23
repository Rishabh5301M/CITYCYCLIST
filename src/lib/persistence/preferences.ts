/**
 * CityCyclist — Module G Persistence Extensions
 *
 * SSR-guarded localStorage helpers for:
 * 1. Rider profile & accessibility preferences
 * 2. Display unit formatting (metric default, optional imperial)
 * 3. Saved destinations / favourites CRUD
 * 4. Recent route history (capped at 25 entries with 5-min dedup)
 *
 * Uses `citycyclist:v1:*` keys alongside `LocalStorageRepository` so the app
 * runs cleanly with zero database env vars while remaining cleanly decoupled.
 */

import { DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import { generateId } from '@/lib/utils';
import type { BikeType, CityId, CyclistProfile, RouteProfileId } from '@/types/citycyclist';
import type { KeyValueStorage } from './local-storage-repository';

export const PREFERENCE_STORAGE_KEYS = {
  riderPreferences: 'citycyclist:v1:rider_preferences',
  savedDestinations: 'citycyclist:v1:saved_destinations',
  routeHistory: 'citycyclist:v1:route_history',
} as const;

export type UnitSystem = 'metric' | 'imperial';
export type DestinationTag = 'home' | 'work' | 'campus' | 'custom';

export interface RiderPreferences {
  cyclistProfile: CyclistProfile;
  bikeType: BikeType;
  paceMultiplier: number; // 0.75..1.35
  units: UnitSystem;
  avoidStairs: boolean;
  avoidUnpaved: boolean;
  avoidRestricted: boolean;
  maxGradePct: number; // 2..15
  updatedAt: string;
}

export interface SavedDestination {
  id: string;
  label: string;
  cityId: CityId | 'global';
  lat: number;
  lon: number;
  tag: DestinationTag;
  createdAt: string;
}

export interface RouteHistoryEntry {
  id: string;
  cityId: CityId | 'global';
  originLabel: string;
  originLat: number;
  originLon: number;
  destinationLabel: string;
  destinationLat: number;
  destinationLon: number;
  mode: 'point' | 'loop';
  loopKm?: number;
  profileId: RouteProfileId;
  distanceM: number;
  durationS: number;
  ascentM: number;
  inhaledDoseUg: number | null;
  safetyScore: number | null;
  queryString: string;
  computedAt: string;
}

export const MAX_ROUTE_HISTORY = 25;
export const HISTORY_DEDUP_WINDOW_MS = 5 * 60 * 1000;

export const DEFAULT_RIDER_PREFERENCES: RiderPreferences = {
  cyclistProfile: DEFAULT_RIDER_CONFIG.cyclistProfile,
  bikeType: DEFAULT_RIDER_CONFIG.bikeType,
  paceMultiplier: 1.0,
  units: 'metric',
  avoidStairs: true,
  avoidUnpaved: false,
  avoidRestricted: true,
  maxGradePct: 7,
  updatedAt: new Date(0).toISOString(),
};

class FallbackMemoryStorage implements KeyValueStorage {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

function getStorage(override?: KeyValueStorage): KeyValueStorage {
  if (override) return override;
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return new FallbackMemoryStorage();
}

function clamp(n: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, n));
}

function safeParseJson<T>(raw: string | null): T | null {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function safeWriteJson(storage: KeyValueStorage, key: string, value: unknown): void {
  try {
    storage.setItem(key, JSON.stringify(value));
  } catch {
    // Storage quota or restricted browser context — fail quietly.
  }
}

/* -------------------------------------------------------------------------- */
/*  Unit Formatting Helpers                                                   */
/* -------------------------------------------------------------------------- */

export function formatDistance(meters: number, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    const miles = meters / 1609.344;
    if (miles < 0.2) return `${Math.round(meters * 3.28084)} ft`;
    return `${miles.toFixed(2)} mi`;
  }
  if (meters < 950) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(2)} km`;
}

export function formatElevation(meters: number, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(meters)) return '—';
  if (units === 'imperial') {
    return `${Math.round(meters * 3.28084)} ft`;
  }
  return `${Math.round(meters)} m`;
}

export function formatSpeedKmh(kmh: number, units: UnitSystem = 'metric'): string {
  if (!Number.isFinite(kmh)) return '—';
  if (units === 'imperial') {
    return `${(kmh * 0.621371).toFixed(1)} mph`;
  }
  return `${kmh.toFixed(1)} km/h`;
}

/* -------------------------------------------------------------------------- */
/*  Rider Profile & Accessibility Preferences                                 */
/* -------------------------------------------------------------------------- */

const VALID_PROFILES = new Set<CyclistProfile>(['beginner', 'commuter', 'recreational', 'road']);
const VALID_BIKES = new Set<BikeType>(['road', 'hybrid', 'mtb', 'ebike']);
const VALID_UNITS = new Set<UnitSystem>(['metric', 'imperial']);

export function loadRiderPreferences(storageOverride?: KeyValueStorage): RiderPreferences {
  const storage = getStorage(storageOverride);
  const parsed = safeParseJson<Partial<RiderPreferences>>(
    storage.getItem(PREFERENCE_STORAGE_KEYS.riderPreferences),
  );
  if (!parsed || typeof parsed !== 'object') {
    return { ...DEFAULT_RIDER_PREFERENCES };
  }
  const cyclistProfile =
    parsed.cyclistProfile && VALID_PROFILES.has(parsed.cyclistProfile)
      ? parsed.cyclistProfile
      : DEFAULT_RIDER_PREFERENCES.cyclistProfile;
  const bikeType =
    parsed.bikeType && VALID_BIKES.has(parsed.bikeType)
      ? parsed.bikeType
      : DEFAULT_RIDER_PREFERENCES.bikeType;
  const units =
    parsed.units && VALID_UNITS.has(parsed.units)
      ? parsed.units
      : DEFAULT_RIDER_PREFERENCES.units;
  const paceMultiplier =
    typeof parsed.paceMultiplier === 'number' && Number.isFinite(parsed.paceMultiplier)
      ? clamp(Number(parsed.paceMultiplier.toFixed(2)), 0.75, 1.35)
      : DEFAULT_RIDER_PREFERENCES.paceMultiplier;
  const maxGradePct =
    typeof parsed.maxGradePct === 'number' && Number.isFinite(parsed.maxGradePct)
      ? clamp(Math.round(parsed.maxGradePct), 2, 15)
      : DEFAULT_RIDER_PREFERENCES.maxGradePct;

  return {
    cyclistProfile,
    bikeType,
    paceMultiplier,
    units,
    avoidStairs:
      typeof parsed.avoidStairs === 'boolean'
        ? parsed.avoidStairs
        : DEFAULT_RIDER_PREFERENCES.avoidStairs,
    avoidUnpaved:
      typeof parsed.avoidUnpaved === 'boolean'
        ? parsed.avoidUnpaved
        : DEFAULT_RIDER_PREFERENCES.avoidUnpaved,
    avoidRestricted:
      typeof parsed.avoidRestricted === 'boolean'
        ? parsed.avoidRestricted
        : DEFAULT_RIDER_PREFERENCES.avoidRestricted,
    maxGradePct,
    updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : DEFAULT_RIDER_PREFERENCES.updatedAt,
  };
}

export function saveRiderPreferences(
  patch: Partial<Omit<RiderPreferences, 'updatedAt'>>,
  storageOverride?: KeyValueStorage,
): RiderPreferences {
  const storage = getStorage(storageOverride);
  const current = loadRiderPreferences(storage);
  const next: RiderPreferences = {
    ...current,
    ...patch,
    paceMultiplier: clamp(
      Number((patch.paceMultiplier ?? current.paceMultiplier).toFixed(2)),
      0.75,
      1.35,
    ),
    maxGradePct: clamp(Math.round(patch.maxGradePct ?? current.maxGradePct), 2, 15),
    updatedAt: new Date().toISOString(),
  };
  safeWriteJson(storage, PREFERENCE_STORAGE_KEYS.riderPreferences, next);
  return next;
}

/* -------------------------------------------------------------------------- */
/*  Saved Destinations / Favourites CRUD                                      */
/* -------------------------------------------------------------------------- */

export function listSavedDestinations(
  cityId?: CityId | 'global',
  storageOverride?: KeyValueStorage,
): SavedDestination[] {
  const storage = getStorage(storageOverride);
  const parsed = safeParseJson<SavedDestination[]>(
    storage.getItem(PREFERENCE_STORAGE_KEYS.savedDestinations),
  );
  const list = Array.isArray(parsed) ? parsed : [];
  const filtered = cityId ? list.filter((d) => d.cityId === cityId) : list;
  return [...filtered].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export function upsertSavedDestination(
  input: Omit<SavedDestination, 'id' | 'createdAt'> & { id?: string; createdAt?: string },
  storageOverride?: KeyValueStorage,
): SavedDestination {
  const storage = getStorage(storageOverride);
  const existing = listSavedDestinations(undefined, storage);
  const label = input.label.trim().slice(0, 60) || 'Saved Place';
  const record: SavedDestination = {
    id: input.id ?? generateId('dst'),
    label,
    cityId: input.cityId,
    lat: Number(input.lat.toFixed(6)),
    lon: Number(input.lon.toFixed(6)),
    tag: input.tag,
    createdAt: input.createdAt ?? new Date().toISOString(),
  };
  const next = [record, ...existing.filter((d) => d.id !== record.id)];
  safeWriteJson(storage, PREFERENCE_STORAGE_KEYS.savedDestinations, next);
  return record;
}

export function removeSavedDestination(
  id: string,
  storageOverride?: KeyValueStorage,
): boolean {
  const storage = getStorage(storageOverride);
  const existing = listSavedDestinations(undefined, storage);
  const next = existing.filter((d) => d.id !== id);
  if (next.length === existing.length) return false;
  safeWriteJson(storage, PREFERENCE_STORAGE_KEYS.savedDestinations, next);
  return true;
}

/* -------------------------------------------------------------------------- */
/*  Recent Route History (capped 25, 5-min deduplication)                     */
/* -------------------------------------------------------------------------- */

export function listRouteHistory(
  storageOverride?: KeyValueStorage,
): RouteHistoryEntry[] {
  const storage = getStorage(storageOverride);
  const parsed = safeParseJson<RouteHistoryEntry[]>(
    storage.getItem(PREFERENCE_STORAGE_KEYS.routeHistory),
  );
  const list = Array.isArray(parsed) ? parsed : [];
  return [...list].sort((a, b) => b.computedAt.localeCompare(a.computedAt));
}

function sameHistoryCorridor(a: RouteHistoryEntry, b: Omit<RouteHistoryEntry, 'id' | 'computedAt'>): boolean {
  if (a.cityId !== b.cityId || a.mode !== b.mode) return false;
  const eps = 0.00025; // ~28 m
  const sameOrigin =
    Math.abs(a.originLat - b.originLat) <= eps && Math.abs(a.originLon - b.originLon) <= eps;
  if (b.mode === 'loop') {
    return sameOrigin && Math.abs((a.loopKm ?? 0) - (b.loopKm ?? 0)) < 0.25;
  }
  const sameDest =
    Math.abs(a.destinationLat - b.destinationLat) <= eps &&
    Math.abs(a.destinationLon - b.destinationLon) <= eps;
  return sameOrigin && sameDest;
}

export function appendRouteHistory(
  input: Omit<RouteHistoryEntry, 'id' | 'computedAt'> & { computedAt?: string },
  storageOverride?: KeyValueStorage,
): RouteHistoryEntry[] {
  const storage = getStorage(storageOverride);
  const existing = listRouteHistory(storage);
  const computedAt = input.computedAt ?? new Date().toISOString();
  const nowMs = Date.parse(computedAt);

  const withoutRecentDup = existing.filter((item) => {
    if (!sameHistoryCorridor(item, input)) return true;
    const itemMs = Date.parse(item.computedAt);
    if (Number.isNaN(itemMs) || Number.isNaN(nowMs)) return true;
    return Math.abs(nowMs - itemMs) > HISTORY_DEDUP_WINDOW_MS;
  });

  const entry: RouteHistoryEntry = {
    ...input,
    id: generateId('hist'),
    computedAt,
  };

  const capped = [entry, ...withoutRecentDup].slice(0, MAX_ROUTE_HISTORY);
  safeWriteJson(storage, PREFERENCE_STORAGE_KEYS.routeHistory, capped);
  return capped;
}

export function deleteRouteHistoryItem(
  id: string,
  storageOverride?: KeyValueStorage,
): RouteHistoryEntry[] {
  const storage = getStorage(storageOverride);
  const next = listRouteHistory(storage).filter((entry) => entry.id !== id);
  safeWriteJson(storage, PREFERENCE_STORAGE_KEYS.routeHistory, next);
  return next;
}

export function clearRouteHistory(storageOverride?: KeyValueStorage): void {
  const storage = getStorage(storageOverride);
  storage.removeItem(PREFERENCE_STORAGE_KEYS.routeHistory);
}
