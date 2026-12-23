/**
 * CityCyclist — Grounded AI Assistant Contract & Zero-Key Deterministic Engine
 *
 * Strict grounding rule:
 * This module NEVER invents distances, PM2.5 readings, travel times, or routes.
 * It maps natural-language cycling intents into validated structured tool calls
 * (`apply_route_preferences`, `explain_route_comparison`,
 * `recommend_departure_window`, `generate_trip_report`,
 * `modify_alternative_route`) and narrates strictly the verified numeric payload
 * provided by CityCyclist's deterministic routing/env engines.
 */

import { z } from 'zod';
import { ROUTE_PROFILES } from '@/lib/constants';
import type { CyclistProfile, ObjectiveWeights, RouteProfileId } from '@/types/citycyclist';

export const assistantRouteSummarySchema = z.object({
  id: z.string(),
  label: z.string(),
  profileId: z.string(),
  distanceKm: z.number(),
  durationMin: z.number(),
  ascentM: z.number(),
  inhaledDoseUg: z.number().nullable(),
  avgPm25UgM3: z.number().nullable(),
  safetyScore: z.number(),
  shadePct: z.number(),
  isParetoOptimal: z.boolean(),
  whySelected: z.array(z.string()).default([]),
  worstEdgeId: z.string().nullable().optional(),
  worstEdgeLabel: z.string().nullable().optional(),
});

export const assistantDepartureWindowSchema = z.object({
  localLabel: z.string(),
  hoursFromNow: z.number(),
  predictedPm25UgM3: z.number().nullable(),
  estimatedInhaledDoseUg: z.number().nullable(),
  apparentTemperatureC: z.number().nullable(),
  recommendationScore: z.number(),
  isRecommended: z.boolean(),
  rationale: z.string().optional(),
});

export const assistantRequestSchema = z.object({
  message: z.string().trim().min(1).max(600),
  context: z
    .object({
      page: z.enum(['planner', 'compare', 'saved']).default('planner'),
      city: z.string().optional(),
      selectedRouteId: z.string().nullable().optional(),
      envProvenance: z.string().optional(),
      openAqStatus: z.string().optional(),
      routes: z.array(assistantRouteSummarySchema).max(12).default([]),
      departureWindows: z.array(assistantDepartureWindowSchema).max(24).default([]),
    })
    .default({ page: 'planner', routes: [], departureWindows: [] }),
});

export type AssistantRequest = z.infer<typeof assistantRequestSchema>;
export type AssistantRouteSummary = z.infer<typeof assistantRouteSummarySchema>;
export type AssistantDepartureWindow = z.infer<typeof assistantDepartureWindowSchema>;

export const assistantToolActionSchema = z.discriminatedUnion('tool', [
  z.object({
    tool: z.literal('apply_route_preferences'),
    profileId: z
      .enum([
        'fastest',
        'cleanest',
        'flattest',
        'safest',
        'quietest',
        'coolest',
        'smoothest',
        'balanced',
        'ebike',
        'beginner',
      ])
      .optional(),
    cyclistProfile: z.enum(['beginner', 'commuter', 'recreational', 'road']).optional(),
    weights: z
      .object({
        speed: z.number().min(0).max(1),
        cleanAir: z.number().min(0).max(1),
        safety: z.number().min(0).max(1),
        lowClimbing: z.number().min(0).max(1),
        surfaceQuality: z.number().min(0).max(1),
        trafficAvoidance: z.number().min(0).max(1),
        shade: z.number().min(0).max(1),
      })
      .optional(),
    avoidUnpaved: z.boolean().optional(),
    avoidSteep: z.boolean().optional(),
    avoidNoCycleway: z.boolean().optional(),
    avoidStairs: z.boolean().optional(),
    label: z.string(),
  }),
  z.object({
    tool: z.literal('explain_route_comparison'),
    focusRouteId: z.string().nullable(),
    baselineRouteId: z.string().nullable(),
    label: z.string(),
  }),
  z.object({
    tool: z.literal('recommend_departure_window'),
    recommendedHourOffset: z.number().int().min(0).max(23).nullable(),
    label: z.string(),
  }),
  z.object({
    tool: z.literal('generate_trip_report'),
    routeId: z.string().nullable(),
    label: z.string(),
  }),
  z.object({
    tool: z.literal('modify_alternative_route'),
    operation: z.enum(['select_route', 'detour_worst_segment']),
    routeId: z.string().nullable(),
    edgeId: z.string().nullable(),
    label: z.string(),
  }),
]);

