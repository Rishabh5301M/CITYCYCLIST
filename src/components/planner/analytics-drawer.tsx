'use client';

import * as React from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  AlertTriangle,
  ChevronDown,
  ChevronUp,
  Mountain,
  Pause,
  Play,
  RotateCcw,
  Sun,
  Wind,
  Zap,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import {
  interpolateRouteReplayPoint,
  type RouteReplayState,
} from '@/lib/planner/poi-filter';
import type { RoutedAlternative } from '@/types/citycyclist';

export type AnalyticsTab = 'overview' | 'elevation' | 'pollution' | 'effort' | 'surface';

interface AnalyticsDrawerProps {
  selectedAlt: RoutedAlternative | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  activeTab: AnalyticsTab;
  onChangeTab: (tab: AnalyticsTab) => void;
  onHoverPoint: (pt: { lat: number; lon: number; label: string } | null) => void;
  onReplayStateChange: (state: RouteReplayState | null) => void;
  activeHazardCount?: number;
}

const TOOLTIP_STYLE: React.CSSProperties = {
  backgroundColor: 'var(--bg-surface)',
  border: '1px solid var(--border-strong)',
  borderRadius: 10,
  fontSize: 11,
  color: 'var(--text-primary)',
};

function StackedBar({
  title,
  segments,
}: {
  title: string;
  segments: Array<{ label: string; pct: number; km: number; color: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-semibold text-foreground">{title}</div>
      <div className="flex h-2.5 w-full overflow-hidden rounded-full bg-subtle">
        {segments
          .filter((s) => s.pct > 0)
          .map((s) => (
            <div
              key={s.label}
              title={`${s.label}: ${s.km.toFixed(2)} km (${s.pct.toFixed(1)}%)`}
              style={{ width: `${s.pct}%`, backgroundColor: s.color }}
              className="h-full"
            />
          ))}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-muted-foreground">
        {segments
          .filter((s) => s.pct >= 0.5)
          .map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1 font-sans tabular-nums">
              <span
                className="h-2 w-2 rounded-full"
                style={{ backgroundColor: s.color }}
                aria-hidden="true"
              />
              {s.label}: {s.km.toFixed(2)} km ({s.pct.toFixed(0)}%)
            </span>
          ))}
      </div>
    </div>
  );
}

const TABS: Array<{ id: AnalyticsTab; label: string }> = [
  { id: 'overview', label: 'Overview' },
  { id: 'elevation', label: 'Elevation' },
  { id: 'pollution', label: 'Air & Dose' },
  { id: 'effort', label: 'Effort' },
  { id: 'surface', label: 'Surface & Safety' },
];

