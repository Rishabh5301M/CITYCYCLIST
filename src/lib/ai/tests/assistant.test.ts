import { describe, expect, it } from 'vitest';
import { runDeterministicAssistant } from '@/lib/ai/assistant';

describe('Grounded AI Assistant — Deterministic Fallback', () => {
  it('maps natural-language beginner/safety/climb intent to apply_route_preferences', () => {
    const res = runDeterministicAssistant({
      message: "I'm a beginner, avoid busy roads and steep climbs",
      context: { page: 'planner', routes: [], departureWindows: [] },
    });

    expect(res.mode).toBe('deterministic');
    expect(res.modeLabel).toContain('Local deterministic mode');
    expect(res.actions[0]?.tool).toBe('apply_route_preferences');
    if (res.actions[0]?.tool === 'apply_route_preferences') {
      expect(res.actions[0].cyclistProfile).toBe('beginner');
      expect(res.actions[0].avoidSteep).toBe(true);
      expect(res.actions[0].weights).toBeDefined();
    }
  });

  it('explains route trade-offs strictly using supplied metrics (zero fabricated values)', () => {
    const res = runDeterministicAssistant({
      message: 'Why is the cleanest route longer?',
      context: {
        page: 'compare',
        routes: [
          {
            id: 'r_fast',
            label: 'Fastest',
            profileId: 'fastest',
            distanceKm: 3.0,
            durationMin: 10.0,
            ascentM: 12,
            inhaledDoseUg: 50.0,
            avgPm25UgM3: 200,
            safetyScore: 55,
            shadePct: 20,
            isParetoOptimal: true,
            whySelected: [],
          },
          {
            id: 'r_clean',
            label: 'Cleanest',
            profileId: 'cleanest',
            distanceKm: 3.4,
            durationMin: 12.0,
            ascentM: 10,
            inhaledDoseUg: 40.0,
            avgPm25UgM3: 160,
            safetyScore: 72,
            shadePct: 45,
            isParetoOptimal: true,
            whySelected: ['Uses park-adjacent streets.'],
          },
        ],
        departureWindows: [],
      },
    });

    expect(res.actions[0]?.tool).toBe('explain_route_comparison');
    expect(res.reply).toContain('+400 m');
    expect(res.reply).toContain('+2.0 min');
    expect(res.reply).toContain('-20.0%');
    expect(res.reply).toContain('40.0 vs 50.0 µg');
  });

  it('refuses to invent departure windows when none are supplied', () => {
    const res = runDeterministicAssistant({
      message: 'Best time to depart today?',
      context: { page: 'planner', routes: [], departureWindows: [] },
    });
    expect(res.actions.length).toBe(0);
    expect(res.reply).toContain('No 24-hour forecast departure windows');
  });
});
