'use client';

import * as React from 'react';
import { AlertTriangle, Radio, Thermometer, Wind, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Surface } from '@/components/ui/surface';
import { CITIES } from '@/lib/constants';
import { computeIndiaNaqiPm25 } from '@/lib/engines';
import type { PlannerCitySelection } from '@/lib/planner/url-state';
import type {
  DataProvenance,
  EnvCacheSnapshot,
  RoutedAlternative,
  StationLookupResult,
} from '@/types/citycyclist';

export interface ContextPanelProps {
  city: PlannerCitySelection;
  selectedAlt: RoutedAlternative | null;
  envCurrent: EnvCacheSnapshot['current'] | null;
  envProv: DataProvenance;
  envFetchedAt: string | null;
  stations: StationLookupResult | null;
  onClose?: () => void;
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
    <div className="flex items-center gap-3 rounded-md border border-border bg-subtle p-2.5">
      <svg
        viewBox="0 0 64 64"
        className="h-12 w-12 shrink-0"
        aria-label="Wind vs route bearing compass"
      >
        <circle
          cx="32"
          cy="32"
          r="27"
          fill="var(--bg-surface)"
          stroke="var(--border-strong)"
          strokeWidth="1.5"
        />
        <text x="32" y="13" textAnchor="middle" fill="var(--text-muted)" fontSize="9">
          N
        </text>
        <g transform={`rotate(${routeBearingDeg} 32 32)`}>
          <line
            x1="32"
            y1="44"
            x2="32"
            y2="17"
            stroke="var(--brand-primary)"
            strokeWidth="2.5"
            strokeLinecap="round"
          />
          <polygon points="32,12 27.5,20 36.5,20" fill="var(--brand-primary)" />
        </g>
        {windFromDeg !== null ? (
          <g transform={`rotate(${windToDeg} 32 32)`}>
            <line
              x1="32"
              y1="46"
              x2="32"
              y2="20"
              stroke="#D18A38"
              strokeWidth="2"
              strokeDasharray="3 2"
              strokeLinecap="round"
            />
            <polygon points="32,16 28.5,23 35.5,23" fill="#D18A38" />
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
            : 'Wind vector Unknown'}
        </div>
        <div className="mt-0.5 text-muted-foreground">
          <span className="font-medium text-brand">Teal</span> = route ·{' '}
          <span className="font-medium text-[#945810] dark:text-[#F3B76B]">Amber</span> = wind
        </div>
      </div>
    </div>
  );
}

/**
 * Expandable opaque Conditions & Alerts content (replaces permanent right rail).
 */
