'use client';

import * as React from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpDown,
  Bookmark,
  ChevronDown,
  ChevronUp,
  Crosshair,
  Plus,
  Search,
  SquareDashed,
  Trash2,
  X,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ROUTE_PROFILES } from '@/lib/constants';
import type { SavedDestination } from '@/lib/persistence';
import type {
  HeadingBias,
  PlannerCitySelection,
  PlannerUrlState,
  PlannerWaypointPoint,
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

export type SidebarTab = 'route' | 'tune' | 'routes';

interface GeocodeItem {
  id: string;
  label: string;
  lat: number;
  lon: number;
}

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
  onQuickSaveRoute?: (routeId: string) => void;
  hideInnerTabs?: boolean;
}

const CITY_OPTIONS: Array<{ id: PlannerCitySelection; label: string }> = [
  { id: 'delhi', label: 'New Delhi' },
  { id: 'san-francisco', label: 'San Francisco' },
  { id: 'bengaluru', label: 'Bengaluru' },
  { id: 'global', label: 'Global' },
];

const PROFILE_ORDER: RouteProfileId[] = [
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

const WEIGHT_SLIDERS: Array<{ key: keyof ObjectiveWeights; label: string }> = [
  { key: 'speed', label: 'Speed' },
  { key: 'cleanAir', label: 'Clean Air' },
  { key: 'safety', label: 'Cycling Safety' },
  { key: 'lowClimbing', label: 'Low Climbing' },
  { key: 'surfaceQuality', label: 'Surface Quality' },
  { key: 'trafficAvoidance', label: 'Traffic Avoidance' },
  { key: 'shade', label: 'Shade' },
];

function GeocodeInput({
  label,
  value,
  onSelect,
  onSetOnMap,
  isSettingOnMap,
  markerColor,
}: {
  label: string;
  value: PlannerWaypointPoint;
  onSelect: (pt: PlannerWaypointPoint) => void;
  onSetOnMap: () => void;
  isSettingOnMap: boolean;
  markerColor: string;
}) {
  const [query, setQuery] = React.useState(value.label);
  const [focused, setFocused] = React.useState(false);
  const [results, setResults] = React.useState<GeocodeItem[]>([]);
  const [searching, setSearching] = React.useState(false);
  const [searchError, setSearchError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setQuery(value.label);
  }, [value.label]);

  React.useEffect(() => {
    if (!focused || query.trim().length < 3 || query.trim() === value.label) {
      setResults([]);
      setSearchError(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setSearching(true);
      setSearchError(null);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}&limit=5`, {
          signal: ctrl.signal,
        });
        if (!res.ok) {
          setSearchError(`Search unavailable (HTTP ${res.status})`);
          setResults([]);
          return;
        }
        const json = (await res.json()) as { results?: GeocodeItem[] };
        setResults(json.results ?? []);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setSearchError('Geocoding unavailable.');
        }
      } finally {
        setSearching(false);
      }
    }, 300);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, focused, value.label]);

  return (
    <div className="relative space-y-1">
      <div className="flex items-center justify-between text-[11px]">
        <span className="inline-flex items-center gap-1.5 font-medium text-muted-foreground">
          <span className="h-2 w-2 rounded-full" style={{ backgroundColor: markerColor }} />
          {label}
        </span>
        <button
          type="button"
          onClick={onSetOnMap}
          className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[10px] transition-colors ${
            isSettingOnMap
              ? 'bg-primary/20 text-cc-accent'
              : 'text-muted-foreground hover:text-foreground'
          }`}
        >
          <Crosshair className="h-3 w-3" />
          <span>{isSettingOnMap ? 'Click map...' : 'Set on map'}</span>
        </button>
      </div>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
        <input
          type="text"
          value={query}
          onFocus={() => setFocused(true)}
          onBlur={() => window.setTimeout(() => setFocused(false), 180)}
          onChange={(e) => setQuery(e.target.value)}
          placeholder={`Search ${label.toLowerCase()}...`}
          className="w-full rounded-lg border border-border bg-elevated py-1.5 pl-8 pr-3 text-xs text-foreground placeholder:text-muted-foreground focus:border-primary focus:outline-none"
        />
      </div>
      {focused && (searching || searchError || results.length > 0) ? (
        <div className="absolute left-0 right-0 top-full z-30 mt-1 max-h-48 overflow-y-auto rounded-lg border border-border bg-popover p-1 shadow-panel">
          {searching ? (
            <div className="px-2.5 py-2 text-[11px] text-muted-foreground">Searching...</div>
          ) : searchError ? (
            <div className="px-2.5 py-2 text-[11px] text-amber-300">{searchError}</div>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseDown={() => {
                  onSelect({
                    lat: item.lat,
                    lon: item.lon,
                    label: item.label.split(',')[0]?.trim() || item.label.slice(0, 40),
                  });
                  setResults([]);
                  setFocused(false);
                }}
                className="block w-full truncate rounded-md px-2.5 py-1.5 text-left text-[11px] text-foreground hover:bg-elevated"
                title={item.label}
              >
                {item.label}
              </button>
            ))
          )}
        </div>
      ) : null}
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
  onQuickSaveRoute,
  hideInnerTabs = false,
}: PlannerSidebarProps) {
  const [expandedRouteId, setExpandedRouteId] = React.useState<string | null>(null);
  const [destFillTarget, setDestFillTarget] = React.useState<'from' | 'to'>('to');

  function moveWaypoint(idx: number, delta: -1 | 1) {
    const nextIdx = idx + delta;
    if (nextIdx < 0 || nextIdx >= state.wp.length) return;
    const copy = [...state.wp];
    const tmp = copy[idx]!;
    copy[idx] = copy[nextIdx]!;
    copy[nextIdx] = tmp;
    onUpdateState({ wp: copy, preset: false });
  }

  return (
    <aside className="flex h-full flex-col overflow-hidden rounded-2xl border border-border bg-surface">
      {/* Slim Tabs (hidden on mobile when outer pill switcher controls tab directly) */}
      {!hideInnerTabs ? (
        <div className="grid grid-cols-3 border-b border-border bg-elevated/60 p-1">
          {(
            [
              { id: 'route', label: 'Route' },
              { id: 'tune', label: 'Tune' },
              { id: 'routes', label: `Routes (${alternatives.length})` },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChangeTab(tab.id)}
              className={`rounded-lg py-1.5 text-xs font-medium transition-colors ${
                activeTab === tab.id
                  ? 'bg-surface text-cc-accent shadow-control'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      ) : null}

      {/* Shift Delta Toast */}
      {shiftDeltaNotice ? (
        <div className="border-b border-primary/30 bg-primary/10 px-3 py-2 text-[11px] font-medium text-cc-accent">
          {shiftDeltaNotice}
        </div>
      ) : null}

      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {/* TAB 1: ROUTE */}
        {activeTab === 'route' ? (
          <>
            {/* City Switcher Chips */}
            <div className="space-y-1.5">
              <div className="text-[11px] font-medium text-muted-foreground">City Corridor</div>
              <div className="grid grid-cols-2 gap-1.5">
                {CITY_OPTIONS.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => onChangeCity(c.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors ${
                      state.city === c.id
                        ? 'border-primary/60 bg-primary/15 text-cc-accent'
                        : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
                    }`}
                  >
                    {c.label}
                  </button>
                ))}
              </div>
              {state.city === 'global' ? (
                <p className="text-[10px] text-amber-300">
                  Global mode uses public OSRM cycling fallback without cached OSM safety tags.
                </p>
              ) : null}
            </div>

            {/* Mode Toggle */}
            <div className="grid grid-cols-2 rounded-lg border border-border bg-elevated p-0.5">
              <button
                type="button"
                onClick={() => onUpdateState({ mode: 'point' })}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors ${
                  state.mode === 'point'
                    ? 'bg-surface text-foreground shadow-control'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Point-to-Point
              </button>
              <button
                type="button"
                onClick={() => onUpdateState({ mode: 'loop' })}
                disabled={state.city === 'global'}
                className={`rounded-md py-1.5 text-xs font-medium transition-colors disabled:opacity-40 ${
                  state.mode === 'loop'
                    ? 'bg-surface text-foreground shadow-control'
                    : 'text-muted-foreground hover:text-foreground'
                }`}
              >
                Round-Trip Loop
              </button>
            </div>

            {/* Origin / Destination Search */}
            <div className="space-y-2.5">
              <GeocodeInput
                label="Start"
                value={state.from}
                markerColor="#22C55E"
                isSettingOnMap={clickMode === 'origin'}
                onSetOnMap={() =>
                  onChangeClickMode(clickMode === 'origin' ? 'none' : 'origin')
                }
                onSelect={(pt) => onUpdateState({ from: pt, preset: false })}
              />

              {savedDestinations.length > 0 ? (
                <div className="rounded-lg border border-border/70 bg-elevated/60 p-2">
                  <div className="mb-1.5 flex items-center justify-between text-[10px] text-muted-foreground">
                    <span>Saved Places</span>
                    <div className="inline-flex gap-1">
                      <button
                        type="button"
                        onClick={() => setDestFillTarget('from')}
                        className={`rounded px-1.5 py-0.5 ${
                          destFillTarget === 'from'
                            ? 'bg-emerald-500/20 text-emerald-300'
                            : 'hover:text-foreground'
                        }`}
                      >
                        Fill Start
                      </button>
                      <button
                        type="button"
                        onClick={() => setDestFillTarget('to')}
                        className={`rounded px-1.5 py-0.5 ${
                          destFillTarget === 'to'
                            ? 'bg-orange-500/20 text-orange-300'
                            : 'hover:text-foreground'
                        }`}
                      >
                        Fill End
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
                          if (destFillTarget === 'from') {
                            onUpdateState({ from: pt, preset: false });
                          } else {
                            onUpdateState({ to: pt, preset: false });
                          }
                        }}
                        className="rounded-full border border-border bg-surface px-2 py-0.5 text-[10px] text-foreground hover:border-primary/60 hover:text-cc-accent"
                        title={`${dst.label} (${dst.tag})`}
                      >
                        {dst.label}
                      </button>
                    ))}
                  </div>
                </div>
              ) : null}

              {state.mode === 'point' ? (
                <>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[10px]"
                      onClick={() =>
                        onUpdateState({ from: state.to, to: state.from, preset: false })
                      }
                    >
                      <ArrowUpDown className="h-3 w-3" />
                      <span>Swap</span>
                    </Button>
                  </div>

                  {/* Multi-Stop Waypoints */}
                  {state.wp.length > 0 ? (
                    <div className="space-y-1.5">
                      <div className="text-[10px] font-medium text-muted-foreground">
                        Intermediate Stops
                      </div>
                      {state.wp.map((wp, idx) => (
                        <div
                          key={`${wp.lat}_${wp.lon}_${idx}`}
                          className="flex items-center justify-between gap-1 rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-[11px]"
                        >
                          <span className="truncate font-medium">
                            {idx + 1}. {wp.label}
                          </span>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => moveWaypoint(idx, -1)}
                              disabled={idx === 0}
                              className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              aria-label="Move stop up"
                            >
                              <ArrowUp className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveWaypoint(idx, 1)}
                              disabled={idx === state.wp.length - 1}
                              className="rounded p-0.5 text-muted-foreground hover:text-foreground disabled:opacity-30"
                              aria-label="Move stop down"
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
                              className="rounded p-0.5 text-muted-foreground hover:text-red-400"
                              aria-label="Remove stop"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <GeocodeInput
                    label="Destination"
                    value={state.to}
                    markerColor="#F97316"
                    isSettingOnMap={clickMode === 'destination'}
                    onSetOnMap={() =>
                      onChangeClickMode(clickMode === 'destination' ? 'none' : 'destination')
                    }
                    onSelect={(pt) => onUpdateState({ to: pt, preset: false })}
                  />

                  {state.city !== 'global' && state.wp.length < 4 ? (
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-7 w-full text-[11px]"
                      onClick={() =>
                        onChangeClickMode(clickMode === 'waypoint' ? 'none' : 'waypoint')
                      }
                    >
                      <Plus className="h-3 w-3" />
                      <span>
                        {clickMode === 'waypoint'
                          ? 'Click map to drop stop...'
                          : 'Add Waypoint on Map'}
                      </span>
                    </Button>
                  ) : null}
                </>
              ) : (
                <div className="space-y-3 rounded-xl border border-border bg-elevated p-3">
                  <div className="space-y-1">
                    <label className="flex justify-between text-[11px] text-muted-foreground">
                      <span>Target Loop Distance</span>
                      <span className="font-mono font-semibold text-foreground tabular-nums">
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
                      className="w-full accent-cyan-400"
                    />
                  </div>
                  <div className="space-y-1">
                    <span className="text-[11px] text-muted-foreground">Heading Bias</span>
                    <div className="grid grid-cols-5 gap-1">
                      {(['any', 'N', 'E', 'S', 'W'] as HeadingBias[]).map((h) => (
                        <button
                          key={h}
                          type="button"
                          onClick={() => onUpdateState({ heading: h })}
                          className={`rounded border py-1 text-[11px] font-medium ${
                            state.heading === h
                              ? 'border-primary/60 bg-primary/15 text-cc-accent'
                              : 'border-border bg-surface text-muted-foreground'
                          }`}
                        >
                          {h === 'any' ? 'Any' : h}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Departure Time Picker */}
            <div className="space-y-1.5 border-t border-border pt-3">
              <label className="text-[11px] font-medium text-muted-foreground" htmlFor="pl-dep">
                Departure Window
              </label>
              <select
                id="pl-dep"
                value={state.depHourOffset}
                onChange={(e) => onUpdateState({ depHourOffset: Number(e.target.value) })}
                className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs text-foreground"
              >
                {departureLabels.map((d) => (
                  <option key={d.offset} value={d.offset}>
                    {d.label}
                  </option>
                ))}
              </select>
            </div>

            {/* Rider Setup Bar */}
            <div className="space-y-2.5 border-t border-border pt-3">
              <div className="text-[11px] font-medium text-muted-foreground">Rider Setup</div>
              <div className="grid grid-cols-2 gap-2">
                <select
                  value={state.bike}
                  onChange={(e) => onUpdateState({ bike: e.target.value as BikeType })}
                  className="rounded-lg border border-border bg-elevated px-2 py-1.5 text-xs text-foreground"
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
                  className="rounded-lg border border-border bg-elevated px-2 py-1.5 text-xs text-foreground"
                  aria-label="Cyclist profile"
                >
                  <option value="beginner">Beginner</option>
                  <option value="commuter">Commuter</option>
                  <option value="recreational">Recreational</option>
                  <option value="road">Road / Fit</option>
                </select>
              </div>
              <div className="space-y-1">
                <label className="flex justify-between text-[11px] text-muted-foreground">
                  <span>Preferred Pace</span>
                  <span className="font-mono tabular-nums text-foreground">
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
                  className="w-full accent-cyan-400"
                />
              </div>
              <label className="flex cursor-pointer items-center gap-2 text-[11px] text-muted-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidStairs}
                  onChange={(e) => onUpdateState({ avoidStairs: e.target.checked })}
                  className="accent-cyan-400"
                />
                <span>Avoid stairs &amp; restricted segments</span>
              </label>
            </div>
          </>
        ) : null}

        {/* TAB 2: TUNE */}
        {activeTab === 'tune' ? (
          <>
            {/* 10 Route Profile Chips */}
            <div className="space-y-2">
              <div className="text-[11px] font-medium text-muted-foreground">
                Route Profile Presets
              </div>
              <div className="flex flex-wrap gap-1.5">
                {PROFILE_ORDER.map((pid) => {
                  const prof = ROUTE_PROFILES[pid];
                  const active = state.profile === pid;
                  return (
                    <button
                      key={pid}
                      type="button"
                      onClick={() => onSelectProfile(pid)}
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-medium transition-colors ${
                        active
                          ? 'border-primary/70 bg-primary/15 text-foreground'
                          : 'border-border bg-elevated text-muted-foreground hover:text-foreground'
                      }`}
                    >
                      <span
                        className="h-2 w-2 rounded-full"
                        style={{ backgroundColor: prof.color }}
                      />
                      {prof.shortLabel}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* 7 Advanced Weight Sliders */}
            <div className="space-y-2.5 border-t border-border pt-3">
              <div className="flex items-center justify-between">
                <span className="text-[11px] font-medium text-muted-foreground">
                  Route priorities
                </span>
                <button
                  type="button"
                  onClick={() => onSelectProfile('balanced')}
                  className="text-[10px] text-cc-accent hover:underline"
                >
                  Reset
                </button>
              </div>
              {WEIGHT_SLIDERS.map(({ key, label }) => (
                <div key={key} className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span className="text-muted-foreground">{label}</span>
                    <span className="font-mono tabular-nums text-foreground">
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
                    className="w-full accent-cyan-400"
                    aria-label={`${label} weight`}
                  />
                </div>
              ))}
            </div>

            {/* Avoid Controls */}
            <div className="space-y-2.5 border-t border-border pt-3">
              <div className="text-[11px] font-medium text-muted-foreground">Avoid Controls</div>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidUnpaved}
                  onChange={(e) => onUpdateState({ avoidUnpaved: e.target.checked })}
                  className="accent-cyan-400"
                />
                <span>Avoid unpaved surfaces</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidNoCycleway}
                  onChange={(e) => onUpdateState({ avoidNoCycleway: e.target.checked })}
                  className="accent-cyan-400"
                />
                <span>Avoid roads without mapped cycleways</span>
              </label>
              <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                <input
                  type="checkbox"
                  checked={state.avoidSteep}
                  onChange={(e) => onUpdateState({ avoidSteep: e.target.checked })}
                  className="accent-cyan-400"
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
                  className="w-full accent-cyan-400"
                  aria-label="Maximum allowed grade percent"
                />
              ) : null}

              <Button
                variant={clickMode === 'avoid_rect' ? 'default' : 'secondary'}
                size="sm"
                className="w-full text-xs"
                onClick={() =>
                  onChangeClickMode(clickMode === 'avoid_rect' ? 'none' : 'avoid_rect')
                }
              >
                <SquareDashed className="h-3.5 w-3.5" />
                <span>
                  {clickMode === 'avoid_rect'
                    ? 'Drawing Avoid Zone...'
                    : 'Draw Avoid Zone on Map'}
                </span>
              </Button>

              {avoidZones.length > 0 ? (
                <div className="space-y-1.5 pt-1">
                  {avoidZones.map((z) => (
                    <div
                      key={z.id}
                      className="flex items-center justify-between gap-2 rounded-lg border border-red-500/30 bg-red-500/10 px-2.5 py-1.5 text-[11px] text-red-200"
                    >
                      <span className="truncate">{z.label}</span>
                      <button
                        type="button"
                        onClick={() => onRemoveAvoidZone(z.id)}
                        className="text-red-300 hover:text-white"
                        aria-label={`Remove ${z.label}`}
                      >
                        <Trash2 className="h-3 w-3" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>
          </>
        ) : null}

        {/* TAB 3: ROUTES */}
        {activeTab === 'routes' ? (
          <div className="space-y-3">
            <div className="flex items-center justify-between text-[11px]">
              <span className="text-muted-foreground">
                {alternatives.length} unique option(s)
              </span>
              <label className="flex cursor-pointer items-center gap-1.5 text-muted-foreground">
                <input
                  type="checkbox"
                  checked={showSharedSegments}
                  onChange={onToggleSharedSegments}
                  className="accent-cyan-400"
                />
                <span>Shared segments</span>
              </label>
            </div>

            {alternatives.length === 0 ? (
              <p className="rounded-lg border border-border bg-elevated p-3 text-xs text-muted-foreground">
                No local graph routes loaded yet.
              </p>
            ) : (
              alternatives.map((alt) => {
                const isSel = alt.route.id === selectedRouteId;
                const isExp = expandedRouteId === alt.route.id;
                const confPct = Math.round(alt.route.confidence.overall * 100);
                return (
                  <div
                    key={alt.route.id}
                    className={`rounded-xl border transition-colors ${
                      isSel
                        ? 'border-primary/70 bg-elevated'
                        : 'border-border bg-surface hover:border-cc-border-strong'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onSelectRoute(alt.route.id)}
                      className="w-full p-3 text-left"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="inline-flex items-center gap-1.5 text-xs font-semibold">
                          <span
                            className="h-2.5 w-2.5 rounded-full"
                            style={{ backgroundColor: alt.route.color }}
                          />
                          {alt.route.label}
                        </span>
                        <div className="flex items-center gap-1">
                          {alt.route.isParetoOptimal ? (
                            <Badge variant="measured" className="px-1.5 py-0 text-[10px]">
                              Pareto
                            </Badge>
                          ) : (
                            <Badge variant="unknown" className="px-1.5 py-0 text-[10px]">
                              Rank {alt.paretoRank}
                            </Badge>
                          )}
                          <span className="font-mono text-[10px] text-muted-foreground tabular-nums">
                            {confPct}%
                          </span>
                        </div>
                      </div>

                      {alt.winnerBadges.length > 0 ? (
                        <div className="mt-1.5 flex flex-wrap gap-1">
                          {alt.winnerBadges.map((b) => (
                            <Badge key={b} variant="default" className="px-1.5 py-0 text-[9px]">
                              {b}
                            </Badge>
                          ))}
                        </div>
                      ) : null}

                      <div className="mt-2 grid grid-cols-3 gap-1.5 text-[11px] font-mono tabular-nums">
                        <div>
                          <div className="font-semibold text-foreground">
                            {(alt.effortSummary.totalDistanceM / 1000).toFixed(2)} km
                          </div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            {(alt.effortSummary.totalDurationS / 60).toFixed(1)} min
                          </div>
                        </div>
                        <div>
                          <div className="font-semibold text-foreground">
                            {alt.effortSummary.totalAscentM.toFixed(0)} m
                          </div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            Diff {alt.effortSummary.difficultyScore.toFixed(1)}/10
                          </div>
                        </div>
                        <div>
                          <div className="font-semibold text-foreground">
                            {alt.pollutionSummary.inhaledDoseUg !== null
                              ? `${alt.pollutionSummary.inhaledDoseUg.toFixed(1)} µg`
                              : 'Unknown'}
                          </div>
                          <div className="font-sans text-[10px] text-muted-foreground">
                            Safe {alt.safetySummary.avgScore.toFixed(0)}/100
                          </div>
                        </div>
                      </div>
                    </button>

                    <div className="flex items-center justify-between border-t border-border/60 px-3 py-1.5">
                      <button
                        type="button"
                        onClick={() => setExpandedRouteId(isExp ? null : alt.route.id)}
                        className="inline-flex items-center gap-1 text-[10px] font-medium text-cc-accent hover:underline"
                      >
                        {isExp ? (
                          <ChevronUp className="h-3 w-3" />
                        ) : (
                          <ChevronDown className="h-3 w-3" />
                        )}
                        <span>{isExp ? 'Hide breakdown' : 'Explainability'}</span>
                      </button>
                      <div className="flex items-center gap-2">
                        {onQuickSaveRoute ? (
                          <button
                            type="button"
                            onClick={() => onQuickSaveRoute(alt.route.id)}
                            className="inline-flex items-center gap-1 text-[10px] text-muted-foreground hover:text-cc-accent"
                            title="Save this route to /saved"
                            aria-label={`Save ${alt.route.label}`}
                          >
                            <Bookmark className="h-3 w-3" />
                            <span>Save</span>
                          </button>
                        ) : null}
                        {alt.problematicSegment ? (
                          <button
                            type="button"
                            onClick={() => {
                              onSelectRoute(alt.route.id);
                              onShowWorstSegment();
                            }}
                            className="text-[10px] text-amber-300 hover:underline"
                          >
                            Show &amp; Detour
                          </button>
                        ) : null}
                      </div>
                    </div>

                    {isExp ? (
                      <div className="space-y-2 border-t border-border/60 bg-surface/60 px-3 py-2.5 text-[11px]">
                        <div className="space-y-0.5 text-muted-foreground">
                          <div>
                            Cycleway: <strong className="text-foreground">{alt.safetySummary.wayTypeBreakdownPct.dedicatedCycleway.toFixed(0)}%</strong> · Calm/Shared: <strong className="text-foreground">{(alt.safetySummary.wayTypeBreakdownPct.residential + alt.safetySummary.wayTypeBreakdownPct.sharedPath).toFixed(0)}%</strong>
                          </div>
                          <div>
                            Surface smooth: <strong className="text-foreground">{alt.safetySummary.surfaceBreakdownPct.smoothPaved.toFixed(0)}%</strong> · Unknown: <strong className="text-foreground">{alt.safetySummary.surfaceBreakdownPct.unknown.toFixed(0)}%</strong>
                          </div>
                          <div>
                            Complex junctions: <strong className="text-foreground">{alt.safetySummary.complexJunctionCount}</strong>
                            {(alt.safetySummary.dismountCount ?? 0) > 0 ? (
                              <>
                                {' '}· Dismount: <strong className="text-amber-300">{alt.safetySummary.dismountCount} ({Math.round(alt.safetySummary.dismountDistanceM ?? 0)} m)</strong>
                              </>
                            ) : null}
                          </div>
                        </div>
                        <ul className="space-y-0.5 text-[10px] text-muted-foreground">
                          {alt.whySelected.map((b, i) => (
                            <li key={i}>• {b}</li>
                          ))}
                        </ul>
                        {alt.problematicSegment ? (
                          <p className="text-[10px] text-amber-300">
                            Worst: {alt.problematicSegment.roadName ?? alt.problematicSegment.edgeId} —{' '}
                            {alt.problematicSegment.reason}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                );
              })
            )}
          </div>
        ) : null}
      </div>
    </aside>
  );
}
