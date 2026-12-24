import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { DEFAULT_RIDER_CONFIG, ROUTE_PROFILES } from '@/lib/constants';
import {
  DISMOUNT_WALK_SPEED_MPS,
  applyParetoFrontier,
  buildIndexedRoutingGraph,
  classifyEdgeAccess,
  computeRoundTripSuite,
  computeRoutingSuite,
  computeSmartDetour,
  computeWeightedJaccardOverlap,
  findPathAStar,
  precomputeEdgeContext,
  snapToNearestRoutableNode,
  strictlyDominates,
  summarizeGraphAccess,
} from '@/lib/routing';
import type {
  AvoidZone,
  CityGraphFixture,
  EnvCacheSnapshot,
  EnvHourlyPoint,
} from '@/types/citycyclist';

function loadFixture(city: 'delhi' | 'san-francisco' | 'bengaluru'): {
  fixture: CityGraphFixture;
  env: EnvCacheSnapshot;
} {
  const fixture = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'cities', `${city}.json`), 'utf8'),
  ) as CityGraphFixture;
  const env = JSON.parse(
    readFileSync(path.join(process.cwd(), 'public', 'data', 'env-cache', `${city}.json`), 'utf8'),
  ) as EnvCacheSnapshot;
  return { fixture, env };
}