export function ContextPanel({
  city,
  selectedAlt,
  envCurrent,
  envProv,
  envFetchedAt,
  stations,
  onClose,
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
    <Surface
      variant={onClose ? 'float' : 'flat'}
      padding="md"
      className="pointer-events-auto max-h-[70vh] w-full max-w-sm space-y-3 overflow-y-auto rounded-2xl bg-surface-popover text-xs backdrop-blur-md dark:bg-[#16201D]/95"
    >
      {onClose ? (
        <div className="flex items-center justify-between border-b border-border pb-2">
          <h3 className="text-sm font-semibold text-foreground">Conditions &amp; Alerts</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close conditions panel"
            className="flex h-7 w-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-subtle hover:text-foreground"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      ) : null}

      {/* Weather & Wind */}
      <div className="space-y-2">
        <div className="flex items-center justify-between gap-2">
          <h4 className="text-xs font-semibold text-foreground">Weather &amp; Wind</h4>
          <ProvenanceBadge provenance={envProv} />
        </div>
        <div className="grid grid-cols-2 gap-2 text-[11px]">
          <div className="rounded-md border border-border bg-subtle px-2.5 py-2">
            <div className="flex items-center gap-1 text-muted-foreground">
              <Thermometer className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Temp / Feels</span>
            </div>
            <div className="mt-0.5 font-sans text-xs font-semibold tabular-nums text-foreground">
              {envCurrent?.temperatureC !== null && envCurrent?.temperatureC !== undefined
                ? `${envCurrent.temperatureC.toFixed(1)}°C`
                : 'Unknown'}{' '}
              <span className="font-normal text-muted-foreground">
                {envCurrent?.apparentTemperatureC !== null &&
                envCurrent?.apparentTemperatureC !== undefined
                  ? `(${Math.round(envCurrent.apparentTemperatureC)}°)`
                  : ''}
              </span>
            </div>
          </div>
          <div className="rounded-md border border-border bg-subtle px-2.5 py-2">
            <div className="flex items-center gap-1 text-muted-foreground">
              <Wind className="h-3.5 w-3.5" aria-hidden="true" />
              <span>Humidity / Rain</span>
            </div>
            <div className="mt-0.5 font-sans text-xs font-semibold tabular-nums text-foreground">
              {envCurrent?.relativeHumidityPct !== null && envCurrent?.relativeHumidityPct !== undefined
                ? `${Math.round(envCurrent.relativeHumidityPct)}%`
                : 'Unknown'}{' '}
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
        <div className="flex items-center justify-between rounded-md border border-border bg-subtle px-2.5 py-1.5 text-[11px]">
          <span className="text-muted-foreground">UV / Visibility</span>
          <span className="font-sans tabular-nums text-foreground">
            {envCurrent?.uvIndex !== null && envCurrent?.uvIndex !== undefined
              ? `UV ${envCurrent.uvIndex.toFixed(0)}`
              : 'UV Unknown'}{' '}
            ·{' '}
            {envCurrent?.visibilityM !== null && envCurrent?.visibilityM !== undefined
              ? `${(envCurrent.visibilityM / 1000).toFixed(1)} km`
              : 'Vis Unknown'}
          </span>
        </div>
        <WindCompassSvg
          windFromDeg={envCurrent?.windDirectionDeg ?? null}
          routeBearingDeg={dominantBearing}
          headwindMps={selectedAlt?.thermalSummary.avgHeadwindMps ?? null}
        />
      </div>

      {/* Air Quality Provenance & Data Confidence */}
      <div className="space-y-2 border-t border-border pt-3">
        <div className="flex items-center justify-between">
          <h4 className="text-xs font-semibold text-foreground">Air Quality &amp; Confidence</h4>
          {confidencePct !== null ? (
            <Badge variant="outline" className="font-sans tabular-nums">
              {confidencePct}/100
            </Badge>
          ) : null}
        </div>
        {confidencePct !== null ? (
          <div className="h-1.5 w-full overflow-hidden rounded-full bg-subtle">
            <div
              className="h-full rounded-full bg-brand transition-all"
              style={{ width: `${confidencePct}%` }}
            />
          </div>
        ) : null}

        <div className="rounded-md border border-border bg-subtle p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1 font-medium text-foreground">
              <Radio className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
              OpenAQ v3
            </span>
            <ProvenanceBadge provenance={nearestStation ? 'measured' : 'unknown'} />
          </div>
          {nearestStation ? (
            <p className="mt-1 text-muted-foreground">
              {nearestStation.name} ({nearestStation.distanceKm} km):{' '}
              <strong className="font-sans text-foreground">
                {nearestStation.pm25UgM3 !== null ? `${nearestStation.pm25UgM3} µg/m³` : 'Unknown'}
              </strong>{' '}
              · {stations?.stations.length ?? 0} active ({nearestStation.sensorType ?? 'unknown'})
            </p>
          ) : (
            <p className="mt-1 text-muted-foreground">
              {stations?.reason ?? 'Unavailable — using CAMS modelled baseline.'}
            </p>
          )}
        </div>

        <div className="rounded-md border border-border bg-subtle p-2.5 text-[11px]">
          <div className="flex items-center justify-between gap-2">
            <span className="font-medium text-foreground">CAMS ~45 km Grid</span>
            <ProvenanceBadge provenance={envProv} />
          </div>
          <p className="mt-1 font-sans text-muted-foreground tabular-nums">
            PM₂.₅:{' '}
            {envCurrent?.pm25UgM3 !== null && envCurrent?.pm25UgM3 !== undefined
              ? `${envCurrent.pm25UgM3.toFixed(1)} µg/m³`
              : 'Unknown'}{' '}
            ·{' '}
            {indiaNaqi && indiaNaqi.aqi !== null
              ? `Proxy ${indiaNaqi.aqi} (${indiaNaqi.category})`
              : `US AQI ${envCurrent?.usAqi ?? 'Unknown'}`}
          </p>
          {isIndia ? (
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              Forecast indicator proxy — not official CPCB AQI (Obs 24 h CPCB: null).
            </p>
          ) : null}
        </div>

        {envFetchedAt ? (
          <p className="text-[11px] text-muted-foreground">
            Freshness: {new Date(envFetchedAt).toLocaleTimeString()} ·{' '}
            {city === 'global' ? 'Global' : CITIES[city].name}
          </p>
        ) : null}
      </div>

      {/* Active Alerts */}
      <div className="space-y-2 border-t border-border pt-3">
        <h4 className="text-xs font-semibold text-foreground">Active Alerts</h4>
        {activeAlerts.length === 0 &&
        !selectedAlt?.effortSummary.surfaceConfidence?.warning &&
        (!selectedAlt || selectedAlt.safetySummary.avgCompletenessRatio >= 0.7) &&
        (!selectedAlt || selectedAlt.safetySummary.complexJunctionCount === 0) ? (
          <p className="text-[11px] text-muted-foreground">No active route or weather alerts.</p>
        ) : (
          <div className="space-y-1.5">
            {activeAlerts.map((a) => (
              <div
                key={a.id}
                className="flex items-start gap-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] p-2 text-[11px] text-[var(--status-warning-fg)]"
              >
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>{a.title}:</strong> {a.detail}
                </span>
              </div>
            ))}
            {selectedAlt && selectedAlt.safetySummary.complexJunctionCount > 0 ? (
              <div className="flex items-start gap-2 rounded-md border border-border bg-subtle p-2 text-[11px] text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-[var(--status-info-stroke)]" aria-hidden="true" />
                <span>
                  {selectedAlt.safetySummary.complexJunctionCount} complex junction(s) detected (
                  {selectedAlt.safetySummary.highSeverityJunctionCount} high severity).
                </span>
              </div>
            ) : null}
            {selectedAlt && selectedAlt.effortSummary.surfaceConfidence?.warning ? (
              <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] p-2 text-[11px] text-[var(--status-warning-fg)]">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  <strong>
                    Surface confidence ({selectedAlt.effortSummary.surfaceConfidence.level}):
                  </strong>{' '}
                  {selectedAlt.effortSummary.surfaceConfidence.warning}
                </span>
              </div>
            ) : null}
            {selectedAlt && selectedAlt.safetySummary.avgCompletenessRatio < 0.7 ? (
              <div className="flex items-start gap-2 rounded-md border border-border bg-subtle p-2 text-[11px] text-muted-foreground">
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>
                  OSM tag completeness{' '}
                  {Math.round(selectedAlt.safetySummary.avgCompletenessRatio * 100)}% (some streets
                  lack lighting, surface, or speed tags).
                </span>
              </div>
            ) : null}
          </div>
        )}
      </div>
    </Surface>
  );
}
