/**
 * CityCyclist — Module A1: Graph Indexing & Largest-SCC Snapping
 *
 * Pure, deterministic TypeScript (zero React/DOM/Next.js imports).
 * Computes Tarjan's Strongly Connected Components (O(V + E)) so snapped
 * origin/destination pairs inside the main core can always reach one another
 * even across one-way street graphs (critical for San Francisco's 79.4% CC).
 */

import type {
  BoundingBox,
  CityGraphFixture,
  CityId,
  CompactGraphEdge,
  CompactGraphNode,
  EdgeAccessClassification,
  GraphAccessDiagnostics,
  SnapResult,
} from '@/types/citycyclist';
import { classifyEdgeAccess, summarizeGraphAccess } from './access';

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;

export function haversineDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat * 0.5) * Math.sin(dLat * 0.5) +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon * 0.5) *
      Math.sin(dLon * 0.5);
  return 2 * EARTH_RADIUS_M * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function computeBearingDeg(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const y = Math.sin((lon2 - lon1) * DEG_TO_RAD) * Math.cos(lat2 * DEG_TO_RAD);
  const x =
    Math.cos(lat1 * DEG_TO_RAD) * Math.sin(lat2 * DEG_TO_RAD) -
    Math.sin(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.cos((lon2 - lon1) * DEG_TO_RAD);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

export interface IndexedEdge {
  index: number;
  id: string;
  fromIdx: number;
  toIdx: number;
  raw: CompactGraphEdge;
  access: EdgeAccessClassification;
}

export interface IndexedRoutingGraph {
  cityId: CityId;
  bbox: BoundingBox;
  eleSource: 'open-meteo-glo90' | 'unavailable';
  tagCompleteness: CityGraphFixture['meta']['tagCompleteness'];
  nodes: CompactGraphNode[];
  nodeById: Map<string, CompactGraphNode>;
  nodeIndex: Map<string, number>;
  edges: IndexedEdge[];
  edgeById: Map<string, IndexedEdge>;
  /** Adjacency list indexed by node integer ID -> array of outgoing edge integer indices. */
  outgoing: number[][];
  /** Node indices in the largest strongly-connected routable core. */
  largestComponentNodeIndices: Set<number>;
  /** Sorted array copy for fast snapping iteration. */
  largestComponentList: number[];
  largestComponentRatio: number;
  accessDiagnostics: GraphAccessDiagnostics;
}

/**
 * Iterative Tarjan's Strongly Connected Components algorithm (zero recursion stack overflow risk).
 */
function findLargestStronglyConnectedComponent(
  nodeCount: number,
  outgoing: number[][],
  edges: IndexedEdge[],
): Set<number> {
  if (nodeCount === 0) return new Set();

  let currentIndex = 0;
  const indices = new Int32Array(nodeCount).fill(-1);
  const lowLink = new Int32Array(nodeCount);
  const onStack = new Uint8Array(nodeCount);
  const tarjanStack: number[] = [];

  let bestScc: number[] = [];

  // Iterative DFS frame stack
  const callNode: number[] = [];
  const callEdgePos: number[] = [];

  for (let start = 0; start < nodeCount; start++) {
    if (indices[start] !== -1) continue;

    indices[start] = currentIndex;
    lowLink[start] = currentIndex;
    currentIndex += 1;
    tarjanStack.push(start);
    onStack[start] = 1;
    callNode.push(start);
    callEdgePos.push(0);

    while (callNode.length > 0) {
      const topIdx = callNode.length - 1;
      const v = callNode[topIdx]!;
      const edgePos = callEdgePos[topIdx]!;
      const adj = outgoing[v] ?? [];

      if (edgePos < adj.length) {
        callEdgePos[topIdx] = edgePos + 1;
        const edgeIdx = adj[edgePos]!;
        const w = edges[edgeIdx]?.toIdx;
        if (w === undefined) continue;

        if (indices[w] === -1) {
          indices[w] = currentIndex;
          lowLink[w] = currentIndex;
          currentIndex += 1;
          tarjanStack.push(w);
          onStack[w] = 1;
          callNode.push(w);
          callEdgePos.push(0);
        } else if (onStack[w] === 1) {
          if (indices[w]! < lowLink[v]!) {
            lowLink[v] = indices[w]!;
          }
        }
      } else {
        callNode.pop();
        callEdgePos.pop();

        if (callNode.length > 0) {
          const parent = callNode[callNode.length - 1]!;
          if (lowLink[v]! < lowLink[parent]!) {
            lowLink[parent] = lowLink[v]!;
          }
        }

        if (lowLink[v] === indices[v]) {
          const scc: number[] = [];
          while (tarjanStack.length > 0) {
            const w = tarjanStack.pop()!;
            onStack[w] = 0;
            scc.push(w);
            if (w === v) break;
          }
          if (scc.length > bestScc.length) {
            bestScc = scc;
          }
        }
      }
    }
  }

  return new Set(bestScc);
}

/**
 * Builds an immutable, cache-friendly IndexedRoutingGraph from a CityGraphFixture.
 */
export function buildIndexedRoutingGraph(fixture: CityGraphFixture): IndexedRoutingGraph {
  const nodes = fixture.nodes;
  const nodeById = new Map<string, CompactGraphNode>();
  const nodeIndex = new Map<string, number>();

  for (let i = 0; i < nodes.length; i++) {
    const n = nodes[i]!;
    nodeById.set(n.id, n);
    nodeIndex.set(n.id, i);
  }

  const outgoing: number[][] = Array.from({ length: nodes.length }, () => []);
  const edges: IndexedEdge[] = [];
  const edgeById = new Map<string, IndexedEdge>();
  const accessDiagnostics = summarizeGraphAccess(fixture.edges);

  for (const raw of fixture.edges) {
    const access = classifyEdgeAccess(raw);
    if (access.status === 'excluded') continue;

    const fromIdx = nodeIndex.get(raw.from);
    const toIdx = nodeIndex.get(raw.to);
    if (fromIdx === undefined || toIdx === undefined || fromIdx === toIdx) continue;
    const index = edges.length;
    const indexed: IndexedEdge = { index, id: raw.id, fromIdx, toIdx, raw, access };
    edges.push(indexed);
    edgeById.set(raw.id, indexed);
    outgoing[fromIdx]?.push(index);
  }

  const largestScc = findLargestStronglyConnectedComponent(nodes.length, outgoing, edges);
  const largestComponentList = Array.from(largestScc);

  return {
    cityId: fixture.meta.cityId,
    bbox: fixture.meta.bbox,
    eleSource: fixture.meta.eleSource,
    tagCompleteness: fixture.meta.tagCompleteness,
    nodes,
    nodeById,
    nodeIndex,
    edges,
    edgeById,
    outgoing,
    largestComponentNodeIndices: largestScc,
    largestComponentList,
    largestComponentRatio:
      nodes.length > 0 ? Number((largestScc.size / nodes.length).toFixed(4)) : 0,
    accessDiagnostics,
  };
}

export function isPointInsideBbox(
  lat: number,
  lon: number,
  bbox: BoundingBox,
  paddingDeg = 0.002,
): boolean {
  const [west, south, east, north] = bbox;
  return (
    lon >= west - paddingDeg &&
    lon <= east + paddingDeg &&
    lat >= south - paddingDeg &&
    lat <= north + paddingDeg
  );
}

/**
 * Snaps a lat/lon coordinate to the nearest node strictly inside the largest
 * strongly-connected component so origin and destination are always mutually reachable.
 */
export function snapToNearestRoutableNode(
  graph: IndexedRoutingGraph,
  lat: number,
  lon: number,
  options?: { maxSnapDistanceM?: number },
): SnapResult {
  const outsideBboxWarning = !isPointInsideBbox(lat, lon, graph.bbox, 0.003);
  const pool =
    graph.largestComponentList.length > 0
      ? graph.largestComponentList
      : graph.nodes.map((_, i) => i);

  let bestIdx = pool[0] ?? 0;
  let bestDist = Infinity;

  for (const idx of pool) {
    const node = graph.nodes[idx];
    if (!node) continue;
    const d = haversineDistanceM(lat, lon, node.lat, node.lon);
    if (d < bestDist) {
      bestDist = d;
      bestIdx = idx;
    }
  }

  const chosen = graph.nodes[bestIdx]!;
  return {
    nodeIndex: bestIdx,
    nodeId: chosen.id,
    lat: chosen.lat,
    lon: chosen.lon,
    distanceM: Math.round(bestDist),
    outsideBboxWarning:
      outsideBboxWarning ||
      (options?.maxSnapDistanceM !== undefined && bestDist > options.maxSnapDistanceM),
  };
}
