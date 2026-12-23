/**
 * CityCyclist — Module D: Elevation, Biomechanics & Cycling Effort Engine
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Safe for Web Workers, Next.js Route Handlers, and Vitest unit tests.
 */

import { BIKE_PHYSICS, PHYSICS_CONSTANTS } from '@/lib/constants';
import { createSourceMeta } from '@/lib/utils';
import type {
  ClimbDifficultyLabel,
  EffortVsPollutionDelta,
  ElevationSampleInput,
  RiderConfig,
  RouteEffortSummary,
  SegmentEffortInput,
  SegmentEffortMetrics,
  SmoothedElevationSample,
} from '@/types/citycyclist';

const HUMAN_GROSS_EFFICIENCY = 0.22; // ~22% gross cycling efficiency (Prompt 2 D2)

const EBIKE_ASSIST_SHARES = {
  eco: 0.35,
  tour: 0.5,
  sport: 0.65,
  turbo: 0.78,
} as const;

const SURFACE_CRR_MULTIPLIER: Record<string, number> = {
  asphalt: 1.0,
  paved: 1.0,
  concrete: 1.05,
  paving_stones: 1.35,
  sett: 1.5,
  compacted: 1.45,
  fine_gravel: 1.6,
  gravel: 1.85,
  pebblestone: 1.9,
  cobblestone: 2.05,
  dirt: 2.25,
  earth: 2.25,
  ground: 2.2,
  unpaved: 2.3,
  grass: 2.5,
  sand: 3.1,
};

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function round(value: number, digits = 2): number {
  const f = 10 ** digits;
  return Math.round(value * f) / f;
}

export function getSurfaceCrrMultiplier(surface: string | null | undefined): number {
  if (!surface) return 1.0;
  const clean = surface.toLowerCase().trim();
  const direct = SURFACE_CRR_MULTIPLIER[clean];
  if (direct !== undefined) return direct;
  if (clean.includes('concrete')) return 1.05;
  if (clean.includes('gravel')) return 1.85;
  if (clean.includes('cobble')) return 2.05;
  if (clean.includes('unpaved') || clean.includes('dirt')) return 2.3;
  return 1.1; // unknown fallback kept conservative near paved urban street
}

/* -------------------------------------------------------------------------- */
/*  Elevation Smoothing (mitigates Open-Meteo GLO-90 200 m grid plateaus)     */
/* -------------------------------------------------------------------------- */

/**
 * Applies a triangular distance-weighted rolling smoothing pass over route
 * elevation samples while preserving raw values for full auditability.
 * Endpoints retain strong anchor weight so net elevation change is not distorted.
 */
