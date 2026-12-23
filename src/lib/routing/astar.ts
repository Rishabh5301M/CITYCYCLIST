/**
 * CityCyclist — Module A3: Binary Min-Heap A*, Multi-Stop, Round-Trip & Candidates
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Uses flat typed arrays + binary min-heap (zero Array.sort() inside A*).
 */

import { ROUTE_PROFILES } from '@/lib/constants';
import type { ObjectiveWeights, RouteProfileId } from '@/types/citycyclist';
import {
  computeMinCostPerMeter,
  computePerMeterEdgeCost,
  normalizeObjectiveWeights,
  type NormalizedWeights,
  type PrecomputedEdgeCache,
} from './cost';
import {
  haversineDistanceM,
  snapToNearestRoutableNode,
  type IndexedRoutingGraph,
} from './graph-utils';

/* -------------------------------------------------------------------------- */
/*  Binary Min-Heap Priority Queue                                            */
/* -------------------------------------------------------------------------- */

export class MinHeap {
  private readonly nodes: number[] = [];
  private readonly priorities: number[] = [];

  get size(): number {
    return this.nodes.length;
  }

  push(nodeIdx: number, priority: number): void {
    const i = this.nodes.length;
    this.nodes.push(nodeIdx);
    this.priorities.push(priority);
    this.siftUp(i);
  }

  pop(): { nodeIdx: number; priority: number } | null {
    const n = this.nodes.length;
    if (n === 0) return null;
    const topNode = this.nodes[0]!;
    const topPrio = this.priorities[0]!;
    const lastNode = this.nodes.pop()!;
    const lastPrio = this.priorities.pop()!;
    if (n > 1) {
      this.nodes[0] = lastNode;
      this.priorities[0] = lastPrio;
      this.siftDown(0);
    }
    return { nodeIdx: topNode, priority: topPrio };
  }

  private siftUp(idx: number): void {
    let i = idx;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (this.priorities[i]! >= this.priorities[parent]!) break;
      this.swap(i, parent);
      i = parent;
    }
  }

  private siftDown(idx: number): void {
    let i = idx;
    const len = this.nodes.length;
    while (true) {
      const left = (i << 1) + 1;
      const right = left + 1;
      let smallest = i;
      if (left < len && this.priorities[left]! < this.priorities[smallest]!) {
        smallest = left;
      }
      if (right < len && this.priorities[right]! < this.priorities[smallest]!) {
        smallest = right;
      }
      if (smallest === i) break;
      this.swap(i, smallest);
      i = smallest;
    }
  }

  private swap(a: number, b: number): void {
    const tn = this.nodes[a]!;
    const tp = this.priorities[a]!;
    this.nodes[a] = this.nodes[b]!;
    this.priorities[a] = this.priorities[b]!;
    this.nodes[b] = tn;
    this.priorities[b] = tp;
  }
}

/* -------------------------------------------------------------------------- */
/*  A* Search with Strictly Admissible Heuristic & Constraint Relaxation      */
/* -------------------------------------------------------------------------- */

export interface AStarOptions {
  maxIterations?: number;
  excludedEdgeIndices?: Set<number>;
  edgePenaltyMap?: Map<number, number>;
  /** Default 1.0 (admissible A*). Pass 0.0 for exact Dijkstra verification. */
  heuristicScale?: number;
  isEbike?: boolean;
  /** Allow softening hard exclusions automatically if no strict path exists. */
  allowSoftRelax?: boolean;
}

export interface AStarPathResult {
  found: boolean;
  nodeIndices: number[];
  edgeIndices: number[];
  totalCost: number;
  iterations: number;
  constraintRelaxedWarning: string | null;
}

