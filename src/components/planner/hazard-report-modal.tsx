'use client';

import * as React from 'react';
import { AlertTriangle, ThumbsUp, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  buildHazardReportPayload,
  findNearbyDuplicateHazard,
  hazardReportInputSchema,
  type HazardTtlPreset,
} from '@/lib/persistence/hazard-utils';
import type { CityId, HazardReport, HazardSeverity, HazardType } from '@/types/citycyclist';

const C4_OPTIONS: Array<{ type: HazardType; label: string }> = [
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
    const label = C4_OPTIONS.find((o) => o.type === type)?.label ?? type;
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
    <div className="pointer-events-auto w-80 max-w-[90vw] rounded-xl border border-amber-500/40 bg-surface/95 p-3.5 text-xs shadow-panel backdrop-blur-md">
      <div className="flex items-center justify-between border-b border-border pb-2">
        <span className="inline-flex items-center gap-1.5 font-semibold text-amber-300">
          <AlertTriangle className="h-3.5 w-3.5" />
          Report Road Hazard (C4)
        </span>
        <button
          type="button"
          onClick={onClose}
          className="text-muted-foreground hover:text-foreground"
          aria-label="Close report form"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <p className="mt-1.5 font-mono text-[10px] text-muted-foreground tabular-nums">
        {lat.toFixed(5)}, {lng.toFixed(5)} · Saved locally in browser (community prototype)
      </p>

      {duplicate ? (
        <div className="mt-2.5 space-y-2 rounded-lg border border-amber-500/35 bg-amber-500/10 p-2.5 text-[11px]">
          <p className="text-amber-200">
            Similar active report found within 30 m: <strong>{duplicate.title}</strong> (
            {duplicate.upvotes} confirm{duplicate.upvotes === 1 ? '' : 's'}).
          </p>
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-7 w-full text-[11px]"
            onClick={() => onConfirmExisting(duplicate.id)}
          >
            <ThumbsUp className="h-3 w-3" />
            <span>Confirm / Upvote Existing Report</span>
          </Button>
        </div>
      ) : null}

      <form onSubmit={handleSave} className="mt-2.5 space-y-2.5">
        <div className="space-y-1">
          <label className="text-[10px] text-muted-foreground" htmlFor="c4-type">
            Issue Type
          </label>
          <select
            id="c4-type"
            value={type}
            onChange={(e) => setType(e.target.value as HazardType)}
            className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs text-foreground"
          >
            {C4_OPTIONS.map((opt) => (
              <option key={opt.type} value={opt.type}>
                {opt.label}
              </option>
            ))}
          </select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <div className="space-y-1">
            <label className="text-[10px] text-muted-foreground" htmlFor="c4-sev">
              Severity
            </label>
            <select
              id="c4-sev"
              value={severity}
              onChange={(e) => setSeverity(e.target.value as HazardSeverity)}
              className="w-full rounded-lg border border-border bg-elevated px-2 py-1.5 text-xs text-foreground"
            >
              <option value="low">Low</option>
              <option value="medium">Moderate</option>
              <option value="high">High</option>
            </select>
          </div>
          <div className="space-y-1">
            <label className="text-[10px] text-muted-foreground" htmlFor="c4-ttl">
              Expiry TTL
            </label>
            <select
              id="c4-ttl"
              value={ttlPreset}
              onChange={(e) => setTtlPreset(e.target.value as HazardTtlPreset)}
              className="w-full rounded-lg border border-border bg-elevated px-2 py-1.5 text-xs text-foreground"
            >
              <option value="24h">24 hours</option>
              <option value="7d">7 days</option>
              <option value="30d">30 days</option>
            </select>
          </div>
        </div>

        <div className="space-y-1">
          <label className="text-[10px] text-muted-foreground" htmlFor="c4-note">
            Short Note (optional)
          </label>
          <input
            id="c4-note"
            type="text"
            maxLength={400}
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="e.g. Ankle-deep near kerb after rain"
            className="w-full rounded-lg border border-border bg-elevated px-2.5 py-1.5 text-xs text-foreground"
          />
        </div>

        {errorMsg ? <p className="text-[10px] text-red-300">{errorMsg}</p> : null}

        <div className="flex items-center justify-end gap-2 pt-1">
          <Button type="button" variant="ghost" size="sm" onClick={onClose} className="h-7 text-[11px]">
            Cancel
          </Button>
          <Button type="submit" variant="default" size="sm" className="h-7 text-[11px]">
            Save Report
          </Button>
        </div>
      </form>
    </div>
  );
}