export function smoothElevationProfile(
  samples: ElevationSampleInput[],
  windowHalfWidthM = 220,
): { smoothed: SmoothedElevationSample[]; smoothingApplied: boolean } {
  if (samples.length === 0) {
    return { smoothed: [], smoothingApplied: false };
  }

  const validCount = samples.filter(
    (s) => s.rawEleM !== null && Number.isFinite(s.rawEleM),
  ).length;
  if (validCount < 2 || windowHalfWidthM <= 0) {
    return {
      smoothed: samples.map((s) => ({
        distanceM: s.distanceM,
        rawEleM: s.rawEleM,
        smoothedEleM: s.rawEleM,
        gradePct: 0,
      })),
      smoothingApplied: false,
    };
  }

  const firstSample = samples[0];
  const lastSample = samples[samples.length - 1];
  const firstValid = samples.find((s) => s.rawEleM !== null && Number.isFinite(s.rawEleM));
  const lastValid = [...samples]
    .reverse()
    .find((s) => s.rawEleM !== null && Number.isFinite(s.rawEleM));

  const smoothedEles: Array<number | null> = samples.map((target, idx) => {
    // Anchor endpoints closely to preserve true net start->end climb
    if (
      (idx === 0 && target.rawEleM !== null) ||
      (idx === samples.length - 1 && target.rawEleM !== null)
    ) {
      return round(target.rawEleM, 2);
    }

    let weightedSum = 0;
    let weightTotal = 0;

    for (let j = 0; j < samples.length; j++) {
      const candidate = samples[j];
      if (!candidate || candidate.rawEleM === null || !Number.isFinite(candidate.rawEleM)) {
        continue;
      }
      const dist = Math.abs(candidate.distanceM - target.distanceM);
      if (dist > windowHalfWidthM) continue;
      // Triangular kernel: 1.0 at center, tapering linearly to 0 at edge
      const w = 1 - dist / (windowHalfWidthM * 1.05);
      if (w > 0) {
        weightedSum += candidate.rawEleM * w;
        weightTotal += w;
      }
    }

    if (weightTotal > 0) {
      return round(weightedSum / weightTotal, 2);
    }

    // Fallback linear interpolation if isolated gap
    if (
      firstSample &&
      lastSample &&
      firstValid?.rawEleM !== null &&
      firstValid?.rawEleM !== undefined &&
      lastValid?.rawEleM !== null &&
      lastValid?.rawEleM !== undefined
    ) {
      const span = Math.max(1, lastValid.distanceM - firstValid.distanceM);
      const t = clamp((target.distanceM - firstValid.distanceM) / span, 0, 1);
      return round(firstValid.rawEleM + (lastValid.rawEleM - firstValid.rawEleM) * t, 2);
    }
    return null;
  });

  const smoothed: SmoothedElevationSample[] = samples.map((sample, i) => {
    const currEle = smoothedEles[i] ?? null;
    const prevSample = i > 0 ? samples[i - 1] : undefined;
    const prevEle = i > 0 ? (smoothedEles[i - 1] ?? null) : null;
    let gradePct = 0;

    if (prevSample && prevEle !== null && currEle !== null) {
      const dDist = sample.distanceM - prevSample.distanceM;
      if (dDist > 1) {
        gradePct = clamp(((currEle - prevEle) / dDist) * 100, -25, 25);
      }
    }

    return {
      distanceM: round(sample.distanceM, 1),
      rawEleM: sample.rawEleM,
      smoothedEleM: currEle,
      gradePct: round(gradePct, 2),
    };
  });

  return { smoothed, smoothingApplied: true };
}

/* -------------------------------------------------------------------------- */
/*  D1 Helper: Steepest 100 m Sliding Window & Climb Difficulty Label         */
/* -------------------------------------------------------------------------- */

export function computeSteepestWindowGradePct(
  profile: SmoothedElevationSample[],
  windowLengthM = 100,
): number {
  if (profile.length < 2) return 0;
  let maxGrade = 0;

  for (let i = 0; i < profile.length; i++) {
    const start = profile[i];
    if (!start || start.smoothedEleM === null) continue;
    for (let j = i + 1; j < profile.length; j++) {
      const end = profile[j];
      if (!end || end.smoothedEleM === null) continue;
      const dist = end.distanceM - start.distanceM;
      if (dist >= windowLengthM) {
        const grade = ((end.smoothedEleM - start.smoothedEleM) / dist) * 100;
        if (grade > maxGrade) maxGrade = grade;
        break;
      }
    }
  }

  return round(clamp(maxGrade, 0, 30), 2);
}

export function classifyClimbDifficulty(
  totalAscentM: number,
  steepest100mGradePct: number,
): ClimbDifficultyLabel {
  const index = totalAscentM * 0.4 + steepest100mGradePct * 9;
  if (index < 35) return 'Easy';
  if (index < 75) return 'Moderate';
  if (index < 120) return 'Challenging';
  if (index < 175) return 'Steep';
  return 'Extreme';
}

/* -------------------------------------------------------------------------- */
/*  D2 Physics Speed & Power Model                                            */
/* -------------------------------------------------------------------------- */

/**
 * Estimates realistic cycling speed (m/s) given grade, rider config, headwind,
 * and road surface so steep climbs slow the cyclist realistically.
 */
export function estimateSegmentSpeedMps(
  gradePct: number,
  riderConfig: RiderConfig,
  headwindMps = 0,
  surface?: string | null,
): number {
  const baseSpeedMps = Math.max(2.5, riderConfig.targetCruiseSpeedKmh / 3.6);
  const surfaceMult = getSurfaceCrrMultiplier(surface);

  let speedFactor = 1.0;

  if (gradePct > 0) {
    // Realistic aerobic slowdown on climbs; e-bikes maintain higher climbing speed
    const isEbike = riderConfig.bikeType === 'ebike' && (riderConfig.ebikeAssist?.enabled ?? true);
    const climbSlope = isEbike ? 0.055 : 0.11;
    speedFactor *= 1 / (1 + gradePct * climbSlope);
  } else if (gradePct < 0) {
    // Modest gravity boost on descents, tempered by urban braking comfort
    speedFactor *= clamp(1 + Math.abs(gradePct) * 0.045, 1.0, 1.45);
  }

  // Headwind slows rider slightly; tailwind assists gently
  speedFactor *= clamp(1 - headwindMps * 0.025, 0.68, 1.2);

  // Rough surface reduces cruise speed
  if (surfaceMult > 1.2) {
    speedFactor *= clamp(1 - (surfaceMult - 1.0) * 0.14, 0.65, 1.0);
  }

  const rawSpeed = baseSpeedMps * speedFactor;
  // Min ~1.6 m/s (5.8 km/h granny gear/walk); max ~11.5 m/s (41.4 km/h urban cap)
  return round(clamp(rawSpeed, 1.6, 11.5), 3);
}