function runAStarCore(
  graph: IndexedRoutingGraph,
  cache: PrecomputedEdgeCache,
  startIdx: number,
  goalIdx: number,
  w: NormalizedWeights,
  options: AStarOptions,
  relaxHardExclusions: boolean,
): AStarPathResult {
  if (startIdx === goalIdx) {
    return {
      found: true,
      nodeIndices: [startIdx],
      edgeIndices: [],
      totalCost: 0,
      iterations: 0,
      constraintRelaxedWarning: null,
    };
  }

  const nodeCount = graph.nodes.length;
  const goalNode = graph.nodes[goalIdx];
  if (!goalNode) {
    return {
      found: false,
      nodeIndices: [],
      edgeIndices: [],
      totalCost: Infinity,
      iterations: 0,
      constraintRelaxedWarning: null,
    };
  }

  const isEbike = options.isEbike ?? false;
  const hScale = options.heuristicScale ?? 1.0;
  const minPerMeter = hScale > 0 ? computeMinCostPerMeter(cache, w, isEbike) * hScale : 0;
  const maxIter = options.maxIterations ?? Math.max(25_000, nodeCount * 8);
  const excluded = options.excludedEdgeIndices;
  const penaltyMap = options.edgePenaltyMap;

  const gScore = new Float64Array(nodeCount).fill(Infinity);
  const closed = new Uint8Array(nodeCount);
  const prevNode = new Int32Array(nodeCount).fill(-1);
  const prevEdge = new Int32Array(nodeCount).fill(-1);

  const heap = new MinHeap();
  gScore[startIdx] = 0;
  const startNode = graph.nodes[startIdx]!;
  const startH =
    minPerMeter > 0
      ? haversineDistanceM(startNode.lat, startNode.lon, goalNode.lat, goalNode.lon) * minPerMeter
      : 0;
  heap.push(startIdx, startH);

  let iterations = 0;
  let reached = false;

  while (heap.size > 0 && iterations < maxIter) {
    const popped = heap.pop();
    if (!popped) break;
    const u = popped.nodeIdx;
    if (closed[u] === 1) continue;
    closed[u] = 1;
    iterations += 1;

    if (u === goalIdx) {
      reached = true;
      break;
    }

    const adj = graph.outgoing[u];
    if (!adj) continue;
    const uG = gScore[u]!;

    for (let k = 0; k < adj.length; k++) {
      const edgeIdx = adj[k]!;
      if (excluded && excluded.has(edgeIdx)) continue;

      if (!relaxHardExclusions && cache.hardExcluded[edgeIdx] === 1) continue;

      const edge = graph.edges[edgeIdx]!;
      const v = edge.toIdx;
      if (closed[v] === 1) continue;

      const dist = cache.distanceM[edgeIdx]!;
      let mult = relaxHardExclusions ? cache.softExclusionPenalty[edgeIdx]! : 1.0;
      if (penaltyMap) {
        const extra = penaltyMap.get(edgeIdx);
        if (extra !== undefined && extra > 1) mult *= extra;
      }

      const stepCost = computePerMeterEdgeCost(cache, edgeIdx, w, isEbike) * dist * mult;
      const tentativeG = uG + stepCost;

      if (tentativeG < gScore[v]!) {
        gScore[v] = tentativeG;
        prevNode[v] = u;
        prevEdge[v] = edgeIdx;

        let h = 0;
        if (minPerMeter > 0) {
          const vNode = graph.nodes[v]!;
          h =
            haversineDistanceM(vNode.lat, vNode.lon, goalNode.lat, goalNode.lon) * minPerMeter;
        }
        heap.push(v, tentativeG + h);
      }
    }
  }

  if (!reached) {
    return {
      found: false,
      nodeIndices: [],
      edgeIndices: [],
      totalCost: Infinity,
      iterations,
      constraintRelaxedWarning: null,
    };
  }

  const nodeIndices: number[] = [];
  const edgeIndices: number[] = [];
  let curr = goalIdx;
  while (curr !== -1) {
    nodeIndices.push(curr);
    const eIdx = prevEdge[curr]!;
    if (eIdx !== -1) edgeIndices.push(eIdx);
    curr = prevNode[curr]!;
  }
  nodeIndices.reverse();
  edgeIndices.reverse();

  return {
    found: true,
    nodeIndices,
    edgeIndices,
    totalCost: gScore[goalIdx]!,
    iterations,
    constraintRelaxedWarning: null,
  };
}

