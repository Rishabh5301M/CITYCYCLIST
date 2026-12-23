/**
 * CityCyclist — Dedicated Routing Web Worker
 *
 * Caches deserialized IndexedRoutingGraph instances per cityId in memory so
 * dragging custom objective sliders never re-fetches or re-indexes city JSON.
 */

import {
  buildIndexedRoutingGraph,
  type IndexedRoutingGraph,
} from '@/lib/routing/graph-utils';
import {
  computeRoundTripSuite,
  computeRoutingSuite,
  computeSmartDetour,
  type ComputeRoutingSuiteParams,
} from '@/lib/routing/explain';
import type {
  CityGraphFixture,
  CityId,
  EnvHourlyPoint,
  HazardReport,
  ObjectiveWeights,
  RiderConfig,
  RoundTripResult,
  RoutedAlternative,
  RoutingSuiteResult,
  SmartDetourResult,
  StationLookupResult,
} from '@/types/citycyclist';

export type RoutingWorkerRequest =
  | { type: 'INIT_CITY'; requestId: string; cityId: CityId; fixture: CityGraphFixture }
  | {
      type: 'COMPUTE_ROUTES';
      requestId: string;
      cityId: CityId;
      payload: Omit<ComputeRoutingSuiteParams, 'graph' | 'requestId'>;
    }
  | {
      type: 'COMPUTE_ROUND_TRIP';
      requestId: string;
      cityId: CityId;
      payload: {
        origin: { lat: number; lon: number; label?: string };
        targetDistanceM: number;
        weights: ObjectiveWeights;
        headingBiasDeg?: number;
        hourly: EnvHourlyPoint[];
        stationsResult?: StationLookupResult | null;
        riderConfig: RiderConfig;
        departureMs: number;
        activeHazards?: HazardReport[];
        envProvenance?: 'modelled' | 'cached' | 'unknown';
      };
    }
  | {
      type: 'COMPUTE_SMART_DETOUR';
      requestId: string;
      cityId: CityId;
      payload: {
        referenceAlternative: RoutedAlternative;
        blockedEdgeId: string;
        hourly: EnvHourlyPoint[];
        stationsResult?: StationLookupResult | null;
        riderConfig: RiderConfig;
        departureMs: number;
        activeHazards?: HazardReport[];
        envProvenance?: 'modelled' | 'cached' | 'unknown';
      };
    }
  | { type: 'CANCEL'; requestId: string };

export type RoutingWorkerResponse =
  | { type: 'INIT_OK'; requestId: string; cityId: CityId; nodeCount: number; edgeCount: number; largestSccRatio: number }
  | { type: 'ROUTES_OK'; requestId: string; result: RoutingSuiteResult }
  | { type: 'ROUND_TRIP_OK'; requestId: string; result: RoundTripResult }
  | { type: 'DETOUR_OK'; requestId: string; result: SmartDetourResult }
  | { type: 'ERROR'; requestId: string; error: string };

const graphCache = new Map<CityId, IndexedRoutingGraph>();
const cancelledIds = new Set<string>();

self.onmessage = (event: MessageEvent<RoutingWorkerRequest>) => {
  const msg = event.data;

  if (msg.type === 'CANCEL') {
    cancelledIds.add(msg.requestId);
    return;
  }

  try {
    if (msg.type === 'INIT_CITY') {
      const indexed = buildIndexedRoutingGraph(msg.fixture);
      graphCache.set(msg.cityId, indexed);
      const reply: RoutingWorkerResponse = {
        type: 'INIT_OK',
        requestId: msg.requestId,
        cityId: msg.cityId,
        nodeCount: indexed.nodes.length,
        edgeCount: indexed.edges.length,
        largestSccRatio: indexed.largestComponentRatio,
      };
      self.postMessage(reply);
      return;
    }

    if (cancelledIds.has(msg.requestId)) {
      cancelledIds.delete(msg.requestId);
      return;
    }

    const graph = graphCache.get(msg.cityId);
    if (!graph) {
      const reply: RoutingWorkerResponse = {
        type: 'ERROR',
        requestId: msg.requestId,
        error: `City graph "${msg.cityId}" has not been initialized in routing worker.`,
      };
      self.postMessage(reply);
      return;
    }

    if (msg.type === 'COMPUTE_ROUTES') {
      const result = computeRoutingSuite({
        ...msg.payload,
        graph,
        requestId: msg.requestId,
      });
      if (cancelledIds.has(msg.requestId)) {
        cancelledIds.delete(msg.requestId);
        return;
      }
      self.postMessage({ type: 'ROUTES_OK', requestId: msg.requestId, result } satisfies RoutingWorkerResponse);
      return;
    }

    if (msg.type === 'COMPUTE_ROUND_TRIP') {
      const result = computeRoundTripSuite({
        ...msg.payload,
        graph,
      });
      if (cancelledIds.has(msg.requestId)) {
        cancelledIds.delete(msg.requestId);
        return;
      }
      self.postMessage({ type: 'ROUND_TRIP_OK', requestId: msg.requestId, result } satisfies RoutingWorkerResponse);
      return;
    }

    if (msg.type === 'COMPUTE_SMART_DETOUR') {
      const result = computeSmartDetour({
        ...msg.payload,
        graph,
      });
      self.postMessage({ type: 'DETOUR_OK', requestId: msg.requestId, result } satisfies RoutingWorkerResponse);
    }
  } catch (err) {
    self.postMessage({
      type: 'ERROR',
      requestId: msg.requestId,
      error: err instanceof Error ? err.message : String(err),
    } satisfies RoutingWorkerResponse);
  }
};
