import { describe, expect, it } from 'vitest';
import {
  PROVENANCE_LABELS,
  ROUTE_PROFILES,
  ROUTE_VISUAL_STYLES,
} from '@/lib/constants';
import type { DataProvenance, RouteProfileId } from '@/types/citycyclist';

describe('Natural Teal Design Tokens & Constants', () => {
  it('defines OCR-corrected route colors and dash styles for every RouteProfileId', () => {
    const profileIds = Object.keys(ROUTE_PROFILES) as RouteProfileId[];
    expect(profileIds.length).toBeGreaterThanOrEqual(10);

    for (const id of profileIds) {
      const style = ROUTE_VISUAL_STYLES[id];
      const profile = ROUTE_PROFILES[id];
      expect(style).toBeDefined();
      expect(style.id).toBe(id);
      expect(style.stroke).toBe(profile.color);
      expect(style.stroke).toMatch(/^#[0-9A-F]{6}$/i);
      expect(style.lightBadgeFg).toMatch(/^#[0-9A-F]{6}$/i);
      expect(style.lightBadgeBg).toMatch(/^#[0-9A-F]{6}$/i);
      expect(style.darkBadgeFg).toMatch(/^#[0-9A-F]{6}$/i);
      expect(style.darkBadgeBg).toMatch(/^#[0-9A-F]{6}$/i);
      expect(Array.isArray(style.dashArray)).toBe(true);
    }

    expect(ROUTE_VISUAL_STYLES.fastest.stroke).toBe('#D18A38');
    expect(ROUTE_VISUAL_STYLES.cleanest.stroke).toBe('#18866B');
    expect(ROUTE_VISUAL_STYLES.flattest.stroke).toBe('#7967B8');
    expect(ROUTE_VISUAL_STYLES.safest.stroke).toBe('#3979B8');
    expect(ROUTE_VISUAL_STYLES.balanced.stroke).toBe('#596A63');
  });

  it('defines all 5 DataProvenance label tiers', () => {
    const tiers: DataProvenance[] = ['measured', 'modelled', 'estimated', 'cached', 'unknown'];
    for (const tier of tiers) {
      expect(PROVENANCE_LABELS[tier].label).toBeTruthy();
      expect(PROVENANCE_LABELS[tier].description).toBeTruthy();
    }
  });
});