export function findPathAStar(
  graph: IndexedRoutingGraph,
  cache: PrecomputedEdgeCache,
  startIdx: number,
  goalIdx: number,
  weights: ObjectiveWeights,
  options: AStarOptions = {},
): AStarPathResult {
  const w = normalizeObjectiveWeights(weights);
  const strict = runAStarCore(graph, cache, startIdx, goalIdx, w, options, false);
  if (strict.found) return strict;

  const allowSoft = options.allowSoftRelax ?? true;
  if (!allowSoft) return strict;

  // Retry converting hard exclusions into heavy soft penalties
  const relaxed = runAStarCore(graph, cache, startIdx, goalIdx, w, options, true);
  if (relaxed.found) {
    const usedAvoidZone = relaxed.edgeIndices.some((i) => cache.avoidZoneHit[i] === 1);
    const usedStairs = relaxed.edgeIndices.some((i) => cache.stairsFlag[i] === 1);
    const usedUnpaved = relaxed.edgeIndices.some((i) => cache.unpavedFlag[i] === 1);
    const usedNoCw = relaxed.edgeIndices.some((i) => cache.noCyclewayFlag[i] === 1);
    const reasons: string[] = [];
    if (usedAvoidZone) reasons.push('avoid zone');
    if (usedStairs) reasons.push('stairs');
    if (usedUnpaved) reasons.push('unpaved surface');
    if (usedNoCw) reasons.push('missing cycleway');

    relaxed.constraintRelaxedWarning =
      reasons.length > 0
        ? `Strict hard constraints yielded no path — softened (${reasons.join(', ')}) with heavy penalty.`
        : 'Strict hard constraints yielded no path — softened exclusions with heavy penalty.';
  }
  return relaxed;
}

/* -------------------------------------------------------------------------- */
/*  Multi-Stop Waypoint Chaining                                              */
/* -------------------------------------------------------------------------- */

export function routeThroughWaypoints(
  graph: IndexedRoutingGraph,
  cache: PrecomputedEdgeCache,
  waypointNodeIndices: number[],
  weights: ObjectiveWeights,
  options: AStarOptions = {},
): AStarPathResult {
  if (waypointNodeIndices.length < 2) {
    return {
      found: false,
      nodeIndices: [],
      edgeIndices: [],
      totalCost: Infinity,
      iterations: 0,
      constraintRelaxedWarning: null,
    };
  }

  const allNodes: number[] = [];
  const allEdges: number[] = [];
  let totalCost = 0;
  let totalIter = 0;
  const warnings: string[] = [];

  for (let i = 0; i < waypointNodeIndices.length - 1; i++) {
    const a = waypointNodeIndices[i]!;
    const b = waypointNodeIndices[i + 1]!;
    const leg = findPathAStar(graph, cache, a, b, weights, options);
    totalIter += leg.iterations;
    if (!leg.found) {
      return {
        found: false,
        nodeIndices: [],
        edgeIndices: [],
        totalCost: Infinity,
        iterations: totalIter,
        constraintRelaxedWarning: null,
      };
    }
    if (leg.constraintRelaxedWarning) warnings.push(leg.constraintRelaxedWarning);
    totalCost += leg.totalCost;
    if (i === 0) {
      allNodes.push(...leg.nodeIndices);
    } else {
      allNodes.push(...leg.nodeIndices.slice(1));
    }
    allEdges.push(...leg.edgeIndices);
  }

  return {
    found: true,
    nodeIndices: allNodes,
    edgeIndices: allEdges,
    totalCost,
    iterations: totalIter,
    constraintRelaxedWarning: warnings.length > 0 ? Array.from(new Set(warnings)).join(' ') : null,
  };
}

