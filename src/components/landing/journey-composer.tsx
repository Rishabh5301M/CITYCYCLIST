'use client';

import * as React from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, ArrowUpDown, MapPin, Navigation } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import { CITIES, ROUTE_PROFILES } from '@/lib/constants';
import { PLANNER_DEMO_PRESETS } from '@/lib/planner/url-state';
import type { CityId, RouteProfileId } from '@/types/citycyclist';

interface PlaceOption {
  id: string;
  label: string;
  lat: number;
  lon: number;
  cityId?: CityId;
  subtitle?: string;
}

const QUICK_LANDMARKS: PlaceOption[] = [
  { id: 'lm_delhi_cp', label: 'Connaught Place', lat: 28.6315, lon: 77.2167, cityId: 'delhi', subtitle: 'New Delhi' },
  { id: 'lm_delhi_ig', label: 'India Gate', lat: 28.6129, lon: 77.2295, cityId: 'delhi', subtitle: 'New Delhi' },
  { id: 'lm_delhi_lg', label: 'Lodhi Gardens', lat: 28.5931, lon: 77.2197, cityId: 'delhi', subtitle: 'New Delhi' },
  { id: 'lm_sf_emb', label: 'Embarcadero', lat: 37.7955, lon: -122.3937, cityId: 'san-francisco', subtitle: 'San Francisco' },
  { id: 'lm_sf_ala', label: 'Alamo Square', lat: 37.7763, lon: -122.4328, cityId: 'san-francisco', subtitle: 'San Francisco' },
  { id: 'lm_blr_cub', label: 'Cubbon Park', lat: 12.9763, lon: 77.5929, cityId: 'bengaluru', subtitle: 'Bengaluru' },
  { id: 'lm_blr_ind', label: 'Indiranagar', lat: 12.9784, lon: 77.6408, cityId: 'bengaluru', subtitle: 'Bengaluru' },
];

const COMPOSER_PROFILES: Array<{ id: RouteProfileId; label: string }> = [
  { id: 'balanced', label: ROUTE_PROFILES.balanced.label },
  { id: 'fastest', label: ROUTE_PROFILES.fastest.label },
  { id: 'cleanest', label: 'Lowest Exposure' },
  { id: 'flattest', label: ROUTE_PROFILES.flattest.label },
  { id: 'safest', label: ROUTE_PROFILES.safest.label },
  { id: 'quietest', label: 'Low-Arterial' },
];

const DEMO_PILLS: Array<{ id: CityId; label: string }> = [
  { id: 'delhi', label: 'New Delhi' },
  { id: 'san-francisco', label: 'San Francisco' },
  { id: 'bengaluru', label: 'Bengaluru' },
];

function detectCityForCoords(a: PlaceOption, b: PlaceOption): CityId | 'global' {
  if (a.cityId && a.cityId === b.cityId) return a.cityId;
  for (const city of Object.values(CITIES)) {
    const [west, south, east, north] = city.bbox;
    const pad = 0.02;
    const inA = a.lon >= west - pad && a.lon <= east + pad && a.lat >= south - pad && a.lat <= north + pad;
    const inB = b.lon >= west - pad && b.lon <= east + pad && b.lat >= south - pad && b.lat <= north + pad;
    if (inA && inB) return city.id;
  }
  return 'global';
}

function encodePointParam(p: PlaceOption): string {
  const safeLabel = p.label.replaceAll('|', ' ').slice(0, 60);
  return `${p.lat.toFixed(5)},${p.lon.toFixed(5)},${encodeURIComponent(safeLabel)}`;
}

interface PlaceFieldProps {
  id: string;
  label: string;
  placeholder: string;
  value: string;
  selected: PlaceOption | null;
  icon: React.ReactNode;
  onTextChange: (text: string) => void;
  onSelectPlace: (place: PlaceOption) => void;
}

