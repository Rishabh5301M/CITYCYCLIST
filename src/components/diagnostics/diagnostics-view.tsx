'use client';

import * as React from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  Copy,
  Database,
  Loader2,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import { DataPipelineLiveCheck } from '@/components/data-pipeline-live-check';
import { EnginePhysicsSandbox } from '@/components/engine-physics-sandbox';
import { RoutingParetoSandbox } from '@/components/routing-pareto-sandbox';
import { SafetyThermalSandbox } from '@/components/safety-thermal-sandbox';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { CITY_LIST } from '@/lib/constants';
import type { CityGraphFixtureMeta, GraphAccessDiagnostics } from '@/types/citycyclist';

type HealthStatus = 'idle' | 'checking' | 'operational' | 'degraded' | 'unavailable';

interface DiagnosticRow {
  id: string;
  service: string;
  endpoint: string;
  status: HealthStatus;
  detail: string;
  statusCode?: string;
  latencyMs?: number;
  checkedAt?: string;
  warning?: string | null;
}

interface DiagnosticsViewProps {
  supabaseActive: boolean;
}

function statusBadge(status: HealthStatus) {
  switch (status) {
    case 'operational':
      return (
        <Badge variant="measured">
          <CheckCircle2 className="h-3 w-3" />
          Operational
        </Badge>
      );
    case 'degraded':
      return (
        <Badge variant="estimated">
          <AlertTriangle className="h-3 w-3" />
          Degraded
        </Badge>
      );
    case 'unavailable':
      return (
        <Badge variant="unknown" className="border-[var(--status-error-fg)]/30 bg-[var(--status-error-bg)] text-[var(--status-error-fg)]">
          <XCircle className="h-3 w-3" />
          Unavailable
        </Badge>
      );
    case 'checking':
      return (
        <Badge variant="modelled">
          <Loader2 className="h-3 w-3 animate-spin" />
          Checking
        </Badge>
      );
    default:
      return <Badge variant="unknown">Not checked</Badge>;
  }
}