/* -------------------------------------------------------------------------- */
/*  Length-Weighted Jaccard Edge Overlap                                      */
/* -------------------------------------------------------------------------- */

export function computeWeightedJaccardOverlap(
  edgesA: number[],
  edgesB: number[],
  cache: PrecomputedEdgeCache,
): number {
  if (edgesA.length === 0 && edgesB.length === 0) return 1;
  const setA = new Set(edgesA);
  const setB = new Set(edgesB);

  let intersectionM = 0;
  let unionM = 0;

  for (const e of setA) {
    const d = cache.distanceM[e] ?? 0;
    unionM += d;
    if (setB.has(e)) intersectionM += d;
  }
  for (const e of setB) {
    if (!setA.has(e)) unionM += cache.distanceM[e] ?? 0;
  }

  return unionM > 0 ? intersectionM / unionM : 0;
}

/* -------------------------------------------------------------------------- */
/*  Candidate Generator: 10 Preset Profiles + Custom + Iterative Overlap      */
/* -------------------------------------------------------------------------- */

export interface CandidatePathEntry {
  edgeIndices: number[];
  nodeIndices: number[];
  totalCost: number;
  matchedProfiles: RouteProfileId[];
  primaryProfileId: RouteProfileId;
  weightsUsed: ObjectiveWeights;
  constraintRelaxedWarning: string | null;
}

const ALL_PRESET_PROFILES: RouteProfileId[] = [
  'fastest',
  'cleanest',
  'flattest',
  'safest',
  'quietest',
  'coolest',
  'smoothest',
  'balanced',
  'ebike',
  'beginner',
];

export function generateCandidatePaths(params: {
  graph: IndexedRoutingGraph;
  cache: PrecomputedEdgeCache;
  waypointNodeIndices: number[];
  customWeights?: ObjectiveWeights;
  isEbike?: boolean;
  dedupOverlapThreshold?: number;
  excludedEdgeIndices?: Set<number>;
}): CandidatePathEntry[] {
  const { graph, cache, waypointNodeIndices, customWeights, isEbike, excludedEdgeIndices } = params;
  const dedupThreshold = params.dedupOverlapThreshold ?? 0.88;

  const rawCandidates: CandidatePathEntry[] = [];

  // 1. Run all 10 preset profiles
  for (const profileId of ALL_PRESET_PROFILES) {
    const profile = ROUTE_PROFILES[profileId];
    const pathRes = routeThroughWaypoints(graph, cache, waypointNodeIndices, profile.weights, {
      isEbike: profileId === 'ebike' ? true : isEbike,
      excludedEdgeIndices,
    });
    if (!pathRes.found || pathRes.edgeIndices.length === 0) continue;
    rawCandidates.push({
      edgeIndices: pathRes.edgeIndices,
      nodeIndices: pathRes.nodeIndices,
      totalCost: pathRes.totalCost,
      matchedProfiles: [profileId],
      primaryProfileId: profileId,
      weightsUsed: profile.weights,
      constraintRelaxedWarning: pathRes.constraintRelaxedWarning,
    });
  }

  // 2. Run active custom weights (tagged balanced if unique)
  if (customWeights) {
    const customRes = routeThroughWaypoints(graph, cache, waypointNodeIndices, customWeights, {
      isEbike,
      excludedEdgeIndices,
    });
    if (customRes.found && customRes.edgeIndices.length > 0) {
      rawCandidates.push({
        edgeIndices: customRes.edgeIndices,
        nodeIndices: customRes.nodeIndices,
        totalCost: customRes.totalCost,
        matchedProfiles: ['balanced'],
        primaryProfileId: 'balanced',
        weightsUsed: customWeights,
        constraintRelaxedWarning: customRes.constraintRelaxedWarning,
      });
    }
  }

  // 3. Iterative edge-overlap penalty variants to uncover distinct corridors
  const baseWeights = customWeights ?? ROUTE_PROFILES.balanced.weights;
  const penaltyMap = new Map<number, number>();
  const penaltyFactors = [1.9, 2.2, 2.5, 2.8];

  for (let i = 0; i < penaltyFactors.length; i++) {
    const seed = rawCandidates[i] ?? rawCandidates[0];
    if (!seed) break;
    const factor = penaltyFactors[i]!;
    for (const eIdx of seed.edgeIndices) {
      penaltyMap.set(eIdx, Math.max(penaltyMap.get(eIdx) ?? 1, factor));
    }
    const altRes = routeThroughWaypoints(graph, cache, waypointNodeIndices, baseWeights, {
      edgePenaltyMap: penaltyMap,
      isEbike,
      excludedEdgeIndices,
    });
    if (altRes.found && altRes.edgeIndices.length > 0) {
      rawCandidates.push({
        edgeIndices: altRes.edgeIndices,
        nodeIndices: altRes.nodeIndices,
        totalCost: altRes.totalCost,
        matchedProfiles: [],
        primaryProfileId: 'balanced',
        weightsUsed: baseWeights,
        constraintRelaxedWarning: altRes.constraintRelaxedWarning,
      });
    }
  }

  // 4. Deduplicate near-identical edge sequences using length-weighted Jaccard overlap
  const deduped: CandidatePathEntry[] = [];
  for (const cand of rawCandidates) {
    let merged = false;
    for (const kept of deduped) {
      const overlap = computeWeightedJaccardOverlap(cand.edgeIndices, kept.edgeIndices, cache);
      if (overlap > dedupThreshold) {
        for (const p of cand.matchedProfiles) {
          if (!kept.matchedProfiles.includes(p)) kept.matchedProfiles.push(p);
        }
        // Keep the lower-cost representative when merging
        if (cand.totalCost < kept.totalCost && cand.matchedProfiles.length > 0) {
          kept.edgeIndices = cand.edgeIndices;
          kept.nodeIndices = cand.nodeIndices;
          kept.totalCost = cand.totalCost;
        }
        merged = true;
        break;
      }
    }
    if (!merged) {
      deduped.push({
        ...cand,
        matchedProfiles: [...cand.matchedProfiles],
      });
    }
  }

  return deduped;
}