function PlaceField({
  id,
  label,
  placeholder,
  value,
  icon,
  onTextChange,
  onSelectPlace,
}: PlaceFieldProps) {
  const [open, setOpen] = React.useState(false);
  const [options, setOptions] = React.useState<PlaceOption[]>(QUICK_LANDMARKS);
  const [loading, setLoading] = React.useState(false);
  const [geoNote, setGeoNote] = React.useState<string | null>(null);
  const [activeIdx, setActiveIdx] = React.useState(-1);
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, []);

  React.useEffect(() => {
    const trimmed = value.trim();
    if (!open) return;

    if (trimmed.length < 3) {
      const q = trimmed.toLowerCase();
      const filtered = q
        ? QUICK_LANDMARKS.filter(
            (l) => l.label.toLowerCase().includes(q) || (l.subtitle ?? '').toLowerCase().includes(q),
          )
        : QUICK_LANDMARKS;
      setOptions(filtered);
      setGeoNote(null);
      setLoading(false);
      return;
    }

    const controller = new AbortController();
    setLoading(true);
    setGeoNote(null);

    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/geocode?q=${encodeURIComponent(trimmed)}&limit=5`, {
          signal: controller.signal,
        });
        if (!res.ok) {
          setGeoNote('Live search busy — pick a landmark below.');
          setOptions(QUICK_LANDMARKS.slice(0, 4));
          setLoading(false);
          return;
        }
        const json = (await res.json()) as {
          results?: Array<{ id: string; label: string; lat: number; lon: number }>;
        };
        const results = (json.results ?? []).map((r) => ({
          id: r.id,
          label: r.label,
          lat: r.lat,
          lon: r.lon,
        }));
        if (results.length === 0) {
          setGeoNote('No matching places found.');
          setOptions([]);
        } else {
          setOptions(results);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setGeoNote('Live search unavailable — pick a landmark below.');
          setOptions(QUICK_LANDMARKS.slice(0, 4));
        }
      } finally {
        setLoading(false);
      }
    }, 280);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [value, open]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
      setOpen(true);
      return;
    }
    if (!open || options.length === 0) return;

    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActiveIdx((i) => (i + 1) % options.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActiveIdx((i) => (i - 1 + options.length) % options.length);
    } else if (e.key === 'Enter' && activeIdx >= 0 && options[activeIdx]) {
      e.preventDefault();
      onSelectPlace(options[activeIdx]!);
      setOpen(false);
      setActiveIdx(-1);
    } else if (e.key === 'Escape') {
      setOpen(false);
      setActiveIdx(-1);
    }
  };

  return (
    <div ref={rootRef} className="relative min-w-0 flex-1">
      <label htmlFor={id} className="mb-1 block text-[11px] font-medium text-muted-foreground">
        {label}
      </label>
      <div className="relative flex items-center">
        <span className="pointer-events-none absolute left-3 text-muted-foreground">{icon}</span>
        <input
          id={id}
          type="text"
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={`${id}-listbox`}
          value={value}
          placeholder={placeholder}
          onFocus={() => {
            setOpen(true);
            setActiveIdx(-1);
          }}
          onChange={(e) => {
            onTextChange(e.target.value);
            setOpen(true);
            setActiveIdx(-1);
          }}
          onKeyDown={handleKeyDown}
          className="min-h-[44px] w-full rounded-md border border-border bg-subtle pl-9 pr-3 text-sm text-foreground placeholder:text-muted-foreground focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        />
      </div>

      {open ? (
        <div
          id={`${id}-listbox`}
          role="listbox"
          className="absolute left-0 right-0 top-full z-30 mt-1.5 max-h-60 overflow-y-auto rounded-lg border border-cc-border-strong bg-surface p-1 shadow-float"
        >
          {loading ? (
            <div className="px-3 py-2 text-xs text-muted-foreground">Searching places...</div>
          ) : null}
          {geoNote ? (
            <div className="px-3 py-1.5 text-[11px] text-muted-foreground">{geoNote}</div>
          ) : null}
          {options.map((opt, idx) => (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={idx === activeIdx}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                onSelectPlace(opt);
                setOpen(false);
                setActiveIdx(-1);
              }}
              className={`flex min-h-[40px] w-full items-center justify-between gap-2 rounded-sm px-3 py-1.5 text-left text-xs transition-colors ${
                idx === activeIdx ? 'bg-[var(--brand-soft)] text-brand' : 'text-foreground hover:bg-subtle'
              }`}
            >
              <span className="truncate font-medium">{opt.label}</span>
              {opt.subtitle ? (
                <span className="shrink-0 text-[11px] text-muted-foreground">{opt.subtitle}</span>
              ) : null}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function JourneyComposer() {
  const router = useRouter();
  const [originText, setOriginText] = React.useState(PLANNER_DEMO_PRESETS.delhi.origin.label);
  const [originPlace, setOriginPlace] = React.useState<PlaceOption | null>({
    id: 'init_orig',
    ...PLANNER_DEMO_PRESETS.delhi.origin,
    cityId: 'delhi',
  });
  const [destText, setDestText] = React.useState(PLANNER_DEMO_PRESETS.delhi.destination.label);
  const [destPlace, setDestPlace] = React.useState<PlaceOption | null>({
    id: 'init_dest',
    ...PLANNER_DEMO_PRESETS.delhi.destination,
    cityId: 'delhi',
  });
  const [profile, setProfile] = React.useState<RouteProfileId>('balanced');
  const [validationError, setValidationError] = React.useState<string | null>(null);

  const handleSwap = () => {
    setOriginText(destText);
    setDestText(originText);
    setOriginPlace(destPlace);
    setDestPlace(originPlace);
    setValidationError(null);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!originPlace || !destPlace) {
      setValidationError(
        'Select both an origin and destination from suggestions, or choose a demo city below.',
      );
      return;
    }
    setValidationError(null);
    const city = detectCityForCoords(originPlace, destPlace);
    const params = new URLSearchParams({
      city,
      from: encodePointParam(originPlace),
      to: encodePointParam(destPlace),
      profile,
    });
    router.push(`/planner?${params.toString()}`);
  };

  return (
    <div className="space-y-4">
      <div className="glass-card p-4 sm:p-5">
        <form onSubmit={handleSubmit} className="space-y-3">
          <div className="flex flex-col gap-2.5 lg:flex-row lg:items-end">
            <PlaceField
              id="composer-origin"
              label="Origin"
              placeholder="Search start street or landmark..."
              value={originText}
              selected={originPlace}
              icon={<Navigation className="h-4 w-4 text-sky-accent" aria-hidden="true" />}
              onTextChange={(t) => {
                setOriginText(t);
                setOriginPlace(null);
                setValidationError(null);
              }}
              onSelectPlace={(p) => {
                setOriginPlace(p);
                setOriginText(p.label);
                setValidationError(null);
              }}
            />

            <div className="flex justify-center lg:pb-0.5">
              <Button
                type="button"
                variant="outline"
                size="touch"
                onClick={handleSwap}
                aria-label="Swap origin and destination"
                title="Swap origin and destination"
                className="h-11 w-11 p-0"
              >
                <ArrowUpDown className="h-4 w-4" aria-hidden="true" />
              </Button>
            </div>

            <PlaceField
              id="composer-dest"
              label="Destination"
              placeholder="Search destination..."
              value={destText}
              selected={destPlace}
              icon={<MapPin className="h-4 w-4 text-[#D18A38]" aria-hidden="true" />}
              onTextChange={(t) => {
                setDestText(t);
                setDestPlace(null);
                setValidationError(null);
              }}
              onSelectPlace={(p) => {
                setDestPlace(p);
                setDestText(p.label);
                setValidationError(null);
              }}
            />

            <div className="w-full lg:w-52">
              <label
                htmlFor="composer-profile"
                className="mb-1 block text-[11px] font-medium text-muted-foreground"
              >
                Priority
              </label>
              <select
                id="composer-profile"
                value={profile}
                onChange={(e) => setProfile(e.target.value as RouteProfileId)}
                className="min-h-[44px] w-full rounded-md border border-border bg-subtle px-3 text-sm text-foreground focus-visible:bg-surface focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                {COMPOSER_PROFILES.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.label}
                  </option>
                ))}
              </select>
            </div>

            <Button type="submit" variant="primary" size="touch" className="w-full rounded-xl lg:w-auto lg:px-6">
              <span>Plan Journey</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Button>
          </div>

          {validationError ? (
            <p role="alert" className="text-xs font-medium text-[var(--status-error-fg)]">
              {validationError}
            </p>
          ) : null}
        </form>
      </div>

      {/* 3 Compact Demo City Shortcuts */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs">
        <span className="text-muted-foreground">Quick demos:</span>
        {DEMO_PILLS.map((pill) => (
          <Link
            key={pill.id}
            href={`/planner?city=${pill.id}&preset=true`}
            className="inline-flex min-h-[34px] items-center gap-1.5 rounded-full border border-border bg-surface-solid px-3.5 py-1 text-xs font-medium text-foreground shadow-sm transition-colors hover:border-cc-border-strong hover:bg-subtle"
          >
            <MapPin className="h-3.5 w-3.5 text-sky-accent" aria-hidden="true" />
            <span>{pill.label}</span>
          </Link>
        ))}
      </div>

      <p className="text-center text-xs text-muted-foreground">
        OpenStreetMap · Open-Meteo CAMS · OpenAQ v3 · Open source
      </p>
    </div>
  );
}
