/**
 * CityCyclist — Module C4: Hazard Report Validation & Spatial Matching Helpers
 *
 * Pure TypeScript utilities shared by repository layers, API routes, and
 * Module C safety evaluation inside A* routing loops.
 */

import { z } from 'zod';
import { createSourceMeta } from '@/lib/utils';
import type {
  CityId,
  HazardReport,
  HazardSeverity,
  HazardType,
  HazardVerificationStatus,
} from '@/types/citycyclist';

export const HAZARD_TTL_PRESETS = {
  '24h': 86_400,
  '7d': 7 * 86_400,
  '30d': 30 * 86_400,
} as const;

export type HazardTtlPreset = keyof typeof HAZARD_TTL_PRESETS;

export const C4_HAZARD_TYPES = [
  'broken_surface',
  'obstruction',
  'missing_markings',
  'waterlogging',
  'construction',
  'closure',
  'unsafe_junction',
] as const;

export const ALL_HAZARD_TYPES = [
  ...C4_HAZARD_TYPES,
  'pothole',
  'broken_glass',
  'blocked_lane',
  'poor_lighting',
  'aggressive_traffic',
  'stray_animals',
  'other',
] as const satisfies readonly HazardType[];

export const hazardReportInputSchema = z.object({
  cityId: z.enum(['delhi', 'san-francisco', 'bengaluru']),
  type: z.enum(ALL_HAZARD_TYPES),
  severity: z.enum(['low', 'medium', 'high', 'critical']),
  title: z.string().trim().min(3, 'Title must be at least 3 characters.').max(120),
  description: z.string().trim().max(400).default(''),
  lat: z.number().min(-90).max(90),
  lng: z.number().min(-180).max(180),
  locationLabel: z.string().trim().max(120).optional(),
  ttlPreset: z.enum(['24h', '7d', '30d']).default('7d'),
  affectsRouting: z.boolean().default(true),
});

export type HazardReportInput = z.infer<typeof hazardReportInputSchema>;

/** Numeric severity level helper (1 = low, 2 = medium, 3 = high/critical). */
export function hazardSeverityLevel(severity: HazardSeverity): 1 | 2 | 3 {
  if (severity === 'low') return 1;
  if (severity === 'medium') return 2;
  return 3;
}

/**
 * Builds a validated, ready-to-persist HazardReport payload matching repository.createHazardReport().
 */
export function buildHazardReportPayload(
  input: HazardReportInput,
  options?: {
    source?: string;
    note?: string;
    nowMs?: number;
  },
): Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'> {
  const validated = hazardReportInputSchema.parse(input);
  const nowMs = options?.nowMs ?? Date.now();
  const ttlS = HAZARD_TTL_PRESETS[validated.ttlPreset];
  const expiresAt = new Date(nowMs + ttlS * 1000).toISOString();

  return {
    cityId: validated.cityId as CityId,
    type: validated.type,
    severity: validated.severity,
    title: validated.title,
    description: validated.description,
    lat: validated.lat,
    lng: validated.lng,
    ...(validated.locationLabel ? { locationLabel: validated.locationLabel } : {}),
    expiresAt,
    verificationStatus: 'unverified',
    upvotes: 0,
    downvotes: 0,
    affectsRouting: validated.affectsRouting,
    meta: createSourceMeta({
      provenance: 'measured',
      source: options?.source ?? 'user_report',
      timestamp: new Date(nowMs).toISOString(),
      freshnessSeconds: 0,
      ttlSeconds: ttlS,
      ...(options?.note ? { note: options.note } : {}),
    }),
  };
}

/**
 * Lifecycle helper computing effective verification status at `nowMs`.
 */
export function computeReportStatus(
  report: Pick<HazardReport, 'verificationStatus' | 'expiresAt' | 'upvotes' | 'downvotes'>,
  nowMs = Date.now(),
): HazardVerificationStatus {
  if (report.verificationStatus === 'resolved') return 'resolved';
  const expiryMs = Date.parse(report.expiresAt);
  if (Number.isFinite(expiryMs) && expiryMs <= nowMs) {
    return 'expired';
  }
  if (report.verificationStatus === 'moderator_verified') return 'moderator_verified';
  if (report.downvotes >= 3 && report.downvotes > report.upvotes * 2) return 'disputed';
  if (report.upvotes >= 3 && report.upvotes > report.downvotes) return 'community_confirmed';
  return report.verificationStatus;
}

