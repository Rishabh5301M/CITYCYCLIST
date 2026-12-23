import { describe, expect, it } from 'vitest';
import { BIKE_PHYSICS, DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import {
  compareEffortVsPollution,
  computeDataConfidence,
  computeIndiaNaqiPm25,
  computeMicroenvironmentAdjustment,
  computeMinuteVentilation,
  computeSegmentEffort,
  evaluateRouteEffort,
  evaluateRoutePollution,
  extractPollutionHotspots,
  scoreDepartureWindows,
  smoothElevationProfile,
} from '@/lib/engines';
import type { EnvHourlyPoint, RiderConfig, StationLookupResult } from '@/types/citycyclist';

describe('Module D — Elevation, Biomechanics & Cycling Effort', () => {
  it('smooths 200 m GLO-90 grid plateaus without distorting total net climb', () => {
    // Simulated GLO-90 stepped plateau: 50m -> 50m -> 50m -> 60m -> 60m -> 70m
    const rawSamples = [
      { distanceM: 0, rawEleM: 50 },
      { distanceM: 80, rawEleM: 50 },
      { distanceM: 160, rawEleM: 50 },
      { distanceM: 240, rawEleM: 60 },
      { distanceM: 320, rawEleM: 60 },
      { distanceM: 400, rawEleM: 60 },
      { distanceM: 480, rawEleM: 70 },
      { distanceM: 560, rawEleM: 70 },
    ];

    const { smoothed, smoothingApplied } = smoothElevationProfile(rawSamples, 200);
    expect(smoothingApplied).toBe(true);
    expect(smoothed.length).toBe(rawSamples.length);

    // Endpoints anchored closely so net climb stays 20 m
    const startEle = smoothed[0]?.smoothedEleM ?? 0;
    const endEle = smoothed[smoothed.length - 1]?.smoothedEleM ?? 0;
    expect(endEle - startEle).toBeCloseTo(20, 1);

    // Mid-plateau point is now interpolated smoothly rather than jumping abruptly
    const maxRawStepGrade = 10 / 80 * 100; // 12.5% jump on raw step
    const maxSmoothedGrade = Math.max(...smoothed.map((s) => Math.abs(s.gradePct)));
    expect(maxSmoothedGrade).toBeLessThan(maxRawStepGrade);
    // Raw values remain preserved for auditability
    expect(smoothed[3]?.rawEleM).toBe(60);
  });

  it('increases riderPowerWatts, veM3Min, and inhaledDoseUg on uphill climb vs flat ground', () => {
    const flatEffort = computeSegmentEffort(
      { distanceM: 1000, gradePct: 0, surface: 'asphalt' },
      DEFAULT_RIDER_CONFIG,
    );
    const climbEffort = computeSegmentEffort(
      { distanceM: 1000, gradePct: 6, surface: 'asphalt' },
      DEFAULT_RIDER_CONFIG,
    );

    expect(climbEffort.riderPowerWatts).toBeGreaterThan(flatEffort.riderPowerWatts);

    const flatPoll = evaluateRoutePollution({
      segments: [
        {
          distanceM: flatEffort.distanceM,
          durationS: flatEffort.durationS,
          riderPowerWatts: flatEffort.riderPowerWatts,
          highway: 'residential',
          baselinePm25UgM3: 50,
        },
      ],
    });

    const climbPoll = evaluateRoutePollution({
      segments: [
        {
          distanceM: climbEffort.distanceM,
          durationS: climbEffort.durationS,
          riderPowerWatts: climbEffort.riderPowerWatts,
          highway: 'residential',
          baselinePm25UgM3: 50,
        },
      ],
    });

    const flatVe = computeMinuteVentilation(flatEffort.riderPowerWatts).veM3Min;
    const climbVe = computeMinuteVentilation(climbEffort.riderPowerWatts).veM3Min;
    expect(climbVe).toBeGreaterThan(flatVe);
    expect(climbPoll.inhaledDoseUg!).toBeGreaterThan(flatPoll.inhaledDoseUg!);
  });

  it('raises P_aero in headwind and yields negative P_aero in strong tailwind (no sign inversion)', () => {
    const calm = computeSegmentEffort(
      { distanceM: 1000, gradePct: 0, headwindMps: 0, speedMps: 6 },
      DEFAULT_RIDER_CONFIG,
    );
    const headwind = computeSegmentEffort(
      { distanceM: 1000, gradePct: 0, headwindMps: 5, speedMps: 6 },
      DEFAULT_RIDER_CONFIG,
    );
    // Tailwind of 9 m/s > speed of 6 m/s => relAirSpeed = -3 m/s => negative aero drag!
    const strongTailwind = computeSegmentEffort(
      { distanceM: 1000, gradePct: 0, headwindMps: -9, speedMps: 6 },
      DEFAULT_RIDER_CONFIG,
    );

    expect(headwind.aeroWatts).toBeGreaterThan(calm.aeroWatts);
    expect(strongTailwind.aeroWatts).toBeLessThan(0);
    expect(strongTailwind.wheelPowerWatts).toBeLessThan(calm.wheelPowerWatts);
  });

  it('reduces riderPowerWatts and inhaledDoseUg with e-bike assist while tracking motorAssistWatts', () => {
    const hybridConfig: RiderConfig = {
      ...DEFAULT_RIDER_CONFIG,
      bikeType: 'hybrid',
      bikeMassKg: BIKE_PHYSICS.hybrid.defaultMassKg,
    };
    const ebikeConfig: RiderConfig = {
      ...DEFAULT_RIDER_CONFIG,
      bikeType: 'ebike',
      bikeMassKg: BIKE_PHYSICS.ebike.defaultMassKg,
      ebikeAssist: {
        enabled: true,
        maxAssistWatts: 250,
        maxAssistSpeedKmh: 25,
        batteryCapacityWh: 500,
        assistLevel: 'tour',
      },
    };

    const hybridEffort = computeSegmentEffort(
      { distanceM: 1000, gradePct: 5, speedMps: 5 },
      hybridConfig,
    );
    const ebikeEffort = computeSegmentEffort(
      { distanceM: 1000, gradePct: 5, speedMps: 5 },
      ebikeConfig,
    );

    expect(ebikeEffort.motorAssistWatts).toBeGreaterThan(0);
    expect(ebikeEffort.riderPowerWatts).toBeLessThan(hybridEffort.riderPowerWatts);

    const hybridDose = evaluateRoutePollution({
      segments: [
        {
          distanceM: 1000,
          durationS: hybridEffort.durationS,
          riderPowerWatts: hybridEffort.riderPowerWatts,
          highway: 'secondary',
          baselinePm25UgM3: 60,
        },
      ],
    }).inhaledDoseUg!;

    const ebikeDose = evaluateRoutePollution({
      segments: [
        {
          distanceM: 1000,
          durationS: ebikeEffort.durationS,
          riderPowerWatts: ebikeEffort.riderPowerWatts,
          highway: 'secondary',
          baselinePm25UgM3: 60,
        },
      ],
    }).inhaledDoseUg!;

    expect(ebikeDose).toBeLessThan(hybridDose);
  });

  it('computes effort summary and effort-vs-pollution trade-off deltas', () => {
    const effort = evaluateRouteEffort({
      elevationSamples: [
        { distanceM: 0, rawEleM: 10 },
        { distanceM: 250, rawEleM: 20 },
        { distanceM: 500, rawEleM: 35 },
      ],
      segmentInputs: [
        { distanceM: 250, gradePct: 4, surface: 'asphalt' },
        { distanceM: 250, gradePct: 6, surface: 'asphalt' },
      ],
      riderConfig: DEFAULT_RIDER_CONFIG,
      eleSource: 'open-meteo-glo90',
    });

    expect(effort.difficultyScore).toBeGreaterThanOrEqual(1);
    expect(effort.difficultyScore).toBeLessThanOrEqual(10);
    expect(effort.steepSegmentCount).toBe(1);

    const delta = compareEffortVsPollution(
      { distanceM: 5500, durationS: 1200, totalAscentM: 20, totalWorkKj: 110, inhaledDoseUg: 18 },
      { distanceM: 5000, durationS: 1050, totalAscentM: 40, totalWorkKj: 125, inhaledDoseUg: 30 },
    );
    expect(delta.distanceDeltaM).toBe(500);
    expect(delta.inhaledDoseDeltaPct).toBe(-40);
  });
});

describe('Module B — Hybrid Pollution, Dose & Departure Windows', () => {
  it('varies Layer 2 microenvironment multipliers between primary road and park cycleway and dampens in wind', () => {
    const primaryCalm = computeMicroenvironmentAdjustment({
      highway: 'primary',
      buildingDensityProxy: 0.8,
      windSpeedKmh: 3,
    });
    const parkCyclewayCalm = computeMicroenvironmentAdjustment({
      highway: 'cycleway',
      parkAdjacent: true,
      buildingDensityProxy: 0.1,
      windSpeedKmh: 3,
    });
    const primaryWindy = computeMicroenvironmentAdjustment({
      highway: 'primary',
      buildingDensityProxy: 0.8,
      windSpeedKmh: 28,
    });

    expect(primaryCalm.provenance).toBe('estimated');
    expect(parkCyclewayCalm.provenance).toBe('estimated');
    expect(primaryCalm.multiplier).toBeGreaterThan(1.1);
    expect(parkCyclewayCalm.multiplier).toBeLessThan(0.85);
    // Stronger wind pulls deviation closer to 1.0
    expect(Math.abs(primaryWindy.multiplier - 1)).toBeLessThan(
      Math.abs(primaryCalm.multiplier - 1),
    );
  });

  it('leaves Layer 3 calibration unapplied cleanly with zero NaN when OpenAQ is unavailable', () => {
    const unavailableStations: StationLookupResult = {
      status: 'unavailable',
      provenance: 'unknown',
      stations: [],
      reason: 'OPENAQ_API_KEY not configured.',
      meta: {
        provenance: 'unknown',
        source: 'OpenAQ v3',
        timestamp: new Date().toISOString(),
        freshnessSeconds: null,
      },
    };

    const result = evaluateRoutePollution({
      segments: [
        {
          distanceM: 1200,
          durationS: 240,
          riderPowerWatts: 130,
          highway: 'primary',
          roadName: 'Outer Ring Rd',
          baselinePm25UgM3: 120,
        },
      ],
      stationsResult: unavailableStations,
    });

    expect(result.calibration.calibrationApplied).toBe(false);
    expect(Number.isNaN(result.inhaledDoseUg)).toBe(false);
    expect(result.inhaledDoseUg).toBeGreaterThan(0);
    expect(result.uncertainty.high!).toBeGreaterThan(result.uncertainty.low!);
    expect(extractPollutionHotspots(result.segments, 3)).toHaveLength(1);
  });

  it('degrades gracefully to provenance "unknown" and lowers confidence when PM2.5 is null', () => {
    const result = evaluateRoutePollution({
      segments: [
        {
          distanceM: 800,
          durationS: 160,
          riderPowerWatts: 110,
          highway: 'residential',
          baselinePm25UgM3: null,
        },
      ],
    });

    expect(result.provenance).toBe('unknown');
    expect(result.inhaledDoseUg).toBeNull();
    expect(result.avgPm25UgM3).toBeNull();

    const confLive = computeDataConfidence({
      pm25Available: true,
      envStatus: 'live',
      openAqAvailable: true,
      eleSource: 'open-meteo-glo90',
    });
    const confMissing = computeDataConfidence({
      pm25Available: false,
      envStatus: 'unavailable',
      openAqAvailable: false,
      eleSource: 'unavailable',
    });

    expect(confMissing.score).toBeLessThan(confLive.score);
    expect(confMissing.breakdown.degraded).toBe(true);
  });

  it('maps Delhi-scale PM2.5 (~299 µg/m³) cleanly to CPCB Severe (401–500)', () => {
    const delhi = computeIndiaNaqiPm25(299, 'modelled');
    expect(delhi.category).toBe('Severe');
    expect(delhi.aqi).toBeGreaterThanOrEqual(401);
    expect(delhi.aqi).toBeLessThanOrEqual(500);
    expect(delhi.note).toContain('not an official 24-hr CPCB');

    const good = computeIndiaNaqiPm25(20, 'modelled');
    expect(good.category).toBe('Good');
    expect(good.aqi).toBeLessThanOrEqual(50);

    const unknown = computeIndiaNaqiPm25(null);
    expect(unknown.category).toBe('Unknown');
    expect(unknown.aqi).toBeNull();
  });

  it('scores and ranks departure windows with a clear recommended winner', () => {
    const baseHour = (hour: number, pm25: number, rainProb: number, tempC: number): EnvHourlyPoint => ({
      time: `2026-12-23T${String(hour).padStart(2, '0')}:00`,
      pm25UgM3: pm25,
      pm10: pm25 * 1.6,
      no2: 30,
      o3: 45,
      co: 500,
      usAqi: Math.round(pm25 * 2),
      europeanAqi: 50,
      dust: 10,
      temperatureC: tempC,
      apparentTemperatureC: tempC,
      relativeHumidityPct: 50,
      windSpeedKmh: 8,
      windDirectionDeg: 180,
      precipitationProbabilityPct: rainProb,
      precipitationMm: rainProb > 50 ? 2.5 : 0,
      uvIndex: hour >= 11 && hour <= 15 ? 7 : 2,
      visibilityM: 10000,
      weatherCode: 0,
    });

    const ranked = scoreDepartureWindows({
      hourly: [
        baseHour(7, 22, 0, 18), // Best: clean, cool, dry
        baseHour(13, 85, 10, 34), // Harsh: polluted, hot, high UV
        baseHour(18, 120, 70, 26), // Worst: peak pollution + rain
      ],
      routeDurationS: 1200,
      avgRiderPowerWatts: 120,
      tzLabel: 'UTC',
    });

    expect(ranked).toHaveLength(3);
    expect(ranked[0]?.isRecommended).toBe(true);
    expect(ranked[0]?.localLabel).toBe('07:00 UTC');
    expect(ranked[0]?.recommendationScore).toBeGreaterThan(ranked[2]?.recommendationScore ?? 0);
  });
});
