import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RIDER_CONFIG } from '@/lib/constants';
import {
  buildNormalizedRadarData,
  computeParetoFrontierLine,
  extractParetoChartPoints,
  pickTopProblematicSegments,
} from '@/lib/compare/helpers';
import { buildIndexedRoutingGraph, computeRoutingSuite } from '@/lib/routing';
import type { CityGraphFixture, EnvCacheSnapshot } from '@/types/citycyclist';

function loadDelhi() {
  const fixture = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'cities', 'delhi.json'), 'utf8'),
  ) as CityGraphFixture;
  const env = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'env-cache', 'delhi.json'), 'utf8'),
  ) as EnvCacheSnapshot;
  return { fixture, env };
}

describe('Compare Page Pure Helpers', () => {
  it('extracts Pareto points accurately, skips null PM2.5, and orders frontier curve monotonically', () => {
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

    const { points, omittedCount } = extractParetoChartPoints(
      suite.alternatives,
      'durationMin',
      'inhaledDoseUg',
    );
    expect(omittedCount).toBe(0);
    expect(points.length).toBe(suite.alternatives.length);

    const frontier = computeParetoFrontierLine(points);
    for (let i = 1; i < frontier.length; i++) {
      expect(frontier[i]!.x).toBeGreaterThanOrEqual(frontier[i - 1]!.x);
    }

    // Null PM2.5 must be omitted rather than coerced to 0
    const nullSuite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: [],
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
      envProvenance: 'unknown',
    });
    const nullRes = extractParetoChartPoints(nullSuite.alternatives, 'durationMin', 'inhaledDoseUg');
    expect(nullRes.points).toHaveLength(0);
    expect(nullRes.omittedCount).toBe(nullSuite.alternatives.length);
  });

  it('picks up to 3 distinct problematic segments and builds normalized radar data', () => {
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

    const picked = pickTopProblematicSegments(suite.alternatives[0]!, 3);
    expect(picked.length).toBeGreaterThanOrEqual(1);
    expect(picked.length).toBeLessThanOrEqual(3);
    expect(new Set(picked.map((p) => p.edgeId)).size).toBe(picked.length);
    for (let i = 1; i < picked.length; i++) {
      expect(picked[i - 1]!.severityScore).toBeGreaterThanOrEqual(picked[i]!.severityScore);
    }

    const radar = buildNormalizedRadarData(suite.alternatives);
    expect(radar.data).toHaveLength(5);
    expect(radar.series.length).toBeLessThanOrEqual(4);

    // High-PM2.5 inputs (>= 300 µg/m³) must yield finite 0–100 Radar values across all 5 axes
    const highPmAlts = suite.alternatives.map((alt) => ({
      ...alt,
      pollutionSummary: {
        ...alt.pollutionSummary,
        avgPm25UgM3: 320,
      },
      route: {
        ...alt.route,
        normalizedScores: {
          ...alt.route.normalizedScores,
          cleanAir: 0,
        },
      },
    }));
    const highPmRadar = buildNormalizedRadarData(highPmAlts);
    expect(highPmRadar.data).toHaveLength(5);
    for (const row of highPmRadar.data) {
      for (const s of highPmRadar.series) {
        const val = row[s.id];
        expect(typeof val).toBe('number');
        expect(Number.isFinite(val)).toBe(true);
        expect(val as number).toBeGreaterThanOrEqual(0);
        expect(val as number).toBeLessThanOrEqual(100);
        if (row.subject === 'Clean Air') {
          expect(val as number).toBeGreaterThan(0);
        }
      }
    }
    expect(new Set(highPmRadar.series.map((s) => s.label)).size).toBe(highPmRadar.series.length);
  });
});
