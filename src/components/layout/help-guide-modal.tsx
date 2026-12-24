'use client';

import * as React from 'react';
import Link from 'next/link';
import { Compass, Download, Sliders, X } from 'lucide-react';
import { ProvenanceBadge } from '@/components/ui/provenance-badge';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';

export interface HelpGuideModalProps {
  open: boolean;
  onClose: () => void;
}

const DEMO_CITIES = [
  { id: 'delhi', name: 'New Delhi', note: 'Air-quality corridor' },
  { id: 'san-francisco', name: 'San Francisco', note: 'Hills & effort' },
  { id: 'bengaluru', name: 'Bengaluru', note: 'Infrastructure & safety' },
] as const;

export function HelpGuideModal({ open, onClose }: HelpGuideModalProps) {
  const closeBtnRef = React.useRef<HTMLButtonElement>(null);
  const previousFocusRef = React.useRef<HTMLElement | null>(null);

  React.useEffect(() => {
    if (!open) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeBtnRef.current?.focus();

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      }
    };
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.body.style.overflow = prevOverflow;
      document.removeEventListener('keydown', onKeyDown);
      previousFocusRef.current?.focus();
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="help-guide-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <Surface
        variant="float"
        padding="lg"
        className="max-h-[90vh] w-full max-w-xl overflow-y-auto bg-surface"
      >
        <div className="flex items-start justify-between gap-4 border-b border-border pb-3">
          <div>
            <h2 id="help-guide-title" className="text-lg font-semibold text-foreground">
              CityCyclist Quick Guide
            </h2>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Multi-objective cycling route intelligence with transparent data provenance.
            </p>
          </div>
          <Button
            ref={closeBtnRef}
            type="button"
            variant="ghost"
            size="touch"
            onClick={onClose}
            aria-label="Close help guide"
            className="-mr-2 -mt-2 h-11 w-11 p-0"
          >
            <X className="h-5 w-5" aria-hidden="true" />
          </Button>
        </div>

        <div className="mt-4 space-y-5 text-xs">
          {/* Demo Cities */}
          <section className="space-y-2">
            <h3 className="font-semibold text-foreground">1. Jump to a Demo Corridor</h3>
            <div className="grid gap-2 sm:grid-cols-3">
              {DEMO_CITIES.map((city) => (
                <Link
                  key={city.id}
                  href={`/planner?city=${city.id}&preset=true`}
                  onClick={onClose}
                  className="flex min-h-[44px] flex-col justify-center rounded-md border border-border bg-subtle px-3 py-2 transition-colors hover:border-cc-border-strong hover:bg-surface"
                >
                  <span className="font-semibold text-foreground">{city.name}</span>
                  <span className="text-[11px] text-muted-foreground">{city.note}</span>
                </Link>
              ))}
            </div>
          </section>

          {/* How It Works */}
          <section className="space-y-2">
            <h3 className="font-semibold text-foreground">2. Plan, Compare &amp; Export</h3>
            <ul className="space-y-2 text-muted-foreground">
              <li className="flex items-start gap-2">
                <Sliders className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <span>
                  <strong className="text-foreground">Sliders:</strong> Tune speed, clean air,
                  safety, climbing, surface, traffic, and shade weights in real time inside the
                  Web Worker router.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Compass className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <span>
                  <strong className="text-foreground">Pareto Compare:</strong> Click any point on
                  the 5-objective frontier in Compare to inspect trade-offs and departure windows.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Download className="mt-0.5 h-4 w-4 shrink-0 text-brand" aria-hidden="true" />
                <span>
                  <strong className="text-foreground">GPX &amp; Reports:</strong> Export GPX 1.1
                  tracks, GeoJSON, or printable trip reports from Planner or Saved Journeys.
                </span>
              </li>
            </ul>
          </section>

          {/* 5-Tier Provenance Legend */}
          <section className="space-y-2">
            <h3 className="font-semibold text-foreground">3. Data Provenance Tiers</h3>
            <div className="flex flex-wrap gap-1.5">
              <ProvenanceBadge provenance="measured" />
              <ProvenanceBadge provenance="modelled" />
              <ProvenanceBadge provenance="estimated" />
              <ProvenanceBadge provenance="cached" />
              <ProvenanceBadge provenance="unknown" />
            </div>
          </section>

          {/* Pre-Ride Safety & Disclaimer */}
          <div className="rounded-md border border-border bg-subtle p-3 text-[11px] leading-relaxed text-muted-foreground">
            <strong className="text-foreground">Pre-ride safety:</strong> Plan your route before
            riding and stop safely before checking your phone. Environmental estimates and safety
            scores are informational models, not medical advice or validated crash probabilities.
          </div>
        </div>
      </Surface>
    </div>
  );
}
