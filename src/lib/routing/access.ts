/**
 * CityCyclist — Shared Hard-Access Restrictions & Dismount Classifier
 *
 * Pure TypeScript used identically by:
 *   1. `scripts/build-city-graphs.ts` (Overpass ingestion & fixture serialization)
 *   2. Runtime graph indexing (`graph-utils.ts` + Tarjan SCC)
 *   3. Precomputed A* edge filtering (`cost.ts`)
 *   4. Safety scoring (`safety.ts`)
 *
 * Zero React/DOM/Next.js imports.
 */

import type { EdgeAccessClassification, GraphAccessDiagnostics } from '@/types/citycyclist';

export const DISMOUNT_WALK_SPEED_KMH = 4.5;
export const DISMOUNT_WALK_SPEED_MPS = DISMOUNT_WALK_SPEED_KMH / 3.6; // 1.25 m/s

export interface AccessTagInput {
  highway: string;
  access?: string | null;
  bicycle?: string | null;
  cycleway?: string | null;
  foot?: string | null;
  construction?: string | null;
  sharedPath?: boolean;
  stairs?: boolean;
}

const BICYCLE_ALLOWED_VALUES = new Set(['yes', 'designated', 'permissive']);
const CYCLEWAY_PERMITTED_VALUES = new Set([
  'track',
  'lane',
  'designated',
  'shared',
  'shared_lane',
  'opposite',
  'opposite_lane',
  'opposite_track',
]);

function norm(val: string | null | undefined): string {
  return (val ?? '').trim().toLowerCase();
}

function hasPermittedCyclewayTag(cycleway: string | null | undefined): boolean {
  const cw = norm(cycleway);
  if (!cw || cw === 'no' || cw === 'none') return false;
  if (CYCLEWAY_PERMITTED_VALUES.has(cw)) return true;
  return (
    cw.includes('track') ||
    cw.includes('lane') ||
    cw.includes('designated') ||
    cw.includes('shared') ||
    cw.includes('separate')
  );
}

/**
 * Classifies an OSM way / compact graph edge for legal cycling routability:
 *  1. Construction / closed -> hard excluded (`closureExcluded: true`)
 *  2. `bicycle=no` -> hard excluded (`bicycle_no`)
 *  3. `bicycle=dismount` -> routable ONLY as dismount (`isDismount: true`, ~4.5 km/h walk speed)
 *  4. `access=private` or `access=no` -> hard excluded unless `bicycle=yes|designated|permissive`
 *  5. `highway=footway` or `highway=pedestrian` -> routable ONLY if bicycle access is explicitly
 *     permitted (`bicycle=yes|designated|permissive`) or `cycleway` explicitly mapped (for legacy
 *     fixtures where `bicycle` was not serialized); otherwise hard excluded (`footway_unpermitted`).
 */
