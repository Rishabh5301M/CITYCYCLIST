/**
 * CityCyclist — Environmental Impact & Trip Report Generator
 *
 * Pure TypeScript generator returning:
 * - Structured JSON report
 * - GitHub-flavored Markdown report
 * - Self-contained printable HTML document (`@media print` paper styling)
 *
 * Transparently separates measured/modelled/estimated/cached metrics,
 * states emission-factor assumptions explicitly, and carries a clear
 * non-medical disclaimer.
 */

export const DEFAULT_CAR_CO2_G_PER_KM = 170;
export const DEFAULT_TWO_WHEELER_CO2_G_PER_KM = 65;

export const MEDICAL_DISCLAIMER =
  'Lower estimated inhaled exposure does not guarantee specific medical or health benefits. Prototype — not medical advice.';

export interface TripReportBaselineDelta {
  durationDeltaS: number;
  distanceDeltaM: number;
  ascentDeltaM: number;
  inhaledDoseDeltaPct: number | null;
  safetyDelta: number | null;
  shadeDeltaPct: number | null;
}

export interface TripReportInput {
  title: string;
  cityName: string;
  originLabel: string;
  destinationLabel: string;
  departureIso: string;
  profileLabel: string;
  bikeType: string;
  cyclistProfile: string;
  distanceM: number;
  durationS: number;
  totalAscentM: number;
  totalDescentM?: number | null;
  avgRiderPowerWatts?: number | null;
  avgMotorAssistWatts?: number | null;
  totalWorkKj?: number | null;
  energyKcal?: number | null;
  avgVeLMin?: number | null;
  avgPm25UgM3: number | null;
  inhaledDoseUg: number | null;
  uncertainty?: {
    low: number | null;
    mid: number | null;
    high: number | null;
    relativeHalfWidthPct?: number;
    components?: Array<{ id: string; label: string; pct: number }>;
    disclaimer?: string;
  } | null;
  factorBreakdown?: {
    baselineCamsPm25UgM3: number | null;
    primaryArterialAdjustmentPct: number | null;
    residentialAdjustmentPct: number | null;
    cyclewayAdjustmentPct: number | null;
    parkAdjacencyAdjustmentPct: number | null;
    overallMicroenvironmentMultiplier: number;
    openAqCalibration: {
      applied: boolean;
      statusLabel: string;
      biasRatio: number;
      stationResidualUgM3: number | null;
    };
  } | null;
  surfaceConfidence?: {
    knownSurfacePct: number;
    unknownSurfacePct: number;
    unknownSurfaceDistanceM: number;
    assumedSurfaceLabel: string;
    assumedCrr: number;
    level: string;
    warning: string | null;
  } | null;
  safetyScore: number | null;
  avgShadeFraction: number | null;
  wayTypeBreakdownPct?: {
    dedicatedCycleway: number;
    sharedPath: number;
    residential: number;
    tertiarySecondary: number;
    primaryTrunk: number;
    unknown: number;
  } | null;
  surfaceBreakdownPct?: {
    smoothPaved: number;
    roughOrUnpaved: number;
    unknown: number;
  } | null;
  complexJunctionCount?: number | null;
  highSeverityJunctionCount?: number | null;
  avgCompletenessRatio?: number | null;
  confidenceOverall: number;
  provenanceSummary: string;
  openAqStatus: string;
  camsCaveat?: string;
  vsFastest?: TripReportBaselineDelta | null;
  carCo2GPerKm?: number;
  twoWheelerCo2GPerKm?: number;
  generatedAtIso?: string;
}

export interface GeneratedTripReport {
  generatedAtIso: string;
  co2AvoidedVsCarGrams: number;
  co2AvoidedVsTwoWheelerGrams: number;
  json: Record<string, unknown>;
  markdown: string;
  html: string;
}

