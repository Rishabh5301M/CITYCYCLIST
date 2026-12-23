import { isSupabaseConfigured } from '@/lib/env';
import { LocalStorageRepository } from './local-storage-repository';
import type { CityCyclistRepository } from './repository';
import { SupabaseRepository } from './supabase-repository';

export type {
  CityCyclistRepository,
  HazardQueryOptions,
  JourneyQueryOptions,
  StorageBackend,
} from './repository';
export { LocalStorageRepository } from './local-storage-repository';
export { SupabaseRepository } from './supabase-repository';
export {
  ALL_HAZARD_TYPES,
  C4_HAZARD_TYPES,
  HAZARD_TTL_PRESETS,
  buildHazardReportPayload,
  computeReportStatus,
  fastEquirectangularDistanceM,
  findNearbyDuplicateHazard,
  hazardReportInputSchema,
  hazardSeverityLevel,
  isHazardActive,
  matchHazardsToEdge,
  pointToSegmentDistanceM,
} from './hazard-utils';
export type { HazardReportInput, HazardTtlPreset } from './hazard-utils';
export {
  DEFAULT_RIDER_PREFERENCES,
  HISTORY_DEDUP_WINDOW_MS,
  MAX_ROUTE_HISTORY,
  PREFERENCE_STORAGE_KEYS,
  appendRouteHistory,
  clearRouteHistory,
  deleteRouteHistoryItem,
  formatDistance,
  formatElevation,
  formatSpeedKmh,
  listRouteHistory,
  listSavedDestinations,
  loadRiderPreferences,
  removeSavedDestination,
  saveRiderPreferences,
  upsertSavedDestination,
} from './preferences';
export type {
  DestinationTag,
  RiderPreferences,
  RouteHistoryEntry,
  SavedDestination,
  UnitSystem,
} from './preferences';

let cachedClientRepo: LocalStorageRepository | null = null;
let cachedServerRepo: CityCyclistRepository | null = null;

/**
 * Browser-safe default repository backed by localStorage.
 * Always safe to call in React client components with zero database env vars.
 */
export function getClientRepository(): CityCyclistRepository {
  if (!cachedClientRepo) {
    cachedClientRepo = new LocalStorageRepository();
  }
  return cachedClientRepo;
}

/**
 * Server-side repository factory for Next.js Route Handlers.
 * Automatically activates Supabase PostgreSQL/PostGIS ONLY when both
 * NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are set.
 * Falls back cleanly to LocalStorageRepository (in-memory on server).
 */
export function getServerRepository(): CityCyclistRepository {
  if (cachedServerRepo) return cachedServerRepo;
  if (isSupabaseConfigured()) {
    cachedServerRepo = new SupabaseRepository();
  } else {
    cachedServerRepo = new LocalStorageRepository();
  }
  return cachedServerRepo;
}
