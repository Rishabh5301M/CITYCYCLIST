'use client';

import * as React from 'react';
import { AlertTriangle, ThumbsUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Surface } from '@/components/ui/surface';
import {
  buildHazardReportPayload,
  findNearbyDuplicateHazard,
  hazardReportInputSchema,
  type HazardTtlPreset,
} from '@/lib/persistence/hazard-utils';
import type { CityId, HazardReport, HazardSeverity, HazardType } from '@/types/citycyclist';

const HAZARD_OPTIONS: Array<{ type: HazardType; label: string }> = [
  { type: 'broken_surface', label: 'Broken surface' },
  { type: 'obstruction', label: 'Obstruction' },
  { type: 'missing_markings', label: 'Missing cycle-lane markings' },
  { type: 'waterlogging', label: 'Waterlogging' },
  { type: 'construction', label: 'Construction' },
  { type: 'closure', label: 'Temporary closure' },
  { type: 'unsafe_junction', label: 'Unsafe junction' },
];

interface HazardReportModalProps {
  cityId: CityId;
  lat: number;
  lng: number;
  existingHazards: HazardReport[];
  onSubmitReport: (payload: Omit<HazardReport, 'id' | 'reportedAt' | 'updatedAt'>) => void;
  onConfirmExisting: (reportId: string) => void;
  onClose: () => void;
}

export function HazardReportModal({
  cityId,
  lat,
  lng,
  existingHazards,
  onSubmitReport,
  onConfirmExisting,
  onClose,
}: HazardReportModalProps) {
  const [type, setType] = React.useState<HazardType>('waterlogging');
  const [severity, setSeverity] = React.useState<HazardSeverity>('medium');
  const [note, setNote] = React.useState('');
  const [ttlPreset, setTtlPreset] = React.useState<HazardTtlPreset>('7d');
  const [errorMsg, setErrorMsg] = React.useState<string | null>(null);

  const duplicate = React.useMemo(
    () => findNearbyDuplicateHazard({ cityId, type, lat, lng }, existingHazards, 30),
    [cityId, type, lat, lng, existingHazards],
  );

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    setErrorMsg(null);
    const label = HAZARD_OPTIONS.find((o) => o.type === type)?.label ?? type;
    const parsed = hazardReportInputSchema.safeParse({
      cityId,
      type,
      severity,
      title: label,
      description: note.trim(),
      lat,
      lng,
      ttlPreset,
      affectsRouting: true,
    });
    if (!parsed.success) {
      setErrorMsg(parsed.error.issues[0]?.message ?? 'Invalid report input.');
      return;
    }
    const payload = buildHazardReportPayload(parsed.data, {
      source: 'community_local',
      note: 'Saved locally in browser (community prototype)',
    });
    onSubmitReport(payload);
  }

  return (
    <Surface
      variant="float"
      padding="md"
      className="pointer-events-auto w-80 max-w-[90vw] border-[var(--status-warning-stroke)]/50 bg-surface text-xs"
    >
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-[var(--status-warning-fg)]">
          <AlertTriangle className="h-3.5 w-3.5" aria-hidden="true" />
          Report Road Hazard
        </span>
        <button
          type="button"
          onClick={onClose}
          className="flex h-7 w-7 items-center justify-center rounded-sm text-muted-foreground hover:bg-subtle hover:text-foreground"
          aria-label="Close report form"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <p className="mt-1.5 font-mono text-[11px] text-muted-foreground tabular-nums">
        {lat.toFixed(5)}, {lng.toFixed(5)} · Saved locally in browser
      </p>

      {duplicate ? (
        <div className="mt-2.5 space-y-2 rounded-md border border-[var(--status-warning-stroke)]/40 bg-[var(--status-warning-bg)] p-2.5 text-[11px]">
          <p className="text-[var(--status-warning-fg)]">
            Similar active report within 30 m: <strong>{duplicate.title}</strong> (
            {duplicate.upvotes} confirm{duplicate.upvotes === 1 ? '' : 's'}).
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="w-full text-[11px]"
            onClick={() => onConfirmExisting(duplicate.id)}
          >
            <ThumbsUp className="h-3.5 w-3.5" aria-hidden="true" />
            <span>Confirm Existing Report</span>
          </Button>
        </div>
      ) : null}

      <form onSubmit={handleSave} className="mt-2.5 space-y-2.5">
        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground" htmlFor="hz-type">
            Issue Type
          </label>
          <select
            id="hz-type"
            value={type}
            onChange={(e) => setType(e.target.value as HazardType)}
            className="min-h-[38px] w-full rounded-sm border border-border bg-subtle px-2.5 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {HAZARD_OPTIONS.map((opt) => (
              <option key={opt.type} value={opt.type}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground" htmlFor="hz-sev">
              Severity
            </label>
            <select
              id="hz-sev"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as HazardSeverity)}
              className="min-h-[38px] w-full rounded-sm border border-border bg-subtle px-2 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="low">Low</option>
              <option value="medium">Moderate</option>
              <option value="high">High</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[11px] font-medium text-muted-foreground" htmlFor="hz-ttl">
              Expiry
            </label>
            <select
              id="hz-ttl"
              value={ttlPreset}
              onChange={(e) => setTtlPreset(e.target.value as HazardTtlPreset)}
              className="min-h-[38px] w-full rounded-sm border border-border bg-subtle px-2 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            >
              <option value="24h">24 hours</option>
              <option value="7d">7 days</option>
              <option value="30d">30 days</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[11px] font-medium text-muted-foreground" htmlFor="hz-note">
            Short Note (optional)
          </label>
          <input
            id="hz-note"
            type="text"
            maxLength={400}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Ankle-deep near kerb after rain"
            className="min-h-[38px] w-full rounded-sm border border-border bg-subtle px-2.5 py-1.5 text-xs text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          />
        </div>

        {errorMsg ? (
          <p className="text-[11px] text-[var(--status-error-fg)]">{errorMsg}</p>
        ) : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" size="sm">
            Save Report
          </Button>
        </div>
      </form>
    </Surface>
  );
}
