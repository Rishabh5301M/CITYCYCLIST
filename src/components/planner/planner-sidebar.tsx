'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bookmark,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Download,
  FileJson,
  FileText,
  GitCompare,
  Leaf,
  Plus,
  ShieldCheck,
  SquareDashed,
  Trash2,
  Trees,
  TrendingDown,
  X,
  Zap,
} from 'lucide-react';
import { ActionMenu, type ActionMenuItem } from '@/components/ui/action-menu';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { RouteSwatch } from '@/components/ui/route-swatch';
import { WhyThisRoutePanel } from '@/components/ui/why-this-route';
import { ROUTE_PROFILES, ROUTE_VISUAL_STYLES } from '@/lib/constants';
import type { SavedDestination } from '@/lib/persistence';
import type {
  HeadingBias,
  PlannerCitySelection,
  PlannerUrlState,
} from '@/lib/planner/url-state';
import type {
  AvoidZone,
  BikeType,
  CyclistProfile,
  ObjectiveWeights,
  RouteProfileId,
  RoutedAlternative,
} from '@/types/citycyclist';
import type { MapClickMode } from './planner-map';

export type SidebarTab = 'routes' | 'preferences';

interface PlannerSidebarProps {
  activeTab: SidebarTab;
  onChangeTab: (tab: SidebarTab) => void;
  state: PlannerUrlState;
  onChangeCity: (city: PlannerCitySelection) => void;
  onUpdateState: (patch: Partial<PlannerUrlState>) => void;
  onSelectProfile: (profileId: RouteProfileId) => void;
  onChangeWeight: (key: keyof ObjectiveWeights, value: number) => void;
  clickMode: MapClickMode;
  onChangeClickMode: (mode: MapClickMode) => void;
  avoidZones: AvoidZone[];
  onRemoveAvoidZone: (id: string) => void;
  alternatives: RoutedAlternative[];
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  showSharedSegments: boolean;
  onToggleSharedSegments: () => void;
  onShowWorstSegment: () => void;
  shiftDeltaNotice: string | null;
  departureLabels: Array<{ offset: number; label: string }>;
  savedDestinations?: SavedDestination[];
  compareHref: string;
  onCompareClick: () => void;
  onSaveJourney: () => void;
  onCopyShareLink: () => void;
  onExportGpx: () => void;
  onExportGeoJson: () => void;
  onExportReport: () => void;
  savedNotice: string | null;
  copiedNotice: boolean;
  hideInnerTabs?: boolean;
}

const SECONDARY_PROFILES: RouteProfileId[] = [
  'balanced',
  'fastest',
  'cleanest',
  'flattest',
  'safest',
  'quietest',
  'coolest',
  'smoothest',
  'ebike',
  'beginner',
];

const WEIGHT_SLIDERS: Array<{ key: keyof ObjectiveWeights; label: string; hint: string }> = [
  { key: 'speed', label: 'Speed', hint: 'Prioritize shorter travel time' },
  { key: 'cleanAir', label: 'Clean Air', hint: 'Favor lower estimated PM₂.₅ exposure' },
  { key: 'safety', label: 'Cycling Safety', hint: 'Favor protected lanes and simpler junctions' },
  { key: 'lowClimbing', label: 'Low Climbing', hint: 'Minimize cumulative elevation gain' },
  { key: 'surfaceQuality', label: 'Surface Quality', hint: 'Favor smooth paved surfaces' },
  { key: 'trafficAvoidance', label: 'Traffic Avoidance', hint: 'Prefer lower-order OSM road classes' },
  { key: 'shade', label: 'Shade', hint: 'Favor park canopy and shaded bearings' },
];

function getDistinguishingAdvantage(alt: RoutedAlternative): string {
  if (alt.winnerBadges.includes('Lowest Exposure')) return 'Lowest est. exposure';
  if (alt.winnerBadges.includes('Flattest')) return 'Least climbing';
  if (alt.winnerBadges.includes('Safest')) return 'Most mapped cycleways';
  if (alt.winnerBadges.includes('Fastest')) return 'Shortest travel time';
  if (alt.winnerBadges.includes('Coolest')) return 'Highest estimated shade';
  if (alt.winnerBadges.includes('Smoothest')) return 'Smoothest mapped surface';
  if (alt.whySelected[0]) return alt.whySelected[0];
  return 'Balanced trade-off option';
}