/**
 * Computes exact physical wheel power, motor assist watts, and rider watts for
 * a single route segment using:
 *   P_wheel = P_gravity + P_rolling + P_aero + P_accel
 *
 * Sign convention for P_aero:
 *   v_rel = v + v_headwind
 *   P_aero = 0.5 * rho * CdA * v_rel * Math.abs(v_rel) * v
 * When a strong tailwind makes v_rel < 0, P_aero becomes negative (never falsely positive).
 */
export function computeSegmentEffort(
  input: SegmentEffortInput,
  riderConfig: RiderConfig,
): SegmentEffortMetrics {
  const physics = BIKE_PHYSICS[riderConfig.bikeType];
  const totalMassKg = Math.max(40, riderConfig.riderMassKg + riderConfig.bikeMassKg);
  const g = PHYSICS_CONSTANTS.gravityMps2;
  const rho = PHYSICS_CONSTANTS.airDensityKgM3;
  const crr = physics.crrAsphalt * getSurfaceCrrMultiplier(input.surface);
  const cda = physics.cdaM2;
  const headwindMps = input.headwindMps ?? 0;

  const gradeDecimal = clamp(input.gradePct, -25, 25) / 100;
  const theta = Math.atan(gradeDecimal);

  const speedMps =
    input.speedMps !== undefined && Number.isFinite(input.speedMps)
      ? clamp(input.speedMps, 1.0, 15)
      : input.isDismount
        ? 1.25 // ~4.5 km/h walking speed while dismounted
        : estimateSegmentSpeedMps(input.gradePct, riderConfig, headwindMps, input.surface);

  const distanceM = Math.max(0, input.distanceM);
  const durationS = distanceM > 0 ? distanceM / speedMps : 0;

  // Component powers at the wheel (Watts)
  const gravityWatts = totalMassKg * g * speedMps * Math.sin(theta);
  const rollingWatts = crr * totalMassKg * g * speedMps * Math.cos(theta);
  const relAirSpeed = speedMps + headwindMps;
  const aeroWatts = 0.5 * rho * cda * relAirSpeed * Math.abs(relAirSpeed) * speedMps;
  const accelWatts =
    input.stopRestart && durationS > 0 ? (0.5 * totalMassKg * speedMps * speedMps) / durationS : 0;

  const wheelPowerWatts = gravityWatts + rollingWatts + aeroWatts + accelWatts;

  // Positive wheel demand divided by drivetrain efficiency gives gross mechanical demand
  const totalDemandWatts =
    wheelPowerWatts > 0 ? wheelPowerWatts / physics.drivetrainEfficiency : 0;

  // Separate e-bike pedal assist watts vs human rider watts
  let motorAssistWatts = 0;
  const assistConfig = riderConfig.ebikeAssist;
  const isEbike =
    !input.isDismount && riderConfig.bikeType === 'ebike' && (assistConfig?.enabled ?? true);

  if (isEbike && totalDemandWatts > 0) {
    const level = assistConfig?.assistLevel ?? 'tour';
    const share = EBIKE_ASSIST_SHARES[level];
    const maxAssistWatts = assistConfig?.maxAssistWatts ?? 250;
    const maxAssistSpeedMps = (assistConfig?.maxAssistSpeedKmh ?? 25) / 3.6;

    // Linear assist taper past pedelec legal cutoff speed
    const speedCutoffFactor =
      speedMps <= maxAssistSpeedMps ? 1 : clamp(1 - (speedMps - maxAssistSpeedMps) / 1.5, 0, 1);
    motorAssistWatts = Math.min(maxAssistWatts, totalDemandWatts * share * speedCutoffFactor);
  }

  // Clamp downhill coasting rider power to >= 0
  const riderPowerWatts = Math.max(0, totalDemandWatts - motorAssistWatts);

  const riderWorkKj = (riderPowerWatts * durationS) / 1000;
  const motorAssistKj = (motorAssistWatts * durationS) / 1000;
  const energyKcal =
    durationS > 0
      ? (riderPowerWatts * durationS) /
        (HUMAN_GROSS_EFFICIENCY * PHYSICS_CONSTANTS.joulesPerKcal)
      : 0;

  return {
    segmentId: input.segmentId ?? 'seg',
    distanceM: round(distanceM, 1),
    durationS: round(durationS, 2),
    speedMps: round(speedMps, 3),
    gradePct: round(input.gradePct, 2),
    headwindMps: round(headwindMps, 2),
    gravityWatts: round(gravityWatts, 1),
    rollingWatts: round(rollingWatts, 1),
    aeroWatts: round(aeroWatts, 1),
    accelWatts: round(accelWatts, 1),
    wheelPowerWatts: round(wheelPowerWatts, 1),
    motorAssistWatts: round(motorAssistWatts, 1),
    riderPowerWatts: round(riderPowerWatts, 1),
    riderWorkKj: round(riderWorkKj, 3),
    motorAssistKj: round(motorAssistKj, 3),
    energyKcal: round(energyKcal, 2),
    isSteep: input.gradePct > 5,
    isDismount: Boolean(input.isDismount),
  };
}

