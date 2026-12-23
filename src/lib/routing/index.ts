/**
 * CityCyclist — Module A (Multi-Objective Routing & Pareto Frontier) Barrel Export
 */

export {
  buildIndexedRoutingGraph,
  computeBearingDeg,
  haversineDistanceM,
  isPointInsideBbox,
  snapToNearestRoutableNode,
} from './graph-utils';
export type { IndexedEdge, IndexedRoutingGraph } from './graph-utils';

export {
  computeMinCostPerMeter,
  computePerMeterEdgeCost,
  normalizeObjectiveWeights,
  precomputeEdgeContext,
} from './cost';
export type {
  EdgePrecomputeContext,
  NormalizedWeights,
  PrecomputedEdgeCache,
} from './cost';

export {
  MinHeap,
  computeWeightedJaccardOverlap,
  findPathAStar,
  generateCandidatePaths,
  generateRoundTripPath,
  routeThroughWaypoints,
} from './astar';
export type {
  AStarOptions,
  AStarPathResult,
  CandidatePathEntry,
  RoundTripPathCandidate,
} from './astar';

export { applyParetoFrontier, strictlyDominates } from './pareto';
export type { ParetoFilterOutput } from './pareto';

export {
  computeRoundTripSuite,
  computeRoutingSuite,
  computeSmartDetour,
  evaluateCandidateRoute,
} from './explain';
export type { ComputeRoutingSuiteParams } from './explain';

export {
  fetchExternalCorridorFallback,
  findCoveringCityId,
} from './external-fallback';

export { RoutingWorkerClient } from './worker-client';

export {
  DISMOUNT_WALK_SPEED_KMH,
  DISMOUNT_WALK_SPEED_MPS,
  classifyEdgeAccess,
  summarizeGraphAccess,
} from './access';
export type { AccessTagInput } from './access';