export type AssistantToolAction = z.infer<typeof assistantToolActionSchema>;

export interface AssistantResponse {
  mode: 'gemini' | 'openai' | 'deterministic';
  modeLabel: string;
  reply: string;
  actions: AssistantToolAction[];
  groundedFactsUsed: string[];
  disclaimer: string;
}

const GROUNDING_DISCLAIMER =
  'Grounded strictly in deterministic CityCyclist engine outputs. Lower estimated inhaled exposure is not medical advice.';

function normalizeWeights(w: ObjectiveWeights): ObjectiveWeights {
  const sum =
    w.speed +
    w.cleanAir +
    w.safety +
    w.lowClimbing +
    w.surfaceQuality +
    w.trafficAvoidance +
    w.shade;
  if (sum <= 0) return { ...ROUTE_PROFILES.balanced.weights };
  return {
    speed: Number((w.speed / sum).toFixed(2)),
    cleanAir: Number((w.cleanAir / sum).toFixed(2)),
    safety: Number((w.safety / sum).toFixed(2)),
    lowClimbing: Number((w.lowClimbing / sum).toFixed(2)),
    surfaceQuality: Number((w.surfaceQuality / sum).toFixed(2)),
    trafficAvoidance: Number((w.trafficAvoidance / sum).toFixed(2)),
    shade: Number((w.shade / sum).toFixed(2)),
  };
}

/**
 * Pure deterministic natural-language intent parser & grounded narrator.
 * Used automatically when neither GEMINI_API_KEY nor OPENAI_API_KEY is set,
 * or as a reliable fallback if an upstream LLM call fails.
 */
