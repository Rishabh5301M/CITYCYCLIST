/**
 * CityCyclist — Routing Web Worker Client Wrapper
 *
 * Provides a clean Promise API with automatic stale-request cancellation
 * (latest slider position always wins) and synchronous Node/SSR fallback.
 */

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
import {
  computeRoundTripSuite,
  computeRoutingSuite,
  computeSmartDetour,
  type ComputeRoutingSuiteParams,
} from './explain';
import { buildIndexedRoutingGraph, type IndexedRoutingGraph } from './graph-utils';
import type {
  RoutingWorkerRequest,
  RoutingWorkerResponse,
} from '@/workers/routing.worker';

interface PendingTask {
  resolve: (value: RoutingWorkerResponse) => void;
  reject: (reason: Error) => void;
}

export class RoutingWorkerClient {
  private worker: Worker | null = null;
  private readonly pending = new Map<string, PendingTask>();
  private readonly initializedCities = new Set<CityId>();
  private readonly syncGraphCache = new Map<CityId, IndexedRoutingGraph>();
  private latestRoutesRequestId: string | null = null;
  private seq = 0;

  private nextId(prefix: string): string {
    this.seq += 1;
    return `${prefix}_${this.seq}_${Date.now()}`;
  }

  private ensureWorker(): Worker | null {
    if (typeof window === 'undefined' || typeof Worker === 'undefined') {
      return null;
    }
    if (this.worker) return this.worker;

    try {
      this.worker = new Worker(
        new URL('../../workers/routing.worker.ts', import.meta.url),
        { type: 'module' },
      );
      this.worker.onmessage = (event: MessageEvent<RoutingWorkerResponse>) => {
        const msg = event.data;
        const task = this.pending.get(msg.requestId);
        if (!task) return;
        this.pending.delete(msg.requestId);
        if (msg.type === 'ERROR') {
          task.reject(new Error(msg.error));
        } else {
          task.resolve(msg);
        }
      };
      this.worker.onerror = (err) => {
        for (const [, task] of this.pending) {
          task.reject(new Error(err.message || 'Routing worker crashed.'));
        }
        this.pending.clear();
        this.worker = null;
      };
      return this.worker;
    } catch {
      return null;
    }
  }

  private post(req: RoutingWorkerRequest): Promise<RoutingWorkerResponse> {
    const worker = this.ensureWorker();
    if (!worker) {
      return Promise.reject(new Error('Web Worker unavailable.'));
    }
    return new Promise((resolve, reject) => {
      this.pending.set(req.requestId, { resolve, reject });
      worker.postMessage(req);
    });
  }

  hasCity(cityId: CityId): boolean {
    return this.initializedCities.has(cityId) || this.syncGraphCache.has(cityId);
  }

  async initCity(
    cityId: CityId,
    fixture: CityGraphFixture,
  ): Promise<{ nodeCount: number; edgeCount: number; largestSccRatio: number }> {
    const worker = this.ensureWorker();
    if (!worker) {
      const indexed = buildIndexedRoutingGraph(fixture);
      this.syncGraphCache.set(cityId, indexed);
      this.initializedCities.add(cityId);
      return {
        nodeCount: indexed.nodes.length,
        edgeCount: indexed.edges.length,
        largestSccRatio: indexed.largestComponentRatio,
      };
    }

    const requestId = this.nextId('init');
    const resp = await this.post({ type: 'INIT_CITY', requestId, cityId, fixture });
    if (resp.type !== 'INIT_OK') {
      throw new Error(`Unexpected worker response for INIT_CITY: ${resp.type}`);
    }
    this.initializedCities.add(cityId);
    return {
      nodeCount: resp.nodeCount,
      edgeCount: resp.edgeCount,
      largestSccRatio: resp.largestSccRatio,
    };
  }

  async computeRoutes(
    cityId: CityId,
    payload: Omit<ComputeRoutingSuiteParams, 'graph' | 'requestId'>,
  ): Promise<RoutingSuiteResult | null> {
    // Cancel any stale in-flight routes request so latest slider wins
    if (this.latestRoutesRequestId) {
      const staleId = this.latestRoutesRequestId;
      this.worker?.postMessage({ type: 'CANCEL', requestId: staleId } satisfies RoutingWorkerRequest);
      this.pending.delete(staleId);
    }

    const requestId = this.nextId('routes');
    this.latestRoutesRequestId = requestId;

    const worker = this.ensureWorker();
    if (!worker) {
      const graph = this.syncGraphCache.get(cityId);
      if (!graph) throw new Error(`City graph "${cityId}" not initialized.`);
      return computeRoutingSuite({ ...payload, graph, requestId });
    }

    const resp = await this.post({ type: 'COMPUTE_ROUTES', requestId, cityId, payload });
    if (this.latestRoutesRequestId !== requestId) {
      return null; // Superseded by a newer request
    }
    if (resp.type !== 'ROUTES_OK') {
      throw new Error(`Unexpected worker response for COMPUTE_ROUTES: ${resp.type}`);
    }
    return resp.result;
  }

  async computeRoundTrip(
    cityId: CityId,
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
    },
  ): Promise<RoundTripResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      const graph = this.syncGraphCache.get(cityId);
      if (!graph) throw new Error(`City graph "${cityId}" not initialized.`);
      return computeRoundTripSuite({ ...payload, graph });
    }

    const requestId = this.nextId('loop');
    const resp = await this.post({ type: 'COMPUTE_ROUND_TRIP', requestId, cityId, payload });
    if (resp.type !== 'ROUND_TRIP_OK') {
      throw new Error(`Unexpected worker response for COMPUTE_ROUND_TRIP: ${resp.type}`);
    }
    return resp.result;
  }

  async computeSmartDetour(
    cityId: CityId,
    payload: {
      referenceAlternative: RoutedAlternative;
      blockedEdgeId: string;
      hourly: EnvHourlyPoint[];
      stationsResult?: StationLookupResult | null;
      riderConfig: RiderConfig;
      departureMs: number;
      activeHazards?: HazardReport[];
      envProvenance?: 'modelled' | 'cached' | 'unknown';
    },
  ): Promise<SmartDetourResult> {
    const worker = this.ensureWorker();
    if (!worker) {
      const graph = this.syncGraphCache.get(cityId);
      if (!graph) throw new Error(`City graph "${cityId}" not initialized.`);
      return computeSmartDetour({ ...payload, graph });
    }

    const requestId = this.nextId('detour');
    const resp = await this.post({ type: 'COMPUTE_SMART_DETOUR', requestId, cityId, payload });
    if (resp.type !== 'DETOUR_OK') {
      throw new Error(`Unexpected worker response for COMPUTE_SMART_DETOUR: ${resp.type}`);
    }
    return resp.result;
  }

  dispose(): void {
    this.worker?.terminate();
    this.worker = null;
    this.pending.clear();
    this.initializedCities.clear();
    this.syncGraphCache.clear();
  }
}
