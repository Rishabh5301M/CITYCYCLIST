/**
 * CityCyclist — Pure Comparison Helpers for /compare
 * Zero React/DOM/Next.js imports so Vitest tests run directly in Node.
 */

import type { RoutedAlternative } from '@/types/citycyclist';

export type ParetoAxisKey =
  | 'durationMin'
  | 'inhaledDoseUg'
  | 'totalAscentM'
  | 'safetyRisk'
  | 'heatExposure'
  | 'mechanicalWorkKj'
  | 'distanceKm';

export const PARETO_AXIS_META: Record<
  ParetoAxisKey,
  { label: string; unit: string; shortLabel: string }
> = {
  durationMin: { label: 'Travel Time', unit: 'min', shortLabel: 'Time (min)' },
  inhaledDoseUg: { label: 'Inhaled PM2.5 Dose', unit: 'µg', shortLabel: 'PM2.5 Dose (µg)' },
  totalAscentM: { label: 'Total Ascent', unit: 'm', shortLabel: 'Ascent (m)' },
  safetyRisk: { label: 'Safety Risk (100−Score)', unit: 'pts', shortLabel: 'Risk (pts)' },
  heatExposure: { label: 'Heat / Sun Exposure', unit: '%', shortLabel: 'Sun Exposure (%)' },
  mechanicalWorkKj: { label: 'Mechanical Work', unit: 'kJ', shortLabel: 'Work (kJ)' },
  distanceKm: { label: 'Distance', unit: 'km', shortLabel: 'Distance (km)' },
};

export interface ParetoChartPoint {
  id: string;
  label: string;
  x: number;
  y: number;
  color: string;
  isParetoOptimal: boolean;
  paretoRank: number;
  dominatedByLabels: string[];
  winnerBadges: string[];
  distanceKm: number;
  durationMin: number;
  inhaledDoseUg: number | null;
  safetyScore: number;
  ascentM: number;
}

export function getAxisValue(alt: RoutedAlternative, key: ParetoAxisKey): number | null {
  switch (key) {
    case 'durationMin':
      return Number((alt.effortSummary.totalDurationS / 60).toFixed(2));
    case 'inhaledDoseUg':
      return alt.pollutionSummary.inhaledDoseUg;
    case 'totalAscentM':
      return Number(alt.effortSummary.totalAscentM.toFixed(1));
    case 'safetyRisk':
      return Number((100 - alt.safetySummary.avgScore).toFixed(1));
    case 'heatExposure':
      return Number(((1 - alt.thermalSummary.avgShadeFraction) * 100).toFixed(1));
    case 'mechanicalWorkKj':
      return Number(alt.effortSummary.totalWorkKj.toFixed(1));
    case 'distanceKm':
      return Number((alt.effortSummary.totalDistanceM / 1000).toFixed(2));
  }
}

/**
 * Extracts numeric Pareto scatter points across selectable minimized axes.
 * Gracefully skips routes where either axis is null (e.g. missing PM2.5)
 * instead of coercing null to 0.
 */
export function extractParetoChartPoints(
  routes: RoutedAlternative[],
  xKey: ParetoAxisKey,
  yKey: ParetoAxisKey,
): { points: ParetoChartPoint[]; omittedCount: number } {
  const labelById = new Map(routes.map((r) => [r.route.id, r.route.label]));
  const points: ParetoChartPoint[] = [];
  let omittedCount = 0;

  for (const alt of routes) {
    const x = getAxisValue(alt, xKey);
    const y = getAxisValue(alt, yKey);
    if (x === null || y === null || !Number.isFinite(x) || !Number.isFinite(y)) {
      omittedCount += 1;
      continue;
    }

    points.push({
      id: alt.route.id,
      label: alt.route.label,
      x,
      y,
      color: alt.route.color,
      isParetoOptimal: alt.route.isParetoOptimal,
      paretoRank: alt.paretoRank,
      dominatedByLabels: alt.dominatedByIds.map((id) => labelById.get(id) ?? id),
      winnerBadges: alt.winnerBadges,
      distanceKm: Number((alt.effortSummary.totalDistanceM / 1000).toFixed(2)),
      durationMin: Number((alt.effortSummary.totalDurationS / 60).toFixed(1)),
      inhaledDoseUg: alt.pollutionSummary.inhaledDoseUg,
      safetyScore: alt.safetySummary.avgScore,
      ascentM: alt.effortSummary.totalAscentM,
    });
  }

  return { points, omittedCount };
}

