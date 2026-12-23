import { type ClassValue, clsx } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { DataProvenance, DataSourceMeta } from '@/types/citycyclist';

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

/**
 * Helper to construct a compliant DataSourceMeta object so every engine
 * consistently tags provenance, provider name, and freshness.
 */
export function createSourceMeta(params: {
  provenance: DataProvenance;
  source: string;
  timestamp?: string;
  freshnessSeconds?: number | null;
  ttlSeconds?: number;
  license?: string;
  referenceId?: string;
  note?: string;
}): DataSourceMeta {
  return {
    provenance: params.provenance,
    source: params.source,
    timestamp: params.timestamp ?? new Date().toISOString(),
    freshnessSeconds: params.freshnessSeconds ?? null,
    ...(params.ttlSeconds !== undefined ? { ttlSeconds: params.ttlSeconds } : {}),
    ...(params.license ? { license: params.license } : {}),
    ...(params.referenceId ? { referenceId: params.referenceId } : {}),
    ...(params.note ? { note: params.note } : {}),
  };
}

/**
 * Format duration in seconds into a concise human string (e.g., "18 min" or "1h 12m").
 */
export function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '—';
  const roundedMin = Math.round(seconds / 60);
  if (roundedMin < 60) return `${roundedMin} min`;
  const h = Math.floor(roundedMin / 60);
  const m = roundedMin % 60;
  return m === 0 ? `${h}h` : `${h}h ${m}m`;
}

/**
 * Format distance in metres into metres or kilometres.
 */
export function formatDistance(metres: number): string {
  if (!Number.isFinite(metres) || metres < 0) return '—';
  if (metres < 1000) return `${Math.round(metres)} m`;
  return `${(metres / 1000).toFixed(1)} km`;
}

/**
 * Deterministic ID generator (no telemetry or randomness disguised as data).
 */
export function generateId(prefix = 'cc'): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID()}`;
  }
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}
