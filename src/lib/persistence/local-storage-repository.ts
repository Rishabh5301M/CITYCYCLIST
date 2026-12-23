import { LOCAL_STORAGE_KEYS } from '@/lib/constants';
import { generateId } from '@/lib/utils';
import type {
  AvoidZone,
  CityId,
  HazardReport,
  SavedJourney,
  TripAnalytics,
} from '@/types/citycyclist';
import type {
  CityCyclistRepository,
  HazardQueryOptions,
  JourneyQueryOptions,
} from './repository';

/** Minimal storage interface allowing SSR/test injection without touching global window. */
export interface KeyValueStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

class InMemoryStorage implements KeyValueStorage {
  private readonly store = new Map<string, string>();
  getItem(key: string): string | null {
    return this.store.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.store.set(key, value);
  }
  removeItem(key: string): void {
    this.store.delete(key);
  }
}

function getDefaultStorage(): KeyValueStorage {
  if (typeof window !== 'undefined' && typeof window.localStorage !== 'undefined') {
    return window.localStorage;
  }
  return new InMemoryStorage();
}

export class LocalStorageRepository implements CityCyclistRepository {
  readonly backend = 'local_storage' as const;
  private readonly storage: KeyValueStorage;

  constructor(storage?: KeyValueStorage) {
    this.storage = storage ?? getDefaultStorage();
  }

