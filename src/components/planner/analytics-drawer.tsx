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
import { ProvenanceBadge } from '@/components/provenance-badge';
import { Button } from '@/components/ui/button';
import {
  interpolateRouteReplayPoint,
  type RouteReplayState,
} from '@/lib/planner/poi-filter';
import type { RoutedAlternative } from '@/types/citycyclist';

export type AnalyticsTab = 'elevation' | 'pollution' | 'effort' | 'surface' | 'replay';

interface AnalyticsDrawerProps {
  selectedAlt: RoutedAlternative | null;
  expanded: boolean;
  onToggleExpanded: () => void;
  activeTab: AnalyticsTab;
  onChangeTab: (tab: AnalyticsTab) => void;
  onHoverPoint: (pt: { lat: number; lon: number; label: string } | null) => void;
  onReplayStateChange: (state: RouteReplayState | null) => void;
}

function StackedBar({
  title,
  segments,
}: {
  title: string;
  segments: Array<{ label: string; pct: number; km: number; color: string }>;
}) {
  return (
    <div className="space-y-1.5">
      <div className="text-[11px] font-medium text-foreground">{title}</div>
      <div className="flex h-3 w-full overflow-hidden rounded-full bg-elevated">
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
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-[10px] text-muted-foreground">
        {segments
          .filter((s) => s.pct >= 0.5)
          .map((s) => (
            <span key={s.label} className="inline-flex items-center gap-1 font-mono tabular-nums">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: s.color }} />
              {s.label}: {s.km.toFixed(2)} km ({s.pct.toFixed(0)}%)
            </span>
          ))}
      </div>
    </div>
  );
}