/* -------------------------------------------------------------------------- */
/*  D3 Route Effort Aggregator & Difficulty Score (1..10)                     */
/* -------------------------------------------------------------------------- */

export function evaluateRouteEffort(params: {
  elevationSamples: ElevationSampleInput[];
  segmentInputs: SegmentEffortInput[];
  riderConfig: RiderConfig;
  smoothingWindowM?: number;
  eleSource?: 'open-meteo-glo90' | 'unavailable';
}): RouteEffortSummary {
  const { smoothed, smoothingApplied } = smoothElevationProfile(
    params.elevationSamples,
    params.smoothingWindowM ?? 220,
  );

  let totalAscentM = 0;
  let totalDescentM = 0;
  let uphillDistanceM = 0;
  let downhillDistanceM = 0;
  let flatDistanceM = 0;
  let maxGradePct = 0;

  for (let i = 1; i < smoothed.length; i++) {
    const prev = smoothed[i - 1];
    const curr = smoothed[i];
    if (!prev || !curr) continue;
    const dDist = Math.max(0, curr.distanceM - prev.distanceM);
    if (prev.smoothedEleM !== null && curr.smoothedEleM !== null) {
      const dEle = curr.smoothedEleM - prev.smoothedEleM;
      if (dEle > 0) totalAscentM += dEle;
      else if (dEle < 0) totalDescentM += Math.abs(dEle);
    }
    if (curr.gradePct > 0.5) uphillDistanceM += dDist;
    else if (curr.gradePct < -0.5) downhillDistanceM += dDist;
    else flatDistanceM += dDist;

    if (curr.gradePct > maxGradePct) maxGradePct = curr.gradePct;
  }

  const steepest100mGradePct = computeSteepestWindowGradePct(smoothed, 100);
  const segments = params.segmentInputs.map((seg, i) =>
    computeSegmentEffort({ ...seg, segmentId: seg.segmentId ?? `seg_${i}` }, params.riderConfig),
  );

  let totalDistanceM = 0;
  let totalDurationS = 0;
  let estimatedClimbTimeS = 0;
  let gravityWorkKj = 0;
  let rollingWorkKj = 0;
  let aeroWorkKj = 0;
  let accelWorkKj = 0;
  let motorAssistKj = 0;
  let totalWorkKj = 0;
  let energyKcal = 0;
  let peakRiderPowerWatts = 0;
  let weightedRiderPower = 0;
  let weightedMotorPower = 0;
  let steepSegmentCount = 0;
  let roughWeightedDist = 0;
  let knownSurfaceDistanceM = 0;

  segments.forEach((seg, idx) => {
    const rawSeg = params.segmentInputs[idx];
    totalDistanceM += seg.distanceM;
    totalDurationS += seg.durationS;
    if (seg.gradePct > 0.5) estimatedClimbTimeS += seg.durationS;
    if (seg.isSteep) steepSegmentCount += 1;

    const rawSurface = rawSeg?.surface?.trim().toLowerCase() ?? '';
    if (rawSurface.length > 0 && rawSurface !== 'unknown' && rawSurface !== 'unmapped') {
      knownSurfaceDistanceM += seg.distanceM;
    }

    gravityWorkKj += (seg.gravityWatts * seg.durationS) / 1000;
    rollingWorkKj += (seg.rollingWatts * seg.durationS) / 1000;
    aeroWorkKj += (seg.aeroWatts * seg.durationS) / 1000;
    accelWorkKj += (seg.accelWatts * seg.durationS) / 1000;
    motorAssistKj += seg.motorAssistKj;
    totalWorkKj += seg.riderWorkKj;
    energyKcal += seg.energyKcal;
    weightedRiderPower += seg.riderPowerWatts * seg.durationS;
    weightedMotorPower += seg.motorAssistWatts * seg.durationS;
    if (seg.riderPowerWatts > peakRiderPowerWatts) peakRiderPowerWatts = seg.riderPowerWatts;

    const crrMult = getSurfaceCrrMultiplier(rawSeg?.surface);
    if (crrMult > 1.2) {
      roughWeightedDist += seg.distanceM * (crrMult - 1.0);
    }
  });

  const avgRiderPowerWatts = totalDurationS > 0 ? weightedRiderPower / totalDurationS : 0;
  const avgMotorAssistWatts = totalDurationS > 0 ? weightedMotorPower / totalDurationS : 0;
  const avgGradePct = totalDistanceM > 0 ? (totalAscentM / totalDistanceM) * 100 : 0;

  // D3 Route Difficulty Score (1..10)
  const distKm = totalDistanceM / 1000;
  const roughnessPenalty = totalDistanceM > 0 ? (roughWeightedDist / totalDistanceM) * 2.2 : 0;
  const rawDifficulty =
    1 +
    Math.min(2.6, totalAscentM / 95) +
    Math.min(2.4, steepest100mGradePct / 5.5) +
    Math.min(1.8, distKm / 12) +
    Math.min(1.2, steepSegmentCount * 0.25) +
    Math.min(1.0, roughnessPenalty);
  const difficultyScore = round(clamp(rawDifficulty, 1, 10), 1);
  const unknownSurfaceDistanceM = Math.max(0, totalDistanceM - knownSurfaceDistanceM);
  const knownSurfacePct =
    totalDistanceM > 0 ? round((knownSurfaceDistanceM / totalDistanceM) * 100, 1) : 0;
  const unknownSurfacePct = totalDistanceM > 0 ? round(100 - knownSurfacePct, 1) : 100;
  const assumedSurfaceLabel = 'Asphalt / Smooth Paved (default)';
  const assumedCrr = BIKE_PHYSICS[params.riderConfig.bikeType].crrAsphalt;
  const surfaceLevel: 'High' | 'Moderate' | 'Low' | 'Unknown' =
    totalDistanceM <= 0 || knownSurfacePct === 0
      ? 'Unknown'
      : knownSurfacePct >= 80
        ? 'High'
        : knownSurfacePct >= 45
          ? 'Moderate'
          : 'Low';
  const surfaceWarning =
    unknownSurfacePct >= 15
      ? `${unknownSurfacePct}% of route distance (${round(unknownSurfaceDistanceM / 1000, 2)} km) lacks OSM surface tags; effort uses default ${assumedSurfaceLabel} (Crr ${assumedCrr}). Unmapped rough segments could shift effort scores and route rankings.`
      : null;

  return {
    totalDistanceM: round(totalDistanceM, 1),
    totalDurationS: round(totalDurationS, 1),
    totalAscentM: round(totalAscentM, 1),
    totalDescentM: round(totalDescentM, 1),
    maxGradePct: round(maxGradePct, 2),
    avgGradePct: round(avgGradePct, 2),
    steepest100mGradePct,
    uphillDistanceM: round(uphillDistanceM, 1),
    downhillDistanceM: round(downhillDistanceM, 1),
    flatDistanceM: round(flatDistanceM, 1),
    estimatedClimbTimeS: round(estimatedClimbTimeS, 1),
    climbDifficultyLabel: classifyClimbDifficulty(totalAscentM, steepest100mGradePct),
    smoothingApplied,
    elevationProfile: smoothed,
    avgRiderPowerWatts: round(avgRiderPowerWatts, 1),
    peakRiderPowerWatts: round(peakRiderPowerWatts, 1),
    avgMotorAssistWatts: round(avgMotorAssistWatts, 1),
    totalWorkKj: round(totalWorkKj, 2),
    energyKcal: round(energyKcal, 1),
    components: {
      gravityWorkKj: round(gravityWorkKj, 2),
      rollingWorkKj: round(rollingWorkKj, 2),
      aeroWorkKj: round(aeroWorkKj, 2),
      accelWorkKj: round(accelWorkKj, 2),
      motorAssistKj: round(motorAssistKj, 2),
    },
    difficultyScore,
    steepSegmentCount,
    segments,
    surfaceConfidence: {
      knownSurfacePct,
      unknownSurfacePct,
      unknownSurfaceDistanceM: round(unknownSurfaceDistanceM, 1),
      totalDistanceM: round(totalDistanceM, 1),
      assumedSurfaceLabel,
      assumedCrr,
      level: surfaceLevel,
      warning: surfaceWarning,
    },
    provenance: createSourceMeta({
      provenance: params.eleSource === 'unavailable' ? 'estimated' : 'modelled',
      source:
        params.eleSource === 'unavailable'
          ? 'CityCyclist Physics Effort Model (no DEM)'
          : 'CityCyclist Physics Effort Model + Open-Meteo GLO-90',
      freshnessSeconds: 0,
      note: smoothingApplied
        ? 'Distance-weighted rolling smoothing applied to mitigate Open-Meteo GLO-90 (~90 m / 200 m deduplicated grid) plateaus; coarse for micro street grades.'
        : 'Raw elevation profile insufficient for rolling smoothing.',
    }),
  };
}

