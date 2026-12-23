import { promises as fs } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  buildSampleDemoTrips,
  computeCityInfrastructureStats,
  computePersonalAnalytics,
} from '@/lib/analytics/city-insights';
import type { CityGraphFixture, SavedJourney } from '@/types/citycyclist';

async function loadFixture(cityId: string): Promise<CityGraphFixture> {
  const filePath = path.join(process.cwd(), 'public', 'data', 'cities', `${cityId}.json`);
  const raw = await fs.readFile(filePath, 'utf8');
  return JSON.parse(raw) as CityGraphFixture;
}

describe('Module H — City Insights Pure Analytics', () => {
  it('computes valid percentages, non-empty Turf hex cells, and reproducible Readiness Scores', async () => {
    const delhi = await loadFixture('delhi');
    const sf = await loadFixture('san-francisco');
    const blr = await loadFixture('bengaluru');

    const dStats = computeCityInfrastructureStats(delhi, null, 0.4);
    const sStats = computeCityInfrastructureStats(sf, null, 0.4);
    const bStats = computeCityInfrastructureStats(blr, null, 0.4);

    // Log real computed readiness scores for auditability
    console.log('[READINESS]', {
      delhi: dStats.readiness,
      sf: sStats.readiness,
      bengaluru: bStats.readiness,
    });

    for (const stats of [dStats, sStats, bStats]) {
      expect(stats.hexGrid.features.length).toBeGreaterThan(5);
      expect(stats.readiness.overall).toBeGreaterThanOrEqual(0);
      expect(stats.readiness.overall).toBeLessThanOrEqual(100);
      expect(stats.surfacePct.paved + stats.surfacePct.unpaved + stats.surfacePct.unknown).toBeCloseTo(100, 0);
      expect(stats.lightingPct.litYes + stats.lightingPct.litNo + stats.lightingPct.unknown).toBeCloseTo(100, 0);
    }

    // Reproducibility check
    const dStats2 = computeCityInfrastructureStats(delhi, null, 0.4);
    expect(dStats2.readiness.overall).toBe(dStats.readiness.overall);
  });

  it('handles empty arrays and null PM2.5 gracefully in computePersonalAnalytics', () => {
    const empty = computePersonalAnalytics([], []);
    expect(empty.tripCount).toBe(0);
    expect(empty.totalInhaledDoseUg).toBeNull();
    expect(empty.estimatedDoseAvoidedVsBaselineUg).toBeNull();
    expect(empty.avgSafetyScore).toBeNull();

    const sampleNullPm: SavedJourney = {
      ...buildSampleDemoTrips()[0]!,
      id: 'j_null',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      storageBackend: 'local_storage',
      snapshot: {
        ...buildSampleDemoTrips()[0]!.snapshot,
        avgPm25UgM3: null,
        totalInhaledDoseUg: null,
      },
    };
    const res = computePersonalAnalytics([sampleNullPm], []);
    expect(res.tripCount).toBe(1);
    expect(res.pm25TripCount).toBe(0);
    expect(res.totalInhaledDoseUg).toBeNull();
    expect(res.containsSampleData).toBe(true);
    expect(res.co2AvoidedVsCarGrams).toBeGreaterThan(0);
  });
});
