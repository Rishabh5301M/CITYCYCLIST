/**
 * CityCyclist — Standards-Compliant GPX 1.1 Exporter
 *
 * Pure TypeScript generator producing well-formed GPX 1.1 XML with:
 * - Strict XML escaping for all attribute values and text content
 * - Metadata including OSM ODbL and Open-Meteo attribution
 * - Optional `<wpt>` tags for origin, intermediate waypoints, and destination
 * - `<trk><trkseg><trkpt>` points omitting `<ele>` cleanly when null/missing
 */

import type { GeoCoordinate } from '@/types/citycyclist';

export interface GpxWaypoint {
  lat: number;
  lon: number;
  name: string;
  desc?: string;
  sym?: string;
}

export interface GpxTrackPoint {
  lat: number;
  lon: number;
  eleM?: number | null;
}

export interface GpxExportInput {
  name: string;
  description?: string;
  timeIso?: string;
  waypoints?: GpxWaypoint[];
  /** Optional explicit track points with elevation. Falls back to `coordinates` if omitted. */
  trackPoints?: GpxTrackPoint[];
  /** GeoJSON coordinate array `[lon, lat][]` used if `trackPoints` is omitted. */
  coordinates?: GeoCoordinate[];
  /** Optional aligned elevations (m) matching `coordinates` length. */
  elevationsM?: Array<number | null>;
}

export function escapeXml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&apos;');
}

function formatCoord(n: number): string {
  return n.toFixed(6);
}

export function buildGpxDocument(input: GpxExportInput): string {
  const timeIso = input.timeIso ?? new Date().toISOString();
  const safeName = escapeXml(input.name);
  const attribution =
    'Route geometry derived from OpenStreetMap (ODbL). Elevation & weather modelled via Open-Meteo (GLO-90 / CAMS).';
  const descText = input.description ? `${input.description} | ${attribution}` : attribution;

  const points: GpxTrackPoint[] =
    input.trackPoints && input.trackPoints.length > 0
      ? input.trackPoints
      : (input.coordinates ?? []).map(([lon, lat], idx) => ({
          lat,
          lon,
          eleM: input.elevationsM?.[idx] ?? null,
        }));

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<gpx version="1.1" creator="CityCyclist" xmlns="http://www.topografix.com/GPX/1/1" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" xsi:schemaLocation="http://www.topografix.com/GPX/1/1 http://www.topografix.com/GPX/1/1/gpx.xsd">',
    '  <metadata>',
    `    <name>${safeName}</name>`,
    `    <desc>${escapeXml(descText)}</desc>`,
    `    <time>${escapeXml(timeIso)}</time>`,
    '    <copyright author="OpenStreetMap contributors">',
    '      <license>https://www.openstreetmap.org/copyright</license>',
    '    </copyright>',
    '  </metadata>',
  ];

  for (const wpt of input.waypoints ?? []) {
    if (!Number.isFinite(wpt.lat) || !Number.isFinite(wpt.lon)) continue;
    lines.push(`  <wpt lat="${formatCoord(wpt.lat)}" lon="${formatCoord(wpt.lon)}">`);
    lines.push(`    <name>${escapeXml(wpt.name)}</name>`);
    if (wpt.desc) lines.push(`    <desc>${escapeXml(wpt.desc)}</desc>`);
    if (wpt.sym) lines.push(`    <sym>${escapeXml(wpt.sym)}</sym>`);
    lines.push('  </wpt>');
  }

  lines.push('  <trk>');
  lines.push(`    <name>${safeName}</name>`);
  lines.push('    <type>cycling</type>');
  lines.push('    <trkseg>');

  for (const pt of points) {
    if (!Number.isFinite(pt.lat) || !Number.isFinite(pt.lon)) continue;
    if (typeof pt.eleM === 'number' && Number.isFinite(pt.eleM)) {
      lines.push(
        `      <trkpt lat="${formatCoord(pt.lat)}" lon="${formatCoord(pt.lon)}"><ele>${pt.eleM.toFixed(1)}</ele></trkpt>`,
      );
    } else {
      lines.push(`      <trkpt lat="${formatCoord(pt.lat)}" lon="${formatCoord(pt.lon)}" />`);
    }
  }

  lines.push('    </trkseg>');
  lines.push('  </trk>');
  lines.push('</gpx>');
  return lines.join('\n');
}

export function slugifyFilename(value: string): string {
  return (
    value
      .toLowerCase()
      .replaceAll(/[^a-z0-9]+/g, '-')
      .replaceAll(/^-+|-+$/g, '')
      .slice(0, 48) || 'citycyclist-route'
  );
}