export function runDeterministicAssistant(req: AssistantRequest): AssistantResponse {
  const text = req.message.toLowerCase();
  const routes = req.context.routes;
  const fastest =
    routes.find((r) => r.profileId === 'fastest') ??
    [...routes].sort((a, b) => a.durationMin - b.durationMin)[0] ??
    null;
  const cleanest =
    routes.find((r) => r.profileId === 'cleanest') ??
    [...routes]
      .filter((r) => r.inhaledDoseUg !== null)
      .sort((a, b) => (a.inhaledDoseUg ?? Infinity) - (b.inhaledDoseUg ?? Infinity))[0] ??
    null;
  const safest =
    routes.find((r) => r.profileId === 'safest') ??
    [...routes].sort((a, b) => b.safetyScore - a.safetyScore)[0] ??
    null;
  const flattest =
    routes.find((r) => r.profileId === 'flattest') ??
    [...routes].sort((a, b) => a.ascentM - b.ascentM)[0] ??
    null;
  const selected =
    routes.find((r) => r.id === req.context.selectedRouteId) ?? routes[0] ?? null;

  const facts: string[] = [];
  const actions: AssistantToolAction[] = [];

  // 1. Report summary intent
  if (/(report|summary|summarize|export|co2|calories|power)/.test(text)) {
    if (!selected) {
      return {
        mode: 'deterministic',
        modeLabel: 'Local deterministic mode (no LLM key configured)',
        reply:
          'No active route metrics are loaded in this context yet. Open /planner with a city corridor loaded, then ask again to summarize real trip deltas and provenance.',
        actions: [],
        groundedFactsUsed: [],
        disclaimer: GROUNDING_DISCLAIMER,
      };
    }
    facts.push(
      `${selected.label}: ${selected.distanceKm.toFixed(2)} km, ${selected.durationMin.toFixed(1)} min, ↑${selected.ascentM.toFixed(0)} m`,
    );
    const dosePart =
      selected.inhaledDoseUg !== null
        ? `${selected.inhaledDoseUg.toFixed(1)} µg est. inhaled PM2.5 (forecast-derived proxy — not official 24 h CPCB AQI)`
        : 'PM2.5 unavailable (Unknown)';
    const deltaPart =
      fastest && fastest.id !== selected.id
        ? ` Compared to Fastest (${fastest.durationMin.toFixed(1)} min), this option adds ${(selected.durationMin - fastest.durationMin).toFixed(1)} min and ${(selected.distanceKm - fastest.distanceKm).toFixed(2)} km.`
        : '';
    actions.push({
      tool: 'generate_trip_report',
      routeId: selected.id,
      label: `Open Trip Report for ${selected.label}`,
    });
    return {
      mode: 'deterministic',
      modeLabel: 'Local deterministic mode (no LLM key configured)',
      reply: `Grounded summary for **${selected.label}**: ${selected.distanceKm.toFixed(2)} km, ${selected.durationMin.toFixed(1)} min, ↑${selected.ascentM.toFixed(0)} m climb, ${dosePart}, safety suitability ${selected.safetyScore.toFixed(0)}/100, and ${selected.shadePct}% estimated shade.${deltaPart} Provenance: env=${req.context.envProvenance ?? 'unknown'}, OpenAQ=${req.context.openAqStatus ?? 'unknown'}.`,
      actions,
      groundedFactsUsed: facts,
      disclaimer: GROUNDING_DISCLAIMER,
    };
  }

  // 2. Departure window recommendation intent
  if (/(depart|when|best time|hour|leave|tomorrow|evening|morning)/.test(text)) {
    const windows = req.context.departureWindows;
    const rec = windows.find((w) => w.isRecommended) ?? windows[0] ?? null;
    if (!rec) {
      return {
        mode: 'deterministic',
        modeLabel: 'Local deterministic mode (no LLM key configured)',
        reply:
          'No 24-hour forecast departure windows were attached in this view. Open /compare to inspect the live Module B5 Departure-Time Planner grounded in Open-Meteo hourly forecasts.',
        actions: [],
        groundedFactsUsed: [],
        disclaimer: GROUNDING_DISCLAIMER,
      };
    }
    const offset = Math.max(0, Math.min(23, Math.round(rec.hoursFromNow)));
    facts.push(
      `Recommended window ${rec.localLabel}: score ${Math.round(rec.recommendationScore)}, PM2.5 ${rec.predictedPm25UgM3 ?? 'n/a'} µg/m³`,
    );
    actions.push({
      tool: 'recommend_departure_window',
      recommendedHourOffset: offset,
      label: `Apply Departure: ${rec.localLabel}`,
    });
    return {
      mode: 'deterministic',
      modeLabel: 'Local deterministic mode (no LLM key configured)',
      reply: `Based on the live hourly forecast, the top-ranked cycling departure window is **${rec.localLabel}** (score ${Math.round(rec.recommendationScore)}/100, CAMS PM2.5 ${rec.predictedPm25UgM3 !== null ? `${rec.predictedPm25UgM3} µg/m³` : 'unavailable'}, est. dose ${rec.estimatedInhaledDoseUg !== null ? `${rec.estimatedInhaledDoseUg.toFixed(1)} µg` : 'unavailable'}, feels like ${rec.apparentTemperatureC !== null ? `${rec.apparentTemperatureC}°C` : 'n/a'}).`,
      actions,
      groundedFactsUsed: facts,
      disclaimer: GROUNDING_DISCLAIMER,
    };
  }

  // 3. Detour / modify alternative route intent
  if (/(detour|avoid.*worst|problem|bottleneck|bypass|fix segment)/.test(text)) {
    const target = selected;
    if (target?.worstEdgeId) {
      facts.push(`Worst segment on ${target.label}: ${target.worstEdgeLabel ?? target.worstEdgeId}`);
      actions.push({
        tool: 'modify_alternative_route',
        operation: 'detour_worst_segment',
        routeId: target.id,
        edgeId: target.worstEdgeId,
        label: `Simulate Detour around ${target.worstEdgeLabel ?? 'worst segment'}`,
      });
      return {
        mode: 'deterministic',
        modeLabel: 'Local deterministic mode (no LLM key configured)',
        reply: `Identified flagged segment **${target.worstEdgeLabel ?? target.worstEdgeId}** on ${target.label}. Click the action chip below to run a deterministic Smart Detour avoiding that edge.`,
        actions,
        groundedFactsUsed: facts,
        disclaimer: GROUNDING_DISCLAIMER,
      };
    }
  }

  // 4. Explain route comparison ("Why is cleanest longer?")
  if (/(why|compare|difference|longer|faster|trade.?off|explain)/.test(text)) {
    if (routes.length < 2 || !fastest) {
      return {
        mode: 'deterministic',
        modeLabel: 'Local deterministic mode (no LLM key configured)',
        reply:
          'At least two computed alternatives are needed to explain trade-offs. Ensure a point-to-point route is loaded on /planner or /compare.',
        actions: [],
        groundedFactsUsed: [],
        disclaimer: GROUNDING_DISCLAIMER,
      };
    }
    const target =
      text.includes('safe') && safest
        ? safest
        : text.includes('flat') && flattest
          ? flattest
          : cleanest ?? selected ?? routes[0]!;
    const distDiffM = Math.round((target.distanceKm - fastest.distanceKm) * 1000);
    const timeDiffMin = target.durationMin - fastest.durationMin;
    let doseDiffText = 'PM2.5 dose data unavailable';
    if (target.inhaledDoseUg !== null && fastest.inhaledDoseUg !== null && fastest.inhaledDoseUg > 0) {
      const pct = ((target.inhaledDoseUg - fastest.inhaledDoseUg) / fastest.inhaledDoseUg) * 100;
      doseDiffText = `${pct > 0 ? '+' : ''}${pct.toFixed(1)}% estimated inhaled PM2.5 (${target.inhaledDoseUg.toFixed(1)} vs ${fastest.inhaledDoseUg.toFixed(1)} µg)`;
    }
    facts.push(
      `${target.label} vs ${fastest.label}: ${distDiffM >= 0 ? '+' : ''}${distDiffM} m, ${timeDiffMin >= 0 ? '+' : ''}${timeDiffMin.toFixed(1)} min`,
    );
    actions.push({
      tool: 'explain_route_comparison',
      focusRouteId: target.id,
      baselineRouteId: fastest.id,
      label: `Highlight ${target.label}`,
    });
    const reason = target.whySelected[0] ? ` Key reason: ${target.whySelected[0]}` : '';
    return {
      mode: 'deterministic',
      modeLabel: 'Local deterministic mode (no LLM key configured)',
      reply: `**${target.label}** differs from **${fastest.label}** by ${distDiffM >= 0 ? '+' : ''}${distDiffM} m and ${timeDiffMin >= 0 ? '+' : ''}${timeDiffMin.toFixed(1)} min, trading travel time for ${doseDiffText}, safety score ${target.safetyScore.toFixed(0)} vs ${fastest.safetyScore.toFixed(0)}/100, and ascent ${target.ascentM.toFixed(0)} vs ${fastest.ascentM.toFixed(0)} m.${reason}`,
      actions,
      groundedFactsUsed: facts,
      disclaimer: GROUNDING_DISCLAIMER,
    };
  }

  // 5. Preference / weight adjustment intent
  const wantsBeginner = /(beginner|easy|new cyclist|nervous)/.test(text);
  const wantsClean = /(clean|air|pm2\.5|pollution|breath|smoke|aqi)/.test(text);
  const wantsSafe = /(safe|protect|cycleway|bike lane|busy|traffic|calm|quiet)/.test(text);
  const wantsFlat = /(flat|steep|hill|climb|effort|tired)/.test(text);
  const wantsShade = /(shade|cool|hot|heat|sun)/.test(text);
  const wantsSmooth = /(smooth|unpaved|gravel|pothole|rough|cobble)/.test(text);
  const wantsFast = /(fast|quick|shortest|hurry|express)/.test(text);

  if (wantsBeginner || wantsClean || wantsSafe || wantsFlat || wantsShade || wantsSmooth || wantsFast) {
    const weights: ObjectiveWeights = {
      speed: wantsFast ? 0.55 : wantsBeginner ? 0.08 : 0.14,
      cleanAir: wantsClean ? 0.45 : 0.14,
      safety: wantsSafe || wantsBeginner ? 0.45 : 0.18,
      lowClimbing: wantsFlat || wantsBeginner ? 0.35 : 0.12,
      surfaceQuality: wantsSmooth ? 0.4 : 0.08,
      trafficAvoidance: wantsSafe || wantsBeginner ? 0.35 : 0.1,
      shade: wantsShade ? 0.38 : 0.06,
    };
    const normalized = normalizeWeights(weights);

    let profileId: RouteProfileId = 'balanced';
    if (wantsBeginner) profileId = 'beginner';
    else if (wantsClean && !wantsSafe) profileId = 'cleanest';
    else if (wantsFlat && !wantsClean && !wantsSafe) profileId = 'flattest';
    else if (wantsShade && !wantsClean) profileId = 'coolest';
    else if (wantsSmooth) profileId = 'smoothest';
    else if (wantsSafe && !wantsClean) profileId = 'safest';
    else if (wantsFast && !wantsClean && !wantsSafe) profileId = 'fastest';

    const cyclistProfile: CyclistProfile | undefined = wantsBeginner ? 'beginner' : undefined;
    const summaryParts: string[] = [];
    if (wantsClean) summaryParts.push('clean air');
    if (wantsSafe) summaryParts.push('safety & calm streets');
    if (wantsFlat) summaryParts.push('low climbing');
    if (wantsShade) summaryParts.push('shade');
    if (wantsSmooth) summaryParts.push('smooth surfaces');
    if (wantsFast) summaryParts.push('speed');
    if (wantsBeginner) summaryParts.push('beginner profile');

    actions.push({
      tool: 'apply_route_preferences',
      profileId,
      cyclistProfile,
      weights: normalized,
      ...(wantsSmooth ? { avoidUnpaved: true } : {}),
      ...(wantsFlat || wantsBeginner ? { avoidSteep: true } : {}),
      avoidStairs: true,
      label: `Apply: ${summaryParts.join(' + ')}`,
    });

    return {
      mode: 'deterministic',
      modeLabel: 'Local deterministic mode (no LLM key configured)',
      reply: `Mapped your request onto deterministic multi-objective weights prioritizing **${summaryParts.join(', ')}** (profile preset: \`${profileId}\`). Click the action chip below to apply these weights directly to the planner's A* routing engine.`,
      actions,
      groundedFactsUsed: [
        `Weights normalized: air=${Math.round(normalized.cleanAir * 100)}%, safety=${Math.round(normalized.safety * 100)}%, climb=${Math.round(normalized.lowClimbing * 100)}%, speed=${Math.round(normalized.speed * 100)}%`,
      ],
      disclaimer: GROUNDING_DISCLAIMER,
    };
  }

  return {
    mode: 'deterministic',
    modeLabel: 'Local deterministic mode (no LLM key configured)',
    reply:
      'Try asking things like: **"Prioritize clean air & safety"**, **"I am a beginner, avoid steep climbs and busy roads"**, **"Why is the lowest exposure route longer?"**, **"Best time to depart today?"**, or **"Summarize trip report"**.',
    actions: [],
    groundedFactsUsed: [],
    disclaimer: GROUNDING_DISCLAIMER,
  };
}
