import { describe, expect, it } from 'vitest';
import {
  SAFETY_CAVEAT,
  analyzeRouteIntersections,
  classifyHeatStress,
  classifyWetRoadRisk,
  compareRouteThermal,
  computeSolarPosition,
  computeWindComponents,
  estimateEdgeShade,
  evaluateEdgeSafety,
  evaluateRouteSafety,
  evaluateRouteThermal,
  isSegmentHeatHotspot,
} from '@/lib/engines';
import {
  buildHazardReportPayload,
  findNearbyDuplicateHazard,
  isHazardActive,
  matchHazardsToEdge,
  pointToSegmentDistanceM,
} from '@/lib/persistence';
import type { HazardReport } from '@/types/citycyclist';

describe('Module C — Cycling Infrastructure, Safety & C4 Hazards', () => {
  it('scores lit separated cycleway higher than unlit primary road and widens gap at night', () => {
    const cycleway = {
      id: 'e_cw',
      highway: 'cycleway',
      cycleway: 'track',
      lit: true,
      surface: 'asphalt',
      maxspeedKph: 25,
      distanceM: 300,
    };
    const primary = {
      id: 'e_pr',
      highway: 'primary',
      cycleway: null,
      lit: false,
      surface: 'asphalt',
      maxspeedKph: 60,
      distanceM: 300,
    };

    const cwDay = evaluateEdgeSafety(cycleway, { isNightOrDusk: false });
    const prDay = evaluateEdgeSafety(primary, { isNightOrDusk: false });
    const cwNight = evaluateEdgeSafety(cycleway, { isNightOrDusk: true });
    const prNight = evaluateEdgeSafety(primary, { isNightOrDusk: true });

    expect(cwDay.score).toBeGreaterThan(prDay.score + 30);
    expect(cwNight.score - prNight.score).toBeGreaterThan(cwDay.score - prDay.score);
    expect(cwDay.caveat).toBe(SAFETY_CAVEAT);
    expect(cwDay.provenance).toBe('estimated');
  });

  it('keeps missing OSM tags neutral, populates unknownFields, and lowers completenessRatio', () => {
    const sparseEdge = {
      id: 'e_sparse',
      highway: 'tertiary',
      cycleway: null,
      lit: null,
      surface: null,
      maxspeedKph: null,
      distanceM: 200,
    };

    const res = evaluateEdgeSafety(sparseEdge, { isNightOrDusk: false });
    expect(res.completenessRatio).toBe(0);
    expect(res.unknownFields).toContain('cycleway');
    expect(res.unknownFields).toContain('lit');
    expect(res.unknownFields).toContain('surface');
    expect(res.unknownFields).toContain('maxspeed');
    expect(Number.isFinite(res.score)).toBe(true);
  });

  it('detects complex 5-way residential -> primary junction with no signal and sharp turn as high severity', () => {
    const intersections = analyzeRouteIntersections(
      [
        { id: 'n0', lat: 28.61, lon: 77.21, degree: 2, crossing: false, trafficSignals: false },
        { id: 'n1', lat: 28.612, lon: 77.21, degree: 5, crossing: false, trafficSignals: false },
        { id: 'n2', lat: 28.612, lon: 77.214, degree: 2, crossing: false, trafficSignals: false },
      ],
      [
        { highway: 'residential', cycleway: null, bearingDeg: 0 },
        { highway: 'primary', cycleway: null, bearingDeg: 78 },
      ],
    );

    expect(intersections).toHaveLength(1);
    const junc = intersections[0]!;
    expect(junc.severity).toBe('high');
    expect(junc.reasons.some((r) => r.includes('5-way'))).toBe(true);
    expect(junc.reasons.some((r) => r.includes('primary'))).toBe(true);
    expect(junc.reasons.some((r) => r.includes('No mapped crossing or signal'))).toBe(true);
    expect(junc.reasons.some((r) => r.includes('Sharp right turn'))).toBe(true);
  });

  it('ignores expired C4 reports, penalizes active nearby reports, and detects duplicates within 30 m', () => {
    const nowMs = Date.now();
    const activePayload = buildHazardReportPayload(
      {
        cityId: 'delhi',
        type: 'waterlogging',
        severity: 'high',
        title: 'Waterlogged underpass',
        description: 'Standing water after rain.',
        lat: 28.613,
        lng: 77.22,
        ttlPreset: '24h',
        affectsRouting: true,
      },
      { nowMs },
    );

    const activeReport: HazardReport = {
      ...activePayload,
      id: 'haz_active',
      reportedAt: new Date(nowMs).toISOString(),
      updatedAt: new Date(nowMs).toISOString(),
    };

    const expiredReport: HazardReport = {
      ...activeReport,
      id: 'haz_expired',
      expiresAt: new Date(nowMs - 60_000).toISOString(),
    };

    expect(isHazardActive(activeReport, nowMs)).toBe(true);
    expect(isHazardActive(expiredReport, nowMs)).toBe(false);

    // Edge runs straight across (28.613, 77.219) -> (28.613, 77.221), distance ~0 m to active report
    const edgeBase = {
      id: 'e_haz',
      highway: 'residential',
      surface: 'asphalt',
      lit: true,
      maxspeedKph: 30,
      distanceM: 200,
      fromLat: 28.613,
      fromLon: 77.219,
      toLat: 28.613,
      toLon: 77.221,
    };

    expect(
      pointToSegmentDistanceM(
        { lat: 28.613, lon: 77.22 },
        { lat: edgeBase.fromLat, lon: edgeBase.fromLon },
        { lat: edgeBase.toLat, lon: edgeBase.toLon },
      ),
    ).toBeLessThan(1);

    const matched = matchHazardsToEdge(
      { lat: edgeBase.fromLat, lon: edgeBase.fromLon },
      { lat: edgeBase.toLat, lon: edgeBase.toLon },
      [activeReport, expiredReport],
      25,
      nowMs,
    );
    expect(matched.map((m) => m.id)).toEqual(['haz_active']);

    const cleanScore = evaluateEdgeSafety(edgeBase, {
      isNightOrDusk: false,
      activeHazards: [expiredReport],
    });
    const penalizedScore = evaluateEdgeSafety(edgeBase, {
      isNightOrDusk: false,
      activeHazards: [activeReport, expiredReport],
    });

    expect(cleanScore.matchedHazardIds).toHaveLength(0);
    expect(penalizedScore.matchedHazardIds).toEqual(['haz_active']);
    expect(penalizedScore.score).toBeLessThan(cleanScore.score);

    // Duplicate detector catches same type within 30 m (~11 m offset)
    const dup = findNearbyDuplicateHazard(
      { cityId: 'delhi', type: 'waterlogging', lat: 28.6131, lng: 77.22 },
      [activeReport],
      30,
      nowMs,
    );
    expect(dup?.id).toBe('haz_active');

    const routeSafety = evaluateRouteSafety({
      edges: [edgeBase],
      context: { isNightOrDusk: false, activeHazards: [activeReport] },
    });
    expect(routeSafety.matchedHazardCount).toBe(1);
  });
});

