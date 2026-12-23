/**
 * CityCyclist — Pure Domain Engines Barrel Export
 * Zero React/DOM/Next.js dependencies.
 */

export {
  classifyClimbDifficulty,
  compareEffortVsPollution,
  computeSegmentEffort,
  computeSteepestWindowGradePct,
  estimateSegmentSpeedMps,
  evaluateRouteEffort,
  getSurfaceCrrMultiplier,
  smoothElevationProfile,
} from './effort';

export {
  buildPollutionTimeline,
  calibrateBaselineWithStations,
  computeDataConfidence,
  computeForecastPm25Indicator,
  computeIndiaNaqiPm25,
  computeMicroenvironmentAdjustment,
  computeMinuteVentilation,
  computeObservedCpcbPm25SubIndex,
  evaluateIndiaNaqiSplit,
  evaluateRoutePollution,
  extractPollutionHotspots,
  scoreDepartureWindows,
} from './pollution';

export {
  SAFETY_CAVEAT,
  analyzeRouteIntersections,
  computeTurnAngleDeg,
  evaluateEdgeSafety,
  evaluateRouteSafety,
} from './safety';
export type { RouteEdgeForAnalysis, RouteNodeForAnalysis } from './safety';

export {
  classifyHeatStress,
  classifyWetRoadRisk,
  compareRouteThermal,
  computeSolarPosition,
  computeUvGuidance,
  computeWindComponents,
  estimateEdgeShade,
  evaluateRouteThermal,
  formatOptimalDepartureSummary,
  generateWeatherAlerts,
  isSegmentHeatHotspot,
  matchHourlyForecastAtEta,
} from './thermal';
export type { ThermalSegmentInput } from './thermal';