function escapeHtml(text: string): string {
  return text
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function fmt(val: number | null | undefined, digits = 1, suffix = ''): string {
  if (val === null || val === undefined || !Number.isFinite(val)) return 'Unknown';
  return `${val.toFixed(digits)}${suffix}`;
}

export function buildTripReport(input: TripReportInput): GeneratedTripReport {
  const generatedAtIso = input.generatedAtIso ?? new Date().toISOString();
  const distanceKm = Math.max(0, input.distanceM / 1000);
  const carFactor = input.carCo2GPerKm ?? DEFAULT_CAR_CO2_G_PER_KM;
  const twoWheelerFactor = input.twoWheelerCo2GPerKm ?? DEFAULT_TWO_WHEELER_CO2_G_PER_KM;
  const co2AvoidedVsCarGrams = Math.round(distanceKm * carFactor);
  const co2AvoidedVsTwoWheelerGrams = Math.round(distanceKm * twoWheelerFactor);
  const camsCaveat =
    input.camsCaveat ??
    'Regional air quality uses Open-Meteo CAMS global forecast (~45 km grid resolution) unless calibrated with live OpenAQ v3 sensors.';

  const doseLabel =
    input.inhaledDoseUg !== null
      ? input.uncertainty?.low !== null &&
        input.uncertainty?.low !== undefined &&
        input.uncertainty?.high !== null &&
        input.uncertainty?.high !== undefined
        ? `${input.inhaledDoseUg.toFixed(1)} µg (${input.uncertainty.low.toFixed(1)}–${input.uncertainty.high.toFixed(1)} µg)`
        : `${input.inhaledDoseUg.toFixed(1)} µg`
      : 'Unknown';

  const shadePct =
    input.avgShadeFraction !== null && input.avgShadeFraction !== undefined
      ? `${Math.round(input.avgShadeFraction * 100)}%`
      : 'Unknown';

  const json: Record<string, unknown> = {
    schema: 'citycyclist.trip-report.v1',
    generatedAtIso,
    title: input.title,
    cityName: input.cityName,
    originLabel: input.originLabel,
    destinationLabel: input.destinationLabel,
    departureIso: input.departureIso,
    profileLabel: input.profileLabel,
    rider: {
      bikeType: input.bikeType,
      cyclistProfile: input.cyclistProfile,
    },
    metrics: {
      distanceKm: Number(distanceKm.toFixed(2)),
      durationMin: Number((input.durationS / 60).toFixed(1)),
      totalAscentM: Number(input.totalAscentM.toFixed(1)),
      totalDescentM: input.totalDescentM ?? null,
      avgRiderPowerWatts: input.avgRiderPowerWatts ?? null,
      avgMotorAssistWatts: input.avgMotorAssistWatts ?? null,
      totalWorkKj: input.totalWorkKj ?? null,
      energyKcal: input.energyKcal ?? null,
      avgVeLMin: input.avgVeLMin ?? null,
      avgPm25UgM3: input.avgPm25UgM3,
      inhaledDoseUg: input.inhaledDoseUg,
      estimatedExposureSensitivityRange: input.uncertainty ?? null,
      pollutionFactorBreakdown: input.factorBreakdown ?? null,
      surfaceConfidence: input.surfaceConfidence ?? null,
      safetyScore: input.safetyScore,
      avgShadeFraction: input.avgShadeFraction,
      confidencePct: Math.round(input.confidenceOverall * 100),
    },
    infrastructure: {
      wayTypeBreakdownPct: input.wayTypeBreakdownPct ?? null,
      surfaceBreakdownPct: input.surfaceBreakdownPct ?? null,
      complexJunctionCount: input.complexJunctionCount ?? null,
      highSeverityJunctionCount: input.highSeverityJunctionCount ?? null,
      osmCompletenessPct:
        input.avgCompletenessRatio !== null && input.avgCompletenessRatio !== undefined
          ? Math.round(input.avgCompletenessRatio * 100)
          : null,
    },
    comparisonVsFastest: input.vsFastest ?? null,
    illustrativeEmissionsAvoided: {
      carCo2AvoidedGrams: co2AvoidedVsCarGrams,
      carFactorGPerKm: carFactor,
      twoWheelerCo2AvoidedGrams: co2AvoidedVsTwoWheelerGrams,
      twoWheelerFactorGPerKm: twoWheelerFactor,
      note: 'Illustrative emission factor assumption, NOT a guaranteed or audited carbon offset.',
    },
    provenance: {
      summary: input.provenanceSummary,
      openAqStatus: input.openAqStatus,
      camsCaveat,
    },
    disclaimer: MEDICAL_DISCLAIMER,
  };

  const mdLines: string[] = [
    `# CityCyclist Trip Report — ${input.title}`,
    '',
    `- **City:** ${input.cityName}`,
    `- **Corridor:** ${input.originLabel} → ${input.destinationLabel}`,
    `- **Departure:** ${input.departureIso}`,
    `- **Profile:** ${input.profileLabel} (${input.bikeType} · ${input.cyclistProfile})`,
    `- **Generated:** ${generatedAtIso}`,
    '',
    '## Route & Exposure Summary',
    '',
    '| Metric | Value |',
    '| --- | --- |',
    `| Distance | ${distanceKm.toFixed(2)} km |`,
    `| Duration | ${(input.durationS / 60).toFixed(1)} min |`,
    `| Elevation Gain | ${input.totalAscentM.toFixed(0)} m |`,
    `| Avg Estimated PM2.5 | ${fmt(input.avgPm25UgM3, 1, ' µg/m³')} |`,
    `| Estimated Inhaled PM2.5 Dose | ${doseLabel} |`,
    `| Safety Suitability (0–100) | ${fmt(input.safetyScore, 1, '/100')} |`,
    `| Estimated Shade | ${shadePct} |`,
    `| Data Confidence | ${Math.round(input.confidenceOverall * 100)}/100 |`,
    '',
  ];

  if (input.vsFastest) {
    mdLines.push(
      '## Comparison vs Fastest Baseline',
      '',
      `- Distance delta: ${input.vsFastest.distanceDeltaM >= 0 ? '+' : ''}${Math.round(input.vsFastest.distanceDeltaM)} m`,
      `- Time delta: ${input.vsFastest.durationDeltaS >= 0 ? '+' : ''}${(input.vsFastest.durationDeltaS / 60).toFixed(1)} min`,
      `- Ascent delta: ${input.vsFastest.ascentDeltaM >= 0 ? '+' : ''}${Math.round(input.vsFastest.ascentDeltaM)} m`,
      `- Estimated inhaled dose delta: ${input.vsFastest.inhaledDoseDeltaPct !== null ? `${input.vsFastest.inhaledDoseDeltaPct > 0 ? '+' : ''}${input.vsFastest.inhaledDoseDeltaPct.toFixed(1)}%` : 'Unknown'}`,
      `- Safety suitability delta: ${input.vsFastest.safetyDelta !== null ? `${input.vsFastest.safetyDelta > 0 ? '+' : ''}${input.vsFastest.safetyDelta.toFixed(1)}` : 'Unknown'}`,
      `- Shade delta: ${input.vsFastest.shadeDeltaPct !== null ? `${input.vsFastest.shadeDeltaPct > 0 ? '+' : ''}${Math.round(input.vsFastest.shadeDeltaPct)}%` : 'Unknown'}`,
      '',
    );
  }

  if (input.avgRiderPowerWatts !== undefined && input.avgRiderPowerWatts !== null) {
    mdLines.push(
      '## Physical Effort Breakdown',
      '',
      `- Average rider power: ${input.avgRiderPowerWatts.toFixed(0)} W${input.avgMotorAssistWatts && input.avgMotorAssistWatts > 0 ? ` (+${input.avgMotorAssistWatts.toFixed(0)} W e-bike assist)` : ''}`,
      `- Mechanical work: ${fmt(input.totalWorkKj, 0, ' kJ')}`,
      `- Estimated energy expenditure: ${fmt(input.energyKcal, 0, ' kcal')}`,
      `- Mean minute ventilation (V_E): ${fmt(input.avgVeLMin, 1, ' L/min')}`,
      '',
    );
  }

  if (input.wayTypeBreakdownPct || input.surfaceBreakdownPct) {
    mdLines.push('## Safety & Infrastructure Breakdown', '');
    if (input.wayTypeBreakdownPct) {
      const w = input.wayTypeBreakdownPct;
      mdLines.push(
        `- Way types: Dedicated cycleway ${w.dedicatedCycleway.toFixed(1)}%, Shared path ${w.sharedPath.toFixed(1)}%, Residential ${w.residential.toFixed(1)}%, Tertiary/Secondary ${w.tertiarySecondary.toFixed(1)}%, Primary/Trunk ${w.primaryTrunk.toFixed(1)}%, Unknown ${w.unknown.toFixed(1)}%`,
      );
    }
    if (input.surfaceBreakdownPct) {
      const s = input.surfaceBreakdownPct;
      mdLines.push(
        `- Surfaces: Smooth paved ${s.smoothPaved.toFixed(1)}%, Rough/unpaved ${s.roughOrUnpaved.toFixed(1)}%, Unknown ${s.unknown.toFixed(1)}%`,
      );
    }
    if (input.complexJunctionCount !== null && input.complexJunctionCount !== undefined) {
      mdLines.push(
        `- Complex junctions: ${input.complexJunctionCount} (${input.highSeverityJunctionCount ?? 0} high severity)`,
      );
    }
    if (input.avgCompletenessRatio !== null && input.avgCompletenessRatio !== undefined) {
      mdLines.push(`- OSM tag completeness: ${Math.round(input.avgCompletenessRatio * 100)}%`);
    }
    mdLines.push('');
  }

  mdLines.push(
    '## Estimated Motorized CO₂ Avoided (Illustrative Assumption)',
    '',
    `- Replacing a typical petrol car (~${carFactor} g CO₂/km): **~${co2AvoidedVsCarGrams} g CO₂**`,
    `- Replacing a typical two-wheeler (~${twoWheelerFactor} g CO₂/km): **~${co2AvoidedVsTwoWheelerGrams} g CO₂**`,
    '- *Note: Illustrative emission factor assumption only — NOT a guaranteed or verified carbon offset.*',
    '',
    '## Data Provenance & Limitations',
    '',
    `- Provenance: ${input.provenanceSummary}`,
    `- OpenAQ ground stations: ${input.openAqStatus}`,
    `- Atmospheric caveat: ${camsCaveat}`,
    '- Elevation: Open-Meteo GLO-90 (~90 m grid, smoothed to suppress quantization plateaus).',
    '- Safety score: Estimated suitability score — not a validated crash probability.',
    '',
    `> **Disclaimer:** ${MEDICAL_DISCLAIMER}`,
  );

  const html = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>${escapeHtml(input.title)} — CityCyclist Trip Report</title>
  <style>
    :root { color-scheme: light; }
    * { box-sizing: border-box; }
    body {
      font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Inter, Roboto, sans-serif;
      color: #0f172a;
      background: #f8fafc;
      margin: 0;
      padding: 28px 18px;
      line-height: 1.5;
    }
    .sheet {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border: 1px solid #cbd5e1;
      border-radius: 12px;
      padding: 32px;
    }
    .eyebrow { font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; color: #0284c7; font-weight: 700; }
    h1 { font-size: 22px; margin: 6px 0 8px; }
    h2 { font-size: 14px; text-transform: uppercase; letter-spacing: 0.05em; color: #334155; border-bottom: 1px solid #e2e8f0; padding-bottom: 6px; margin: 22px 0 10px; }
    .meta { font-size: 12px; color: #475569; margin-bottom: 16px; }
    .grid { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 10px; margin: 14px 0; }
    .kpi { border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 12px; background: #f8fafc; }
    .kpi-label { font-size: 10px; text-transform: uppercase; color: #64748b; }
    .kpi-val { font-size: 15px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, monospace; margin-top: 2px; }
    table { width: 100%; border-collapse: collapse; font-size: 12px; }
    th, td { border-bottom: 1px solid #e2e8f0; padding: 7px 8px; text-align: left; }
    th { color: #475569; font-weight: 600; background: #f8fafc; }
    .note { background: #fef3c7; border: 1px solid #f59e0b; border-radius: 8px; padding: 10px 12px; font-size: 12px; color: #78350f; margin-top: 16px; }
    .disclaimer { background: #f1f5f9; border-left: 3px solid #0284c7; padding: 10px 12px; font-size: 12px; color: #334155; margin-top: 18px; }
    .print-btn { margin-top: 20px; padding: 8px 14px; background: #0f172a; color: #fff; border: none; border-radius: 6px; font-size: 12px; cursor: pointer; }
    @media print {
      body { background: #fff; padding: 0; }
      .sheet { border: none; border-radius: 0; padding: 0; }
      .print-btn { display: none; }
    }
    @media (max-width: 640px) {
      .grid { grid-template-columns: repeat(2, minmax(0, 1fr)); }
    }
  </style>
</head>
<body>
  <article class="sheet">
    <div class="eyebrow">CityCyclist · Environmental Impact &amp; Trip Report</div>
    <h1>${escapeHtml(input.title)}</h1>
    <div class="meta">
      <strong>${escapeHtml(input.cityName)}</strong> · ${escapeHtml(input.originLabel)} → ${escapeHtml(input.destinationLabel)}<br />
      Profile: <strong>${escapeHtml(input.profileLabel)}</strong> (${escapeHtml(input.bikeType)} / ${escapeHtml(input.cyclistProfile)}) · Departure: ${escapeHtml(input.departureIso)} · Generated: ${escapeHtml(generatedAtIso)}
    </div>

    <div class="grid">
      <div class="kpi"><div class="kpi-label">Distance</div><div class="kpi-val">${distanceKm.toFixed(2)} km</div></div>
      <div class="kpi"><div class="kpi-label">Duration</div><div class="kpi-val">${(input.durationS / 60).toFixed(1)} min</div></div>
      <div class="kpi"><div class="kpi-label">Ascent</div><div class="kpi-val">${input.totalAscentM.toFixed(0)} m</div></div>
      <div class="kpi"><div class="kpi-label">Confidence</div><div class="kpi-val">${Math.round(input.confidenceOverall * 100)}/100</div></div>
      <div class="kpi"><div class="kpi-label">Avg Est. PM2.5</div><div class="kpi-val">${escapeHtml(fmt(input.avgPm25UgM3, 1, ' µg/m³'))}</div></div>
      <div class="kpi"><div class="kpi-label">Est. Inhaled Dose (Sensitivity Range)</div><div class="kpi-val">${escapeHtml(doseLabel)}</div></div>
      <div class="kpi"><div class="kpi-label">Safety Suitability</div><div class="kpi-val">${escapeHtml(fmt(input.safetyScore, 1, '/100'))}</div></div>
      <div class="kpi"><div class="kpi-label">Est. Shade</div><div class="kpi-val">${escapeHtml(shadePct)}</div></div>
    </div>

    ${
      input.vsFastest
        ? `<h2>Comparison vs Fastest Baseline</h2>
    <table>
      <tr><th>Metric</th><th>Delta vs Fastest</th></tr>
      <tr><td>Distance</td><td>${input.vsFastest.distanceDeltaM >= 0 ? '+' : ''}${Math.round(input.vsFastest.distanceDeltaM)} m</td></tr>
      <tr><td>Duration</td><td>${input.vsFastest.durationDeltaS >= 0 ? '+' : ''}${(input.vsFastest.durationDeltaS / 60).toFixed(1)} min</td></tr>
      <tr><td>Elevation Gain</td><td>${input.vsFastest.ascentDeltaM >= 0 ? '+' : ''}${Math.round(input.vsFastest.ascentDeltaM)} m</td></tr>
      <tr><td>Estimated Inhaled PM2.5 Dose</td><td>${input.vsFastest.inhaledDoseDeltaPct !== null ? `${input.vsFastest.inhaledDoseDeltaPct > 0 ? '+' : ''}${input.vsFastest.inhaledDoseDeltaPct.toFixed(1)}%` : 'Unknown'}</td></tr>
      <tr><td>Safety Suitability</td><td>${input.vsFastest.safetyDelta !== null ? `${input.vsFastest.safetyDelta > 0 ? '+' : ''}${input.vsFastest.safetyDelta.toFixed(1)}` : 'Unknown'}</td></tr>
    </table>`
        : ''
    }

    ${
      input.avgRiderPowerWatts !== undefined && input.avgRiderPowerWatts !== null
        ? `<h2>Physical Effort Breakdown</h2>
    <table>
      <tr><th>Metric</th><th>Estimate</th></tr>
      <tr><td>Avg Rider Power</td><td>${input.avgRiderPowerWatts.toFixed(0)} W${input.avgMotorAssistWatts && input.avgMotorAssistWatts > 0 ? ` (+${input.avgMotorAssistWatts.toFixed(0)} W motor assist)` : ''}</td></tr>
      <tr><td>Mechanical Work</td><td>${escapeHtml(fmt(input.totalWorkKj, 0, ' kJ'))}</td></tr>
      <tr><td>Energy Expenditure</td><td>${escapeHtml(fmt(input.energyKcal, 0, ' kcal'))}</td></tr>
      <tr><td>Minute Ventilation (V<sub>E</sub>)</td><td>${escapeHtml(fmt(input.avgVeLMin, 1, ' L/min'))}</td></tr>
      ${
        input.surfaceConfidence
          ? `<tr><td>Surface-Data Confidence</td><td>${escapeHtml(input.surfaceConfidence.level)} (${input.surfaceConfidence.knownSurfacePct.toFixed(0)}% tagged · assumed ${escapeHtml(input.surfaceConfidence.assumedSurfaceLabel)}, C<sub>rr</sub> ${input.surfaceConfidence.assumedCrr})</td></tr>`
          : ''
      }
    </table>
    ${
      input.surfaceConfidence?.warning
        ? `<div class="note"><strong>Surface Tag Warning:</strong> ${escapeHtml(input.surfaceConfidence.warning)}</div>`
        : ''
    }`
        : ''
    }

    ${
      input.wayTypeBreakdownPct || input.surfaceBreakdownPct
        ? `<h2>Safety &amp; Infrastructure Breakdown</h2>
    <table>
      ${
        input.wayTypeBreakdownPct
          ? `<tr><th>Way Types</th><td>Cycleway ${input.wayTypeBreakdownPct.dedicatedCycleway.toFixed(1)}% · Shared ${input.wayTypeBreakdownPct.sharedPath.toFixed(1)}% · Residential ${input.wayTypeBreakdownPct.residential.toFixed(1)}% · Tertiary/Sec ${input.wayTypeBreakdownPct.tertiarySecondary.toFixed(1)}% · Primary/Trunk ${input.wayTypeBreakdownPct.primaryTrunk.toFixed(1)}% · Unknown ${input.wayTypeBreakdownPct.unknown.toFixed(1)}%</td></tr>`
          : ''
      }
      ${
        input.surfaceBreakdownPct
          ? `<tr><th>Surfaces</th><td>Smooth paved ${input.surfaceBreakdownPct.smoothPaved.toFixed(1)}% · Rough/unpaved ${input.surfaceBreakdownPct.roughOrUnpaved.toFixed(1)}% · Unknown ${input.surfaceBreakdownPct.unknown.toFixed(1)}%</td></tr>`
          : ''
      }
      ${
        input.complexJunctionCount !== null && input.complexJunctionCount !== undefined
          ? `<tr><th>Complex Junctions</th><td>${input.complexJunctionCount} (${input.highSeverityJunctionCount ?? 0} high severity)</td></tr>`
          : ''
      }
      ${
        input.avgCompletenessRatio !== null && input.avgCompletenessRatio !== undefined
          ? `<tr><th>OSM Tag Completeness</th><td>${Math.round(input.avgCompletenessRatio * 100)}%</td></tr>`
          : ''
      }
    </table>`
        : ''
    }

    ${
      input.factorBreakdown
        ? `<h2>Pollution Factor Breakdown &amp; Sensitivity Range</h2>
    <table>
      <tr><th>Component</th><th>Value</th></tr>
      <tr><td>Baseline CAMS PM2.5</td><td>${escapeHtml(fmt(input.factorBreakdown.baselineCamsPm25UgM3, 1, ' µg/m³'))}</td></tr>
      <tr><td>Primary / Arterial Adjustment</td><td>${input.factorBreakdown.primaryArterialAdjustmentPct !== null ? `${input.factorBreakdown.primaryArterialAdjustmentPct > 0 ? '+' : ''}${input.factorBreakdown.primaryArterialAdjustmentPct}%` : '0%'}</td></tr>
      <tr><td>Residential Road Adjustment</td><td>${input.factorBreakdown.residentialAdjustmentPct !== null ? `${input.factorBreakdown.residentialAdjustmentPct}%` : '0%'}</td></tr>
      <tr><td>Cycleway Adjustment</td><td>${input.factorBreakdown.cyclewayAdjustmentPct !== null ? `${input.factorBreakdown.cyclewayAdjustmentPct}%` : '0%'}</td></tr>
      <tr><td>Park-Adjacency Adjustment</td><td>${input.factorBreakdown.parkAdjacencyAdjustmentPct !== null ? `${input.factorBreakdown.parkAdjacencyAdjustmentPct}%` : '0%'}</td></tr>
      <tr><td>OpenAQ v3 IDW Calibration</td><td>${escapeHtml(input.factorBreakdown.openAqCalibration.statusLabel)}${input.factorBreakdown.openAqCalibration.stationResidualUgM3 !== null ? ` · Residual ${input.factorBreakdown.openAqCalibration.stationResidualUgM3 > 0 ? '+' : ''}${input.factorBreakdown.openAqCalibration.stationResidualUgM3.toFixed(1)} µg/m³` : ''}</td></tr>
      ${
        input.uncertainty?.components?.length
          ? `<tr><td>Estimated Exposure Sensitivity Range (±${input.uncertainty.relativeHalfWidthPct ?? '?'}%)</td><td>${escapeHtml(input.uncertainty.components.map((c) => `${c.label} ±${c.pct}%`).join(' + '))}</td></tr>`
          : ''
      }
    </table>
    <p style="font-size:11px;color:#64748b;margin-top:6px;">
      Estimated microenvironment heuristics — not an empirically validated street-level dispersion model. Sensitivity range reflects transparent model assumptions, not a statistical confidence interval.
    </p>`
        : ''
    }

    <div class="note">
      <strong>Estimated Motorized CO₂ Avoided (Illustrative Emission Factor Assumption):</strong><br />
      ~<strong>${co2AvoidedVsCarGrams} g CO₂</strong> vs petrol car (~${carFactor} g/km) ·
      ~<strong>${co2AvoidedVsTwoWheelerGrams} g CO₂</strong> vs two-wheeler (~${twoWheelerFactor} g/km).<br />
      Illustrative assumption only — NOT a guaranteed or verified carbon offset.
    </div>

    <h2>Data Sources &amp; Limitations</h2>
    <p style="font-size:12px;color:#334155;">
      <strong>Provenance:</strong> ${escapeHtml(input.provenanceSummary)}<br />
      <strong>OpenAQ v3:</strong> ${escapeHtml(input.openAqStatus)}<br />
      <strong>CAMS Caveat:</strong> ${escapeHtml(camsCaveat)}<br />
      <strong>Attribution:</strong> OpenStreetMap contributors (ODbL), Open-Meteo (Weather, CAMS AQ, GLO-90 Elevation), OpenAQ v3.
    </p>

    <div class="disclaimer">
      <strong>Disclaimer:</strong> ${escapeHtml(MEDICAL_DISCLAIMER)}
    </div>

    <button class="print-btn" onclick="window.print()">Print / Save as PDF</button>
  </article>
</body>
</html>`;

  return {
    generatedAtIso,
    co2AvoidedVsCarGrams,
    co2AvoidedVsTwoWheelerGrams,
    json,
    markdown: mdLines.join('\n'),
    html,
  };
}