describe('Module E — NOAA Solar Position, Wind, Shade & Thermal Comfort', () => {
  it('computes accurate Delhi winter solstice midday and midnight solar positions', () => {
    // Delhi Dec 23, 2026 ~12:15 PM IST = 06:45 UTC
    const middayUtc = Date.UTC(2026, 11, 23, 6, 45, 0);
    const midday = computeSolarPosition(28.6129, 77.2295, middayUtc);
    // Dec 23 solar noon altitude in Delhi is ~38° (south ~180° azimuth)
    expect(midday.altitudeDeg).toBeGreaterThan(35);
    expect(midday.altitudeDeg).toBeLessThan(45);
    expect(midday.azimuthDeg).toBeGreaterThan(165);
    expect(midday.azimuthDeg).toBeLessThan(195);
    expect(midday.isNight).toBe(false);

    // Delhi Dec 23, 2026 ~00:00 IST = Dec 22 18:30 UTC
    const midnightUtc = Date.UTC(2026, 11, 22, 18, 30, 0);
    const midnight = computeSolarPosition(28.6129, 77.2295, midnightUtc);
    expect(midnight.altitudeDeg).toBeLessThan(0);
    expect(midnight.isNight).toBe(true);
    expect(midnight.isNightOrDusk).toBe(true);

    const nightShade = estimateEdgeShade({
      solar: midnight,
      roadBearingDeg: 90,
      buildingDensityProxy: 0.2,
    });
    expect(nightShade.shadeFraction).toBe(1);
    expect(nightShade.isNight).toBe(true);
  });

  it('projects meteorological wind vectors accurately (headwind, tailwind, crosswind)', () => {
    const northHead = computeWindComponents(0, 10, 0);
    expect(northHead.headwindMps).toBeCloseTo(10, 1);
    expect(northHead.crosswindMps).toBeCloseTo(0, 1);
    expect(northHead.label).toBe('Headwind');

    const southTail = computeWindComponents(0, 10, 180);
    expect(southTail.headwindMps).toBeCloseTo(-10, 1);
    expect(southTail.label).toBe('Tailwind');

    const eastCross = computeWindComponents(0, 10, 90);
    expect(Math.abs(eastCross.headwindMps)).toBeLessThan(0.1);
    expect(Math.abs(eastCross.crosswindMps)).toBeCloseTo(10, 1);
    expect(eastCross.label).toBe('Crosswind');
  });

  it('escalates wet-road risk on cobblestone in rain vs dry asphalt', () => {
    const dryAsphalt = classifyWetRoadRisk({
      precipitationMm: 0,
      precipitationProbabilityPct: 10,
      surface: 'asphalt',
    });
    const wetAsphalt = classifyWetRoadRisk({
      precipitationMm: 0.8,
      precipitationProbabilityPct: 80,
      surface: 'asphalt',
    });
    const wetCobble = classifyWetRoadRisk({
      precipitationMm: 0.8,
      precipitationProbabilityPct: 80,
      surface: 'cobblestone',
    });

    expect(dryAsphalt).toBe('low');
    expect(wetAsphalt).toBe('moderate');
    expect(wetCobble).toBe('high');

    // Missing / NaN precipitation must return 'unknown', NEVER 'low'
    expect(
      classifyWetRoadRisk({
        precipitationMm: null,
        precipitationProbabilityPct: null,
        surface: 'asphalt',
      }),
    ).toBe('unknown');
    expect(
      classifyWetRoadRisk({
        precipitationMm: Number.NaN,
        precipitationProbabilityPct: undefined,
        surface: 'asphalt',
      }),
    ).toBe('unknown');
  });

  it('classifies heat stress thresholds accurately and returns Unknown for null/undefined/NaN', () => {
    expect(classifyHeatStress(40).level).toBe('Extreme');
    expect(classifyHeatStress(34).level).toBe('Caution');
    expect(classifyHeatStress(28).level).toBe('Moderate');
    expect(classifyHeatStress(20).level).toBe('Low');

    expect(classifyHeatStress(null).level).toBe('Unknown');
    expect(classifyHeatStress(undefined).level).toBe('Unknown');
    expect(classifyHeatStress(Number.NaN).level).toBe('Unknown');
  });

  it('flags unshaded arterial heat hotspots while sparing shaded park cycleways', () => {
    expect(
      isSegmentHeatHotspot({
        apparentTemperatureC: 36,
        shadeFraction: 0.15,
        highway: 'primary',
      }),
    ).toBe(true);

    expect(
      isSegmentHeatHotspot({
        apparentTemperatureC: 36,
        shadeFraction: 0.65,
        highway: 'cycleway',
      }),
    ).toBe(false);

    const hourly = [
      {
        time: '2026-12-23T07:00',
        pm25UgM3: 40,
        pm10: 60,
        no2: 20,
        o3: 30,
        co: 400,
        usAqi: 100,
        europeanAqi: 40,
        dust: 5,
        temperatureC: 32,
        apparentTemperatureC: 35,
        relativeHumidityPct: 55,
        windSpeedKmh: 12,
        windDirectionDeg: 0,
        precipitationProbabilityPct: 10,
        precipitationMm: 0,
        uvIndex: 8,
        visibilityM: 8000,
        weatherCode: 0,
      },
    ];

    const arterialRoute = evaluateRouteThermal({
      segments: [
        {
          segmentId: 's1',
          distanceM: 1000,
          durationS: 200,
          lat: 28.61,
          lon: 77.22,
          roadBearingDeg: 0,
          highway: 'primary',
          buildingDensityProxy: 0.1,
        },
      ],
      hourly,
      departureMs: Date.UTC(2026, 11, 23, 7, 0, 0),
    });

    const parkRoute = evaluateRouteThermal({
      segments: [
        {
          segmentId: 's2',
          distanceM: 1000,
          durationS: 200,
          lat: 28.61,
          lon: 77.22,
          roadBearingDeg: 0,
          highway: 'cycleway',
          parkAdjacent: true,
          buildingDensityProxy: 0.4,
        },
      ],
      hourly,
      departureMs: Date.UTC(2026, 11, 23, 7, 0, 0),
    });

    const delta = compareRouteThermal(parkRoute, arterialRoute);
    expect(delta.shadeDeltaPct).toBeGreaterThan(25);
    expect(arterialRoute.alerts.some((a) => a.type === 'heat_stress')).toBe(true);
  });
});