/**
 * Sorts Pareto-optimal points strictly by ascending X so Recharts renders a
 * clean non-zigzagging frontier curve.
 */
export function computeParetoFrontierLine(
  points: ParetoChartPoint[],
): Array<{ x: number; y: number; label: string }> {
  return points
    .filter((p) => p.isParetoOptimal)
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((p) => ({ x: p.x, y: p.y, label: p.label }));
}

export interface RankedProblematicSegment {
  edgeId: string;
  segmentIndex: number;
  streetName: string;
  category: 'PM2.5 Spike' | 'Steep Climb' | 'Low Safety' | 'Heat Hotspot' | 'Complex Junction' | 'Stairs';
  metricLabel: string;
  reason: string;
  severityScore: number;
}

/**
 * Deterministically picks up to `limit` distinct risky segments covering
 * stairs, peak PM2.5 dose, steepest gradient, lowest safety, heat hotspot,
 * or complex junctions.
 */
export function pickTopProblematicSegments(
  alt: RoutedAlternative | null,
  limit = 3,
): RankedProblematicSegment[] {
  if (!alt || alt.route.segments.length === 0) return [];

  const candidates: RankedProblematicSegment[] = [];
  const segs = alt.route.segments;

  // 1. Peak PM2.5 segment
  let peakPmIdx = -1;
  let peakPmVal = -1;
  for (let i = 0; i < segs.length; i++) {
    const val = alt.pollutionSummary.segments[i]?.estimatedPm25UgM3;
    if (val !== null && val !== undefined && val > peakPmVal) {
      peakPmVal = val;
      peakPmIdx = i;
    }
  }
  if (peakPmIdx >= 0 && peakPmVal > 0) {
    const seg = segs[peakPmIdx]!;
    candidates.push({
      edgeId: seg.edgeId,
      segmentIndex: peakPmIdx,
      streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
      category: 'PM2.5 Spike',
      metricLabel: `${peakPmVal.toFixed(1)} µg/m³`,
      reason: `Peak estimated PM2.5 concentration along route (×${
        alt.pollutionSummary.segments[peakPmIdx]?.microenvironment.multiplier.toFixed(2) ?? '1.00'
      } local factor).`,
      severityScore: 70 + Math.min(25, peakPmVal / 15),
    });
  }

  // 2. Steepest climb segment
  let steepIdx = -1;
  let steepGrade = 0;
  for (let i = 0; i < segs.length; i++) {
    const g = alt.effortSummary.segments[i]?.gradePct ?? segs[i]!.gradePct;
    if (g > steepGrade) {
      steepGrade = g;
      steepIdx = i;
    }
  }
  if (steepIdx >= 0 && steepGrade > 3) {
    const seg = segs[steepIdx]!;
    candidates.push({
      edgeId: seg.edgeId,
      segmentIndex: steepIdx,
      streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
      category: 'Steep Climb',
      metricLabel: `+${steepGrade.toFixed(1)}% grade`,
      reason: `Steepest uphill segment (${Math.round(seg.distanceM)} m).`,
      severityScore: 55 + steepGrade * 4,
    });
  }

  // 3. Lowest safety segment
  let lowSafeIdx = -1;
  let lowSafeVal = 101;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i]!.safetyScore ?? 100;
    if (s < lowSafeVal) {
      lowSafeVal = s;
      lowSafeIdx = i;
    }
  }
  if (lowSafeIdx >= 0 && lowSafeVal < 65) {
    const seg = segs[lowSafeIdx]!;
    candidates.push({
      edgeId: seg.edgeId,
      segmentIndex: lowSafeIdx,
      streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
      category: seg.flags.includes('dismount_required') ? 'Stairs' : 'Low Safety',
      metricLabel: `${lowSafeVal.toFixed(0)}/100`,
      reason: `Lowest suitability score on ${seg.roadClass} (${Math.round(seg.distanceM)} m).`,
      severityScore: 100 - lowSafeVal + (seg.flags.includes('dismount_required') ? 25 : 0),
    });
  }

  // 4. Worst complex junction
  const highJunc =
    alt.safetySummary.intersections.find((j) => j.severity === 'high') ??
    alt.safetySummary.intersections[0];
  if (highJunc) {
    const idx = Math.min(segs.length - 1, Math.max(0, highJunc.nodeIndex - 1));
    const seg = segs[idx];
    if (seg) {
      candidates.push({
        edgeId: seg.edgeId,
        segmentIndex: idx,
        streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
        category: 'Complex Junction',
        metricLabel: `${highJunc.degree}-way · ${highJunc.severity}`,
        reason: highJunc.reasons.join(' · '),
        severityScore: highJunc.severity === 'high' ? 88 : 58,
      });
    }
  }

  // 5. Heat hotspot fallback
  const hotIdx = alt.thermalSummary.segments.findIndex((s) => s.isHeatHotspot);
  if (hotIdx >= 0 && segs[hotIdx]) {
    const seg = segs[hotIdx]!;
    candidates.push({
      edgeId: seg.edgeId,
      segmentIndex: hotIdx,
      streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
      category: 'Heat Hotspot',
      metricLabel: `${Math.round((alt.thermalSummary.segments[hotIdx]?.shade.shadeFraction ?? 0) * 100)}% shade`,
      reason: 'Unshaded arterial segment under elevated apparent temperature.',
      severityScore: 68,
    });
  }

  // Deduplicate by edgeId keeping highest severity first
  const seen = new Set<string>();
  const picked: RankedProblematicSegment[] = [];
  for (const c of candidates.sort((a, b) => b.severityScore - a.severityScore)) {
    if (seen.has(c.edgeId)) continue;
    seen.add(c.edgeId);
    picked.push(c);
    if (picked.length >= limit) break;
  }

  // Fallback if route is very short/uniform so panel still offers something real
  if (picked.length === 0 && segs[0]) {
    const seg = segs[0];
    picked.push({
      edgeId: seg.edgeId,
      segmentIndex: 0,
      streetName: seg.roadName ?? seg.roadClass ?? seg.edgeId,
      category: 'Low Safety',
      metricLabel: `${(seg.safetyScore ?? 50).toFixed(0)}/100`,
      reason: 'Primary segment along this short corridor.',
      severityScore: 10,
    });
  }

  return picked;
}

