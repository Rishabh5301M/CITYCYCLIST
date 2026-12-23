'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Download,
  FileJson,
  FileText,
  GitCompare,
  Radio,
  Share2,
  Thermometer,
  Wind,
} from 'lucide-react';
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CITIES } from '@/lib/constants';
import { computeIndiaNaqiPm25 } from '@/lib/engines';
import type { PlannerCitySelection } from '@/lib/planner/url-state';
import type {
  DataProvenance,
  EnvCacheSnapshot,
  RoutedAlternative,
  StationLookupResult,
} from '@/types/citycyclist';

interface ContextPanelProps {
  city: PlannerCitySelection;
  selectedAlt: RoutedAlternative | null;
  envCurrent: EnvCacheSnapshot['current'] | null;
  envProv: DataProvenance;
  envFetchedAt: string | null;
  stations: StationLookupResult | null;
  compareHref: string;
  onCompareClick: () => void;
  onSaveJourney: () => void;
  onCopyShareLink: () => void;
  onExportGpx: () => void;
  onExportGeoJson: () => void;
  onExportReport: () => void;
  savedNotice: string | null;
  copiedNotice: boolean;
}

function WindCompassSvg({
  windFromDeg,
  routeBearingDeg,
  headwindMps,
}: {
  windFromDeg: number | null;
  routeBearingDeg: number;
  headwindMps: number | null;
}) {
  const windToDeg = windFromDeg !== null ? (windFromDeg + 180) % 360 : 0;
  return (
    <div className="flex items-center gap-3 rounded-lg border border-border bg-elevated p-2.5">
      <svg viewBox="0 0 64 64" className="h-14 w-14 shrink-0" aria-label="Wind vs route bearing compass">
        <circle cx="32" cy="32" r="27" fill="var(--cc-bg-surface)" stroke="var(--cc-border-strong)" strokeWidth="1.5" />
        <text x="32" y="12" textAnchor="middle" fill="var(--cc-text-muted)" fontSize="8">N</text>
        {/* Route bearing arrow (cyan) */}
        <g transform={`rotate(${routeBearingDeg} 32 32)`}>
          <line x1="32" y1="44" x2="32" y2="17" stroke="#00E5FF" strokeWidth="2.5" strokeLinecap="round" />
          <polygon points="32,12 27.5,20 36.5,20" fill="#00E5FF" />
        </g>
        {/* Wind flow direction arrow (amber) */}
        {windFromDeg !== null ? (
          <g transform={`rotate(${windToDeg} 32 32)`}>
            <line x1="32" y1="46" x2="32" y2="20" stroke="#F59E0B" strokeWidth="2" strokeDasharray="3 2" strokeLinecap="round" />
            <polygon points="32,16 28.5,23 35.5,23" fill="#F59E0B" />
          </g>
        ) : null}
      </svg>
      <div className="min-w-0 text-[11px]">
        <div className="font-medium text-foreground">
          {headwindMps !== null
            ? headwindMps > 0.6
              ? `Headwind ${headwindMps.toFixed(1)} m/s`
              : headwindMps < -0.6
                ? `Tailwind ${Math.abs(headwindMps).toFixed(1)} m/s`
                : 'Light / Crosswind'
            : 'Wind vector n/a'}
        </div>
        <div className="mt-0.5 text-muted-foreground">
          <span className="text-cc-accent">Cyan</span> = route ·{' '}
          <span className="text-amber-400">Amber</span> = wind
        </div>
      </div>
    </div>
  );
}

