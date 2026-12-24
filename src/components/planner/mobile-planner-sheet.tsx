'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  AlertTriangle,
  Bookmark,
  Check,
  Copy,
  Download,
  Flag,
  GitCompare,
  Share2,
  ShieldAlert,
  SquareDashed,
} from 'lucide-react';
import { ActionMenu } from '@/components/ui/action-menu';
import { Button } from '@/components/ui/button';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { RouteSwatch } from '@/components/ui/route-swatch';
import { WhyThisRoutePanel } from '@/components/ui/why-this-route';
import { CITIES } from '@/lib/constants';
import type { PlannerCitySelection } from '@/lib/planner/url-state';
import type { DataProvenance, RoutedAlternative } from '@/types/citycyclist';

export type SheetSnap = 'peek' | 'mid' | 'full';
export type MobileSheetTab = 'routes' | 'preferences' | 'details' | 'ride';

export interface MobilePlannerSheetProps {
  city: PlannerCitySelection;
  originLabel: string;
  destLabel: string;
  snap: SheetSnap;
  onChangeSnap: (snap: SheetSnap) => void;
  tab: MobileSheetTab;
  onChangeTab: (tab: MobileSheetTab) => void;
  alternatives: RoutedAlternative[];
  selectedAlt: RoutedAlternative | null;
  onSelectRoute: (routeId: string) => void;
  envProv: DataProvenance;
  hasCaution: boolean;
  cautionSummary: string | null;
  compareHref: string;
  onCompareClick: () => void;
  onSaveJourney: () => void;
  onCopyShareLink: () => void;
  onExportGpx: () => void;
  onExportGeoJson: () => void;
  onExportReport: () => void;
  onStartAvoidArea: () => void;
  onStartReportIssue: () => void;
  copiedNotice: boolean;
  preferencesContent: React.ReactNode;
}

const SNAP_HEIGHT: Record<SheetSnap, string> = {
  peek: 'h-[23%] min-h-[144px]',
  mid: 'h-[48%] min-h-[290px]',
  full: 'h-[85%] min-h-[420px]',
};

