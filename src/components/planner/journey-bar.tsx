'use client';

import * as React from 'react';
import Link from 'next/link';
import {
  ArrowUpDown,
  GitCompare,
  MapPin,
  MessageSquare,
  Navigation,
  PanelLeftClose,
  PanelLeftOpen,
  Search,
} from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ROUTE_PROFILES } from '@/lib/constants';
import type {
  PlannerCitySelection,
  PlannerUrlState,
  PlannerWaypointPoint,
} from '@/lib/planner/url-state';
import type { RouteProfileId } from '@/types/citycyclist';

interface GeocodeItem {
  id: string;
  label: string;
  lat: number;
  lon: number;
}

const DEMO_CITIES: Array<{ id: PlannerCitySelection; label: string }> = [
  { id: 'delhi', label: 'Delhi' },
  { id: 'san-francisco', label: 'SF' },
  { id: 'bengaluru', label: 'Bengaluru' },
];

const PRIMARY_PROFILES: Array<{ id: RouteProfileId; label: string }> = [
  { id: 'balanced', label: ROUTE_PROFILES.balanced.label },
  { id: 'fastest', label: ROUTE_PROFILES.fastest.label },
  { id: 'cleanest', label: 'Lowest Exposure' },
  { id: 'flattest', label: ROUTE_PROFILES.flattest.label },
  { id: 'safest', label: ROUTE_PROFILES.safest.label },
  { id: 'quietest', label: 'Low-Arterial' },
];