export function ContextPanel({
  city,
  selectedAlt,
  envCurrent,
  envProv,
  envFetchedAt,
  stations,
  compareHref,
  onCompareClick,
  onSaveJourney,
  onCopyShareLink,
  onExportGpx,
  onExportGeoJson,
  onExportReport,
  savedNotice,
  copiedNotice,
}: ContextPanelProps) {
  const nearestStation =
    stations?.status === 'available'
      ? (stations.stations.find((s) => s.pm25UgM3 !== null) ?? stations.stations[0] ?? null)
      : null;

  const isIndia = city === 'delhi' || city === 'bengaluru';
  const indiaNaqi = isIndia
    ? computeIndiaNaqiPm25(envCurrent?.pm25UgM3 ?? null, envProv)
    : null;

  const dominantBearing = React.useMemo(() => {
    const coords = selectedAlt?.route.coordinates;
    if (!coords || coords.length < 2) return 0;
    const [lon1, lat1] = coords[0]!;
    const [lon2, lat2] = coords[coords.length - 1]!;
    const toRad = (d: number) => (d * Math.PI) / 180;
    const y = Math.sin(toRad(lon2 - lon1)) * Math.cos(toRad(lat2));
    const x =
      Math.cos(toRad(lat1)) * Math.sin(toRad(lat2)) -
      Math.sin(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.cos(toRad(lon2 - lon1));
    return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
  }, [selectedAlt]);

  const confidencePct = selectedAlt ? Math.round(selectedAlt.route.confidence.overall * 100) : null;
  const activeAlerts = selectedAlt?.thermalSummary.alerts ?? [];

  return (
    <aside className="flex h-full flex-col gap-3 overflow-y-auto rounded-2xl border border-border bg-surface p-4">
      {/* Quick Actions */}
      <div className="space-y-2 border-b border-border pb-3">
        <Button asChild size="sm" className="w-full" onClick={onCompareClick}>
          <Link href={compareHref}>
            <GitCompare className="h-3.5 w-3.5" />
            <span>Compare Routes</span>
          </Link>
        </Button>
        <div className="grid grid-cols-2 gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={onSaveJourney}
            disabled={!selectedAlt}
            className="text-xs"
          >
            <Bookmark className="h-3.5 w-3.5" />
            <span>Save Journey</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onCopyShareLink}
            className="text-xs"
          >
            {copiedNotice ? (
              <>
                <Check className="h-3.5 w-3.5 text-emerald-400" />
                <span>Copied</span>
              </>
            ) : (
              <>
                <Share2 className="h-3.5 w-3.5" />
                <span>Share Link</span>
              </>
            )}
          </Button>
        </div>
        <div className="grid grid-cols-3 gap-1.5">
          <Button
            variant="outline"
            size="sm"
            onClick={onExportGpx}
            disabled={!selectedAlt}
            className="h-7 px-1.5 text-[11px]"
            title="Download valid GPX 1.1 track"
          >
            <Download className="h-3 w-3" />
            <span>GPX</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onExportGeoJson}
            disabled={!selectedAlt}
            className="h-7 px-1.5 text-[11px]"
            title="Download GeoJSON FeatureCollection"
          >
            <FileJson className="h-3 w-3" />
            <span>GeoJSON</span>
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={onExportReport}
            disabled={!selectedAlt}
            className="h-7 px-1.5 text-[11px]"
            title="Open printable Environmental Impact & Trip Report"
          >
            <FileText className="h-3 w-3" />
            <span>Report</span>
          </Button>
        </div>
        {savedNotice ? (
          <p className="rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
            {savedNotice}
          </p>
        ) : null}
      </div>

      {/* Weather & Wind */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold">Weather &amp; Wind</h3>
          <ProvenanceBadge provenance={envProv} />
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-lg border border-border bg-elevated px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Thermometer className="h-3 w-3 text-amber-400" />
              Temp / Feels
            </div>
            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
              {envCurrent?.temperatureC !== null && envCurrent?.temperatureC !== undefined
                ? `${envCurrent.temperatureC.toFixed(1)}°C`
                : '—'}{' '}
              <span className="font-normal text-muted-foreground">
                {envCurrent?.apparentTemperatureC !== null &&
                envCurrent?.apparentTemperatureC !== undefined
                  ? `(${Math.round(envCurrent.apparentTemperatureC)}°)`
                  : ''}
              </span>
            </div>
          </div>
          <div className="rounded-lg border border-border bg-elevated px-2.5 py-2">
            <div className="flex items-center gap-1 text-[10px] text-muted-foreground">
              <Wind className="h-3 w-3 text-sky-400" />
              Humidity / Rain
            </div>
            <div className="mt-0.5 font-mono text-xs font-semibold tabular-nums">
              {envCurrent?.relativeHumidityPct !== null && envCurrent?.relativeHumidityPct !== undefined
                ? `${Math.round(envCurrent.relativeHumidityPct)}%`
                : '—'}{' '}
              <span className="font-normal text-muted-foreground">
                ·{' '}
                {envCurrent?.precipitationProbabilityPct !== null &&
                envCurrent?.precipitationProbabilityPct !== undefined
                  ? `${envCurrent.precipitationProbabilityPct}%`
                  : '—'}
              </span>
            </div>
          </div>
        </div>
        <div className="flex items-center justify-between rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-[11px]">
          <span className="text-muted-foreground">UV / Visibility</span>
          <span className="font-mono tabular-nums text-foreground">
            {envCurrent?.uvIndex !== null && envCurrent?.uvIndex !== undefined
              ? `UV ${envCurrent.uvIndex.toFixed(0)}`
              : 'UV —'}{' '}
            ·{' '}
            {envCurrent?.visibilityM !== null && envCurrent?.visibilityM !== undefined
              ? `${(envCurrent.visibilityM / 1000).toFixed(1)} km`
              : 'Vis —'}
          </span>
        </div>
        <WindCompassSvg
          windFromDeg={envCurrent?.windDirectionDeg ?? null}
          routeBearingDeg={dominantBearing}
          headwindMps={selectedAlt?.thermalSummary.avgHeadwindMps ?? null}
        />
      </div>

      {/* Pollution Provenance & Confidence */}
      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between">
          <h3 className="text-xs font-semibold">Pollution &amp; Confidence</h3>
          {confidencePct !== null ? (
            <Badge variant="outline" className="font-mono text-[10px] tabular-nums">
              {confidencePct}/100
            </Badge>
          ) : null}
        </div>

        {confidencePct !== null ? (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-elevated">
            <div
              className="h-full rounded-full bg-primary transition-all"
              style={{ width: `${confidencePct}%` }}
            />
          </div>
        ) : null}

        {/* Measured: OpenAQ v3 */}
        <div className="rounded-lg border border-border bg-elevated p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-medium">
              <Radio className="h-3 w-3 text-emerald-400" />
              OpenAQ v3
            </span>
            <ProvenanceBadge provenance={nearestStation ? 'measured' : 'unknown'} />
          </div>
          {nearestStation ? (
            <p className="mt-1 text-muted-foreground">
              {nearestStation.name} ({nearestStation.distanceKm} km):{' '}
              <strong className="font-mono text-foreground">
                {nearestStation.pm25UgM3 !== null ? `${nearestStation.pm25UgM3} µg/m³` : 'n/a'}
              </strong>{' '}
              · {stations?.stations.length ?? 0} active ({nearestStation.sensorType ?? 'unknown'})
            </p>
          ) : (
            <p className="mt-1 text-muted-foreground">
              {stations?.reason ?? 'Unavailable — using CAMS modelled baseline.'}
            </p>
          )}
        </div>

        {/* Modelled: CAMS */}
        <div className="rounded-lg border border-border bg-elevated p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium">CAMS ~45 km Grid</span>
            <ProvenanceBadge provenance={envProv} />
          </div>
          <p className="mt-1 font-mono text-muted-foreground tabular-nums">
            PM2.5: {envCurrent?.pm25UgM3 !== null && envCurrent?.pm25UgM3 !== undefined ? `${envCurrent.pm25UgM3.toFixed(1)} µg/m³` : '—'} ·{' '}
            {indiaNaqi && indiaNaqi.aqi !== null
              ? `Proxy ${indiaNaqi.aqi} (${indiaNaqi.category})`
              : `US AQI ${envCurrent?.usAqi ?? '—'}`}
          </p>
          {isIndia ? (
            <p className="mt-0.5 text-[10px] text-muted-foreground">
              Forecast-derived PM2.5 indicator (Proxy — not official CPCB AQI; Observed 24 h CPCB sub-index: null).
            </p>
          ) : null}
        </div>

        {/* Estimated: Layer 2 + B3 Dose */}
        {selectedAlt ? (
          <div className="rounded-lg border border-border bg-elevated p-2.5 text-[11px]">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium">Estimated Dose (B3)</span>
              <ProvenanceBadge provenance="estimated" />
            </div>
            <p className="mt-1 font-mono text-muted-foreground tabular-nums">
              {selectedAlt.pollutionSummary.inhaledDoseUg !== null
                ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                : 'Unknown'}
              {selectedAlt.pollutionSummary.uncertainty.low !== null &&
              selectedAlt.pollutionSummary.uncertainty.high !== null
                ? ` (${selectedAlt.pollutionSummary.uncertainty.low.toFixed(1)}–${selectedAlt.pollutionSummary.uncertainty.high.toFixed(1)} µg sensitivity range)`
                : ''}
            </p>
            {selectedAlt.pollutionSummary.factorBreakdown ? (
              <div className="mt-1.5 space-y-0.5 border-t border-border/60 pt-1.5 text-[10px] text-muted-foreground">
                <div>
                  CAMS {selectedAlt.pollutionSummary.factorBreakdown.baselineCamsPm25UgM3?.toFixed(1) ?? '—'} µg/m³ ·
                  Micro ×{selectedAlt.pollutionSummary.factorBreakdown.overallMicroenvironmentMultiplier.toFixed(2)} ·
                  OpenAQ: {selectedAlt.pollutionSummary.factorBreakdown.openAqCalibration.statusLabel}
                  {selectedAlt.pollutionSummary.factorBreakdown.openAqCalibration.stationResidualUgM3 !== null
                    ? ` (residual ${selectedAlt.pollutionSummary.factorBreakdown.openAqCalibration.stationResidualUgM3 > 0 ? '+' : ''}${selectedAlt.pollutionSummary.factorBreakdown.openAqCalibration.stationResidualUgM3.toFixed(1)} µg/m³)`
                    : ''}
                </div>
                <div>
                  Sensitivity range (±{selectedAlt.pollutionSummary.uncertainty.relativeHalfWidthPct}%):{' '}
                  {selectedAlt.pollutionSummary.uncertainty.components
                    ?.map((c) => `${c.label} ±${c.pct}%`)
                    .join(' + ') ?? selectedAlt.pollutionSummary.uncertainty.drivers.join(', ')}
                </div>
                <div className="italic">
                  Estimated microenvironment heuristic &amp; assumption range — not a validated street dispersion model or statistical CI.
                </div>
              </div>
            ) : null}
          </div>
        ) : null}

        {envFetchedAt ? (
          <p className="text-[10px] text-muted-foreground">
            Freshness: {new Date(envFetchedAt).toLocaleTimeString()} ·{' '}
            {city === 'global' ? 'Global' : CITIES[city].name}
          </p>
        ) : null}
      </div>

      {/* Active Alerts */}
      <div className="space-y-2 border-t border-border pt-3">
        <h3 className="text-xs font-semibold">Active Alerts</h3>
        {activeAlerts.length === 0 && !selectedAlt?.problematicSegment ? (
          <p className="text-[11px] text-muted-foreground">No active route or weather alerts.</p>
        ) : (
          <div className="space-y-1.5">
            {activeAlerts.map((a) => (
              <div
                key={a.id}
                className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[11px] text-amber-200"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong>{a.title}:</strong> {a.detail}
                </span>
              </div>
            ))}
            {selectedAlt && selectedAlt.safetySummary.complexJunctionCount > 0 ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-elevated p-2 text-[11px] text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-400" />
                <span>
                  {selectedAlt.safetySummary.complexJunctionCount} complex junction(s) detected (
                  {selectedAlt.safetySummary.highSeverityJunctionCount} high severity).
                </span>
              </div>
            ) : null}
            {selectedAlt && selectedAlt.effortSummary.surfaceConfidence?.warning ? (
              <div className="flex items-start gap-2 rounded-lg border border-amber-500/25 bg-amber-500/10 p-2 text-[11px] text-amber-200">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                <span>
                  <strong>Surface Confidence ({selectedAlt.effortSummary.surfaceConfidence.level}):</strong>{' '}
                  {selectedAlt.effortSummary.surfaceConfidence.warning}
                </span>
              </div>
            ) : null}
            {selectedAlt && selectedAlt.safetySummary.avgCompletenessRatio < 0.7 ? (
              <div className="flex items-start gap-2 rounded-lg border border-border bg-elevated p-2 text-[11px] text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400" />
                <span>
                  OSM tag completeness{' '}
                  {Math.round(selectedAlt.safetySummary.avgCompletenessRatio * 100)}% (some edges
                  missing lit/surface/maxspeed tags).
                </span>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </aside>
  );
}
