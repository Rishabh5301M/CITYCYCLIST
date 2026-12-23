import { describe, expect, it } from 'vitest';
import { DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import { LocalStorageRepository, type KeyValueStorage } from './local-storage-repository';

class MemoryStorage implements KeyValueStorage {
  private readonly data = new Map<string, string>();
  getItem(key: string): string | null {
    return this.data.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.data.set(key, value);
  }
  removeItem(key: string): void {
    this.data.delete(key);
  }
}

describe('LocalStorageRepository', () => {
  it('saves, updates, lists, and deletes journeys', async () => {
    const repo = new LocalStorageRepository(new MemoryStorage());

    const created = await repo.saveJourney({
      name: 'Morning Park Loop',
      cityId: 'delhi',
      origin: {
        id: 'orig',
        label: 'India Gate',
        lat: 28.6129,
        lng: 77.2295,
        role: 'origin',
        source: 'preset',
      },
      destination: {
        id: 'dest',
        label: 'Lodhi Garden',
        lat: 28.5931,
        lng: 77.2197,
        role: 'destination',
        source: 'preset',
      },
      viaWaypoints: [],
      profileId: 'cleanest',
      riderConfig: DEFAULT_RIDER_CONFIG,
      avoidZones: [],
      snapshot: {
        distanceM: 3200,
        durationS: 680,
        elevationGainM: 12,
        avgPm25UgM3: null,
        totalInhaledDoseUg: null,
        safetyScore: null,
        avgShadeFraction: null,
        coordinates: [
          [77.2295, 28.6129],
          [77.2197, 28.5931],
        ],
        confidenceOverall: 0.72,
        savedFromTimestamp: new Date().toISOString(),
      },
      tags: ['commute'],
      isFavorite: false,
    });

    expect(created.storageBackend).toBe('local_storage');
    expect((await repo.listSavedJourneys({ cityId: 'delhi' })).length).toBe(1);

    const updated = await repo.updateSavedJourney(created.id, { isFavorite: true });
    expect(updated?.isFavorite).toBe(true);
    expect((await repo.listSavedJourneys({ favoritesOnly: true })).length).toBe(1);

    expect(await repo.deleteSavedJourney(created.id)).toBe(true);
    expect(await repo.listSavedJourneys()).toHaveLength(0);
  });

  it('filters expired hazards and promotes community verification after upvotes', async () => {
    const repo = new LocalStorageRepository(new MemoryStorage());
    const future = new Date(Date.now() + 86_400_000).toISOString();
    const past = new Date(Date.now() - 86_400_000).toISOString();

    const active = await repo.createHazardReport({
      cityId: 'bengaluru',
      type: 'waterlogging',
      severity: 'high',
      title: 'Standing water near underpass',
      description: 'Knee-deep after evening rain.',
      lat: 12.9716,
      lng: 77.5946,
      expiresAt: future,
      verificationStatus: 'unverified',
      upvotes: 2,
      downvotes: 0,
      affectsRouting: true,
      meta: {
        provenance: 'measured',
        source: 'user_report',
        timestamp: new Date().toISOString(),
        freshnessSeconds: 0,
      },
    });

    await repo.createHazardReport({
      cityId: 'bengaluru',
      type: 'pothole',
      severity: 'low',
      title: 'Old pothole',
      description: 'Expired report',
      lat: 12.975,
      lng: 77.599,
      expiresAt: past,
      verificationStatus: 'unverified',
      upvotes: 0,
      downvotes: 0,
      affectsRouting: true,
      meta: {
        provenance: 'measured',
        source: 'user_report',
        timestamp: past,
        freshnessSeconds: 86_400,
      },
    });

    const listActive = await repo.listHazardReports({ cityId: 'bengaluru' });
    expect(listActive).toHaveLength(1);

    const listAll = await repo.listHazardReports({ cityId: 'bengaluru', activeOnly: false });
    expect(listAll).toHaveLength(2);

    const promoted = await repo.voteHazardReport(active.id, 'up');
    expect(promoted?.upvotes).toBe(3);
    expect(promoted?.verificationStatus).toBe('community_confirmed');
  });
});