/* -------------------------------------------------------------------------- */
/*  D4 Effort vs Pollution Trade-Off Comparator                               */
/* -------------------------------------------------------------------------- */

function pctDelta(candidate: number, reference: number): number | null {
  if (!Number.isFinite(candidate) || !Number.isFinite(reference) || reference === 0) {
    return null;
  }
  return round(((candidate - reference) / reference) * 100, 1);
}

export function compareEffortVsPollution(
  candidate: {
    distanceM: number;
    durationS: number;
    totalAscentM: number;
    totalWorkKj: number;
    inhaledDoseUg: number | null;
  },
  reference: {
    distanceM: number;
    durationS: number;
    totalAscentM: number;
    totalWorkKj: number;
    inhaledDoseUg: number | null;
  },
): EffortVsPollutionDelta {
  const candDosePerKm =
    candidate.inhaledDoseUg !== null && candidate.distanceM > 0
      ? candidate.inhaledDoseUg / (candidate.distanceM / 1000)
      : null;
  const refDosePerKm =
    reference.inhaledDoseUg !== null && reference.distanceM > 0
      ? reference.inhaledDoseUg / (reference.distanceM / 1000)
      : null;

  return {
    distanceDeltaM: round(candidate.distanceM - reference.distanceM, 1),
    distanceDeltaPct: pctDelta(candidate.distanceM, reference.distanceM),
    durationDeltaS: round(candidate.durationS - reference.durationS, 1),
    durationDeltaPct: pctDelta(candidate.durationS, reference.durationS),
    ascentDeltaM: round(candidate.totalAscentM - reference.totalAscentM, 1),
    ascentDeltaPct: pctDelta(candidate.totalAscentM, reference.totalAscentM),
    workDeltaKj: round(candidate.totalWorkKj - reference.totalWorkKj, 2),
    workDeltaPct: pctDelta(candidate.totalWorkKj, reference.totalWorkKj),
    inhaledDoseDeltaUg:
      candidate.inhaledDoseUg !== null && reference.inhaledDoseUg !== null
        ? round(candidate.inhaledDoseUg - reference.inhaledDoseUg, 2)
        : null,
    inhaledDoseDeltaPct:
      candidate.inhaledDoseUg !== null && reference.inhaledDoseUg !== null
        ? pctDelta(candidate.inhaledDoseUg, reference.inhaledDoseUg)
        : null,
    dosePerKmDeltaUg:
      candDosePerKm !== null && refDosePerKm !== null
        ? round(candDosePerKm - refDosePerKm, 2)
        : null,
    dosePerKmDeltaPct:
      candDosePerKm !== null && refDosePerKm !== null
        ? pctDelta(candDosePerKm, refDosePerKm)
        : null,
  };
}
