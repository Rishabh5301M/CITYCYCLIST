import type {
  AvoidZone,
  CityId,
  HazardReport,
  SavedJourney,
  TripAnalytics,
} from '@/types/citycyclist';

export type StorageBackend = 'local_storage' | 'supabase';

export interface HazardQueryOptions {
  cityId?: CityId;
  /** Exclude reports past expiresAt or marked expired/resolved. Defaults to true. */
  activeOnly?: boolean;
}

export interface JourneyQueryOptions {
  cityId?: CityId;
  favoritesOnly?: boolean;
}

/**
 * Persistence contract decoupling application logic from storage backend.
 * Default implementation uses browser localStorage.
 * Optional server-side implementation uses Supabase PostgreSQL + PostGIS.
 */
export interface CityCyclistRepository {
  readonly backend: StorageBackend;

  /* Saved Journeys */
  listSavedJourneys(options?: JourneyQueryOptions): Promise<SavedJourney[]>;
  getSavedJourneyById(id: string): Promise<SavedJourney | null>;
  saveJourney(
    journey: Omit<SavedJourney, 'id' | 'createdAt' | 'updatedAt' | 'storageBackend'> & {
      id?: string;
    },
  ): Promise<SavedJourney>;
  updateSavedJourney(
    id: string,
    patch: Partial<Pick<SavedJourney, 'name' | 'notes' | 'tags' | 'isFavorite' | 'lastUsedAt'>>,
  ): Promise<SavedJourney | null>;
  deleteSavedJourney(id: string): Promise<boolean>;

  /* Crowdsourced Hazard Reports */
  listHazardReports(options?: HazardQueryOptions): Promise<HazardReport[]>;
  createHazardReport(
    report: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>,
  ): Promise<HazardReport>;
  voteHazardReport(id: string, vote: 'up' | 'down'): Promise<HazardReport | null>;
  deleteHazardReport(id: string): Promise<boolean>;

  /* Personal Avoid Zones (optional for server backends) */
  listAvoidZones(): Promise<AvoidZone[]>;
  saveAvoidZone(zone: AvoidZone): Promise<AvoidZone>;
  deleteAvoidZone(id: string): Promise<boolean>;

  /* Trip Analytics */
  listTripAnalytics(cityId?: CityId): Promise<TripAnalytics[]>;
  recordTripAnalytics(entry: Omit<TripAnalytics, 'id'>): Promise<TripAnalytics>;
}