export function DiagnosticsView({ supabaseActive }: DiagnosticsViewProps) {
  const [rows, setRows] = React.useState<DiagnosticRow[]>([
    ...CITY_LIST.map((c) => ({
      id: `graph_${c.id}`,
      service: `OSM City Graph — ${c.name}`,
      endpoint: `/api/graph?city=${c.id}&summary=1`,
      status: 'idle' as HealthStatus,
      detail: 'Not checked yet',
    })),
    {
      id: 'env',
      service: 'Open-Meteo CAMS & Weather',
      endpoint: '/api/environment?lat=28.6315&lon=77.2167&hours=12&pastDays=0',
      status: 'idle',
      detail: 'Not checked yet',
    },
    {
      id: 'stations',
      service: 'OpenAQ v3 Ground Stations',
      endpoint: '/api/stations?lat=28.6315&lon=77.2167&radiusKm=15',
      status: 'idle',
      detail: 'Not checked yet',
    },
    {
      id: 'routing',
      service: 'Routing Engine & Web Worker',
      endpoint: 'client-worker',
      status: 'idle',
      detail: 'Not checked yet',
    },
    {
      id: 'ai',
      service: 'AI Assistant Backend',
      endpoint: '/api/ai/assistant',
      status: 'idle',
      detail: 'Not checked yet',
    },
    {
      id: 'persistence',
      service: 'Cache & Persistence',
      endpoint: 'storage-mode',
      status: 'idle',
      detail: supabaseActive
        ? 'Supabase PostgreSQL/PostGIS env vars detected (no public health probe).'
        : 'Client localStorage default (no public health probe).',
    },
  ]);

  const [running, setRunning] = React.useState(false);
  const [lastChecked, setLastChecked] = React.useState<string | null>(null);
  const [copiedJson, setCopiedJson] = React.useState(false);

  const runVerification = React.useCallback(async () => {
    setRunning(true);
    setRows((prev) =>
      prev.map((r) => ({ ...r, status: 'checking', detail: 'Running check…', warning: null })),
    );

    const updated = await Promise.all(
      rows.map(async (item): Promise<DiagnosticRow> => {
        const started = performance.now();
        const checkedAt = new Date().toISOString();

        if (item.id === 'routing') {
          const workerAvailable = typeof Worker !== 'undefined';
          return {
            ...item,
            status: workerAvailable ? 'operational' : 'degraded',
            detail: workerAvailable
              ? 'Web Worker API available; hard-access rules run before SCC snapping.'
              : 'Web Worker unavailable in this browser; fallback execution applies.',
            latencyMs: Math.round(performance.now() - started),
            checkedAt,
          };
        }

        if (item.id === 'persistence') {
          return {
            ...item,
            status: 'degraded',
            detail: supabaseActive
              ? 'Supabase server adapter configured (no public health probe exposed).'
              : 'Client localStorage default (no public health probe).',
            latencyMs: Math.round(performance.now() - started),
            checkedAt,
          };
        }

        try {
          const res = await fetch(item.endpoint, { cache: 'no-store' });
          const latencyMs = Math.round(performance.now() - started);

          if (!res.ok) {
            return {
              ...item,
              status: res.status >= 500 ? 'unavailable' : 'degraded',
              detail: `HTTP ${res.status} returned from ${item.endpoint}`,
              statusCode: `http_${res.status}`,
              latencyMs,
              checkedAt,
            };
          }

          const json = (await res.json()) as Record<string, unknown>;

          if (item.id.startsWith('graph_')) {
            const meta = json.meta as CityGraphFixtureMeta | undefined;
            const access = json.accessDiagnostics as GraphAccessDiagnostics | undefined;
            if (!meta) {
              return {
                ...item,
                status: 'unavailable',
                detail: 'Missing graph metadata payload.',
                latencyMs,
                checkedAt,
              };
            }
            const excl = access
              ? access.excludedBicycleNo +
                access.excludedAccessRestricted +
                access.excludedFootwayPedestrian +
                access.excludedConstructionClosed
              : 0;
            const hasLegacyWarn = Boolean(access?.legacyFixtureWarning);
            return {
              ...item,
              status: hasLegacyWarn ? 'degraded' : 'operational',
              detail: `Cached bundle · ${meta.nodeCount.toLocaleString()} nodes · ${meta.edgeCount.toLocaleString()} edges · ${excl} hard-excluded edges`,
              warning: access?.legacyFixtureWarning ?? null,
              latencyMs,
              checkedAt,
            };
          }

          if (item.id === 'env') {
            const prov = String(json.provenance ?? 'unknown');
            const apiStatus = String(json.status ?? 'ok');
            const isOk = apiStatus === 'ok' && prov !== 'cached' && prov !== 'unknown';
            return {
              ...item,
              status: apiStatus === 'unavailable' ? 'unavailable' : isOk ? 'operational' : 'degraded',
              detail: `Resolution ~45 km · provenance=${prov} · status=${apiStatus}`,
              statusCode: prov,
              latencyMs,
              checkedAt,
            };
          }

          if (item.id === 'stations') {
            const stCode = String(json.statusCode ?? (json.status === 'available' ? 'available' : 'upstream_error'));
            const stCount = Array.isArray(json.stations) ? json.stations.length : 0;
            const reason = String(json.reason ?? '');
            const status: HealthStatus =
              json.status === 'available' && stCount > 0
                ? 'operational'
                : stCode === 'auth_error' || stCode === 'upstream_error'
                  ? 'unavailable'
                  : 'degraded';
            const detail =
              json.status === 'available'
                ? `[available] ${stCount} live measured station(s) within 15 km.`
                : stCode === 'ok_empty'
                  ? '[ok_empty] Authenticated query returned 0 stations within 15 km.'
                  : `[${stCode}] ${reason || 'Falling back to CAMS modelled forecast.'}`;
            return {
              ...item,
              status,
              statusCode: stCode,
              detail,
              latencyMs,
              checkedAt,
            };
          }

          // AI assistant backend
          const modeLabel = String(json.modeLabel ?? 'Ready');
          const isFallback = /deterministic|no llm key/i.test(modeLabel);
          return {
            ...item,
            status: isFallback ? 'degraded' : 'operational',
            detail: modeLabel,
            statusCode: isFallback ? 'deterministic_fallback' : 'llm_configured',
            latencyMs,
            checkedAt,
          };
        } catch (err) {
          return {
            ...item,
            status: 'unavailable',
            detail: err instanceof Error ? err.message : 'Request failed',
            latencyMs: Math.round(performance.now() - started),
            checkedAt,
          };
        }
      }),
    );

    setRows(updated);
    setLastChecked(new Date().toISOString());
    setRunning(false);
  }, [rows, supabaseActive]);

  const counts = React.useMemo(() => {
    let operational = 0;
    let degraded = 0;
    let unavailable = 0;
    for (const r of rows) {
      if (r.status === 'operational') operational += 1;
      else if (r.status === 'degraded') degraded += 1;
      else if (r.status === 'unavailable') unavailable += 1;
    }
    return { operational, degraded, unavailable };
  }, [rows]);

  const handleCopyJson = async () => {
    const payload = {
      generatedAt: lastChecked ?? new Date().toISOString(),
      persistenceMode: supabaseActive ? 'supabase_configured' : 'localStorage_default',
      summary: counts,
      services: rows.map((r) => ({
        id: r.id,
        service: r.service,
        status: r.status,
        statusCode: r.statusCode ?? null,
        detail: r.detail,
        warning: r.warning ?? null,
        latencyMs: r.latencyMs ?? null,
        checkedAt: r.checkedAt ?? null,
      })),
    };
    try {
      await navigator.clipboard.writeText(JSON.stringify(payload, null, 2));
      setCopiedJson(true);
      window.setTimeout(() => setCopiedJson(false), 2000);
    } catch {
      // Clipboard blocked in restricted browser contexts
    }
  };

  return (
    <div className="mx-auto w-full max-w-[1440px] space-y-6 px-4 py-6 sm:px-6 lg:px-8">
      {/* Header */}
      <header className="flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">Operational Health</p>
          <h1 className="text-2xl font-semibold tracking-tight text-foreground sm:text-3xl">
            Engine Diagnostics
          </h1>
          <p className="max-w-2xl text-sm text-muted-foreground">
            Live availability, OpenAQ authentication, city graph coverage, and cache status — zero
            fabricated checks.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="touch"
            variant="primary"
            className="md:min-h-[38px]"
            onClick={() => void runVerification()}
            disabled={running}
          >
            {running ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>Checking…</span>
              </>
            ) : (
              <>
                <RefreshCw className="h-4 w-4" />
                <span>Run Verification</span>
              </>
            )}
          </Button>
          <Button
            size="touch"
            variant="secondary"
            className="md:min-h-[38px]"
            onClick={() => void handleCopyJson()}
          >
            {copiedJson ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
            <span>{copiedJson ? 'Copied JSON' : 'Copy JSON Snapshot'}</span>
          </Button>
        </div>
      </header>

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Surface variant="flat" padding="md">
          <div className="text-[11px] text-muted-foreground">Operational</div>
          <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
            {counts.operational}
          </div>
        </Surface>
        <Surface variant="flat" padding="md">
          <div className="text-[11px] text-muted-foreground">Degraded</div>
          <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
            {counts.degraded}
          </div>
        </Surface>
        <Surface variant="flat" padding="md">
          <div className="text-[11px] text-muted-foreground">Unavailable</div>
          <div className="mt-1 font-sans text-2xl font-semibold text-foreground tabular-nums">
            {counts.unavailable}
          </div>
        </Surface>
        <Surface variant="flat" padding="md">
          <div className="text-[11px] text-muted-foreground">Last checked</div>
          <div className="mt-1 font-sans text-sm font-semibold text-foreground tabular-nums">
            {lastChecked ? new Date(lastChecked).toLocaleTimeString() : 'Not run'}
          </div>
        </Surface>
      </div>

      {/* Live System Self-Check rows */}
      <Surface variant="flat" padding="none" className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-4 py-3">
          <div className="flex items-center gap-2">
            <ShieldAlert className="h-4 w-4 text-[var(--brand-primary)]" />
            <h2 className="text-sm font-semibold text-foreground">Live System Self-Check</h2>
          </div>
          <div className="inline-flex items-center gap-1.5 text-[11px] text-muted-foreground">
            <Database className="h-3.5 w-3.5" />
            <span>
              Persistence: {supabaseActive ? 'Supabase PostGIS' : 'localStorage default'}
            </span>
          </div>
        </div>

        <div className="divide-y divide-border">
          {rows.map((r) => (
            <div key={r.id} className="space-y-2 px-4 py-3.5 text-xs">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="font-semibold text-foreground">{r.service}</div>
                  <div className="font-mono text-[11px] text-muted-foreground">{r.detail}</div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {r.latencyMs !== undefined ? (
                    <span className="font-sans text-[11px] text-muted-foreground tabular-nums">
                      {r.latencyMs} ms
                    </span>
                  ) : null}
                  {statusBadge(r.status)}
                </div>
              </div>
              {r.warning ? (
                <div className="rounded-md border border-[#C38A35]/30 bg-[var(--status-warning-bg)] px-3 py-2 text-[11px] text-[var(--status-warning-fg)]">
                  {r.warning}
                </div>
              ) : null}
              {r.checkedAt ? (
                <div className="text-[11px] text-muted-foreground tabular-nums">
                  Checked {new Date(r.checkedAt).toLocaleString()}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      </Surface>

      {/* Collapsible Developer Engine Sandboxes */}
      <details className="group rounded-2xl border border-border bg-surface-solid shadow-sm">
        <summary className="flex min-h-[52px] cursor-pointer list-none items-center justify-between gap-3 px-4 py-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&::-webkit-details-marker]:hidden">
          <div>
            <h2 className="text-sm font-semibold text-foreground">Developer Engine Sandboxes</h2>
            <p className="text-xs text-muted-foreground">
              Interactive tools for data pipeline, effort and exposure, safety and solar geometry,
              and multi-objective routing.
            </p>
          </div>
          <ChevronDown className="h-4 w-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180" />
        </summary>

        <div className="space-y-8 border-t border-border p-4 sm:p-6">
          <div id="pipeline-check" className="scroll-mt-20">
            <DataPipelineLiveCheck />
          </div>
          <div id="physics-sandbox" className="scroll-mt-20 border-t border-border pt-6">
            <EnginePhysicsSandbox />
          </div>
          <div id="safety-sandbox" className="scroll-mt-20 border-t border-border pt-6">
            <SafetyThermalSandbox />
          </div>
          <div id="routing-sandbox" className="scroll-mt-20 border-t border-border pt-6">
            <RoutingParetoSandbox />
          </div>
        </div>
      </details>
    </div>
  );
}