/* -------------------------------------------------------------------------- */
/*  Round-Trip Loop Generator                                                 */
/* -------------------------------------------------------------------------- */

export interface RoundTripPathCandidate {
  found: boolean;
  edgeIndices: number[];
  nodeIndices: number[];
  achievedDistanceM: number;
  overlapRatio: number;
  outboundHubId: string | null;
  note: string;
}

export function generateRoundTripPath(params: {
  graph: IndexedRoutingGraph;
  cache: PrecomputedEdgeCache;
  originIdx: number;
  targetDistanceM: number;
  weights: ObjectiveWeights;
  headingBiasDeg?: number;
  isEbike?: boolean;
}): RoundTripPathCandidate {
  const { graph, cache, originIdx, targetDistanceM, weights, headingBiasDeg, isEbike } = params;
  const originNode = graph.nodes[originIdx];
  if (!originNode) {
    return {
      found: false,
      edgeIndices: [],
      nodeIndices: [],
      achievedDistanceM: 0,
      overlapRatio: 1,
      outboundHubId: null,
      note: 'Origin node not found in graph.',
    };
  }

  // Clamp radius nicely inside corridor diameter (~0.36x target loop length)
  const rawRadiusM = targetDistanceM * 0.36;
  const cosLat = Math.cos(originNode.lat * (Math.PI / 180));
  const baseHeading = headingBiasDeg ?? 0;
  const bearings = [0, 72, 144, 216, 288].map((b) => (baseHeading + b) % 360);

  let best: RoundTripPathCandidate | null = null;
  let bestScore = Infinity;

  for (const bearingDeg of bearings) {
    const rad = (bearingDeg * Math.PI) / 180;
    const hubLat = originNode.lat + (rawRadiusM * Math.cos(rad)) / 111_000;
    const hubLon = originNode.lon + (rawRadiusM * Math.sin(rad)) / (111_000 * cosLat);
    const hubSnap = snapToNearestRoutableNode(graph, hubLat, hubLon);
    if (hubSnap.nodeIndex === originIdx) continue;

    const outbound = findPathAStar(graph, cache, originIdx, hubSnap.nodeIndex, weights, {
      isEbike,
    });
    if (!outbound.found || outbound.edgeIndices.length < 2) continue;

    // Penalize outbound edges (and their reverse direction between the same pair)
    const reusePenalty = new Map<number, number>();
    const outboundPairs = new Set<string>();
    for (const eIdx of outbound.edgeIndices) {
      reusePenalty.set(eIdx, 2.8);
      const e = graph.edges[eIdx]!;
      outboundPairs.add(`${e.toIdx}:${e.fromIdx}`);
    }
    for (let i = 0; i < graph.edges.length; i++) {
      const e = graph.edges[i]!;
      if (outboundPairs.has(`${e.fromIdx}:${e.toIdx}`)) {
        reusePenalty.set(i, 2.6);
      }
    }

    const inbound = findPathAStar(graph, cache, hubSnap.nodeIndex, originIdx, weights, {
      edgePenaltyMap: reusePenalty,
      isEbike,
    });
    if (!inbound.found || inbound.edgeIndices.length < 2) continue;

    const combinedEdges = [...outbound.edgeIndices, ...inbound.edgeIndices];
    const combinedNodes = [...outbound.nodeIndices, ...inbound.nodeIndices.slice(1)];
    const achievedM = combinedEdges.reduce((sum, idx) => sum + (cache.distanceM[idx] ?? 0), 0);

    // Measure overlap using undirected node pairs so retracing the same street backwards counts
    const outUndir = new Set<string>();
    for (const eIdx of outbound.edgeIndices) {
      const e = graph.edges[eIdx]!;
      outUndir.add(e.fromIdx < e.toIdx ? `${e.fromIdx}:${e.toIdx}` : `${e.toIdx}:${e.fromIdx}`);
    }
    let sharedLen = 0;
    let totalInLen = 0;
    for (const eIdx of inbound.edgeIndices) {
      const e = graph.edges[eIdx]!;
      const len = cache.distanceM[eIdx] ?? 0;
      totalInLen += len;
      const key = e.fromIdx < e.toIdx ? `${e.fromIdx}:${e.toIdx}` : `${e.toIdx}:${e.fromIdx}`;
      if (outUndir.has(key)) sharedLen += len;
    }
    const overlapRatio = totalInLen > 0 ? sharedLen / totalInLen : 1;

    const distErr = Math.abs(achievedM - targetDistanceM) / Math.max(500, targetDistanceM);
    const score = distErr * 0.65 + overlapRatio * 0.85;

    if (score < bestScore) {
      bestScore = score;
      best = {
        found: true,
        edgeIndices: combinedEdges,
        nodeIndices: combinedNodes,
        achievedDistanceM: Math.round(achievedM),
        overlapRatio: Number(overlapRatio.toFixed(3)),
        outboundHubId: hubSnap.nodeId,
        note:
          overlapRatio < 0.5
            ? `Distinct loop via hub ${hubSnap.nodeId} (${Math.round(overlapRatio * 100)}% overlap).`
            : `Constrained corridor loop via hub ${hubSnap.nodeId} (${Math.round(overlapRatio * 100)}% street overlap — target may exceed corridor width).`,
      };
    }
  }

  return (
    best ?? {
      found: false,
      edgeIndices: [],
      nodeIndices: [],
      achievedDistanceM: 0,
      overlapRatio: 1,
      outboundHubId: null,
      note: 'Unable to construct a round-trip loop from this origin inside the cached corridor.',
    }
  );
}