export function MobilePlannerSheet({
  city,
  originLabel,
  destLabel,
  snap,
  onChangeSnap,
  tab,
  onChangeTab,
  alternatives,
  selectedAlt,
  onSelectRoute,
  envProv,
  hasCaution,
  cautionSummary,
  compareHref,
  onCompareClick,
  onSaveJourney,
  onCopyShareLink,
  onExportGpx,
  onExportGeoJson,
  onExportReport,
  onStartAvoidArea,
  onStartReportIssue,
  copiedNotice,
  preferencesContent,
}: MobilePlannerSheetProps) {
  const dragStartY = React.useRef<number | null>(null);
  const [bikeImgFailed, setBikeImgFailed] = React.useState(false);

  const cycleSnap = () => {
    onChangeSnap(snap === 'peek' ? 'mid' : snap === 'mid' ? 'full' : 'peek');
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    dragStartY.current = e.clientY;
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (dragStartY.current === null) return;
    const dy = e.clientY - dragStartY.current;
    dragStartY.current = null;
    if (Math.abs(dy) < 28) {
      cycleSnap();
      return;
    }
    if (dy < -28) {
      onChangeSnap(snap === 'peek' ? 'mid' : 'full');
    } else if (dy > 28) {
      onChangeSnap(snap === 'full' ? 'mid' : 'peek');
    }
  };

  const cityName = city === 'global' ? 'Global Corridor' : CITIES[city].name;
  const mappedInfraPct = selectedAlt
    ? Math.round(
        selectedAlt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway +
          selectedAlt.safetySummary.wayTypeBreakdownPct.sharedPath,
      )
    : 0;

  return (
    <div
      className={`fixed inset-x-0 bottom-[calc(4rem+env(safe-area-inset-bottom))] z-30 flex flex-col rounded-t-[22px] border-t border-cc-border-strong bg-surface-popover shadow-float backdrop-blur-md transition-[height] duration-200 md:hidden dark:bg-[#16201D]/95 ${SNAP_HEIGHT[snap]}`}
      aria-label="Route planner sheet"
    >
      {/* Drag Handle */}
      <div
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        className="flex cursor-grab items-center justify-center py-2.5 touch-none active:cursor-grabbing"
        role="button"
        tabIndex={0}
        aria-label={`Sheet height: ${snap}. Tap or drag to resize`}
        aria-expanded={snap !== 'peek'}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            cycleSnap();
          }
        }}
      >
        <span className="h-1 w-10 rounded-full bg-cc-border-strong" />
      </div>

      {/* PEEK */}
      {snap === 'peek' ? (
        <div className="flex flex-1 flex-col justify-between px-4 pb-3">
          {selectedAlt ? (
            <>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <RouteSwatch
                    profileId={selectedAlt.route.profileId}
                    labelOverride={selectedAlt.route.label}
                  />
                  <div className="mt-1 flex flex-wrap items-baseline gap-2.5 font-sans text-sm font-semibold tabular-nums text-foreground">
                    <span>{(selectedAlt.effortSummary.totalDurationS / 60).toFixed(0)} min</span>
                    <span className="text-xs font-normal text-muted-foreground">
                      {(selectedAlt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                    </span>
                    <span className="text-xs font-normal text-muted-foreground">
                      ↑ {selectedAlt.effortSummary.totalAscentM.toFixed(0)} m
                    </span>
                  </div>
                </div>
                {hasCaution ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] px-2 py-0.5 text-[11px] font-medium text-[var(--status-warning-fg)]">
                    <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                    Caution
                  </span>
                ) : null}
              </div>

              <div className="mt-2 grid grid-cols-2 gap-2">
                <Button
                  type="button"
                  variant="secondary"
                  size="touch"
                  onClick={() => {
                    onChangeTab('routes');
                    onChangeSnap('mid');
                  }}
                >
                  Routes ({alternatives.length})
                </Button>
                <Button
                  type="button"
                  variant="primary"
                  size="touch"
                  onClick={() => {
                    onChangeTab('ride');
                    onChangeSnap('full');
                  }}
                >
                  Review ride
                </Button>
              </div>
            </>
          ) : (
            <p className="py-2 text-xs text-muted-foreground">Computing corridor routes...</p>
          )}
        </div>
      ) : null}

      {/* MID & FULL */}
      {snap !== 'peek' ? (
        <>
          <div className="flex items-center justify-between gap-2 border-b border-border px-3 pb-2">
            <div className="grid flex-1 grid-cols-4 gap-1 rounded-md bg-subtle p-0.5">
              {(
                [
                  { id: 'routes', label: 'Routes' },
                  { id: 'preferences', label: 'Prefs' },
                  { id: 'details', label: 'Details' },
                  { id: 'ride', label: 'Your ride' },
                ] as const
              ).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    onChangeTab(t.id);
                    if (t.id === 'details' || t.id === 'ride') onChangeSnap('full');
                  }}
                  className={`min-h-[36px] rounded-sm text-[11px] font-semibold transition-colors ${
                    tab === t.id
                      ? 'bg-surface text-brand'
                      : 'text-muted-foreground hover:text-foreground'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex-1 space-y-3 overflow-y-auto px-4 py-3">
            {tab === 'routes' ? (
              <div className="space-y-2.5">
                {alternatives.map((alt) => {
                  const isSel = alt.route.id === selectedAlt?.route.id;
                  return (
                    <button
                      key={alt.route.id}
                      type="button"
                      onClick={() => onSelectRoute(alt.route.id)}
                      className={`min-h-[44px] w-full overflow-hidden rounded-lg border p-3 text-left transition-colors ${
                        isSel
                          ? 'border-sky-accent bg-[var(--brand-soft)]/50'
                          : 'border-border bg-surface-solid'
                      }`}
                    >
                      <div className="flex min-w-0 items-center justify-between gap-2">
                        <div className="min-w-0 flex-1 truncate">
                          <RouteSwatch
                            profileId={alt.route.profileId}
                            labelOverride={alt.route.label}
                          />
                        </div>
                        <span className="shrink-0 font-sans text-sm font-semibold tabular-nums text-foreground">
                          {(alt.effortSummary.totalDurationS / 60).toFixed(0)} min
                        </span>
                      </div>
                      <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-2 font-sans text-[11px] tabular-nums text-muted-foreground">
                        <span className="min-w-0">
                          {(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km · ↑{' '}
                          {alt.effortSummary.totalAscentM.toFixed(0)} m
                        </span>
                        <span className="shrink-0">
                          {alt.pollutionSummary.inhaledDoseUg !== null
                            ? `${alt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                            : `Safe ${alt.safetySummary.avgScore.toFixed(0)}`}
                        </span>
                      </div>
                    </button>
                  );
                })}
                <Button asChild variant="primary" size="touch" className="w-full" onClick={onCompareClick}>
                  <Link href={compareHref}>
                    <GitCompare className="h-4 w-4" aria-hidden="true" />
                    <span>Compare all routes</span>
                  </Link>
                </Button>
              </div>
            ) : null}

            {tab === 'preferences' ? preferencesContent : null}

            {tab === 'details' && selectedAlt ? (
              <div className="space-y-3">
                <WhyThisRoutePanel
                  title="Why this route"
                  summary={
                    selectedAlt.whySelected[0] ??
                    `Balances time, estimated exposure, climbing, and mapped cycling conditions.`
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
                      label: 'Est. exposure (sensitivity)',
                      value:
                        selectedAlt.pollutionSummary.inhaledDoseUg !== null
                          ? `${selectedAlt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                          : 'Unknown',
                    },
                  ]}
                />

                <div className="grid grid-cols-2 gap-2">
                  <Button type="button" variant="secondary" size="touch" onClick={onStartAvoidArea}>
                    <SquareDashed className="h-4 w-4" aria-hidden="true" />
                    <span>Avoid Area</span>
                  </Button>
                  <Button
                    type="button"
                    variant="secondary"
                    size="touch"
                    disabled={city === 'global'}
                    onClick={onStartReportIssue}
                  >
                    <Flag className="h-4 w-4" aria-hidden="true" />
                    <span>Report Issue</span>
                  </Button>
                </div>

                <div className="flex items-center gap-2">
                  <Button type="button" variant="primary" size="touch" className="flex-1" onClick={onSaveJourney}>
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                    <span>Save</span>
                  </Button>
                  <ActionMenu
                    label="Export options"
                    items={[
                      { id: 'gpx', label: 'Export GPX', icon: <Download className="h-4 w-4" />, onSelect: onExportGpx },
                      { id: 'geojson', label: 'Export GeoJSON', onSelect: onExportGeoJson },
                      { id: 'report', label: 'Trip Report', onSelect: onExportReport },
                      {
                        id: 'share',
                        label: copiedNotice ? 'Copied' : 'Share Link',
                        icon: copiedNotice ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />,
                        onSelect: onCopyShareLink,
                      },
                    ]}
                  />
                </div>
              </div>
            ) : null}

            {/* Mobile "Your ride" Pre-Ride Review View */}
            {tab === 'ride' && selectedAlt ? (
              <div className="space-y-4">
                <div className="relative flex h-28 items-center justify-between overflow-hidden rounded-2xl border border-border bg-[#F2F1EC] px-4 dark:bg-[#1D2926]">
                  <div className="z-10 space-y-1">
                    <span className="inline-flex rounded-full bg-[#FEF4DC] px-2.5 py-0.5 text-[11px] font-semibold text-[#7A4E05] dark:bg-[#332413] dark:text-[#F3B76B]">
                      Prepared Route
                    </span>
                    <div className="text-xs font-medium text-[#5C4332] dark:text-[#D6C3B3]">
                      {cityName}
                    </div>
                  </div>
                  {!bikeImgFailed ? (
                    <img
                      src="/images/urban-bike-top.png"
                      alt=""
                      onError={() => setBikeImgFailed(true)}
                      className="h-full w-32 object-contain object-right"
                    />
                  ) : (
                    <div className="h-14 w-14 rounded-full bg-[#E8A317]/25" aria-hidden="true" />
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-bold text-foreground">
                      {originLabel} → {destLabel}
                    </h3>
                    <p className="text-xs text-muted-foreground">{selectedAlt.route.label}</p>
                  </div>
                  <ProvenanceBadge provenance={envProv} />
                </div>

                <div className="grid grid-cols-3 gap-2 rounded-2xl border border-border bg-[#F2F1EC] p-3 text-center font-sans tabular-nums dark:bg-[#1D2926]">
                  <div>
                    <div className="text-xl font-semibold text-foreground">
                      {(selectedAlt.effortSummary.totalDistanceM / 1000).toFixed(1)}
                    </div>
                    <div className="font-sans text-[11px] text-muted-foreground">km</div>
                  </div>
                  <div>
                    <div className="text-xl font-semibold text-foreground">
                      {(selectedAlt.effortSummary.totalDurationS / 60).toFixed(0)}
                    </div>
                    <div className="font-sans text-[11px] text-muted-foreground">min</div>
                  </div>
                  <div>
                    <div className="text-xl font-semibold text-foreground">
                      {selectedAlt.effortSummary.totalAscentM.toFixed(0)}
                    </div>
                    <div className="font-sans text-[11px] text-muted-foreground">m ascent</div>
                  </div>
                </div>

                {cautionSummary ? (
                  <div className="flex items-start gap-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] p-3 text-xs text-[var(--status-warning-fg)]">
                    <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
                    <span>{cautionSummary}</span>
                  </div>
                ) : null}

                <div className="grid grid-cols-3 gap-2">
                  <Button type="button" variant="primary" size="touch" onClick={onSaveJourney}>
                    <Bookmark className="h-4 w-4" aria-hidden="true" />
                    <span>Save</span>
                  </Button>
                  <Button type="button" variant="secondary" size="touch" onClick={onCopyShareLink}>
                    <Share2 className="h-4 w-4" aria-hidden="true" />
                    <span>{copiedNotice ? 'Copied' : 'Share'}</span>
                  </Button>
                  <Button type="button" variant="outline" size="touch" onClick={onExportGpx}>
                    <Download className="h-4 w-4" aria-hidden="true" />
                    <span>GPX</span>
                  </Button>
                </div>

                <div className="flex items-start gap-2 rounded-md border border-border bg-subtle px-3 py-2.5 text-[11px] leading-relaxed text-muted-foreground">
                  <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                  <span>Plan before riding; stop safely before checking your phone.</span>
                </div>
              </div>
            ) : null}
          </div>
        </>
      ) : null}
    </div>
  );
}
