import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  cityGraphFixtureSchema,
  cityIdSchema,
  envCacheSnapshotSchema,
  environmentQuerySchema,
  toCityGraph,
} from '@/lib/data/city-graph';
import { lookupOpenAqStations } from '@/lib/data/stations-service';
import type { CityGraphFixture, CityId } from '@/types/citycyclist';

const CITIES: CityId[] = ['delhi', 'san-francisco', 'bengaluru'];

describe('CityCyclist Data Pipeline & API Validation', () => {
  it('validates cityId and environment API query parameters strictly', () => {
    expect(cityIdSchema.safeParse('delhi').success).toBe(true);
    expect(cityIdSchema.safeParse('san-francisco').success).toBe(true);
    expect(cityIdSchema.safeParse('bengaluru').success).toBe(true);
    expect(cityIdSchema.safeParse('atlantis').success).toBe(false);

    expect(
      environmentQuerySchema.safeParse({ lat: '28.6139', lon: '77.2090', hours: '24' }).success,
    ).toBe(true);
    expect(
      environmentQuerySchema.safeParse({ lat: '120', lon: '77.2090', hours: '24' }).success,
    ).toBe(false);
    expect(
      environmentQuerySchema.safeParse({ lat: '28.6139', lon: '77.2090', hours: '200' }).success,
    ).toBe(false);
  });

  it('returns explicit unavailable status when OPENAQ_API_KEY is missing', async () => {
    const result = await lookupOpenAqStations({
      lat: 28.6139,
      lon: 77.209,
      radiusKm: 15,
      apiKeyOverride: '',
    });

    expect(result.status).toBe('unavailable');
    expect(result.provenance).toBe('unknown');
    expect(result.stations).toEqual([]);
    expect(result.reason).toContain('OPENAQ_API_KEY');
  });

  it('validates schema and non-zero connectivity for any generated city fixtures', () => {
    const fixturesDir = path.join(process.cwd(), 'public', 'data', 'cities');
    const foundCities = CITIES.filter((c) => existsSync(path.join(fixturesDir, `${c}.json`)));

    for (const cityId of foundCities) {
      const raw = JSON.parse(readFileSync(path.join(fixturesDir, `${cityId}.json`), 'utf8'));
      const parsed = cityGraphFixtureSchema.safeParse(raw);
      expect(parsed.success, `Schema failed for ${cityId}`).toBe(true);
      if (!parsed.success) continue;

      const fixture = parsed.data as CityGraphFixture;
      expect(fixture.nodes.length).toBeGreaterThan(0);
      expect(fixture.edges.length).toBeGreaterThan(0);
      expect(fixture.meta.nodeCount).toBe(fixture.nodes.length);
      expect(fixture.meta.edgeCount).toBe(fixture.edges.length);
      expect(fixture.meta.connectedComponents.largestComponentRatio).toBeGreaterThan(0.5);
      expect(fixture.meta.attribution).toContain('OpenStreetMap');

      // Verify clean conversion to Prompt 0 CityGraph interface
      const fullGraph = toCityGraph(fixture);
      expect(Object.keys(fullGraph.nodes).length).toBe(fixture.nodes.length);
      expect(Object.keys(fullGraph.edges).length).toBeGreaterThan(0);
    }
  });

  it('validates schema for any generated env-cache snapshots', () => {
    const envDir = path.join(process.cwd(), 'public', 'data', 'env-cache');
    for (const cityId of CITIES) {
      const fp = path.join(envDir, `${cityId}.json`);
      if (!existsSync(fp)) continue;
      const raw = JSON.parse(readFileSync(fp, 'utf8'));
      const parsed = envCacheSnapshotSchema.safeParse(raw);
      expect(parsed.success, `Env cache schema failed for ${cityId}`).toBe(true);
      if (parsed.success) {
        expect(parsed.data.provenance).toBe('cached');
        expect(parsed.data.hourly.length).toBeGreaterThan(0);
      }
    }
  });
});
