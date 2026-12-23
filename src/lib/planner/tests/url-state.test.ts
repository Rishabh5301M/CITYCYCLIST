import { describe, expect, it } from 'vitest';
import {
  getDefaultPlannerState,
  parsePlannerSearchParams,
  serializePlannerStateToQuery,
} from '@/lib/planner/url-state';

describe('Planner URL State Serializer', () => {
  it('round-trips full planner state cleanly including waypoints, weights, and avoid flags', () => {
    const state = {
      ...getDefaultPlannerState('san-francisco'),
      preset: false,
      from: { lat: 37.7955, lon: -122.3937, label: 'Ferry Building' },
      to: { lat: 37.7763, lon: -122.4328, label: 'Alamo Square' },
      wp: [{ lat: 37.7812, lon: -122.4111, label: 'Civic Center' }],
      mode: 'loop' as const,
      loopKm: 7.5,
      heading: 'E' as const,
      profile: 'cleanest' as const,
      weights: {
        speed: 0.1,
        cleanAir: 0.55,
        safety: 0.15,
        lowClimbing: 0.1,
        surfaceQuality: 0.04,
        trafficAvoidance: 0.04,
        shade: 0.02,
      },
      depHourOffset: 5,
      bike: 'ebike' as const,
      rider: 'commuter' as const,
      pace: 1.15,
      avoidUnpaved: true,
      avoidSteep: true,
      avoidNoCycleway: false,
      avoidStairs: true,
      maxGrade: 6,
      selectedRouteId: 'rt_cleanest_1',
    };

    const query = serializePlannerStateToQuery(state);
    const restored = parsePlannerSearchParams(new URLSearchParams(query));

    expect(restored.city).toBe('san-francisco');
    expect(restored.from.label).toBe('Ferry Building');
    expect(restored.to.label).toBe('Alamo Square');
    expect(restored.wp).toHaveLength(1);
    expect(restored.wp[0]?.label).toBe('Civic Center');
    expect(restored.mode).toBe('loop');
    expect(restored.loopKm).toBe(7.5);
    expect(restored.heading).toBe('E');
    expect(restored.profile).toBe('cleanest');
    expect(restored.weights.cleanAir).toBeCloseTo(0.55, 2);
    expect(restored.depHourOffset).toBe(5);
    expect(restored.bike).toBe('ebike');
    expect(restored.pace).toBeCloseTo(1.15, 2);
    expect(restored.avoidUnpaved).toBe(true);
    expect(restored.avoidSteep).toBe(true);
    expect(restored.avoidStairs).toBe(true);
    expect(restored.maxGrade).toBe(6);
    expect(restored.selectedRouteId).toBe('rt_cleanest_1');
  });

  it('falls back safely when query parameters are malformed or out of bounds', () => {
    const weird = new URLSearchParams(
      'city=mars&mode=teleporter&loopKm=999&from=bad,coord&to=999,999,Bad&w=1,2,3&bike=unicycle&dep=-5&pace=10&maxGrade=90',
    );
    const restored = parsePlannerSearchParams(weird);

    expect(restored.city).toBe('delhi');
    expect(restored.mode).toBe('point');
    expect(restored.loopKm).toBe(15);
    expect(restored.from.lat).toBeCloseTo(28.6315, 3);
    expect(restored.to.lat).toBeCloseTo(28.6129, 3);
    expect(restored.bike).toBe('hybrid');
    expect(restored.depHourOffset).toBe(0);
    expect(restored.pace).toBe(1.35);
    expect(restored.maxGrade).toBe(15);
  });
});