export function AnalyticsDrawer({
  selectedAlt,
  expanded,
  onToggleExpanded,
  activeTab,
  onChangeTab,
  onHoverPoint,
  onReplayStateChange,
}: AnalyticsDrawerProps) {
  const [showRawEle, setShowRawEle] = React.useState(false);
  const [playing, setPlaying] = React.useState(false);
  const [speed, setSpeed] = React.useState<1 | 2 | 4>(2);
  const [progress, setProgress] = React.useState(0);
  const rafRef = React.useRef<number | null>(null);
  const lastTsRef = React.useRef<number | null>(null);

  // Stop replay cleanly when route changes
  const routeId = selectedAlt?.route.id ?? null;
  React.useEffect(() => {
    setPlaying(false);
    setProgress(0);
    onReplayStateChange(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [routeId]);

  // Smooth requestAnimationFrame replay loop
  React.useEffect(() => {
    if (!playing || !selectedAlt) {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
      lastTsRef.current = null;
      return;
    }

    const baseDurationMs = 18_000; // 18s full route replay at 1× speed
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
    () => (activeTab === 'replay' || playing ? interpolateRouteReplayPoint(selectedAlt, progress) : null),
    [selectedAlt, progress, activeTab, playing],
  );

  React.useEffect(() => {
    onReplayStateChange(replayState);
  }, [replayState, onReplayStateChange]);

  // Build Recharts series from actual evaluated route arrays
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
        grade: p.gradePct,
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
    const rawPts = selectedAlt.effortSummary.segments.map((s, idx) => {
      cumDist += s.distanceM;
      const ve = selectedAlt.pollutionSummary.segments[idx]?.veLMin ?? 0;
      return {
        km: Number((cumDist / 1000).toFixed(2)),
        gravity: Math.max(0, Math.round(s.gravityWatts)),
        rolling: Math.max(0, Math.round(s.rollingWatts)),
        aero: Math.max(0, Math.round(s.aeroWatts)),
        motor: Math.round(s.motorAssistWatts),
        ve: Number(ve.toFixed(1)),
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

  const tabs: Array<{ id: AnalyticsTab; label: string }> = [
    { id: 'elevation', label: 'Elevation' },
    { id: 'pollution', label: 'Pollution & Dose' },
    { id: 'effort', label: 'Effort & Power' },
    { id: 'surface', label: 'Surface & Ways' },
    { id: 'replay', label: 'Replay' },
  ];

  return (
    <section className="overflow-hidden rounded-2xl border border-border bg-surface shadow-panel">
      {/* Collapsed Header Bar (~44 px) */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 sm:px-4">
        <div className="flex flex-wrap items-center gap-3 text-xs">
          <button
            type="button"
            onClick={onToggleExpanded}
            className="inline-flex items-center gap-1.5 font-semibold text-foreground hover:text-cc-accent"
          >
            {expanded ? <ChevronDown className="h-4 w-4" /> : <ChevronUp className="h-4 w-4" />}
            <span>Analytics</span>
          </button>

          <div className="hidden items-center gap-3 font-mono text-[11px] tabular-nums text-muted-foreground md:flex">
            <span className="inline-flex items-center gap-1">
              <Mountain className="h-3 w-3 text-purple-400" />
              {selectedAlt.effortSummary.totalAscentM.toFixed(0)} m
            </span>
            <span className="inline-flex items-center gap-1">
              <Wind className="h-3 w-3 text-emerald-400" />
              {selectedAlt.pollutionSummary.peakPm25UgM3 !== null
                ? `Peak ${selectedAlt.pollutionSummary.peakPm25UgM3.toFixed(0)} µg/m³`
                : 'PM2.5 n/a'}
            </span>
            <span className="inline-flex items-center gap-1">
              <Zap className="h-3 w-3 text-amber-400" />
              {selectedAlt.effortSummary.avgRiderPowerWatts.toFixed(0)} W
            </span>
            <span className="inline-flex items-center gap-1">
              <Sun className="h-3 w-3 text-teal-400" />
              {Math.round(selectedAlt.thermalSummary.avgShadeFraction * 100)}% shade
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <div className="hidden items-center gap-1 rounded-lg border border-border bg-elevated p-0.5 sm:flex">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => {
                  onChangeTab(t.id);
                  if (!expanded) onToggleExpanded();
                }}
                className={`rounded-md px-2 py-1 text-[11px] font-medium transition-colors ${
                  expanded && activeTab === t.id
                    ? 'bg-surface text-cc-accent'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          <Button
            size="sm"
            variant={playing ? 'destructive' : 'default'}
            className="h-7 px-2.5 text-[11px]"
            onClick={() => {
              onChangeTab('replay');
              if (!expanded) onToggleExpanded();
              if (progress >= 0.99) setProgress(0);
              setPlaying((p) => !p);
            }}
          >
            {playing ? <Pause className="h-3 w-3" /> : <Play className="h-3 w-3" />}
            <span>{playing ? 'Pause' : 'Play Replay'}</span>
          </Button>
        </div>
      </div>

      {/* Expanded Panel */}
      {expanded ? (
        <div className="border-t border-border p-4">
          {/* Mobile Tab Strip */}
          <div className="mb-3 flex gap-1 overflow-x-auto pb-1 sm:hidden">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => onChangeTab(t.id)}
                className={`shrink-0 rounded-md border px-2.5 py-1 text-[11px] font-medium ${
                  activeTab === t.id
                    ? 'border-primary/60 bg-primary/15 text-cc-accent'
                    : 'border-border bg-elevated text-muted-foreground'
                }`}
              >
                {t.label}
              </button>
            ))}
          </div>

          {/* 1. Elevation & Gradient */}
          {activeTab === 'elevation' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap gap-2 font-mono tabular-nums text-muted-foreground">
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
                    className="accent-cyan-400"
                  />
                  <span>Show raw GLO-90</span>
                </label>
              </div>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <AreaChart
                    data={elevationData}
                    onMouseMove={handleChartHover}
                    onMouseLeave={() => onHoverPoint(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                    <XAxis dataKey="km" stroke="#64748B" fontSize={10} tickFormatter={(v) => `${v} km`} />
                    <YAxis stroke="#64748B" fontSize={10} domain={['auto', 'auto']} tickFormatter={(v) => `${v}m`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0E1626', border: '1px solid #1F2E4A', borderRadius: 8, fontSize: 11 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="smoothed"
                      name="Smoothed Elevation (m)"
                      stroke="#A855F7"
                      fill="#A855F7"
                      fillOpacity={0.2}
                      strokeWidth={2}
                    />
                    {showRawEle ? (
                      <Line
                        type="stepAfter"
                        dataKey="raw"
                        name="Raw GLO-90 (m)"
                        stroke="#94A3B8"
                        strokeDasharray="4 3"
                        dot={false}
                      />
                    ) : null}
                  </AreaChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {/* 2. Pollution & Dose */}
          {activeTab === 'pollution' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                <div className="flex flex-wrap items-center gap-2">
                  <ProvenanceBadge provenance="modelled" source="CAMS" />
                  <ProvenanceBadge provenance="estimated" source="Layer 2 + Dose" />
                  {selectedAlt.pollutionSummary.calibration.calibrationApplied ? (
                    <ProvenanceBadge provenance="measured" source="OpenAQ L3" />
                  ) : null}
                </div>
                <span className="font-mono text-muted-foreground tabular-nums">
                  Total dose:{' '}
                  <strong className="text-foreground">
                    {selectedAlt.pollutionSummary.inhaledDoseUg !== null
                      ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                      : 'Unavailable'}
                  </strong>
                </span>
              </div>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={pollutionData}
                    onMouseMove={handleChartHover}
                    onMouseLeave={() => onHoverPoint(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                    <XAxis dataKey="km" stroke="#64748B" fontSize={10} tickFormatter={(v) => `${v} km`} />
                    <YAxis yAxisId="left" stroke="#22C55E" fontSize={10} tickFormatter={(v) => `${v}`} />
                    <YAxis yAxisId="right" orientation="right" stroke="#00E5FF" fontSize={10} tickFormatter={(v) => `${v}µg`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0E1626', border: '1px solid #1F2E4A', borderRadius: 8, fontSize: 11 }}
                    />
                    <Area
                      yAxisId="left"
                      type="monotone"
                      dataKey="high"
                      name="Upper band (µg/m³)"
                      stroke="none"
                      fill="#22C55E"
                      fillOpacity={0.14}
                    />
                    <Line
                      yAxisId="left"
                      type="monotone"
                      dataKey="pm25"
                      name="Est. PM2.5 (µg/m³)"
                      stroke="#22C55E"
                      strokeWidth={2}
                      dot={false}
                    />
                    <Line
                      yAxisId="right"
                      type="monotone"
                      dataKey="cumDose"
                      name="Cumulative dose (µg)"
                      stroke="#00E5FF"
                      strokeWidth={2}
                      dot={false}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {/* 3. Effort & Power */}
          {activeTab === 'effort' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap gap-3 font-mono text-[11px] tabular-nums text-muted-foreground">
                <span>Work: <strong className="text-foreground">{selectedAlt.effortSummary.totalWorkKj.toFixed(0)} kJ</strong></span>
                <span>Energy: <strong className="text-foreground">{selectedAlt.effortSummary.energyKcal.toFixed(0)} kcal</strong></span>
                <span>Avg: <strong className="text-foreground">{selectedAlt.effortSummary.avgRiderPowerWatts.toFixed(0)} W</strong></span>
                <span>Peak: <strong className="text-foreground">{selectedAlt.effortSummary.peakRiderPowerWatts.toFixed(0)} W</strong></span>
                <span>Difficulty: <strong className="text-foreground">{selectedAlt.effortSummary.difficultyScore.toFixed(1)}/10</strong></span>
              </div>
              <div className="h-[200px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={effortData}
                    onMouseMove={handleChartHover}
                    onMouseLeave={() => onHoverPoint(null)}
                  >
                    <CartesianGrid strokeDasharray="3 3" stroke="#1F2E4A" />
                    <XAxis dataKey="km" stroke="#64748B" fontSize={10} tickFormatter={(v) => `${v} km`} />
                    <YAxis stroke="#64748B" fontSize={10} tickFormatter={(v) => `${v}W`} />
                    <Tooltip
                      contentStyle={{ backgroundColor: '#0E1626', border: '1px solid #1F2E4A', borderRadius: 8, fontSize: 11 }}
                    />
                    <Bar dataKey="gravity" stackId="p" name="Gravity (W)" fill="#A855F7" />
                    <Bar dataKey="rolling" stackId="p" name="Rolling (W)" fill="#38BDF8" />
                    <Bar dataKey="aero" stackId="p" name="Aero (W)" fill="#F97316" />
                    <Bar dataKey="motor" stackId="p" name="E-Bike Assist (W)" fill="#22C55E" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          ) : null}

          {/* 4. Surface & Ways */}
          {activeTab === 'surface' ? (
            <div className="space-y-4">
              <StackedBar
                title="Way Types"
                segments={[
                  { label: 'Cycleway', pct: wayPct.dedicatedCycleway, km: (totalKm * wayPct.dedicatedCycleway) / 100, color: '#00E5FF' },
                  { label: 'Shared', pct: wayPct.sharedPath, km: (totalKm * wayPct.sharedPath) / 100, color: '#2DD4BF' },
                  { label: 'Residential', pct: wayPct.residential, km: (totalKm * wayPct.residential) / 100, color: '#3B82F6' },
                  { label: 'Tert/Sec', pct: wayPct.tertiarySecondary, km: (totalKm * wayPct.tertiarySecondary) / 100, color: '#F59E0B' },
                  { label: 'Primary/Trunk', pct: wayPct.primaryTrunk, km: (totalKm * wayPct.primaryTrunk) / 100, color: '#EF4444' },
                  { label: 'Unknown', pct: wayPct.unknown, km: (totalKm * wayPct.unknown) / 100, color: '#64748B' },
                ]}
              />
              <StackedBar
                title="Surfaces"
                segments={[
                  { label: 'Smooth paved', pct: surfPct.smoothPaved, km: (totalKm * surfPct.smoothPaved) / 100, color: '#22C55E' },
                  { label: 'Rough / unpaved', pct: surfPct.roughOrUnpaved, km: (totalKm * surfPct.roughOrUnpaved) / 100, color: '#F59E0B' },
                  { label: 'Unknown', pct: surfPct.unknown, km: (totalKm * surfPct.unknown) / 100, color: '#64748B' },
                ]}
              />
              <StackedBar
                title="Street Lighting"
                segments={[
                  { label: 'Lit', pct: litPct.lit, km: (totalKm * litPct.lit) / 100, color: '#FACC15' },
                  { label: 'Unlit', pct: litPct.unlit, km: (totalKm * litPct.unlit) / 100, color: '#8B5CF6' },
                  { label: 'Unknown', pct: litPct.unknown, km: (totalKm * litPct.unknown) / 100, color: '#64748B' },
                ]}
              />
            </div>
          ) : null}

          {/* 5. Environmental Route Replay */}
          {activeTab === 'replay' ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button
                  size="sm"
                  variant={playing ? 'destructive' : 'default'}
                  onClick={() => {
                    if (progress >= 0.99) setProgress(0);
                    setPlaying((p) => !p);
                  }}
                >
                  {playing ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  <span>{playing ? 'Pause' : 'Play'}</span>
                </Button>
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setPlaying(false);
                    setProgress(0);
                  }}
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Restart</span>
                </Button>
                <div className="flex rounded-lg border border-border bg-elevated p-0.5 text-[11px]">
                  {([1, 2, 4] as const).map((s) => (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSpeed(s)}
                      className={`rounded px-2 py-0.5 font-mono font-medium ${
                        speed === s ? 'bg-primary text-primary-foreground' : 'text-muted-foreground'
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
                  className="min-w-[160px] flex-1 accent-cyan-400"
                  aria-label="Route replay progress scrubber"
                />
                <span className="w-10 text-right font-mono text-xs tabular-nums">
                  {Math.round(progress * 100)}%
                </span>
              </div>

              {replayState ? (
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                  <div className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px]">
                    <div className="text-[10px] text-muted-foreground">Distance / Street</div>
                    <div className="truncate font-mono font-semibold tabular-nums">
                      {(replayState.distanceM / 1000).toFixed(2)} km
                    </div>
                    <div className="truncate text-[10px] text-muted-foreground">
                      {replayState.roadName}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px]">
                    <div className="text-[10px] text-muted-foreground">Grade / Power</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {replayState.gradePct > 0 ? `+${replayState.gradePct.toFixed(1)}%` : `${replayState.gradePct.toFixed(1)}%`}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {replayState.riderPowerWatts.toFixed(0)}W
                      {replayState.motorAssistWatts > 0
                        ? ` + ${replayState.motorAssistWatts.toFixed(0)}W`
                        : ''}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px]">
                    <div className="text-[10px] text-muted-foreground">Ventilation / PM2.5</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {replayState.veLMin.toFixed(1)} L/min
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {replayState.pm25UgM3 !== null ? `${replayState.pm25UgM3.toFixed(1)} µg/m³` : '—'}
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px]">
                    <div className="text-[10px] text-muted-foreground">Cum. Inhaled Dose</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {replayState.cumulativeDoseUg !== null
                        ? `${replayState.cumulativeDoseUg.toFixed(1)} µg`
                        : '—'}
                    </div>
                    <div className="text-[10px] text-muted-foreground">
                      Shade {Math.round(replayState.shadeFraction * 100)}%
                    </div>
                  </div>
                  <div className="rounded-lg border border-border bg-elevated px-2.5 py-2 text-[11px]">
                    <div className="text-[10px] text-muted-foreground">Wind / Temp</div>
                    <div className="font-mono font-semibold tabular-nums">
                      {replayState.headwindMps !== null
                        ? `${replayState.headwindMps > 0 ? '+' : ''}${replayState.headwindMps.toFixed(1)} m/s`
                        : '—'}
                    </div>
                    <div className="font-mono text-[10px] text-muted-foreground tabular-nums">
                      {replayState.temperatureC !== null ? `${replayState.temperatureC.toFixed(1)}°C` : '—'}
                    </div>
                  </div>
                </div>
              ) : null}
            </div>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