  private readList<T>(key: string): T[] {
    try {
      const raw = this.storage.getItem(key);
      if (!raw) return [];
      const parsed: unknown = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as T[]) : [];
    } catch {
      return [];
    }
  }

  private writeList<T>(key: string, items: T[]): void {
    try {
      this.storage.setItem(key, JSON.stringify(items));
    } catch {
      // Storage quota or private-mode restriction — fail without crashing UX.
    }
  }

  /* ------------------------------------------------------------------------ */
  /*  Saved Journeys                                                          */
  /* ------------------------------------------------------------------------ */

  async listSavedJourneys(options?: JourneyQueryOptions): Promise<SavedJourney[]> {
    let items = this.readList<SavedJourney>(LOCAL_STORAGE_KEYS.savedJourneys);
    if (options?.cityId) {
      items = items.filter((item) => item.cityId === options.cityId);
    }
    if (options?.favoritesOnly) {
      items = items.filter((item) => item.isFavorite);
    }
    return items.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  }

  async getSavedJourneyById(id: string): Promise<SavedJourney | null> {
    const items = this.readList<SavedJourney>(LOCAL_STORAGE_KEYS.savedJourneys);
    return items.find((item) => item.id === id) ?? null;
  }

  async saveJourney(
    input: Omit<SavedJourney, 'id' | 'createdAt' | 'updatedAt' | 'storageBackend'> & {
      id?: string;
    },
  ): Promise<SavedJourney> {
    const items = this.readList<SavedJourney>(LOCAL_STORAGE_KEYS.savedJourneys);
    const now = new Date().toISOString();
    const record: SavedJourney = {
      ...input,
      id: input.id ?? generateId('jrny'),
      createdAt: now,
      updatedAt: now,
      storageBackend: 'local_storage',
    };
    const next = [record, ...items.filter((i) => i.id !== record.id)];
    this.writeList(LOCAL_STORAGE_KEYS.savedJourneys, next);
    return record;
  }

  async updateSavedJourney(
    id: string,
    patch: Partial<Pick<SavedJourney, 'name' | 'notes' | 'tags' | 'isFavorite' | 'lastUsedAt'>>,
  ): Promise<SavedJourney | null> {
    const items = this.readList<SavedJourney>(LOCAL_STORAGE_KEYS.savedJourneys);
    const index = items.findIndex((i) => i.id === id);
    if (index === -1) return null;
    const current = items[index];
    if (!current) return null;

    const updated: SavedJourney = {
      ...current,
      ...patch,
      updatedAt: new Date().toISOString(),
    };
    items[index] = updated;
    this.writeList(LOCAL_STORAGE_KEYS.savedJourneys, items);
    return updated;
  }

  async deleteSavedJourney(id: string): Promise<boolean> {
    const items = this.readList<SavedJourney>(LOCAL_STORAGE_KEYS.savedJourneys);
    const next = items.filter((i) => i.id !== id);
    if (next.length === items.length) return false;
    this.writeList(LOCAL_STORAGE_KEYS.savedJourneys, next);
    return true;
  }

  /* ------------------------------------------------------------------------ */
  /*  Hazard Reports                                                          */
  /* ------------------------------------------------------------------------ */

  async listHazardReports(options?: HazardQueryOptions): Promise<HazardReport[]> {
    const activeOnly = options?.activeOnly ?? true;
    const nowMs = Date.now();
    let items = this.readList<HazardReport>(LOCAL_STORAGE_KEYS.hazardReports);

    if (options?.cityId) {
      items = items.filter((h) => h.cityId === options.cityId);
    }

    if (activeOnly) {
      items = items.filter((h) => {
        if (h.verificationStatus === 'expired' || h.verificationStatus === 'resolved') {
          return false;
        }
        const expiryMs = Date.parse(h.expiresAt);
        return Number.isNaN(expiryMs) ? true : expiryMs > nowMs;
      });
    }

    return items.sort((a, b) => b.reportedAt.localeCompare(a.reportedAt));
  }

  async createHazardReport(
    report: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>,
  ): Promise<HazardReport> {
    const items = this.readList<HazardReport>(LOCAL_STORAGE_KEYS.hazardReports);
    const now = new Date().toISOString();
    const record: HazardReport = {
      ...report,
      id: generateId('haz'),
      reportedAt: now,
      updatedAt: now,
    };
    this.writeList(LOCAL_STORAGE_KEYS.hazardReports, [record, ...items]);
    return record;
  }

  async voteHazardReport(id: string, vote: 'up' | 'down'): Promise<HazardReport | null> {
    const items = this.readList<HazardReport>(LOCAL_STORAGE_KEYS.hazardReports);
    const index = items.findIndex((h) => h.id === id);
    if (index === -1) return null;
    const current = items[index];
    if (!current) return null;

    const upvotes = current.upvotes + (vote === 'up' ? 1 : 0);
    const downvotes = current.downvotes + (vote === 'down' ? 1 : 0);
    let verificationStatus = current.verificationStatus;

    if (verificationStatus === 'unverified' && upvotes >= 3 && upvotes > downvotes) {
      verificationStatus = 'community_confirmed';
    } else if (downvotes >= 3 && downvotes > upvotes * 2) {
      verificationStatus = 'disputed';
    }

    const updated: HazardReport = {
      ...current,
      upvotes,
      downvotes,
      verificationStatus,
      updatedAt: new Date().toISOString(),
    };
    items[index] = updated;
    this.writeList(LOCAL_STORAGE_KEYS.hazardReports, items);
    return updated;
  }

  async deleteHazardReport(id: string): Promise<boolean> {
    const items = this.readList<HazardReport>(LOCAL_STORAGE_KEYS.hazardReports);
    const next = items.filter((h) => h.id !== id);
    if (next.length === items.length) return false;
    this.writeList(LOCAL_STORAGE_KEYS.hazardReports, next);
    return true;
  }

  /* ------------------------------------------------------------------------ */
  /*  Avoid Zones                                                             */
  /* ------------------------------------------------------------------------ */

  async listAvoidZones(): Promise<AvoidZone[]> {
    return this.readList<AvoidZone>(LOCAL_STORAGE_KEYS.avoidZones);
  }

  async saveAvoidZone(zone: AvoidZone): Promise<AvoidZone> {
    const items = this.readList<AvoidZone>(LOCAL_STORAGE_KEYS.avoidZones);
    const next = [zone, ...items.filter((z) => z.id !== zone.id)];
    this.writeList(LOCAL_STORAGE_KEYS.avoidZones, next);
    return zone;
  }

  async deleteAvoidZone(id: string): Promise<boolean> {
    const items = this.readList<AvoidZone>(LOCAL_STORAGE_KEYS.avoidZones);
    const next = items.filter((z) => z.id !== id);
    if (next.length === items.length) return false;
    this.writeList(LOCAL_STORAGE_KEYS.avoidZones, next);
    return true;
  }

  /* ------------------------------------------------------------------------ */
  /*  Trip Analytics                                                          */
  /* ------------------------------------------------------------------------ */

  async listTripAnalytics(cityId?: CityId): Promise<TripAnalytics[]> {
    let items = this.readList<TripAnalytics>(LOCAL_STORAGE_KEYS.tripAnalytics);
    if (cityId) {
      items = items.filter((entry) => entry.cityId === cityId);
    }
    return items.sort((a, b) => b.completedAt.localeCompare(a.completedAt));
  }

  async recordTripAnalytics(entry: Omit<TripAnalytics, 'id'>): Promise<TripAnalytics> {
    const items = this.readList<TripAnalytics>(LOCAL_STORAGE_KEYS.tripAnalytics);
    const record: TripAnalytics = {
      ...entry,
      id: generateId('trip'),
    };
    this.writeList(LOCAL_STORAGE_KEYS.tripAnalytics, [record, ...items]);
    return record;
  }
}