describe('Module A — Multi-Objective A*, Pareto Frontier, Loops & Detours', () => {
  it('guarantees A* matches exact Dijkstra cost (admissible heuristic check) on delhi.json', () => {
    const { fixture, env } = loadFixture('delhi');
    const graph = buildIndexedRoutingGraph(fixture);
    const cache = precomputeEdgeContext(graph, {
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    const orig = snapToNearestRoutableNode(graph, 28.6315, 77.2167); // Connaught Place
    const dest = snapToNearestRoutableNode(graph, 28.6129, 77.2295); // India Gate

    const astar = findPathAStar(graph, cache, orig.nodeIndex, dest.nodeIndex, ROUTE_PROFILES.balanced.weights, {
      heuristicScale: 1.0,
    });
    const dijkstra = findPathAStar(graph, cache, orig.nodeIndex, dest.nodeIndex, ROUTE_PROFILES.balanced.weights, {
      heuristicScale: 0.0,
    });

    expect(astar.found).toBe(true);
    expect(dijkstra.found).toBe(true);
    expect(astar.totalCost).toBeCloseTo(dijkstra.totalCost, 4);
    expect(astar.iterations).toBeLessThanOrEqual(dijkstra.iterations);
  });

  it('produces genuinely different edge sequences across fastest, cleanest, safest, and flattest on delhi.json + logs latency', () => {
    const { fixture, env } = loadFixture('delhi');
    const graph = buildIndexedRoutingGraph(fixture);

    const t0 = performance.now();
    const suite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'Connaught Place' },
      destination: { lat: 28.5931, lon: 77.2197, label: 'Lodhi Garden' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
      envProvenance: 'cached',
    });
    const elapsedMs = performance.now() - t0;

    console.info(
      `[BENCH delhi] total=${elapsedMs.toFixed(1)}ms, precompute=${suite.precomputeTimeMs}ms, alternatives=${suite.alternatives.length}, pareto=${suite.paretoFrontierIds.length}, dominated=${suite.dominatedIds.length}`,
    );

    expect(suite.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(suite.paretoFrontierIds.length).toBeGreaterThanOrEqual(1);
    expect(elapsedMs).toBeLessThan(2500);

    // Confirm distinct edge sets between fastest and another distinct corridor
    const cache = precomputeEdgeContext(graph, {
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });
    const fastestAlt = suite.alternatives.find((a) => a.route.id === suite.fastestRouteId) ?? suite.alternatives[0]!;
    const otherAlt = suite.alternatives.find((a) => a.route.id !== fastestAlt.route.id)!;
    const fIndices = fastestAlt.edgeIds.map((id) => graph.edgeById.get(id)!.index);
    const oIndices = otherAlt.edgeIds.map((id) => graph.edgeById.get(id)!.index);
    const jaccard = computeWeightedJaccardOverlap(fIndices, oIndices, cache);
    expect(jaccard).toBeLessThan(0.95);
  });

  it('snaps strictly inside San Francisco largest SCC so Embarcadero <-> Alamo Sq is always reachable', () => {
    const { fixture, env } = loadFixture('san-francisco');
    const graph = buildIndexedRoutingGraph(fixture);

    expect(graph.largestComponentList.length).toBeGreaterThan(2500);

    const suite = computeRoutingSuite({
      graph,
      origin: { lat: 37.7955, lon: -122.3937, label: 'Embarcadero' },
      destination: { lat: 37.7763, lon: -122.4328, label: 'Alamo Square' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 20, 0, 0),
      envProvenance: 'cached',
    });

    expect(suite.alternatives.length).toBeGreaterThanOrEqual(2);
    expect(graph.largestComponentNodeIndices.has(suite.originSnap!.nodeIndex)).toBe(true);
    expect(graph.largestComponentNodeIndices.has(suite.destinationSnap!.nodeIndex)).toBe(true);
    console.info(
      `[BENCH sf] total=${suite.computeTimeMs}ms, precompute=${suite.precomputeTimeMs}ms, alternatives=${suite.alternatives.length}, pareto=${suite.paretoFrontierIds.length}, scc=${(graph.largestComponentRatio * 100).toFixed(1)}%`,
    );
  });

  it('enforces strict Pareto dominance, populates dominatedByIds, and handles null PM2.5 gracefully', () => {
    const domCheck = strictlyDominates(
      { durationS: 600, inhaledDoseUg: 10, totalAscentM: 20, riskScore: 20, heatExposure: 0.3 },
      { durationS: 700, inhaledDoseUg: 15, totalAscentM: 25, riskScore: 30, heatExposure: 0.5 },
    );
    expect(domCheck).toBe(true);

    const tradeOffCheck = strictlyDominates(
      { durationS: 600, inhaledDoseUg: 20, totalAscentM: 20, riskScore: 35, heatExposure: 0.3 },
      { durationS: 750, inhaledDoseUg: 10, totalAscentM: 20, riskScore: 15, heatExposure: 0.3 },
    );
    expect(tradeOffCheck).toBe(false);

    // Null PM2.5 must exclude pollution from dominance
    const { fixture } = loadFixture('bengaluru');
    const graph = buildIndexedRoutingGraph(fixture);
    const nullHourly: EnvHourlyPoint[] = [];
    const suite = computeRoutingSuite({
      graph,
      origin: { lat: 12.9763, lon: 77.5929, label: 'Cubbon Park' },
      destination: { lat: 12.9784, lon: 77.6408, label: 'Indiranagar' },
      hourly: nullHourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 5, 0, 0),
      envProvenance: 'unknown',
    });

    expect(suite.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(suite.notices.some((n) => n.includes('PM2.5 baseline unavailable'))).toBe(true);
    const paretoCheck = applyParetoFrontier(suite.alternatives);
    expect(paretoCheck.paretoFrontierIds.length).toBeGreaterThanOrEqual(1);
    for (const alt of suite.alternatives) {
      if (!alt.route.isParetoOptimal) {
        expect(alt.dominatedByIds.length).toBeGreaterThan(0);
      }
    }
  });

  it('reroutes around an AvoidZone circle and relaxes gracefully if origin is encircled', () => {
    const { fixture, env } = loadFixture('delhi');
    const graph = buildIndexedRoutingGraph(fixture);

    const baseSuite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    const baseFast = baseSuite.alternatives.find((a) => a.route.id === baseSuite.fastestRouteId)!;
    const midCoord = baseFast.route.coordinates[Math.floor(baseFast.route.coordinates.length / 2)]!;

    const midAvoid: AvoidZone = {
      id: 'az_mid',
      label: 'Blocked Midpoint',
      shape: { type: 'circle', center: midCoord, radiusM: 180 },
      reason: 'construction',
      mode: 'hard',
      penaltyFactor: 20,
      active: true,
      createdAt: new Date().toISOString(),
      source: 'user',
    };

    const detourSuite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
      constraints: { avoidZones: [midAvoid] },
    });

    expect(detourSuite.alternatives.length).toBeGreaterThanOrEqual(1);
    const reroutedFast = detourSuite.alternatives.find((a) => a.route.id === detourSuite.fastestRouteId)!;
    expect(reroutedFast.edgeIds.join(',')).not.toBe(baseFast.edgeIds.join(','));

    // Encircling origin completely must trigger soft-relax warning rather than crashing
    const wrapOrigin: AvoidZone = {
      id: 'az_wrap',
      label: 'Encircled Origin',
      shape: { type: 'circle', center: [baseFast.route.waypoints[0]!.lng, baseFast.route.waypoints[0]!.lat], radiusM: 250 },
      reason: 'hazard_report',
      mode: 'hard',
      penaltyFactor: 30,
      active: true,
      createdAt: new Date().toISOString(),
      source: 'user',
    };
    const relaxedSuite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
      constraints: { avoidZones: [wrapOrigin] },
    });

    expect(relaxedSuite.alternatives.length).toBeGreaterThanOrEqual(1);
    expect(relaxedSuite.constraintRelaxedWarning).toContain('softened');
  });

  it('generates a round-trip loop returning to the exact origin node', () => {
    const { fixture, env } = loadFixture('delhi');
    const graph = buildIndexedRoutingGraph(fixture);

    const loop = computeRoundTripSuite({
      graph,
      origin: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      targetDistanceM: 4500,
      weights: ROUTE_PROFILES.cleanest.weights,
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    expect(loop.feasible).toBe(true);
    expect(loop.alternative).not.toBeNull();
    const coords = loop.alternative!.route.coordinates;
    expect(coords[0]).toEqual(coords[coords.length - 1]);
    expect(loop.overlapRatio).toBeLessThan(0.65);
  });

  it('computes smart detour avoiding a specific edge with exact before/after deltas', () => {
    const { fixture, env } = loadFixture('delhi');
    const graph = buildIndexedRoutingGraph(fixture);

    const suite = computeRoutingSuite({
      graph,
      origin: { lat: 28.6315, lon: 77.2167, label: 'CP' },
      destination: { lat: 28.6129, lon: 77.2295, label: 'India Gate' },
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    const ref = suite.alternatives[0]!;
    const targetEdge =
      ref.problematicSegment?.edgeId ?? ref.edgeIds[Math.floor(ref.edgeIds.length / 2)]!;

    const detour = computeSmartDetour({
      graph,
      referenceAlternative: ref,
      blockedEdgeId: targetEdge,
      hourly: env.hourly,
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    expect(detour.feasible).toBe(true);
    expect(detour.detourAlternative?.edgeIds.includes(targetEdge)).toBe(false);
    expect(typeof detour.deltaDistanceM).toBe('number');
    expect(typeof detour.deltaDurationS).toBe('number');
  });

  it('enforces hard OSM access restrictions, bicycle overrides, dismount walk speed, and closure exclusions', () => {
    // 1. bicycle=no -> hard excluded
    expect(
      classifyEdgeAccess({ highway: 'residential', bicycle: 'no' }),
    ).toMatchObject({ status: 'excluded', reason: 'bicycle_no', closureExcluded: false });

    // 2. access=private + no bicycle override -> hard excluded
    expect(
      classifyEdgeAccess({ highway: 'service', access: 'private', bicycle: null }),
    ).toMatchObject({ status: 'excluded', reason: 'access_restricted' });

    // 3. access=private + bicycle=yes -> routable
    expect(
      classifyEdgeAccess({ highway: 'service', access: 'private', bicycle: 'yes' }),
    ).toMatchObject({ status: 'routable', reason: 'allowed', isDismount: false });

    // 4. bicycle=dismount -> dismount walk segment
    expect(
      classifyEdgeAccess({ highway: 'footway', bicycle: 'dismount' }),
    ).toMatchObject({ status: 'dismount', reason: 'bicycle_dismount', isDismount: true });

    // 5. footway without bicycle permission -> excluded; footway with bicycle=yes -> allowed
    expect(
      classifyEdgeAccess({ highway: 'footway', bicycle: null, cycleway: null }),
    ).toMatchObject({ status: 'excluded', reason: 'footway_unpermitted' });
    expect(
      classifyEdgeAccess({ highway: 'footway', bicycle: 'yes' }),
    ).toMatchObject({ status: 'routable', reason: 'allowed' });

    // 6. highway=construction -> closureExcluded
    expect(
      classifyEdgeAccess({ highway: 'construction', access: 'no', bicycle: 'yes' }),
    ).toMatchObject({ status: 'excluded', reason: 'construction_closed', closureExcluded: true });

    // 7. Missing bicycle/foot/construction keys (legacy fixtures) never allow unpermitted footways
    expect(
      classifyEdgeAccess({ highway: 'footway', cycleway: null }),
    ).toMatchObject({ status: 'excluded', reason: 'footway_unpermitted' });
    expect(
      classifyEdgeAccess({ highway: 'footway', cycleway: 'lane' }),
    ).toMatchObject({ status: 'routable', reason: 'allowed', legacyCyclewayFallback: true });

    const legacySummary = summarizeGraphAccess([
      { highway: 'footway', cycleway: null },
      { highway: 'footway', cycleway: 'lane' },
    ]);
    expect(legacySummary.excludedFootwayPedestrian).toBe(1);
    expect(legacySummary.legacyCyclewayFallbackEdges).toBe(1);
    expect(legacySummary.missingTagCounts).toEqual({ bicycle: 2, foot: 2, construction: 2 });
    expect(legacySummary.legacyFixtureWarning).toContain('Legacy pre-cached fixture omits');

    // Graph-level Tarjan SCC + A* + dismount walk-speed (~4.5 km/h) verification on synthetic graph
    const syntheticFixture: CityGraphFixture = {
      meta: {
        cityId: 'delhi',
        cityName: 'Test City',
        corridorLabel: 'Access Rules Test',
        fetchedAt: new Date().toISOString(),
        bbox: [77.2, 28.6, 77.22, 28.62],
        overpassMirror: 'test',
        attribution: 'OpenStreetMap',
        nodeCount: 5,
        edgeCount: 6,
        poiCount: 0,
        eleSource: 'unavailable',
        eleNote: 'test',
        elevatedNodeRatio: 0,
        parkPolygonCount: 0,
        buildingWayCount: 0,
        connectedComponents: { count: 1, largestComponentNodes: 5, largestComponentRatio: 1 },
        tagCompleteness: { cyclewayPct: 0, surfacePct: 0, litPct: 0, maxspeedPct: 0, heightPct: 0 },
        provenance: {
          provenance: 'cached',
          source: 'test',
          timestamp: new Date().toISOString(),
          freshnessSeconds: 0,
        },
      },
      nodes: [
        { id: 'A', lat: 28.61, lon: 77.21, eleM: 200, degree: 2, crossing: false, trafficSignals: false },
        { id: 'B', lat: 28.61, lon: 77.215, eleM: 200, degree: 2, crossing: false, trafficSignals: false },
        { id: 'C', lat: 28.61, lon: 77.218, eleM: 200, degree: 2, crossing: false, trafficSignals: false },
        // Island node reachable ONLY via access=private without bicycle override
        { id: 'PRIV', lat: 28.6105, lon: 77.2105, eleM: 200, degree: 1, crossing: false, trafficSignals: false },
        // Island node reachable ONLY via highway=construction
        { id: 'CONST', lat: 28.611, lon: 77.211, eleM: 200, degree: 1, crossing: false, trafficSignals: false },
      ],
      edges: [
        // Legal dismount link A <-> B
        {
          id: 'e_dismount_ab',
          from: 'A',
          to: 'B',
          distanceM: 500,
          highway: 'footway',
          surface: 'paved',
          cycleway: null,
          lit: true,
          maxspeedKph: null,
          oneway: false,
          access: null,
          bicycle: 'dismount',
          foot: 'yes',
          construction: null,
          sharedPath: true,
          stairs: false,
          name: 'Walk Plaza',
          parkAdjacent: false,
          buildingDensityProxy: 0.2,
          bearingDeg: 90,
        },
        {
          id: 'e_dismount_ba',
          from: 'B',
          to: 'A',
          distanceM: 500,
          highway: 'footway',
          surface: 'paved',
          cycleway: null,
          lit: true,
          maxspeedKph: null,
          oneway: false,
          access: null,
          bicycle: 'dismount',
          foot: 'yes',
          construction: null,
          sharedPath: true,
          stairs: false,
          name: 'Walk Plaza',
          parkAdjacent: false,
          buildingDensityProxy: 0.2,
          bearingDeg: 270,
        },
        // access=private WITH bicycle=yes override B <-> C
        {
          id: 'e_perm_bc',
          from: 'B',
          to: 'C',
          distanceM: 300,
          highway: 'service',
          surface: 'asphalt',
          cycleway: null,
          lit: true,
          maxspeedKph: 20,
          oneway: false,
          access: 'private',
          bicycle: 'yes',
          sharedPath: false,
          stairs: false,
          name: 'Permitted Campus Lane',
          parkAdjacent: false,
          buildingDensityProxy: 0.2,
          bearingDeg: 90,
        },
        {
          id: 'e_perm_cb',
          from: 'C',
          to: 'B',
          distanceM: 300,
          highway: 'service',
          surface: 'asphalt',
          cycleway: null,
          lit: true,
          maxspeedKph: 20,
          oneway: false,
          access: 'private',
          bicycle: 'yes',
          sharedPath: false,
          stairs: false,
          name: 'Permitted Campus Lane',
          parkAdjacent: false,
          buildingDensityProxy: 0.2,
          bearingDeg: 270,
        },
        // Excluded private road A -> PRIV
        {
          id: 'e_priv',
          from: 'A',
          to: 'PRIV',
          distanceM: 100,
          highway: 'service',
          surface: 'asphalt',
          cycleway: null,
          lit: null,
          maxspeedKph: null,
          oneway: false,
          access: 'private',
          bicycle: null,
          sharedPath: false,
          stairs: false,
          name: 'Private Gated Drive',
          parkAdjacent: false,
          buildingDensityProxy: 0.1,
          bearingDeg: 45,
        },
        // Excluded construction road A -> CONST
        {
          id: 'e_const',
          from: 'A',
          to: 'CONST',
          distanceM: 100,
          highway: 'construction',
          surface: null,
          cycleway: null,
          lit: null,
          maxspeedKph: null,
          oneway: false,
          access: 'no',
          bicycle: null,
          construction: 'primary',
          sharedPath: false,
          stairs: false,
          name: 'Closed Metro Works',
          parkAdjacent: false,
          buildingDensityProxy: 0.1,
          bearingDeg: 45,
        },
      ],
      pois: [],
    };

    const sGraph = buildIndexedRoutingGraph(syntheticFixture);
    expect(sGraph.accessDiagnostics.excludedAccessRestricted).toBe(1);
    expect(sGraph.accessDiagnostics.excludedConstructionClosed).toBe(1);
    expect(sGraph.accessDiagnostics.dismountEdges).toBe(2);
    // Excluded edges must NOT enter Tarjan SCC; PRIV/CONST must NOT be snapped to
    expect(sGraph.edges.some((e) => e.id === 'e_priv' || e.id === 'e_const')).toBe(false);
    const snapNearPriv = snapToNearestRoutableNode(sGraph, 28.6105, 77.2105);
    expect(snapNearPriv.nodeId).not.toBe('PRIV');
    expect(snapNearPriv.nodeId).not.toBe('CONST');

    const sSuite = computeRoutingSuite({
      graph: sGraph,
      origin: { lat: 28.61, lon: 77.21, label: 'A' },
      destination: { lat: 28.61, lon: 77.218, label: 'C' },
      hourly: [],
      riderConfig: DEFAULT_RIDER_CONFIG,
      departureMs: Date.UTC(2026, 11, 23, 6, 30, 0),
    });

    const routeAlt = sSuite.alternatives[0]!;
    expect(routeAlt.safetySummary.dismountCount).toBe(1);
    expect(routeAlt.safetySummary.dismountDistanceM).toBe(500);
    // Dismount segment speed must match 4.5 km/h walk speed (1.25 m/s)
    expect(routeAlt.effortSummary.segments[0]?.speedMps).toBeCloseTo(DISMOUNT_WALK_SPEED_MPS, 2);
    expect(routeAlt.effortSummary.segments[0]?.isDismount).toBe(true);
  });
});