function CompactGeocodeField({
  label,
  value,
  icon,
  onSelect,
}: {
  label: string;
  value: PlannerWaypointPoint;
  icon: React.ReactNode;
  onSelect: (pt: PlannerWaypointPoint) => void;
}) {
  const [query, setQuery] = React.useState(value.label);
  const [focused, setFocused] = React.useState(false);
  const [results, setResults] = React.useState<GeocodeItem[]>([]);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    setQuery(value.label);
  }, [value.label]);

  React.useEffect(() => {
    if (!focused || query.trim().length < 3 || query.trim() === value.label) {
      setResults([]);
      setError(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError(null);
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(query.trim())}&limit=5`, {
          signal: ctrl.signal,
        });
        if (!res.ok) {
          setError(`Search unavailable (${res.status})`);
          setResults([]);
          return;
        }
        const json = (await res.json()) as { results?: GeocodeItem[] };
        setResults(json.results ?? []);
      } catch (err) {
        if ((err as Error).name !== 'AbortError') setError('Search unavailable');
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      ctrl.abort();
    };
  }, [query, focused, value.label]);

  return (
    <div className="relative min-w-[140px] flex-1">
      <span className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground">
        {icon}
      </span>
      <input
        type="text"
        value={query}
        aria-label={label}
        placeholder={label}
        onFocus={() => setFocused(true)}
        onBlur={() => window.setTimeout(() => setFocused(false), 180)}
        onChange={(e) => setQuery(e.target.value)}
        className="h-9 w-full rounded-md border border-border bg-subtle pl-8 pr-2.5 text-xs text-foreground placeholder:text-muted-foreground focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
      {focused && (loading || error || results.length > 0) ? (
        <div className="absolute left-0 right-0 top-full z-40 mt-1 max-h-52 overflow-y-auto rounded-lg border border-cc-border-strong bg-surface p-1 shadow-float">
          {loading ? (
            <div className="px-2.5 py-2 text-[11px] text-muted-foreground">Searching...</div>
          ) : error ? (
            <div className="px-2.5 py-2 text-[11px] text-[var(--status-warning-fg)]">{error}</div>
          ) : (
            results.map((item) => (
              <button
                key={item.id}
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  onSelect({
                    lat: item.lat,
                    lon: item.lon,
                    label: item.label.split(',')[0]?.trim() || item.label.slice(0, 40),
                  });
                  setResults([]);
                  setFocused(false);
                }}
                className="block w-full truncate rounded-sm px-2.5 py-1.5 text-left text-[11px] text-foreground hover:bg-subtle"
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

export interface JourneyBarProps {
  state: PlannerUrlState;
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onUpdateState: (patch: Partial<PlannerUrlState>) => void;
  onChangeCity: (city: PlannerCitySelection) => void;
  onSelectProfile: (profileId: RouteProfileId) => void;
  routeCount: number;
  compareHref: string;
  onCompareClick: () => void;
  envIsLive: boolean;
  onOpenAssistant: () => void;
}

export function JourneyBar({
  state,
  sidebarCollapsed,
  onToggleSidebar,
  onUpdateState,
  onChangeCity,
  onSelectProfile,
  routeCount,
  compareHref,
  onCompareClick,
  envIsLive,
  onOpenAssistant,
}: JourneyBarProps) {
  return (
    <div className="hidden items-center justify-between gap-2 border-b border-border bg-surface px-3 py-2 md:flex">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          onClick={onToggleSidebar}
          aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}
          className="h-9 w-9 shrink-0"
        >
          {sidebarCollapsed ? (
            <PanelLeftOpen className="h-4 w-4" aria-hidden="true" />
          ) : (
            <PanelLeftClose className="h-4 w-4" aria-hidden="true" />
          )}
        </Button>

        <CompactGeocodeField
          label="Origin"
          value={state.from}
          icon={<Navigation className="h-3.5 w-3.5 text-brand" aria-hidden="true" />}
          onSelect={(pt) => onUpdateState({ from: pt, preset: false })}
        />

        <Button
          type="button"
          variant="outline"
          size="icon"
          onClick={() => onUpdateState({ from: state.to, to: state.from, preset: false })}
          aria-label="Swap origin and destination"
          title="Swap origin and destination"
          className="h-9 w-9 shrink-0"
        >
          <ArrowUpDown className="h-3.5 w-3.5" aria-hidden="true" />
        </Button>

        <CompactGeocodeField
          label="Destination"
          value={state.to}
          icon={<MapPin className="h-3.5 w-3.5 text-[#D18A38]" aria-hidden="true" />}
          onSelect={(pt) => onUpdateState({ to: pt, preset: false })}
        />

        <select
          aria-label="Cycling profile"
          value={state.profile}
          onChange={(e) => onSelectProfile(e.target.value as RouteProfileId)}
          className="h-9 shrink-0 rounded-md border border-border bg-subtle px-2.5 text-xs font-medium text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          {PRIMARY_PROFILES.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>

        <Button
          type="button"
          variant="primary"
          size="sm"
          onClick={() => onUpdateState({ preset: state.preset })}
          className="hidden h-9 shrink-0 px-3 xl:inline-flex"
          title="Recalculate routes"
        >
          <Search className="h-3.5 w-3.5" aria-hidden="true" />
          <span>Route</span>
        </Button>
      </div>

      {/* Right Demo Pills, Compare & AI Trigger */}
      <div className="flex shrink-0 items-center gap-2">
        <div className="hidden items-center gap-1 rounded-md border border-border bg-subtle p-0.5 lg:flex">
          {DEMO_CITIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => onChangeCity(c.id)}
              className={`rounded-sm px-2 py-1 text-[11px] font-medium transition-colors ${
                state.city === c.id
                  ? 'bg-surface text-brand'
                  : 'text-muted-foreground hover:text-foreground'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <Badge
          variant={envIsLive ? 'modelled' : 'cached'}
          className="hidden xl:inline-flex"
        >
          {envIsLive ? 'Live env · Demo graph' : 'Demo data'}
        </Badge>

        <Button
          asChild
          variant={routeCount >= 2 ? 'primary' : 'outline'}
          size="sm"
          className="h-9 px-3"
          onClick={onCompareClick}
        >
          <Link href={compareHref}>
            <GitCompare className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="hidden xl:inline">Compare</span>
          </Link>
        </Button>

        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onOpenAssistant}
          className="h-9 px-3"
        >
          <MessageSquare className="h-3.5 w-3.5 text-brand" aria-hidden="true" />
          <span className="hidden xl:inline">AI Assistant</span>
        </Button>
      </div>
    </div>
  );
}