function getProfileIcon(profileId: RouteProfileId) {
  switch (profileId) {
    case 'fastest':
      return Zap;
    case 'cleanest':
    case 'beginner':
      return Leaf;
    case 'flattest':
      return TrendingDown;
    case 'safest':
    case 'quietest':
      return ShieldCheck;
    case 'coolest':
      return Trees;
    default:
      return Zap;
  }
}

function AccordionSection({
  title,
  open,
  onToggle,
  children,
}: {
  title: string;
  open: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="border-b border-border py-2 last:border-b-0">
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex min-h-[38px] w-full items-center justify-between rounded-sm px-1 text-left text-xs font-semibold text-foreground hover:bg-subtle"
      >
        <span>{title}</span>
        {open ? (
          <ChevronDown className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
        )}
      </button>
      {open ? <div className="mt-2 space-y-3 px-1 pb-2">{children}</div> : null}
    </div>
  );
}

export function PlannerSidebar({
  activeTab,
  onChangeTab,
  state,
  onChangeCity,
  onUpdateState,
  onSelectProfile,
  onChangeWeight,
  clickMode,
  onChangeClickMode,
  avoidZones,
  onRemoveAvoidZone,
  alternatives,
  selectedRouteId,
  onSelectRoute,
  showSharedSegments,
  onToggleSharedSegments,
  onShowWorstSegment,
  shiftDeltaNotice,
  departureLabels,
  savedDestinations = [],
  compareHref,
  onCompareClick,
  onSaveJourney,
  onCopyShareLink,
  onExportGpx,
  onExportGeoJson,
  onExportReport,
  savedNotice,
  copiedNotice,
  hideInnerTabs = false,
}: PlannerSidebarProps) {
  const [showAllRoutes, setShowAllRoutes] = React.useState(false);
  const [openPref, setOpenPref] = React.useState<string>('priorities');
  const [destFillTarget, setDestFillTarget] = React.useState<'from' | 'to'>('to');

  const selectedAlt =
    alternatives.find((a) => a.route.id === selectedRouteId) ?? alternatives[0] ?? null;

  const visibleAlternatives = showAllRoutes ? alternatives : alternatives.slice(0, 5);
  const hiddenCount = Math.max(0, alternatives.length - 5);

  function moveWaypoint(idx: number, delta: -1 | 1) {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.wp.length) return;
    const copy = [...state.wp];
    const tmp = copy[idx]!;
    copy[idx] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    onUpdateState({ wp: copy, preset: false });
  }

  const exportMenuItems: ActionMenuItem[] = [
    {
      id: 'gpx',
      label: 'Export GPX 1.1',
      icon: <Download className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: onExportGpx,
      disabled: !selectedAlt,
    },
    {
      id: 'geojson',
      label: 'Export GeoJSON',
      icon: <FileJson className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: onExportGeoJson,
      disabled: !selectedAlt,
    },
    {
      id: 'report',
      label: 'Printable Trip Report',
      icon: <FileText className="h-3.5 w-3.5" aria-hidden="true" />,
      onSelect: onExportReport,
      disabled: !selectedAlt,
    },
    {
      id: 'share',
      label: copiedNotice ? 'Link Copied' : 'Copy Share Link',
      icon: copiedNotice ? (
        <Check className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
      ) : (
        <Copy className="h-3.5 w-3.5" aria-hidden="true" />
      ),
      onSelect: onCopyShareLink,
    },
  ];

  const mappedInfraPct = selectedAlt
    ? Math.round(
        selectedAlt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway +
          selectedAlt.safetySummary.wayTypeBreakdownPct.sharedPath,
      )
    : 0;

  return (
    <aside className="flex h-full flex-col overflow-hidden border-r border-border bg-surface">
      {/* Strictly 2 Tabs: Routes | Preferences */}
      {!hideInnerTabs ? (
        <div className="grid grid-cols-2 border-b border-border bg-subtle p-1">
          <button
            type="button"
            onClick={() => onChangeTab('routes')}
            className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'routes'
                ? 'bg-surface text-brand'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Routes ({alternatives.length})
          </button>
          <button
            type="button"
            onClick={() => onChangeTab('preferences')}
            className={`min-h-[36px] rounded-md text-xs font-semibold transition-colors ${
              activeTab === 'preferences'
                ? 'bg-surface text-brand'
                : 'text-muted-foreground hover:text-foreground'
            }`}
          >
            Preferences
          </button>
        </div>
      ) : null}

      {shiftDeltaNotice ? (
        <div className="border-b border-border bg-[var(--brand-soft)] px-3.5 py-2 text-[11px] font-medium text-brand">
          {shiftDeltaNotice}
        </div>
      ) : null}

      <div className="flex-1 space-y-4 overflow-y-auto p-3.5">
        {/* TAB 1: ROUTES */}
        {activeTab === 'routes' ? (
          <>
            {alternatives.length === 0 ? (
              <p className="rounded-md border border-border bg-subtle p-3 text-xs text-muted-foreground">
                No corridor routes loaded yet. Choose a demo city or search an origin and destination.
              </p>
            ) : (
              <div className="space-y-2">
                {visibleAlternatives.map((alt) => {
                  const isSel = alt.route.id === selectedAlt?.route.id;
                  const style = ROUTE_VISUAL_STYLES[alt.route.profileId];
                  const advantage = getDistinguishingAdvantage(alt);
                  const ProfileIcon = getProfileIcon(alt.route.profileId);

                  return (
                    <button
                      key={alt.route.id}
                      type="button"
                      onClick={() => onSelectRoute(alt.route.id)}
                      className={`w-full min-w-0 overflow-hidden rounded-2xl border p-3.5 text-left transition-all ${
                        isSel
                          ? 'border-sky-accent bg-[var(--brand-soft)]/55 shadow-sm dark:border-[#2DD4BF]/60'
                          : 'border-border bg-surface-solid hover:border-cc-border-strong hover:bg-subtle/60'
                      }`}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span
                            className="flex h-6 w-6 shrink-0 items-center justify-center rounded-lg"
                            style={{ backgroundColor: style.lightBadgeBg, color: style.lightBadgeFg }}
                          >
                            <ProfileIcon className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden="true" />
                          </span>
                          <RouteSwatch
                            profileId={alt.route.profileId}
                            labelOverride={alt.route.label}
                          />
                        </div>
                        {alt.route.isParetoOptimal ? (
                          <span className="shrink-0 rounded-full bg-[#E6F4EF] px-2 py-0.5 text-[11px] font-semibold text-[#0E694A] dark:bg-[#122B25] dark:text-[#5BD0B2]">
                            Pareto
                          </span>
                        ) : (
                          <span className="shrink-0 rounded-full bg-[#FEF4DC] px-2 py-0.5 text-[11px] font-semibold text-[#7A4E05] dark:bg-[#332413] dark:text-[#F3B76B]">
                            Rank {alt.paretoRank}
                          </span>
                        )}
                      </div>

                      <div className="mt-2.5 flex min-w-0 items-baseline justify-between gap-2 font-sans tabular-nums">
                        <span className="font-display text-xl font-bold tracking-tight text-foreground">
                          {(alt.effortSummary.totalDurationS / 60).toFixed(0)} min
                        </span>
                        <span className="shrink-0 text-xs font-medium text-muted-foreground">
                          {(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                        </span>
                      </div>

                      <p
                        className="mt-1 truncate text-[11px] font-medium"
                        style={{ color: style.lightBadgeFg }}
                      >
                        <span className="dark:text-[var(--text-primary)]">{advantage}</span>
                      </p>

                      <div className="mt-2.5 flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl bg-[#F2F1EC] px-2.5 py-1.5 font-sans text-[11px] font-medium tabular-nums text-[#5C4332] dark:bg-[#1D2926] dark:text-[#D6C3B3]">
                        <span className="shrink-0">↑ {alt.effortSummary.totalAscentM.toFixed(0)} m</span>
                        <span className="shrink-0">
                          {alt.pollutionSummary.inhaledDoseUg !== null
                            ? `${alt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg PM₂.₅`
                            : `Safety ${alt.safetySummary.avgScore.toFixed(0)}/100`}
                        </span>
                      </div>
                    </button>
                  );
                })}

                {hiddenCount > 0 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    onClick={() => setShowAllRoutes((v) => !v)}
                    className="w-full text-[11px]"
                  >
                    {showAllRoutes
                      ? 'Show top 5 alternatives'
                      : `Show all ${alternatives.length} alternatives`}
                  </Button>
                ) : null}
              </div>
            )}

            {/* Selected Route WhyThisRoutePanel + Dismount Notice + Actions */}
            {selectedAlt ? (
              <div className="space-y-3">
                <WhyThisRoutePanel
                  title="Why this route"
                  summary={
                    selectedAlt.whySelected[0] ??
                    `Balances time, estimated exposure, climbing, and mapped cycling conditions for ${selectedAlt.route.label}.`
                  }
                  provenance={
                    selectedAlt.pollutionSummary.calibration.calibrationApplied
                      ? 'measured'
                      : selectedAlt.pollutionSummary.avgPm25UgM3 !== null
                        ? 'estimated'
                        : 'unknown'
                  }
                  rows={[
                    {
                      label: 'Travel time',
                      value: `${(selectedAlt.effortSummary.totalDurationS / 60).toFixed(1)} min`,
                    },
                    {
                      label: 'Total climbing',
                      value: `${selectedAlt.effortSummary.totalAscentM.toFixed(0)} m`,
                    },
                    {
                      label: 'Mapped cycling infra',
                      value: `${mappedInfraPct}%`,
                    },
                    {
                      label: 'Est. exposure (sensitivity range)',
                      value:
                        selectedAlt.pollutionSummary.inhaledDoseUg !== null
                          ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg${
                              selectedAlt.pollutionSummary.uncertainty.low !== null &&
                              selectedAlt.pollutionSummary.uncertainty.high !== null
                                ? ` (${selectedAlt.pollutionSummary.uncertainty.low.toFixed(0)}–${selectedAlt.pollutionSummary.uncertainty.high.toFixed(0)})`
                                : ''
                            }`
                          : 'Unknown',
                    },
                  ]}
                />

                {(selectedAlt.safetySummary.dismountCount ?? 0) > 0 ? (
                  <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] px-3 py-2 text-[11px] text-[var(--status-warning-fg)]">
                    <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                    <span>
                      Includes {selectedAlt.safetySummary.dismountCount} dismount segment(s) (~
                      {Math.round(selectedAlt.safetySummary.dismountDistanceM ?? 0)} m walked at
                      ~4.5 km/h).
                    </span>
                  </div>
                ) : null}

                {/* Contextual Route Actions Row */}
                <div className="flex items-center gap-2">
                  <Button
                    asChild
                    variant="primary"
                    size="sm"
                    className="flex-1"
                    onClick={onCompareClick}
                  >
                    <Link href={compareHref}>
                      <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Compare all</span>
                    </Link>
                  </Button>
                  <Button type="button" variant="secondary" size="sm" onClick={onSaveJourney}>
                    <Bookmark className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>Save</span>
                  </Button>
                  <ActionMenu items={exportMenuItems} label="Route export and share actions" />
                </div>

                {savedNotice ? (
                  <p className="rounded-md border border-[#18866b]/30 bg-[var(--status-success-bg)] px-3 py-1.5 text-[11px] text-[var(--status-success-fg)]">
                    {savedNotice}
                  </p>
                ) : null}

                <div className="flex items-center justify-between border-t border-border pt-2.5 text-[11px]">
                  <label className="flex cursor-pointer items-center gap-2 text-muted-foreground">
                    <input
                      type="checkbox"
                      checked={showSharedSegments}
                      onChange={onToggleSharedSegments}
                      className="h-3.5 w-3.5 accent-[#0F766E]"
                    />
                    <span>Show shared segments</span>
                  </label>
                  {selectedAlt.problematicSegment ? (
                    <button
                      type="button"
                      onClick={onShowWorstSegment}
                      className="font-medium text-[var(--status-warning-fg)] hover:underline"
                    >
                      Inspect worst segment
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}
          </>
        ) : null}

        {/* TAB 2: PREFERENCES (Collapsible Accordions) */}
        {activeTab === 'preferences' ? (
          <div className="divide-y divide-border">
            <AccordionSection
              title="Route Priorities"
              open={openPref === 'priorities'}
              onToggle={() => setOpenPref((p) => (p === 'priorities' ? '' : 'priorities'))}
            >
              <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                <span>Adjust weights to recompute routes live.</span>
                <button
                  type="button"
                  onClick={() => onSelectProfile('balanced')}
                  className="font-medium text-brand hover:underline"
                >
                  Reset
                </button>
              </div>
              {WEIGHT_SLIDERS.map(({ key, label, hint }) => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-foreground">{label}</span>
                    <span className="font-sans text-[11px] tabular-nums text-muted-foreground">
                      {Math.round(state.weights[key] * 100)}%
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={2}
                    value={Math.round(state.weights[key] * 100)}
                    onChange={(e) => onChangeWeight(key, Number(e.target.value) / 100)}
                    className="w-full accent-[#0F766E]"
                    aria-label={`${label} weight`}
                  />
                  <p className="text-[11px] text-muted-foreground">{hint}</p>
                </div>
              ))}
            </AccordionSection>

            <AccordionSection
              title="Secondary Profiles"
              open={openPref === 'profiles'}
              onToggle={() => setOpenPref((p) => (p === 'profiles' ? '' : 'profiles'))}
            >
              <div className="flex flex-wrap gap-1.5">
                {SECONDARY_PROFILES.map((pid) => {
                  const prof = ROUTE_PROFILES[pid];
                  const active = state.profile === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onSelectProfile(pid)}
                      className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-full border px-3 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-brand bg-[var(--brand-soft)] text-brand'
                          : 'border-border bg-subtle text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: prof.color }}
                        aria-hidden="true"
                      />
                      <span>{prof.shortLabel}</span>
                    </button>
                  );
                })}
              </div>
            </AccordionSection>

            <AccordionSection
              title="Avoid & Accessibility"
              open={openPref === 'avoid'}
              onToggle={() => setOpenPref((p) => (p === 'avoid' ? '' : 'avoid'))}
            >
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidUnpaved}
                  onChange={(e) => onUpdateState({ avoidUnpaved: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Avoid unpaved surfaces</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidNoCycleway}
                  onChange={(e) => onUpdateState({ avoidNoCycleway: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Avoid roads without mapped cycleways</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidStairs}
                  onChange={(e) => onUpdateState({ avoidStairs: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Avoid stairs &amp; restricted paths</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidSteep}
                  onChange={(e) => onUpdateState({ avoidSteep: e.target.checked })}
                  className="h-4 w-4 accent-[#0F766E]"
                />
                <span>Avoid steep climbs (&gt; {state.maxGrade}%)</span>
              </label>
              {state.avoidSteep ? (
                <input
                  type="range"
                  min={2}
                  max={15}
                  step={1}
                  value={state.maxGrade}
                  onChange={(e) => onUpdateState({ maxGrade: Number(e.target.value) })}
                  className="w-full accent-[#0F766E]"
                  aria-label="Maximum allowed grade percent"
                />
              ) : null}

              <Button
                type="button"
                variant={clickMode === 'avoid_rect' ? 'primary' : 'secondary'}
                size="sm"
                className="w-full"
                onClick={() =>
                  onChangeClickMode(clickMode === 'avoid_rect' ? 'none' : 'avoid_rect')
                }
              >
                <SquareDashed className="h-3.5 w-3.5" aria-hidden="true" />
                <span>
                  {clickMode === 'avoid_rect' ? 'Drawing Avoid Area...' : 'Draw Avoid Area on Map'}
                </span>
              </Button>

              {avoidZones.length > 0 ? (
                <div className="space-y-1.5">
                  {avoidZones.map((z) => (
                    <div
                      key={z.id}
                      className="flex items-center justify-between gap-2 rounded-sm border border-[var(--status-error-stroke)]/40 bg-[var(--status-error-bg)] px-2.5 py-1.5 text-[11px] text-[var(--status-error-fg)]"
                    >
                      <span className="truncate">{z.label}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveAvoidZone(z.id)}
                        aria-label={`Remove ${z.label}`}
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </AccordionSection>

            <AccordionSection
              title="Rider, Bike & Departure"
              open={openPref === 'rider'}
              onToggle={() => setOpenPref((p) => (p === 'rider' ? '' : 'rider'))}
            >
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={state.bike}
                  onChange={(e) => onUpdateState({ bike: e.target.value as BikeType })}
                  className="min-h-[38px] rounded-md border border-border bg-subtle px-2 text-xs text-foreground"
                  aria-label="Bike type"
                >
                  <option value="road">Road Bike</option>
                  <option value="hybrid">Hybrid</option>
                  <option value="mtb">MTB</option>
                  <option value="ebike">E-Bike</option>
                </select>
                <select
                  value={state.rider}
                  onChange={(e) => onUpdateState({ rider: e.target.value as CyclistProfile })}
                  className="min-h-[38px] rounded-md border border-border bg-subtle px-2 text-xs text-foreground"
                  aria-label="Cyclist profile"
                >
                  <option value="beginner">Beginner</option>
                  <option value="commuter">Commuter</option>
                  <option value="recreational">Recreational</option>
                  <option value="road">Road / Fit</option>
                </select>
              </div>

              <div className="space-y-1">
                <label className="flex justify-between text-xs text-muted-foreground">
                  <span>Preferred Pace</span>
                  <span className="font-sans tabular-nums text-foreground">
                    {state.pace.toFixed(2)}×
                  </span>
                </label>
                <input
                  type="range"
                  min={0.75}
                  max={1.35}
                  step={0.05}
                  value={state.pace}
                  onChange={(e) => onUpdateState({ pace: Number(e.target.value) })}
                  className="w-full accent-[#0F766E]"
                />
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-medium text-muted-foreground" htmlFor="pl-dep">
                  Departure Window
                </label>
                <select
                  id="pl-dep"
                  value={state.depHourOffset}
                  onChange={(e) => onUpdateState({ depHourOffset: Number(e.target.value) })}
                  className="min-h-[38px] w-full rounded-md border border-border bg-subtle px-2.5 text-xs text-foreground"
                >
                  {departureLabels.map((d) => (
                    <option key={d.offset} value={d.offset}>
                      {d.label}
                    </option>
                  ))}
                </select>
              </div>

              {/* Mode toggle + Round-Trip Loop */}
              <div className="grid grid-cols-2 rounded-md border border-border bg-subtle p-0.5">
                <button
                  type="button"
                  onClick={() => onUpdateState({ mode: 'point' })}
                  className={`rounded-sm py-1.5 text-[11px] font-medium ${
                    state.mode === 'point'
                      ? 'bg-surface text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Point-to-Point
                </button>
                <button
                  type="button"
                  onClick={() => onUpdateState({ mode: 'loop' })}
                  disabled={state.city === 'global'}
                  className={`rounded-sm py-1.5 text-[11px] font-medium disabled:opacity-40 ${
                    state.mode === 'loop'
                      ? 'bg-surface text-foreground'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  Round-Trip Loop
                </button>
              </div>

              {state.mode === 'loop' ? (
                <div className="space-y-2 rounded-md border border-border bg-subtle p-2.5">
                  <label className="flex justify-between text-[11px] text-muted-foreground">
                    <span>Target Distance</span>
                    <span className="font-sans font-semibold text-foreground tabular-nums">
                      {state.loopKm.toFixed(1)} km
                    </span>
                  </label>
                  <input
                    type="range"
                    min={2}
                    max={15}
                    step={0.5}
                    value={state.loopKm}
                    onChange={(e) => onUpdateState({ loopKm: Number(e.target.value) })}
                    className="w-full accent-[#0F766E]"
                  />
                  <div className="grid grid-cols-5 gap-1">
                    {(['any', 'N', 'E', 'S', 'W'] as HeadingBias[]).map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => onUpdateState({ heading: h })}
                        className={`rounded-sm border py-1 text-[11px] font-medium ${
                          state.heading === h
                            ? 'border-brand bg-[var(--brand-soft)] text-brand'
                            : 'border-border bg-surface text-muted-foreground'
                        }`}
                      >
                        {h === 'any' ? 'Any' : h}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Waypoints */}
              {state.mode === 'point' && state.city !== 'global' ? (
                <div className="space-y-1.5">
                  {state.wp.map((wp, idx) => (
                    <div
                      key={`${wp.lat}_${wp.lon}_${idx}`}
                      className="flex items-center justify-between gap-1 rounded-sm border border-border bg-subtle px-2 py-1 text-[11px]"
                    >
                      <span className="truncate font-medium">
                        {idx + 1}. {wp.label}
                      </span>
                      <div className="flex shrink-0 items-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => moveWaypoint(idx, -1)}
                          disabled={idx === 0}
                          aria-label="Move stop up"
                          className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowUp className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => moveWaypoint(idx, 1)}
                          disabled={idx === state.wp.length - 1}
                          aria-label="Move stop down"
                          className="p-1 text-muted-foreground hover:text-foreground disabled:opacity-30"
                        >
                          <ArrowDown className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onUpdateState({
                              wp: state.wp.filter((_, i) => i !== idx),
                              preset: false,
                            })
                          }
                          aria-label="Remove stop"
                          className="p-1 text-muted-foreground hover:text-[var(--status-error-fg)]"
                        >
                          <X className="h-3 w-3" />
                        </button>
                      </div>
                    </div>
                  ))}
                  {state.wp.length < 4 ? (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full"
                      onClick={() =>
                        onChangeClickMode(clickMode === 'waypoint' ? 'none' : 'waypoint')
                      }
                    >
                      <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>
                        {clickMode === 'waypoint' ? 'Click map to drop stop...' : 'Add Stop on Map'}
                      </span>
                    </Button>
                  ) : null}
                </div>
              ) : null}

              {/* Saved Destinations Quick Fill */}
              {savedDestinations.length > 0 ? (
                <div className="space-y-1.5 rounded-md border border-border bg-subtle p-2">
                  <div className="flex items-center justify-between text-[11px] text-muted-foreground">
                    <span>Saved Places</span>
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setDestFillTarget('from')}
                        className={`rounded px-1.5 py-0.5 ${
                          destFillTarget === 'from' ? 'bg-[var(--brand-soft)] text-brand' : ''
                        }`}
                      >
                        Start
                      </button>
                      <button
                        type="button"
                        onClick={() => setDestFillTarget('to')}
                        className={`rounded px-1.5 py-0.5 ${
                          destFillTarget === 'to' ? 'bg-[var(--brand-soft)] text-brand' : ''
                        }`}
                      >
                        End
                      </button>
                    </div>
                  </div>
                  <div className="flex flex-wrap gap-1">
                    {savedDestinations.slice(0, 6).map((dst) => (
                      <button
                        key={dst.id}
                        type="button"
                        onClick={() => {
                          const pt = { lat: dst.lat, lon: dst.lon, label: dst.label };
                          if (destFillTarget === 'from') onUpdateState({ from: pt, preset: false });
                          else onUpdateState({ to: pt, preset: false });
                        }}
                        className="rounded-full border border-border bg-surface px-2.5 py-0.5 text-[11px] text-foreground hover:border-brand hover:text-brand"
                      >
                        {dst.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {/* Global fallback switch */}
              <div className="pt-1">
                <button
                  type="button"
                  onClick={() => onChangeCity(state.city === 'global' ? 'delhi' : 'global')}
                  className="text-[11px] font-medium text-brand hover:underline"
                >
                  {state.city === 'global'
                    ? 'Switch back to demo city corridor'
                    : 'Use global external routing mode'}
                </button>
              </div>
            </AccordionSection>
          </div>
        ) : null}
      </div>
    </aside>
  );
}
