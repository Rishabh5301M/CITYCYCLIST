import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import {
  POI_GROUPS,
  filterPois,
  getSpatialFilterRadiusM,
  interpolateRouteReplayPoint,
  type PoiGroupId,
} from '@/lib/planner/poi-filter';
import { buildIndexedRoutingGraph, computeRoutingSuite } from '@/lib/routing';
import type { CityGraphFixture, EnvCacheSnapshot, POIItem } from '@/types/citycyclist';

function loadDelhi(): { fixture: CityGraphFixture; env: EnvCacheSnapshot } {
  const fixture = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'cities', 'delhi.json'), 'utf8'),
  ) as CityGraphFixture;
  const env = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'env-cache', 'delhi.json'), 'utf8'),
  ) as EnvCacheSnapshot;
  return { fixture, env };
}

describe('Module F — POI Spatial Filter & Replay Interpolator', () => {
  it('defines all 7 Module F groups and computes dynamic 5-min cycling radius', () => {
    expect(POI_GROUPS).toHaveLength(7);
    expect(getSpatialFilterRadiusM('500m')).toBe(500);
    expect(getSpatialFilterRadiusM('1km')).toBe(1000);
    expect(getSpatialFilterRadiusM('along_route')).toBe(100);
    expect(getSpatialFilterRadiusM('5min', 18)).toBe(1500); // 5 m/s * 300s
    expect(getSpatialFilterRadiusM('5min', 24)).toBe(2000);
  });

  it('filters real delhi.json POIs across all 4 spatial filters cleanly', () => {
    const { fixture } = loadDelhi();
    const allGroups = new Set<PoiGroupId>(POI_GROUPS.map((g) => g.id));
    const center = [77.2195, 28.6129] as const;

    const r500 = filterPois({
      pois: fixture.pois,
      activeGroups: allGroups,
      spatialFilter: '500m',
      referenceCenter: center,
    });
    const r1km = filterPois({
      pois: fixture.pois,
      activeGroups: allGroups,
      spatialFilter: '1km',
      referenceCenter: center,
    });
    const r5min = filterPois({
      pois: fixture.pois,
      activeGroups: allGroups,
      spatialFilter: '5min',
      referenceCenter: center,
      cruiseSpeedKmh: 20,
    });

    expect(r1km.items.length).toBeGreaterThanOrEqual(r500.items.length);
    expect(r5min.items.length).toBeGreaterThanOrEqual(r1km.items.length);
    expect(r1km.countsByGroup.transport).toBeGreaterThan(0);

    // Along route (<= 100 m) with synthetic line hitting first real Delhi POI directly
    const target = fixture.pois[0]!;
    const along = filterPois({
      pois: fixture.pois,
      activeGroups: new Set<PoiGroupId>(['transport']),
      spatialFilter: 'along_route',
      routeCoordinates: [
        [target.lng - 0.002, target.lat],
        [target.lng + 0.002, target.lat],
      ],
      referenceCenter: center,
    });
    expect(along.items.some((p) => p.id === target.id)).toBe(true);
    expect(along.items.every((p) => p.computedDistanceM <= 100)).toBe(true);
  });

  it('interpolates replay coordinates and cumulative dose monotonically across a real Delhi route', () => {
    const { fixture, env } = loadDelhi();
    const graph = buildIndexedRoutingGraph(fixture);
    const suite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    const alt = suite.alternatives[0]!;
    const p0 = interpolateRouteReplayPoint(alt, 0)!;
    const pMid = interpolateRouteReplayPoint(alt, 0.5)!;
    const pEnd = interpolateRouteReplayPoint(alt, 1)!;

    expect(p0.distanceM).toBe(0);
    expect(pMid.distanceM).toBeGreaterThan(0);
    expect(pEnd.distanceM).toBeCloseTo(alt.effortSummary.totalDistanceM, -1);
    expect(pEnd.cumulativeDoseUg ?? 0).toBeGreaterThanOrEqual(pMid.cumulativeDoseUg ?? 0);

    // Ensure dummy empty array returns cleanly
    const mockPois: POIItem[] = [];
    const emptyRes = filterPois({
      pois: mockPois,
      activeGroups: new Set(['support']),
      spatialFilter: '1km',
      referenceCenter: [0, 0],
    });
    expect(emptyRes.items).toHaveLength(0);
  });
});
