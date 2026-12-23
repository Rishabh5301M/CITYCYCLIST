/**
 * CityCyclist — Module A4: Strict 5-Objective Pareto Frontier Filter
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Minimized vector: (durationS, inhaledDoseUg*, totalAscentM, riskScore, heatExposure)
 * When inhaledDoseUg is null (unavailable PM2.5), pollution is excluded from
 * dominance comparisons cleanly instead of coercing to 0 or Infinity.
 */

import type { RoutedAlternative } from '@/types/citycyclist';

interface ObjectiveVector {
  durationS: number;
  inhaledDoseUg: number | null;
  totalAscentM: number;
  riskScore: number; // 100 - avgSafetyScore
  heatExposure: number; // 1 - avgShadeFraction
}

const EPS = 1e-4;

function extractVector(alt: RoutedAlternative): ObjectiveVector {
  return {
    durationS: alt.effortSummary.totalDurationS,
    inhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
    totalAscentM: alt.effortSummary.totalAscentM,
    riskScore: 100 - alt.safetySummary.avgScore,
    heatExposure: 1 - alt.thermalSummary.avgShadeFraction,
  };
}

/**
 * Returns true strictly iff A <= B on all active objectives and A < B on at least one.
 */
export function strictlyDominates(a: ObjectiveVector, b: ObjectiveVector): boolean {
  const pairs: Array<[number, number]> = [
    [a.durationS, b.durationS],
    [a.totalAscentM, b.totalAscentM],
    [a.riskScore, b.riskScore],
    [a.heatExposure, b.heatExposure],
  ];

  // Include pollution ONLY when both routes have real non-null inhaled dose
  if (a.inhaledDoseUg !== null && b.inhaledDoseUg !== null) {
    pairs.push([a.inhaledDoseUg, b.inhaledDoseUg]);
  }

  let strictlyBetter = false;
  for (const [va, vb] of pairs) {
    if (va > vb + EPS) return false;
    if (va < vb - EPS) strictlyBetter = true;
  }
  return strictlyBetter;
}

export interface ParetoFilterOutput {
  paretoFrontierIds: string[];
  dominatedIds: string[];
  fastestRouteId: string | null;
}

/**
 * Mutates/returns updated alternatives tagged with:
 * - `route.isParetoOptimal`
 * - `route.dominatedByRouteId`
 * - `dominatedByIds[]`
 * - `paretoRank` (1 = non-dominated frontier, 2 = peeled next, etc.)
 * - `winnerBadges[]` (`Fastest`, `Cleanest`, `Flattest`, `Safest`, `Coolest`, `Smoothest`, `Balanced`)
 */
export function applyParetoFrontier(alternatives: RoutedAlternative[]): ParetoFilterOutput {
  if (alternatives.length === 0) {
    return { paretoFrontierIds: [], dominatedIds: [], fastestRouteId: null };
  }

  const vectors = alternatives.map(extractVector);

  // Clear previous tags
  for (const alt of alternatives) {
    alt.dominatedByIds = [];
    alt.winnerBadges = [];
    alt.paretoRank = 1;
    alt.route.isParetoOptimal = false;
    alt.route.dominatedByRouteId = null;
  }

  // Exact dominance matrix
  for (let i = 0; i < alternatives.length; i++) {
    const vecI = vectors[i]!;
    for (let j = 0; j < alternatives.length; j++) {
      if (i === j) continue;
      if (strictlyDominates(vectors[j]!, vecI)) {
        alternatives[i]!.dominatedByIds.push(alternatives[j]!.route.id);
      }
    }
  }

  // Iterative Pareto rank peeling (rank 1 = frontier, rank 2 = next shell, ...)
  const remaining = new Set<number>(alternatives.map((_, idx) => idx));
  let rank = 1;
  while (remaining.size > 0) {
    const shell: number[] = [];
    for (const i of remaining) {
      let dominatedInRemaining = false;
      for (const j of remaining) {
        if (i === j) continue;
        if (strictlyDominates(vectors[j]!, vectors[i]!)) {
          dominatedInRemaining = true;
          break;
        }
      }
      if (!dominatedInRemaining) shell.push(i);
    }

    if (shell.length === 0) {
      for (const i of remaining) alternatives[i]!.paretoRank = rank;
      break;
    }

    for (const i of shell) {
      alternatives[i]!.paretoRank = rank;
      remaining.delete(i);
    }
    rank += 1;
  }

  const paretoFrontierIds: string[] = [];
  const dominatedIds: string[] = [];
  for (const alt of alternatives) {
    const isOptimal = alt.dominatedByIds.length === 0;
    alt.route.isParetoOptimal = isOptimal;
    alt.route.dominatedByRouteId = alt.dominatedByIds[0] ?? null;
    if (isOptimal) paretoFrontierIds.push(alt.route.id);
    else dominatedIds.push(alt.route.id);
  }

  // Award single-objective winner badges
  const markWinner = (
    badge: string,
    scoreFn: (a: RoutedAlternative) => number | null,
  ): string | null => {
    let bestAlt: RoutedAlternative | null = null;
    let bestVal = Infinity;
    for (const alt of alternatives) {
      const val = scoreFn(alt);
      if (val === null || !Number.isFinite(val)) continue;
      if (val < bestVal) {
        bestVal = val;
        bestAlt = alt;
      }
    }
    if (bestAlt && !bestAlt.winnerBadges.includes(badge)) {
      bestAlt.winnerBadges.push(badge);
    }
    return bestAlt?.route.id ?? null;
  };

  const fastestRouteId = markWinner('Fastest', (a) => a.effortSummary.totalDurationS);
  markWinner('Lowest Exposure', (a) => a.pollutionSummary.inhaledDoseUg);
  markWinner('Flattest', (a) => a.effortSummary.totalAscentM);
  markWinner('Safest', (a) => 100 - a.safetySummary.avgScore);
  markWinner('Coolest', (a) => 1 - a.thermalSummary.avgShadeFraction);
  markWinner('Smoothest', (a) => a.safetySummary.surfaceBreakdownPct.roughOrUnpaved);

  // Balanced winner: highest composite across Pareto frontier routes
  let bestBalanced: RoutedAlternative | null = null;
  let bestBalScore = -Infinity;
  for (const alt of alternatives) {
    if (!alt.route.isParetoOptimal) continue;
    const s = alt.route.normalizedScores.composite;
    if (s > bestBalScore) {
      bestBalScore = s;
      bestBalanced = alt;
    }
  }
  if (bestBalanced && !bestBalanced.winnerBadges.includes('Balanced')) {
    bestBalanced.winnerBadges.push('Balanced');
  }

  return { paretoFrontierIds, dominatedIds, fastestRouteId };
}