export function buildNormalizedRadarData(routes: RoutedAlternative[]): {
  data: Array<Record<string, string | number>>;
  series: Array<{ id: string; label: string; color: string }>;
} {
  const top = routes.slice(0, 4);
  const labelCounts = new Map<string, number>();
  for (const r of top) {
    labelCounts.set(r.route.label, (labelCounts.get(r.route.label) ?? 0) + 1);
  }
  const seenLabels = new Map<string, number>();
  const series = top.map((r) => {
    const total = labelCounts.get(r.route.label) ?? 1;
    const occ = (seenLabels.get(r.route.label) ?? 0) + 1;
    seenLabels.set(r.route.label, occ);
    const label = total > 1 ? `${r.route.label} (${occ})` : r.route.label;
    return {
      id: r.route.id,
      label,
      color: r.route.color,
    };
  });

  const clamp0100 = (v: number): number =>
    Number.isFinite(v) ? Math.max(0, Math.min(100, Math.round(v))) : 0;

  const cleanAirScore = (r: RoutedAlternative): number => {
    const pm25 = r.pollutionSummary.avgPm25UgM3;
    if (pm25 === null || !Number.isFinite(pm25)) return 50;
    // Continuous exponential scaling so high-PM2.5 cities remain distinguishable instead of clamping all routes to 0
    return Math.max(1, Math.min(100, Math.round(100 * Math.exp(-pm25 / 180))));
  };

  const axes: Array<{ subject: string; value: (r: RoutedAlternative) => number }> = [
    { subject: 'Speed', value: (r) => clamp0100(r.route.normalizedScores.speed * 100) },
    { subject: 'Clean Air', value: cleanAirScore },
    { subject: 'Flatness', value: (r) => clamp0100(r.route.normalizedScores.lowClimbing * 100) },
    { subject: 'Safety', value: (r) => clamp0100(r.safetySummary.avgScore) },
    { subject: 'Shade', value: (r) => clamp0100(r.thermalSummary.avgShadeFraction * 100) },
  ];

  const data = axes.map((ax) => {
    const row: Record<string, string | number> = { subject: ax.subject };
    for (const r of top) {
      row[r.route.id] = ax.value(r);
    }
    return row;
  });

  return { data, series };
}