export function classifyEdgeAccess(edge: AccessTagInput): EdgeAccessClassification {
  const hw = norm(edge.highway);
  const access = norm(edge.access);
  const bicycle = norm(edge.bicycle);
  const construction = norm(edge.construction);

  // 1. Construction or explicit closure — handled separately from ordinary safety penalties
  if (hw === 'construction' || access === 'closed' || (construction !== '' && construction !== 'no')) {
    return {
      status: 'excluded',
      reason: 'construction_closed',
      isDismount: false,
      closureExcluded: true,
    };
  }

  // 2. Explicit bicycle=no -> always hard excluded
  if (bicycle === 'no' || bicycle === 'use_sidepath') {
    return {
      status: 'excluded',
      reason: 'bicycle_no',
      isDismount: false,
      closureExcluded: false,
    };
  }

  // 3. Explicit bicycle=dismount -> walking dismount segment
  if (bicycle === 'dismount') {
    return {
      status: 'dismount',
      reason: 'bicycle_dismount',
      isDismount: true,
      closureExcluded: false,
    };
  }

  const bicyclePermitted = BICYCLE_ALLOWED_VALUES.has(bicycle);

  // 4. access=private or access=no -> hard excluded unless explicit bicycle permission
  if (access === 'private' || access === 'no') {
    if (!bicyclePermitted) {
      return {
        status: 'excluded',
        reason: 'access_restricted',
        isDismount: false,
        closureExcluded: false,
      };
    }
  }

  // 5. footway / pedestrian -> routable ONLY when bicycle access is explicitly permitted
  let legacyCyclewayFallback = false;
  if (hw === 'footway' || hw === 'pedestrian') {
    const legacyCyclewayPermit =
      edge.bicycle === undefined && hasPermittedCyclewayTag(edge.cycleway);
    if (!bicyclePermitted && !legacyCyclewayPermit) {
      return {
        status: 'excluded',
        reason: 'footway_unpermitted',
        isDismount: false,
        closureExcluded: false,
      };
    }
    if (!bicyclePermitted && legacyCyclewayPermit) {
      legacyCyclewayFallback = true;
    }
  }

  return {
    status: 'routable',
    reason: 'allowed',
    isDismount: false,
    closureExcluded: false,
    ...(legacyCyclewayFallback ? { legacyCyclewayFallback: true } : {}),
  };
}

export function summarizeGraphAccess(edges: AccessTagInput[]): GraphAccessDiagnostics {
  let excludedBicycleNo = 0;
  let excludedAccessRestricted = 0;
  let excludedFootwayPedestrian = 0;
  let excludedConstructionClosed = 0;
  let dismountEdges = 0;
  let legacyCyclewayFallbackEdges = 0;
  let missingBicycle = 0;
  let missingFoot = 0;
  let missingConstruction = 0;

  for (const e of edges) {
    if (e.bicycle === undefined) missingBicycle += 1;
    if (e.foot === undefined) missingFoot += 1;
    if (e.construction === undefined) missingConstruction += 1;

    const cls = classifyEdgeAccess(e);
    if (cls.reason === 'bicycle_no') excludedBicycleNo += 1;
    else if (cls.reason === 'access_restricted') excludedAccessRestricted += 1;
    else if (cls.reason === 'footway_unpermitted') excludedFootwayPedestrian += 1;
    else if (cls.reason === 'construction_closed') excludedConstructionClosed += 1;
    else if (cls.reason === 'bicycle_dismount') dismountEdges += 1;
    if (cls.legacyCyclewayFallback) legacyCyclewayFallbackEdges += 1;
  }

  const missingAnyLegacyKeys =
    edges.length > 0 &&
    (missingBicycle === edges.length ||
      missingFoot === edges.length ||
      missingConstruction === edges.length);

  const legacyFixtureWarning = missingAnyLegacyKeys
    ? `Legacy pre-cached fixture omits raw bicycle/foot/construction keys on ${missingBicycle}/${edges.length} edges; unpermitted footways without cycleway tags are excluded${
        legacyCyclewayFallbackEdges > 0
          ? ` and ${legacyCyclewayFallbackEdges} footway/pedestrian edge(s) rely on legacy cycleway-tag fallback`
          : ''
      }. Rebuild with \`npm.cmd run data:build\` for full OSM access tags.`
    : null;

  return {
    excludedBicycleNo,
    excludedAccessRestricted,
    excludedFootwayPedestrian,
    excludedConstructionClosed,
    dismountEdges,
    legacyCyclewayFallbackEdges,
    missingTagCounts: {
      bicycle: missingBicycle,
      foot: missingFoot,
      construction: missingConstruction,
    },
    legacyFixtureWarning,
    missingAccessTagsNote: !missingAnyLegacyKeys
      ? 'Full OSM bicycle, access, foot, and construction tags evaluated.'
      : 'Pre-cached corridor JSON omits raw `bicycle`, `foot`, and `construction` tags; rebuild with `npm.cmd run data:build` for full tag coverage. Runtime classifier still excludes `access=private/no`, `highway=construction`, and unpermitted `footway/pedestrian` edges.',
  };
}