/**
 * Returns true only if the report should actively influence safety penalties / routing.
 */
export function isHazardActive(report: HazardReport, nowMs = Date.now()): boolean {
  if (!report.affectsRouting) return false;
  const status = computeReportStatus(report, nowMs);
  return status !== 'expired' && status !== 'resolved' && status !== 'disputed';
}

/* -------------------------------------------------------------------------- */
/*  Fast Pure-TS Geometry Helpers (Zero Heavy Allocations for A* Loops)       */
/* -------------------------------------------------------------------------- */

const EARTH_RADIUS_M = 6_371_000;
const DEG_TO_RAD = Math.PI / 180;

export function fastEquirectangularDistanceM(
  lat1: number,
  lon1: number,
  lat2: number,
  lon2: number,
): number {
  const meanLatRad = ((lat1 + lat2) * 0.5) * DEG_TO_RAD;
  const dx = (lon2 - lon1) * DEG_TO_RAD * Math.cos(meanLatRad) * EARTH_RADIUS_M;
  const dy = (lat2 - lat1) * DEG_TO_RAD * EARTH_RADIUS_M;
  return Math.hypot(dx, dy);
}

/**
 * Fast planar-equirectangular point-to-segment distance in metres.
 * Accurate to <0.1% across urban edges (<5 km) with zero object allocation overhead.
 */
export function pointToSegmentDistanceM(
  point: { lat: number; lon: number },
  edgeStart: { lat: number; lon: number },
  edgeEnd: { lat: number; lon: number },
): number {
  const refLatRad = ((edgeStart.lat + edgeEnd.lat) * 0.5) * DEG_TO_RAD;
  const cosLat = Math.cos(refLatRad);

  const px = (point.lon - edgeStart.lon) * DEG_TO_RAD * cosLat * EARTH_RADIUS_M;
  const py = (point.lat - edgeStart.lat) * DEG_TO_RAD * EARTH_RADIUS_M;
  const bx = (edgeEnd.lon - edgeStart.lon) * DEG_TO_RAD * cosLat * EARTH_RADIUS_M;
  const by = (edgeEnd.lat - edgeStart.lat) * DEG_TO_RAD * EARTH_RADIUS_M;

  const segLenSq = bx * bx + by * by;
  if (segLenSq <= 1e-6) {
    return Math.hypot(px, py);
  }

  const t = Math.max(0, Math.min(1, (px * bx + py * by) / segLenSq));
  const projX = t * bx;
  const projY = t * by;
  return Math.hypot(px - projX, py - projY);
}

/**
 * Detects an active nearby duplicate report of the same hazard type within `radiusM` (default 30 m).
 */
export function findNearbyDuplicateHazard(
  candidate: { cityId: CityId; type: HazardType; lat: number; lng: number },
  existingReports: HazardReport[],
  radiusM = 30,
  nowMs = Date.now(),
): HazardReport | null {
  for (const report of existingReports) {
    if (report.cityId !== candidate.cityId) continue;
    if (report.type !== candidate.type) continue;
    if (!isHazardActive(report, nowMs)) continue;
    const distM = fastEquirectangularDistanceM(
      candidate.lat,
      candidate.lng,
      report.lat,
      report.lng,
    );
    if (distM <= radiusM) {
      return report;
    }
  }
  return null;
}

/**
 * Matches active, non-expired hazard reports within `maxDistM` (default 25 m) of a directed edge.
 */
export function matchHazardsToEdge(
  fromNode: { lat: number; lon: number },
  toNode: { lat: number; lon: number },
  reports: HazardReport[],
  maxDistM = 25,
  nowMs = Date.now(),
): HazardReport[] {
  if (reports.length === 0) return [];
  const matched: HazardReport[] = [];

  for (const report of reports) {
    if (!isHazardActive(report, nowMs)) continue;
    const distM = pointToSegmentDistanceM(
      { lat: report.lat, lon: report.lng },
      fromNode,
      toNode,
    );
    if (distM <= maxDistM) {
      matched.push(report);
    }
  }

  return matched;
}