export function AnalyticsDrawer({
  selectedAlt,
  expanded,
  onToggleExpanded,
  activeTab,
  onChangeTab,
  onHoverPoint,
  onReplayStateChange,
  activeHazardCount = 0,
}: AnalyticsDrawerProps) {
  const [showRawEle, setShowRawEle] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<1 | 2 | 4>(2);
  const [progress, setProgress] = React.useState(0);
  const rafRef = React.useRef<number | null>(null);
  const lastTsRef = React.useRef<number | null>(null);

  const routeId = selectedAlt?.route.id ?? null;
  React.useEffect(() => {
    setPlaying(false);
    setProgress(0);
    onReplayStateChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId]);

  React.useEffect(() => {
    if (!playing || !selectedAlt) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }

    const baseDurationMs = 18_000;
    const step = (ts: number) => {
      if (lastTsRef.current === null) lastTsRef.current = ts;
      const dt = ts - lastTsRef.current;
      lastTsRef.current = ts;

      setProgress((prev) => {
        const next = prev + (dt * speed) / baseDurationMs;
        if (next >= 1) {
          setPlaying(false);
          return 1;
        }
        return next;
      });
      rafRef.current = requestAnimationFrame(step);
    };
    rafRef.current = requestAnimationFrame(step);

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
    };
  }, [playing, speed, selectedAlt]);

  const replayState = React.useMemo(
    () => (playing || progress > 0 ? interpolateRouteReplayPoint(selectedAlt, progress) : null),
    [selectedAlt, progress, playing],
  );

  React.useEffect(() => {
    onReplayStateChange(replayState);
  }, [replayState, onReplayStateChange]);

  const elevationData = React.useMemo(() => {
    if (!selectedAlt) return [];
    const profile = selectedAlt.effortSummary.elevationProfile;
    const step = Math.max(1, Math.floor(profile.length / 80));
    return profile
      .filter((_, i) => i % step === 0 || i === profile.length - 1)
      .map((p) => ({
        km: Number((p.distanceM / 1000).toFixed(2)),
        smoothed: p.smoothedEleM,
        raw: p.rawEleM,
      }));
  }, [selectedAlt]);

  const pollutionData = React.useMemo(() => {
    if (!selectedAlt) return [];
    const relHalf = selectedAlt.pollutionSummary.uncertainty.relativeHalfWidthPct / 100;
    let cumDist = 0;
    let cumDose = 0;
    const rawPts = selectedAlt.pollutionSummary.segments.map((s) => {
      cumDist += s.distanceM;
      if (s.inhaledDoseUg !== null) cumDose += s.inhaledDoseUg;
      const pm = s.estimatedPm25UgM3;
      return {
        km: Number((cumDist / 1000).toFixed(2)),
        pm25: pm,
        low: pm !== null ? Number((pm * Math.max(0.2, 1 - relHalf)).toFixed(1)) : null,
        high: pm !== null ? Number((pm * (1 + relHalf)).toFixed(1)) : null,
        cumDose: Number(cumDose.toFixed(2)),
      };
    });
    const step = Math.max(1, Math.floor(rawPts.length / 60));
    return rawPts.filter((_, i) => i % step === 0 || i === rawPts.length - 1);
  }, [selectedAlt]);

  const effortData = React.useMemo(() => {
    if (!selectedAlt) return [];
    let cumDist = 0;
    const rawPts = selectedAlt.effortSummary.segments.map((s) => {
      cumDist += s.distanceM;
      return {
        km: Number((cumDist / 1000).toFixed(2)),
        gravity: Math.max(0, Math.round(s.gravityWatts)),
        rolling: Math.max(0, Math.round(s.rollingWatts)),
        aero: Math.max(0, Math.round(s.aeroWatts)),
        motor: Math.round(s.motorAssistWatts),
      };
    });
    const step = Math.max(1, Math.floor(rawPts.length / 55));
    return rawPts.filter((_, i) => i % step === 0 || i === rawPts.length - 1);
  }, [selectedAlt]);

  const handleChartHover = (chartState: { activeLabel?: string | number } | null) => {
    if (!selectedAlt || !chartState || chartState.activeLabel === undefined) {
      onHoverPoint(null);
      return;
    }
    const km = Number(chartState.activeLabel);
    if (!Number.isFinite(km) || selectedAlt.effortSummary.totalDistanceM <= 0) return;
    const prog = Math.max(0, Math.min(1, (km * 1000) / selectedAlt.effortSummary.totalDistanceM));
    const pt = interpolateRouteReplayPoint(selectedAlt, prog);
    if (pt) {
      onHoverPoint({ lat: pt.lat, lon: pt.lon, label: `${km.toFixed(2)} km · ${pt.roadName}` });
    }
  };

  if (!selectedAlt) return null;

  const totalKm = selectedAlt.effortSummary.totalDistanceM / 1000;
  const wayPct = selectedAlt.safetySummary.wayTypeBreakdownPct;
  const surfPct = selectedAlt.safetySummary.surfaceBreakdownPct;
  const litPct = selectedAlt.safetySummary.lightingBreakdownPct;
  const fb = selectedAlt.pollutionSummary.factorBreakdown;
  const cpcbSplit = selectedAlt.pollutionSummary.cpcbSplit;
  const sc = selectedAlt.effortSummary.surfaceConfidence;
  const hasCaution =
    Boolean(sc?.warning) ||
    selectedAlt.thermalSummary.alerts.length > 0 ||
    (selectedAlt.safetySummary.dismountCount ?? 0) > 0;

  return (
    <section className="hidden border-t border-border bg-surface md:block">
      {/* Collapsed Header Bar (~46px) */}
      <div className="flex min-h-[46px] flex-wrap items-center justify-between gap-2 px-4 py-1.5">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={onToggleExpanded}
            aria-expanded={expanded}
            className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-brand"
          >
            {expanded ? (
              <ChevronDown className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ChevronUp className="h-4 w-4" aria-hidden="true" />
            )}
            <span>Analytics</span>
          </button>

          <div className="hidden items-center gap-3 font-sans text-[11px] tabular-nums text-muted-foreground lg:flex">
            <span className="inline-flex items-center gap-1">
              <Mountain className="h-3.5 w-3.5 text-[#7967B8]" aria-hidden="true" />
              {selectedAlt.effortSummary.totalAscentM.toFixed(0)} m
            </span>
            <span className="inline-flex items-center gap-1">
              <Wind className="h-3.5 w-3.5 text-[#18866B]" aria-hidden="true" />
              {selectedAlt.pollutionSummary.peakPm25UgM3 !== null
                ? `Peak ${selectedAlt.pollutionSummary.peakPm25UgM3.toFixed(0)} µg/m³`
                : 'PM₂.₅ Unknown'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Zap className="h-3.5 w-3.5 text-[#D18A38]" aria-hidden="true" />
              {selectedAlt.effortSummary.avgRiderPowerWatts.toFixed(0)} W
            </span>
            <span className="inline-flex items-center gap-1">
              <Sun className="h-3.5 w-3.5 text-[#0F766E]" aria-hidden="true" />
              {Math.round(selectedAlt.thermalSummary.avgShadeFraction * 100)}% shade
            </span>
          </div>

          {hasCaution ? (
            <span className="inline-flex items-center gap-1 rounded-full border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warning-fg)]">
              <AlertTriangle className="h-3 w-3" aria-hidden="true" />
              Notes
            </span>
          ) : null}
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 rounded-md border border-border bg-subtle p-0.5">
            {TABS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChangeTab(t.id);
                  if (!expanded) onToggleExpanded();
                }}
                className={`rounded-sm px-2.5 py-1 text-[11px] font-medium transition-colors ${
                  expanded && activeTab === t.id
                    ? 'bg-surface text-brand'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Button
            type="button"
            size="sm"
            variant={playing ? 'danger' : 'secondary'}
            className="h-7 px-2.5 text-[11px]"
            onClick={() => {
              if (!expanded) onToggleExpanded();
              if (progress >= 0.99) setProgress(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? (
              <Pause className="h-3 w-3" aria-hidden="true" />
            ) : (
              <Play className="h-3 w-3" aria-hidden="true" />
            )}
            <span>{playing ? 'Pause' : 'Play Replay'}</span>
          </Button>
        </div>
      </div>

      {/* Active Replay Scrubber Bar (only while playing or scrubbing) */}
      {playing || progress > 0 ? (
        <div className="flex flex-wrap items-center gap-3 border-t border-border bg-subtle px-4 py-1.5 text-[11px]">
          <button
            type="button"
            onClick={() => {
              setPlaying(false);
              setProgress(0);
            }}
            className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground"
            aria-label="Reset replay"
          >
            <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
          <div className="flex rounded-sm border border-border bg-surface p-0.5">
            {([1, 2, 4] as const).map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`rounded-sm px-1.5 py-0.5 font-sans text-[11px] ${
                  speed === s ? 'bg-brand text-brand-fg' : 'text-muted-foreground'
                }`}
              >
                {s}×
              </button>
            ))}
          </div>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(progress * 100)}
            onChange={(e) => {
              setPlaying(false);
              setProgress(Number(e.target.value) / 100);
            }}
            className="min-w-[160px] flex-1 accent-[#0F766E]"
            aria-label="Route replay progress scrubber"
          />
          {replayState ? (
            <span className="truncate font-sans text-[11px] tabular-nums text-foreground">
              {(replayState.distanceM / 1000).toFixed(2)} km · {replayState.roadName} ·{' '}
              {replayState.riderPowerWatts.toFixed(0)} W
              {replayState.pm25UgM3 !== null ? ` · ${replayState.pm25UgM3.toFixed(1)} µg/m³` : ''}
            </span>
          ) : null}
        </div>
      ) : null}

      {/* Expanded Body (~220px height) */}
      {expanded ? (
        <div className="h-[228px] overflow-y-auto border-t border-border px-4 py-3">
          {activeTab === 'overview' ? (
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-md border border-border bg-subtle p-3">
                <div className="text-[11px] text-muted-foreground">Distance / Time</div>
                <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                  {totalKm.toFixed(2)} km
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {(selectedAlt.effortSummary.totalDurationS / 60).toFixed(1)} min estimated
                </div>
              </div>
              <div className="rounded-md border border-border bg-subtle p-3">
                <div className="text-[11px] text-muted-foreground">Climbing / Max Grade</div>
                <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                  {selectedAlt.effortSummary.totalAscentM.toFixed(0)} m
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Max {selectedAlt.effortSummary.maxGradePct.toFixed(1)}% · {selectedAlt.effortSummary.climbDifficultyLabel}
                </div>
              </div>
              <div className="rounded-md border border-border bg-subtle p-3">
                <div className="text-[11px] text-muted-foreground">Est. Inhaled PM₂.₅</div>
                <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                  {selectedAlt.pollutionSummary.inhaledDoseUg !== null
                    ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                    : 'Unknown'}
                </div>
                <div className="text-[11px] text-muted-foreground">
                  {selectedAlt.pollutionSummary.uncertainty.low !== null &&
                  selectedAlt.pollutionSummary.uncertainty.high !== null
                    ? `Sensitivity ${selectedAlt.pollutionSummary.uncertainty.low.toFixed(0)}–${selectedAlt.pollutionSummary.uncertainty.high.toFixed(0)} µg`
                    : 'No PM₂.₅ baseline'}
                </div>
              </div>
              <div className="rounded-md border border-border bg-subtle p-3">
                <div className="text-[11px] text-muted-foreground">Safety Suitability</div>
                <div className="mt-1 font-sans text-lg font-semibold tabular-nums text-foreground">
                  {selectedAlt.safetySummary.avgScore.toFixed(0)} / 100
                </div>
                <div className="text-[11px] text-muted-foreground">
                  Estimated score, not crash probability
                </div>
              </div>
            </div>
          ) : null}

          {activeTab === 'elevation' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap gap-3 font-sans tabular-nums text-muted-foreground">
                  <span>↑ <strong className="text-foreground">{selectedAlt.effortSummary.totalAscentM.toFixed(0)} m</strong></span>
                  <span>↓ <strong className="text-foreground">{selectedAlt.effortSummary.totalDescentM.toFixed(0)} m</strong></span>
                  <span>Max <strong className="text-foreground">{selectedAlt.effortSummary.maxGradePct.toFixed(1)}%</strong></span>
                  <span>Steepest 100m <strong className="text-foreground">{selectedAlt.effortSummary.steepest100mGradePct.toFixed(1)}%</strong></span>
                </div>
                <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                  <input
                    type="checkbox"
                    checked={showRawEle}
                    onChange={(e) => setShowRawEle(e.target.checked)}
                    className="accent-[#0F766E]"
                  />
                  <span>Show raw GLO-90</span>
                </label>
              </div>
              <div className="h-[168px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={elevationData}
                    onMouseMove={handleChartHover}
                    onMouseLeave={() => onHoverPoint(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="km" stroke="var(--text-secondary)" fontSize={11} tickFormatter={(v) => `${v} km`} />
                    <YAxis stroke="var(--text-secondary)" fontSize={11} domain={['auto', 'auto']} tickFormatter={(v) => `${v}m`} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Area
                      type="monotone"
                      dataKey="smoothed"
                      name="Smoothed Elevation (m)"
                      stroke="#7967B8"
                      fill="#7967B8"
                      fillOpacity={0.18}
                      strokeWidth={2}
                    />
                    {showRawEle ? (
                      <Line
                        type="stepAfter"
                        dataKey="raw"
                        name="Raw GLO-90 (m)"
                        stroke="#596A63"
                        strokeDasharray="4 3"
                        dot={false}
                      />
                    ) : null}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {activeTab === 'pollution' ? (
            <div className="grid gap-4 lg:grid-cols-12">
              <div className="space-y-2 lg:col-span-8">
                <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <ProvenanceBadge provenance="modelled" source="CAMS" />
                    <ProvenanceBadge provenance="estimated" source="Context + Dose" />
                    {selectedAlt.pollutionSummary.calibration.calibrationApplied ? (
                      <ProvenanceBadge provenance="measured" source="OpenAQ" />
                    ) : null}
                  </div>
                  <span className="font-sans tabular-nums text-muted-foreground">
                    Dose:{' '}
                    <strong className="text-foreground">
                      {selectedAlt.pollutionSummary.inhaledDoseUg !== null
                        ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                        : 'Unknown'}
                    </strong>
                  </span>
                </div>
                <div className="h-[155px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <ComposedChart
                      data={pollutionData}
                      onMouseMove={handleChartHover}
                      onMouseLeave={() => onHoverPoint(null)}
                    >
                      <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                      <XAxis dataKey="km" stroke="var(--text-secondary)" fontSize={11} tickFormatter={(v) => `${v} km`} />
                      <YAxis yAxisId="left" stroke="#18866B" fontSize={11} />
                      <YAxis yAxisId="right" orientation="right" stroke="#0F766E" fontSize={11} tickFormatter={(v) => `${v}µg`} />
                      <Tooltip contentStyle={TOOLTIP_STYLE} />
                      <Area
                        yAxisId="left"
                        type="monotone"
                        dataKey="high"
                        name="Sensitivity upper (µg/m³)"
                        stroke="none"
                        fill="#18866B"
                        fillOpacity={0.14}
                      />
                      <Line
                        yAxisId="left"
                        type="monotone"
                        dataKey="pm25"
                        name="Est. PM₂.₅ (µg/m³)"
                        stroke="#18866B"
                        strokeWidth={2}
                        dot={false}
                      />
                      <Line
                        yAxisId="right"
                        type="monotone"
                        dataKey="cumDose"
                        name="Cumulative dose (µg)"
                        stroke="#0F766E"
                        strokeWidth={2}
                        dot={false}
                      />
                    </ComposedChart>
                  </ResponsiveContainer>
                </div>
              </div>
              <div className="space-y-2 rounded-md border border-border bg-subtle p-3 text-[11px] lg:col-span-4">
                <div className="font-semibold text-foreground">Factor Breakdown &amp; Range</div>
                {fb ? (
                  <div className="space-y-1 text-muted-foreground">
                    <div>
                      CAMS baseline:{' '}
                      <strong className="font-sans text-foreground">
                        {fb.baselineCamsPm25UgM3?.toFixed(1) ?? 'Unknown'} µg/m³
                      </strong>
                    </div>
                    <div>
                      Arterial / Res / Cycle / Park:{' '}
                      <span className="font-sans text-foreground">
                        {fb.primaryArterialAdjustmentPct ?? 0}% / {fb.residentialAdjustmentPct ?? 0}% /{' '}
                        {fb.cyclewayAdjustmentPct ?? 0}% / {fb.parkAdjacencyAdjustmentPct ?? 0}%
                      </span>
                    </div>
                    <div>OpenAQ: {fb.openAqCalibration.statusLabel}</div>
                    <div>
                      Sensitivity (±{selectedAlt.pollutionSummary.uncertainty.relativeHalfWidthPct}%):
                      assumptions, not a statistical CI.
                    </div>
                  </div>
                ) : null}
                {cpcbSplit ? (
                  <div className="border-t border-border pt-1.5 text-muted-foreground">
                    <div>
                      Observed 24h CPCB:{' '}
                      <strong className="text-foreground">
                        {cpcbSplit.observedCpcbPm25SubIndex.eligible
                          ? cpcbSplit.observedCpcbPm25SubIndex.aqi
                          : 'null (needs 16+ obs hrs)'}
                      </strong>
                    </div>
                    <div>
                      Forecast proxy:{' '}
                      <strong className="text-foreground">
                        {cpcbSplit.forecastPm25Indicator.aqi ?? 'Unknown'}
                      </strong>{' '}
                      (not official CPCB AQI)
                    </div>
                  </div>
                ) : null}
              </div>
            </div>
          ) : null}

          {activeTab === 'effort' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap gap-3 font-sans tabular-nums text-muted-foreground">
                  <span>Work: <strong className="text-foreground">{selectedAlt.effortSummary.totalWorkKj.toFixed(0)} kJ</strong></span>
                  <span>Energy: <strong className="text-foreground">{selectedAlt.effortSummary.energyKcal.toFixed(0)} kcal</strong></span>
                  <span>Avg: <strong className="text-foreground">{selectedAlt.effortSummary.avgRiderPowerWatts.toFixed(0)} W</strong></span>
                  <span>Peak: <strong className="text-foreground">{selectedAlt.effortSummary.peakRiderPowerWatts.toFixed(0)} W</strong></span>
                </div>
                {sc ? (
                  <span
                    className={`rounded-full border px-2 py-0.5 text-[11px] font-medium ${
                      sc.warning
                        ? 'border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] text-[var(--status-warning-fg)]'
                        : 'border-border bg-subtle text-muted-foreground'
                    }`}
                  >
                    Surface data: {sc.level} ({sc.knownSurfacePct.toFixed(0)}% tagged · Crr {sc.assumedCrr})
                  </span>
                ) : null}
              </div>
              <div className="h-[168px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={effortData}
                    onMouseMove={handleChartHover}
                    onMouseLeave={() => onHoverPoint(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="var(--border-default)" />
                    <XAxis dataKey="km" stroke="var(--text-secondary)" fontSize={11} tickFormatter={(v) => `${v} km`} />
                    <YAxis stroke="var(--text-secondary)" fontSize={11} tickFormatter={(v) => `${v}W`} />
                    <Tooltip contentStyle={TOOLTIP_STYLE} />
                    <Bar dataKey="gravity" stackId="p" name="Gravity (W)" fill="#7967B8" />
                    <Bar dataKey="rolling" stackId="p" name="Rolling (W)" fill="#3979B8" />
                    <Bar dataKey="aero" stackId="p" name="Aero (W)" fill="#D18A38" />
                    <Bar dataKey="motor" stackId="p" name="E-Bike Assist (W)" fill="#18866B" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {activeTab === 'surface' ? (
            <div className="space-y-3.5">
              <StackedBar
                title="Way Types"
                segments={[
                  { label: 'Cycleway', pct: wayPct.dedicatedCycleway, km: (totalKm * wayPct.dedicatedCycleway) / 100, color: '#0F766E' },
                  { label: 'Shared', pct: wayPct.sharedPath, km: (totalKm * wayPct.sharedPath) / 100, color: '#18866B' },
                  { label: 'Residential', pct: wayPct.residential, km: (totalKm * wayPct.residential) / 100, color: '#3979B8' },
                  { label: 'Tert/Sec', pct: wayPct.tertiarySecondary, km: (totalKm * wayPct.tertiarySecondary) / 100, color: '#D18A38' },
                  { label: 'Primary/Trunk', pct: wayPct.primaryTrunk, km: (totalKm * wayPct.primaryTrunk) / 100, color: '#C65F57' },
                  { label: 'Unknown', pct: wayPct.unknown, km: (totalKm * wayPct.unknown) / 100, color: '#8A9691' },
                ]}
              />
              <StackedBar
                title="Surfaces"
                segments={[
                  { label: 'Smooth paved', pct: surfPct.smoothPaved, km: (totalKm * surfPct.smoothPaved) / 100, color: '#18866B' },
                  { label: 'Rough / unpaved', pct: surfPct.roughOrUnpaved, km: (totalKm * surfPct.roughOrUnpaved) / 100, color: '#D18A38' },
                  { label: 'Unknown', pct: surfPct.unknown, km: (totalKm * surfPct.unknown) / 100, color: '#8A9691' },
                ]}
              />
              <StackedBar
                title="Street Lighting"
                segments={[
                  { label: 'Lit', pct: litPct.lit, km: (totalKm * litPct.lit) / 100, color: '#D18A38' },
                  { label: 'Unlit', pct: litPct.unlit, km: (totalKm * litPct.unlit) / 100, color: '#7967B8' },
                  { label: 'Unknown', pct: litPct.unknown, km: (totalKm * litPct.unknown) / 100, color: '#8A9691' },
                ]}
              />
              <div className="flex flex-wrap gap-3 border-t border-border pt-2 text-[11px] text-muted-foreground">
                <span>
                  Complex junctions:{' '}
                  <strong className="text-foreground">
                    {selectedAlt.safetySummary.complexJunctionCount}
                  </strong>
                </span>
                <span>
                  Dismount segments:{' '}
                  <strong className="text-foreground">
                    {selectedAlt.safetySummary.dismountCount ?? 0}
                  </strong>
                </span>
                <span>
                  Active road hazards:{' '}
                  <strong className="text-foreground">{activeHazardCount}</strong>
                </span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
